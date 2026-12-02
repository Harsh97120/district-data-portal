"use client";

import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import type { DistrictMetrics } from "@/lib/types/district";
import { METRIC_LABELS, INDICATOR_CATEGORIES, STATE_BY_CODE } from "@/lib/constants";
import { getMetricsForYear } from "@/lib/ml-utils";
import { scoreMatch, damerauLevenshtein, jaroWinkler, normalizeStr } from "@/lib/fuzzy-search";
import { fetchDistrictById, fetchDistrictMetrics } from "@/lib/data-loader";
import { logActivity } from "@/lib/activity-logger";
import IndicatorSearchSelector from "@/components/district/IndicatorSearchSelector";
import DownloadDropdown from "@/components/ui/DownloadDropdown";
import { downloadCsv, captureAndDownloadPng } from "@/lib/export-utils";
import mpiDatasetRaw from "@/public/data/mpi-data.json";

interface MpiDistrictEntry {
  district_id: string;
  district_name: string;
  state_code: string;
  mpi_hcr: number | null;
}

const mpiDataset = mpiDatasetRaw as unknown as {
  districts: Record<string, MpiDistrictEntry>;
};

// ── Types ──────────────────────────────────────────────────────────────────

interface DistrictIndexItem {
  id: string;
  name: string;
  state_code: string;
  state_name: string;
}

interface DistrictComparisonProps {
  currentDistrict: DistrictMetrics;
  allDistricts: DistrictMetrics[];
  currentStateName: string;
  currentStateCode: string;
  surveyYear: "NFHS-5" | "NFHS-6";
  initialComparisonId?: string;
  initialIndicator?: string;
}

interface SearchSuggestion {
  item: DistrictIndexItem;
  score: number;
  matchType: string;
}

interface PlottedDistrictBar {
  id: string;
  name: string;
  state_code: string;
  state_name: string;
  isMain: boolean;
  value: number | null;
}

export default function DistrictComparison({
  currentDistrict,
  allDistricts,
  currentStateName,
  currentStateCode,
  surveyYear: defaultSurveyYear,
  initialComparisonId,
  initialIndicator,
}: DistrictComparisonProps) {
  // ── Nationwide district index state ────────────────────────────────────────
  const [districtIndex, setDistrictIndex] = useState<DistrictIndexItem[]>([]);
  const [loadingIndex, setLoadingIndex] = useState(false);

  // ── Comparison Mode state ("manual" vs "geographic") ───────────────────────
  const [comparisonMode, setComparisonMode] = useState<"manual" | "geographic">("manual");
  const [neighborsMap, setNeighborsMap] = useState<Record<string, DistrictIndexItem[]> | null>(null);
  const [loadingNeighbors, setLoadingNeighbors] = useState(false);

  // ── Metrics for all connected neighbours (loaded in parallel for cluster analysis) ──
  const [allNeighborsMetrics, setAllNeighborsMetrics] = useState<Record<string, DistrictMetrics>>({});
  const [loadingAllNeighbors, setLoadingAllNeighbors] = useState(false);

  // ── Comparison selection state (Manual mode) ───────────────────────────────
  const [comparisonDistrictMeta, setComparisonDistrictMeta] = useState<DistrictIndexItem | null>(null);
  const [comparisonDistrictData, setComparisonDistrictData] = useState<DistrictMetrics | null>(null);
  const [loadingComparison, setLoadingComparison] = useState(false);
  const [comparisonError, setComparisonError] = useState<string | null>(null);

  // ── Indicator & Dataset state ──────────────────────────────────────────────
  const [selectedIndicator, setSelectedIndicator] = useState<string>(initialIndicator || "child_anaemia");
  const [activePeriod, setActivePeriod] = useState<"NFHS-5" | "NFHS-6">(defaultSurveyYear);

  // Restore initial comparison district if passed via deep-link
  useEffect(() => {
    if (initialComparisonId && districtIndex.length > 0 && !comparisonDistrictMeta) {
      const match = districtIndex.find((d) => d.id === initialComparisonId);
      if (match) {
        setComparisonDistrictMeta(match);
      }
    }
  }, [initialComparisonId, districtIndex, comparisonDistrictMeta]);

  // Restore initial indicator if passed via deep-link
  useEffect(() => {
    if (initialIndicator && METRIC_LABELS[initialIndicator]) {
      setSelectedIndicator(initialIndicator);
    }
  }, [initialIndicator]);

  // ── Search & Dropdown state ────────────────────────────────────────────────
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [didYouMean, setDidYouMean] = useState<DistrictIndexItem | null>(null);
  const [sameDistrictWarning, setSameDistrictWarning] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);

  // ── Load Nationwide District Index on Mount ────────────────────────────────
  useEffect(() => {
    let isMounted = true;
    setLoadingIndex(true);
    fetch("/data/districts-index.json")
      .then((res) => (res.ok ? res.json() : []))
      .then((data: DistrictIndexItem[]) => {
        if (isMounted && Array.isArray(data)) {
          setDistrictIndex(data);
          setLoadingIndex(false);
        }
      })
      .catch(() => {
        if (isMounted) setLoadingIndex(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // ── Load District Neighbors Adjacency on Mount ─────────────────────────────
  useEffect(() => {
    let isMounted = true;
    setLoadingNeighbors(true);
    fetch("/data/district-neighbors.json")
      .then((res) => (res.ok ? res.json() : {}))
      .then((data: Record<string, DistrictIndexItem[]>) => {
        if (isMounted) {
          setNeighborsMap(data);
          setLoadingNeighbors(false);
        }
      })
      .catch(() => {
        if (isMounted) setLoadingNeighbors(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Connected border-sharing neighbours for the active district
  const connectedNeighbors = useMemo<DistrictIndexItem[]>(() => {
    if (!neighborsMap) return [];
    return neighborsMap[currentDistrict.district_id] || [];
  }, [neighborsMap, currentDistrict.district_id]);

  // ── Fetch all neighbours metrics in parallel for Geographically Connected mode ──
  useEffect(() => {
    if (!connectedNeighbors || connectedNeighbors.length === 0) {
      setAllNeighborsMetrics({});
      return;
    }

    let isMounted = true;
    setLoadingAllNeighbors(true);

    const uniqueStateCodes = Array.from(new Set(connectedNeighbors.map((n) => n.state_code)));

    Promise.all(
      uniqueStateCodes.map(async (code) => {
        if (code === currentStateCode && allDistricts && allDistricts.length > 0) {
          return { code, districts: allDistricts };
        }
        const data = await fetchDistrictMetrics(code);
        return { code, districts: data || [] };
      })
    )
      .then((results) => {
        if (!isMounted) return;
        const metricsMap: Record<string, DistrictMetrics> = {};
        const stateMap: Record<string, DistrictMetrics[]> = {};
        for (const res of results) {
          stateMap[res.code] = res.districts;
        }
        for (const nb of connectedNeighbors) {
          const list = stateMap[nb.state_code] || [];
          const found = list.find((d) => d.district_id === nb.id);
          if (found) {
            metricsMap[nb.id] = found;
          }
        }
        setAllNeighborsMetrics(metricsMap);
        setLoadingAllNeighbors(false);
      })
      .catch(() => {
        if (isMounted) setLoadingAllNeighbors(false);
      });

    return () => {
      isMounted = false;
    };
  }, [connectedNeighbors, currentStateCode, allDistricts]);

  // ── Click outside listeners ────────────────────────────────────────────────
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // ── Fetch Comparison District Data when Selection Changes (Manual Mode) ────
  useEffect(() => {
    if (!comparisonDistrictMeta) {
      setComparisonDistrictData(null);
      setComparisonError(null);
      return;
    }

    let isMounted = true;
    setLoadingComparison(true);
    setComparisonError(null);

    // If district is within current state, find from already-loaded allDistricts
    if (comparisonDistrictMeta.state_code === currentStateCode) {
      const found = allDistricts.find((d) => d.district_id === comparisonDistrictMeta.id);
      if (found) {
        setComparisonDistrictData(found);
        setLoadingComparison(false);
        return;
      }
    }

    // Otherwise fetch district metrics by ID
    fetchDistrictById(comparisonDistrictMeta.id)
      .then((data) => {
        if (isMounted) {
          if (data) {
            setComparisonDistrictData(data);
          } else {
            setComparisonError(
              `Metrics unavailable for ${comparisonDistrictMeta.name} (${comparisonDistrictMeta.state_name}).`
            );
          }
          setLoadingComparison(false);
        }
      })
      .catch(() => {
        if (isMounted) {
          setComparisonError("Failed to load district data. Please try again.");
          setLoadingComparison(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [comparisonDistrictMeta, allDistricts, currentStateCode]);

  // ── Activity Logging for Manual Comparison ─────────────────────────────────
  useEffect(() => {
    if (comparisonDistrictMeta && comparisonDistrictData) {
      logActivity({
        actionType: "DISTRICT_COMPARISON",
        districtId: currentDistrict.district_id,
        districtName: currentDistrict.district_name,
        stateName: currentStateName,
        stateCode: currentStateCode,
        comparisonDistrictId: comparisonDistrictMeta.id,
        comparisonDistrictName: comparisonDistrictMeta.name,
        comparisonStateName: comparisonDistrictMeta.state_name,
        comparisonStateCode: comparisonDistrictMeta.state_code,
        indicatorId: selectedIndicator,
        indicatorLabel: METRIC_LABELS[selectedIndicator]?.label,
        dataset: activePeriod,
      });
    }
  }, [
    comparisonDistrictMeta,
    comparisonDistrictData,
    currentDistrict.district_id,
    currentDistrict.district_name,
    currentStateName,
    currentStateCode,
    selectedIndicator,
    activePeriod,
  ]);

  // ── Fast Nationwide Search & Ranking ───────────────────────────────────────
  const searchResults = useMemo<SearchSuggestion[]>(() => {
    const q = searchQuery.trim();
    if (!q || districtIndex.length === 0) {
      return [];
    }

    const scored: SearchSuggestion[] = [];
    const qNorm = normalizeStr(q);
    let bestFuzzyItem: DistrictIndexItem | null = null;
    let bestFuzzyScore = 0;

    for (const item of districtIndex) {
      const isCurrent = item.id === currentDistrict.district_id;
      const nameMatch = scoreMatch(q, item.name);
      const stateMatch = scoreMatch(q, item.state_name);
      const combinedScore = Math.max(nameMatch.score, stateMatch.score * 0.7);

      if (combinedScore > 0) {
        scored.push({
          item,
          score: combinedScore,
          matchType: nameMatch.matchType,
        });
      }

      if (!isCurrent && qNorm.length >= 3) {
        const jw = jaroWinkler(qNorm, normalizeStr(item.name));
        const dist = damerauLevenshtein(qNorm, normalizeStr(item.name));
        if (jw > bestFuzzyScore && (dist <= 2 || jw >= 0.78)) {
          bestFuzzyScore = jw;
          bestFuzzyItem = item;
        }
      }
    }

    scored.sort((a, b) => b.score - a.score);

    if (scored.length === 0 && bestFuzzyItem && bestFuzzyScore >= 0.75) {
      setDidYouMean(bestFuzzyItem);
    } else {
      setDidYouMean(null);
    }

    return scored.slice(0, 8);
  }, [searchQuery, districtIndex, currentDistrict.district_id]);

  useEffect(() => {
    setHighlightedIndex(0);
    setSameDistrictWarning(false);
  }, [searchQuery]);

  // ── Handle District Selection (Manual Mode) ────────────────────────────────
  const handleSelectDistrict = (item: DistrictIndexItem) => {
    if (item.id === currentDistrict.district_id) {
      setSameDistrictWarning(true);
      return;
    }
    setSameDistrictWarning(false);
    setComparisonDistrictMeta(item);
    setSearchQuery("");
    setIsSearchOpen(false);
  };

  // ── Keyboard Navigation for Search Dropdown ────────────────────────────────
  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isSearchOpen && e.key === "ArrowDown") {
      setIsSearchOpen(true);
      return;
    }

    if (!isSearchOpen || searchResults.length === 0) {
      if (e.key === "Escape") {
        setIsSearchOpen(false);
      }
      return;
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev + 1) % searchResults.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev - 1 + searchResults.length) % searchResults.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const selected = searchResults[highlightedIndex];
      if (selected) {
        handleSelectDistrict(selected.item);
      }
    } else if (e.key === "Escape") {
      setIsSearchOpen(false);
    }
  };

  // ── Active Data by Selected Survey Period ──────────────────────────────────
  const activeCurrentDistrict = useMemo(
    () => getMetricsForYear(currentDistrict, activePeriod),
    [currentDistrict, activePeriod]
  );

  const activeComparisonDistrict = useMemo(
    () => (comparisonDistrictData ? getMetricsForYear(comparisonDistrictData, activePeriod) : null),
    [comparisonDistrictData, activePeriod]
  );

  // ── Metric Metadata & Values ───────────────────────────────────────────────
  const selectedMeta = METRIC_LABELS[selectedIndicator];
  const unit = selectedMeta?.unit ?? "%";
  const isPercent = unit === "%";
  const isNegative = selectedMeta?.direction === "negative";

  // MPI values from official dataset if Multidimensional Poverty is selected
  const currentMpiVal = useMemo(() => {
    const d =
      mpiDataset.districts[currentDistrict.district_id] ||
      Object.values(mpiDataset.districts).find(
        (x) =>
          x.district_name.toLowerCase() === currentDistrict.district_name.toLowerCase() &&
          x.state_code.toUpperCase() === (currentDistrict.state_code || currentStateCode).toUpperCase()
      );
    return d?.mpi_hcr ?? null;
  }, [currentDistrict, currentStateCode]);

  const comparisonMpiVal = useMemo(() => {
    if (!comparisonDistrictMeta) return null;
    const d =
      mpiDataset.districts[comparisonDistrictMeta.id] ||
      Object.values(mpiDataset.districts).find(
        (x) =>
          x.district_name.toLowerCase() === comparisonDistrictMeta.name.toLowerCase() &&
          x.state_code.toUpperCase() === comparisonDistrictMeta.state_code.toUpperCase()
      );
    return d?.mpi_hcr ?? null;
  }, [comparisonDistrictMeta]);

  const currentVal =
    selectedIndicator === "mpi_hcr"
      ? currentMpiVal
      : (activeCurrentDistrict[selectedIndicator as keyof DistrictMetrics] as number | null);

  const comparisonVal =
    selectedIndicator === "mpi_hcr"
      ? comparisonMpiVal
      : activeComparisonDistrict
      ? (activeComparisonDistrict[selectedIndicator as keyof DistrictMetrics] as number | null)
      : null;

  const hasCurrentVal = typeof currentVal === "number" && !isNaN(currentVal);
  const hasComparisonVal = typeof comparisonVal === "number" && !isNaN(comparisonVal);

  // Manual Mode Vertical Scale
  const maxScaleVal = isPercent
    ? 100
    : Math.max(10, Math.ceil(Math.max(currentVal ?? 0, comparisonVal ?? 0) * 1.15));

  const currentPct = hasCurrentVal && currentVal !== null
    ? Math.min(100, Math.max(0, (currentVal / maxScaleVal) * 100))
    : 0;

  const comparisonPct = hasComparisonVal && comparisonVal !== null
    ? Math.min(100, Math.max(0, (comparisonVal / maxScaleVal) * 100))
    : 0;

  // Manual Mode Gap / Difference calculation
  const districtGap = useMemo(() => {
    if (!hasCurrentVal || !hasComparisonVal || currentVal === null || comparisonVal === null) {
      return null;
    }
    return parseFloat(Math.abs(currentVal - comparisonVal).toFixed(1));
  }, [currentVal, comparisonVal, hasCurrentVal, hasComparisonVal]);

  const isCrossState = comparisonDistrictMeta ? comparisonDistrictMeta.state_code !== currentStateCode : false;

  // ── Multi-District Geographically Connected Bar Chart Logic ───────────────
  const getDistrictValue = useCallback(
    (id: string, name: string, stateCode: string, metrics?: DistrictMetrics | null): number | null => {
      if (selectedIndicator === "mpi_hcr") {
        const d =
          mpiDataset.districts[id] ||
          Object.values(mpiDataset.districts).find(
            (x) =>
              x.district_name.toLowerCase() === name.toLowerCase() &&
              x.state_code.toUpperCase() === stateCode.toUpperCase()
          );
        return d?.mpi_hcr ?? null;
      }
      if (!metrics) return null;
      const activeData = getMetricsForYear(metrics, activePeriod);
      const val = activeData[selectedIndicator as keyof DistrictMetrics];
      return typeof val === "number" && !isNaN(val) ? val : null;
    },
    [selectedIndicator, activePeriod]
  );

  const mainDistrictValue = useMemo(() => {
    return getDistrictValue(
      currentDistrict.district_id,
      currentDistrict.district_name,
      currentDistrict.state_code || currentStateCode,
      currentDistrict
    );
  }, [getDistrictValue, currentDistrict, currentStateCode]);

  // 1st bar is visited (main) district, followed by bordering neighbours in decreased manner
  const geographicBars = useMemo<PlottedDistrictBar[]>(() => {
    const mainBar: PlottedDistrictBar = {
      id: currentDistrict.district_id,
      name: currentDistrict.district_name,
      state_code: currentDistrict.state_code || currentStateCode,
      state_name: currentStateName,
      isMain: true,
      value: mainDistrictValue,
    };

    const neighborBars: PlottedDistrictBar[] = connectedNeighbors.map((nb) => {
      const metrics = allNeighborsMetrics[nb.id];
      const val = getDistrictValue(nb.id, nb.name, nb.state_code, metrics);
      return {
        id: nb.id,
        name: nb.name,
        state_code: nb.state_code,
        state_name: nb.state_name,
        isMain: false,
        value: val,
      };
    });

    // Sort bordering neighbours in decreased manner (descending order of value)
    neighborBars.sort((a, b) => {
      if (a.value === null && b.value === null) return a.name.localeCompare(b.name);
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      return b.value - a.value;
    });

    return [mainBar, ...neighborBars];
  }, [
    currentDistrict,
    currentStateCode,
    currentStateName,
    mainDistrictValue,
    connectedNeighbors,
    allNeighborsMetrics,
    getDistrictValue,
  ]);

  const maxScaleValGeographic = useMemo(() => {
    const vals = geographicBars
      .map((b) => b.value)
      .filter((v): v is number => v !== null && !isNaN(v));
    const highest = vals.length > 0 ? Math.max(...vals) : 100;
    return isPercent ? 100 : Math.max(10, Math.ceil(highest * 1.15));
  }, [geographicBars, isPercent]);

  const geographicStats = useMemo(() => {
    const validNeighbours = geographicBars.filter(
      (b) => !b.isMain && b.value !== null && !isNaN(b.value!)
    );
    if (validNeighbours.length === 0) {
      return { avg: null, highest: null, lowest: null };
    }
    const sum = validNeighbours.reduce((acc, curr) => acc + curr.value!, 0);
    const avg = parseFloat((sum / validNeighbours.length).toFixed(1));
    const highest = validNeighbours[0]; // already sorted descending!
    const lowest = validNeighbours[validNeighbours.length - 1];
    return { avg, highest, lowest };
  }, [geographicBars]);

  // Quick preset districts for empty state exploration (Manual Mode)
  const quickPresets = useMemo(() => {
    if (districtIndex.length === 0) return [];
    const presets = ["Surat", "Jaipur", "Pune", "Bengaluru", "Indore", "Varanasi"];
    return districtIndex
      .filter((d) => presets.includes(d.name) && d.id !== currentDistrict.district_id)
      .slice(0, 4);
  }, [districtIndex, currentDistrict.district_id]);

  const comparisonContainerRef = useRef<HTMLDivElement>(null);
  const geographicChartRef = useRef<HTMLDivElement>(null);
  const manualChartRef = useRef<HTMLDivElement>(null);

  const handleDownloadCsv = () => {
    if (comparisonMode === "geographic") {
      const filename = `${currentDistrict.district_name.toLowerCase()}_geographic_comparison_${selectedIndicator}_${activePeriod.toLowerCase()}`;
      const headers = [
        "Mode",
        "Visited District",
        "Visited State",
        "District Name",
        "State Name",
        "State Code",
        "Role",
        "Indicator",
        "Value",
        "Unit",
        "Gap vs Visited",
        "Survey Period",
        "Data Source",
      ];
      const rows = geographicBars.map((bar) => {
        const hasVal = typeof bar.value === "number" && !isNaN(bar.value);
        let gap = "—";
        if (!bar.isMain && hasVal && mainDistrictValue !== null) {
          const diff = bar.value! - mainDistrictValue;
          gap = `${diff > 0 ? "+" : ""}${diff.toFixed(1)} ${unit === "%" ? "pp" : unit}`;
        }
        return [
          "Geographically Connected",
          currentDistrict.district_name,
          currentStateName,
          bar.name,
          bar.state_name,
          bar.state_code,
          bar.isMain ? "Visited District" : "Bordering Neighbour",
          selectedMeta?.label || selectedIndicator,
          hasVal && bar.value !== null ? bar.value.toFixed(1) : "NA",
          unit,
          gap,
          activePeriod === "NFHS-5" ? "NFHS-5 (2019-21)" : "NFHS-6 (2023-24)",
          "NFHS Survey",
        ];
      });

      downloadCsv(filename, headers, rows, {
        indicatorName: selectedMeta?.label || selectedIndicator,
        districtName: currentDistrict.district_name,
        districtId: currentDistrict.district_id,
        stateName: currentStateName,
        stateCode: currentStateCode,
        comparisonType: "geographic",
        comparedDistricts: geographicBars.filter((b) => !b.isMain).map((b) => b.name),
        surveyPeriod: activePeriod,
      });
    } else {
      const filename = comparisonDistrictMeta
        ? `${currentDistrict.district_name.toLowerCase()}_vs_${comparisonDistrictMeta.name.toLowerCase()}_${selectedIndicator}_${activePeriod.toLowerCase()}`
        : `${currentDistrict.district_name.toLowerCase()}_comparison_${selectedIndicator}_${activePeriod.toLowerCase()}`;
      const headers = [
        "Mode",
        "District Name",
        "State Name",
        "Role",
        "Indicator",
        "Value",
        "Unit",
        "District Gap",
        "Survey Period",
        "Data Source",
      ];
      const rows = [
        [
          "Manual",
          currentDistrict.district_name,
          currentStateName,
          "Visited District",
          selectedMeta?.label || selectedIndicator,
          hasCurrentVal && currentVal !== null ? currentVal.toFixed(1) : "NA",
          unit,
          districtGap !== null ? `${districtGap} ${unit === "%" ? "pp" : unit}` : "—",
          activePeriod === "NFHS-5" ? "NFHS-5 (2019-21)" : "NFHS-6 (2023-24)",
          "NFHS Survey",
        ],
      ];
      if (comparisonDistrictMeta) {
        rows.push([
          "Manual",
          comparisonDistrictMeta.name,
          comparisonDistrictMeta.state_name,
          "Comparison District",
          selectedMeta?.label || selectedIndicator,
          hasComparisonVal && comparisonVal !== null ? comparisonVal.toFixed(1) : "NA",
          unit,
          districtGap !== null ? `${districtGap} ${unit === "%" ? "pp" : unit}` : "—",
          activePeriod === "NFHS-5" ? "NFHS-5 (2019-21)" : "NFHS-6 (2023-24)",
          "NFHS Survey",
        ]);
      }

      downloadCsv(filename, headers, rows, {
        indicatorName: selectedMeta?.label || selectedIndicator,
        districtName: currentDistrict.district_name,
        districtId: currentDistrict.district_id,
        stateName: currentStateName,
        stateCode: currentStateCode,
        comparisonType: "manual",
        comparedDistricts: comparisonDistrictMeta ? [comparisonDistrictMeta.name] : undefined,
        surveyPeriod: activePeriod,
      });
    }
  };

  const handleDownloadPng = async () => {
    const isGeographic = comparisonMode === "geographic";
    const targetElement = isGeographic
      ? geographicChartRef.current
      : manualChartRef.current || comparisonContainerRef.current;

    if (!targetElement) {
      console.warn("Target chart element not found for PNG export.");
      return;
    }

    const filename = isGeographic
      ? `${currentDistrict.district_name.toLowerCase()}_geographic_comparison_${selectedIndicator}_${activePeriod.toLowerCase()}`
      : comparisonDistrictMeta
      ? `${currentDistrict.district_name.toLowerCase()}_vs_${comparisonDistrictMeta.name.toLowerCase()}_${selectedIndicator}_${activePeriod.toLowerCase()}`
      : `${currentDistrict.district_name.toLowerCase()}_comparison_${selectedIndicator}_${activePeriod.toLowerCase()}`;

    const meta = {
      indicatorName: selectedMeta?.label || selectedIndicator,
      districtName: currentDistrict.district_name,
      districtId: currentDistrict.district_id,
      stateName: currentStateName,
      stateCode: currentStateCode,
      comparisonType: comparisonMode,
      comparedDistricts:
        isGeographic
          ? geographicBars.filter((b) => !b.isMain).map((b) => b.name)
          : comparisonDistrictMeta
          ? [comparisonDistrictMeta.name]
          : undefined,
      surveyPeriod: activePeriod,
    };

    await captureAndDownloadPng(targetElement, filename, meta);
  };

  return (
    <div ref={comparisonContainerRef} className="bg-[#1A1D27] border border-[#2D3148] rounded-2xl p-6 md:p-8 space-y-6 shadow-xl">
      {/* ── Section Title & Subtitle + Comparison Mode + Dataset Selector ── */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-[#2D3148] pb-6">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-xl sm:text-2xl font-extrabold text-white tracking-tight">
              Compare Districts
            </h3>
            {/* Mode Switcher Tabs (Manual vs Geographically Connected) */}
            <div className="flex items-center gap-1 bg-[#0F1117] border border-[#2D3148] p-1 rounded-xl shadow-inner">
              <button
                type="button"
                onClick={() => setComparisonMode("manual")}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-all cursor-pointer ${
                  comparisonMode === "manual"
                    ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                    : "text-gray-400 hover:text-white border border-transparent"
                }`}
              >
                Manual
              </button>
              <button
                type="button"
                onClick={() => setComparisonMode("geographic")}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-all cursor-pointer ${
                  comparisonMode === "geographic"
                    ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                    : "text-gray-400 hover:text-white border border-transparent"
                }`}
              >
                Geographically Connected
              </button>
            </div>
          </div>
          <p className="text-xs sm:text-sm text-gray-400 mt-1">
            {comparisonMode === "manual"
              ? "Compare the same indicator across any two districts nationwide."
              : `Compare ${currentDistrict.district_name} directly with all bordering neighbouring districts simultaneously.`}
          </p>
        </div>

        {/* Dataset Period Selector + Download Dropdown */}
        <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
          <DownloadDropdown
            onDownloadPng={handleDownloadPng}
            onDownloadCsv={handleDownloadCsv}
          />
          <div className="flex items-center gap-1 bg-[#0F1117] border border-[#2D3148] p-1 rounded-xl shadow-inner">
            <button
              type="button"
              onClick={() => setActivePeriod("NFHS-5")}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-all cursor-pointer ${
                activePeriod === "NFHS-5"
                  ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                  : "text-gray-400 hover:text-white border border-transparent"
              }`}
            >
              NFHS-5 (2019–21)
            </button>
            <button
              type="button"
              onClick={() => setActivePeriod("NFHS-6")}
              className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-all cursor-pointer ${
                activePeriod === "NFHS-6"
                  ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                  : "text-gray-400 hover:text-white border border-transparent"
              }`}
            >
              NFHS-6 (2023–24)
            </button>
          </div>
        </div>
      </div>

      {/* ── Mode 1: GEOGRAPHICALLY CONNECTED CLUSTER ANALYSIS ───────────────── */}
      {comparisonMode === "geographic" ? (
        <div className="w-full bg-[#0F1117]/80 border border-[#2D3148] rounded-2xl p-5 sm:p-7 space-y-6 shadow-lg">
          {/* Indicator Context Header & Selector */}
          <div className="border-b border-[#2D3148]/60 pb-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-[10px] font-extrabold text-orange-400 uppercase tracking-widest">
                    Selected Indicator:
                  </span>
                  <h4 className="text-base sm:text-lg font-black text-white uppercase tracking-tight">
                    {selectedMeta?.label || selectedIndicator}
                  </h4>
                </div>
                <p className="text-xs text-gray-400 font-medium mt-1">
                  {selectedMeta?.description || "Verified NFHS survey indicator comparison across geographically connected neighbours."}
                </p>
              </div>

              {/* Modern Search-First Indicator Selector */}
              <div className="w-full lg:w-80 flex-shrink-0">
                <IndicatorSearchSelector
                  selectedIndicator={selectedIndicator}
                  onSelectIndicator={(indicatorKey) => {
                    setSelectedIndicator(indicatorKey);
                  }}
                />
              </div>
            </div>
          </div>

          {loadingNeighbors || loadingAllNeighbors ? (
            <div className="w-full h-72 bg-[#0F1117]/60 border border-[#2D3148] rounded-2xl flex flex-col items-center justify-center gap-3">
              <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-gray-400 font-semibold animate-pulse">
                Loading all border-sharing neighbours data...
              </p>
            </div>
          ) : connectedNeighbors.length === 0 ? (
            <div className="w-full bg-[#0F1117]/60 border border-dashed border-[#2D3148] rounded-2xl p-8 text-center space-y-2">
              <h4 className="text-base font-black text-white tracking-tight uppercase">
                No Bordering Neighbours Detected
              </h4>
              <p className="text-xs text-gray-400 max-w-md mx-auto">
                No direct land border-sharing neighbouring districts were found for {currentDistrict.district_name}. Switch to Manual mode to compare with any district nationwide.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Cluster Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="bg-[#1A1D27]/90 border border-orange-500/40 rounded-xl p-3 text-center">
                  <span className="text-[9px] uppercase font-bold text-orange-400 block tracking-wider">
                    Visited District
                  </span>
                  <span className="text-sm sm:text-base font-black text-white tabular-nums">
                    {mainDistrictValue !== null ? `${mainDistrictValue.toFixed(1)}${unit}` : "—"}
                  </span>
                  <span className="text-[10px] text-gray-400 block truncate mt-0.5">
                    {currentDistrict.district_name}
                  </span>
                </div>
                <div className="bg-[#1A1D27]/90 border border-[#2D3148] rounded-xl p-3 text-center">
                  <span className="text-[9px] uppercase font-bold text-gray-400 block tracking-wider">
                    Neighbours Average
                  </span>
                  <span className="text-sm sm:text-base font-black text-white tabular-nums">
                    {geographicStats.avg !== null ? `${geographicStats.avg.toFixed(1)}${unit}` : "—"}
                  </span>
                  <span className="text-[10px] text-gray-400 block mt-0.5">
                    Across {connectedNeighbors.length} {connectedNeighbors.length === 1 ? "district" : "districts"}
                  </span>
                </div>
                <div className="bg-[#1A1D27]/90 border border-[#2D3148] rounded-xl p-3 text-center">
                  <span className="text-[9px] uppercase font-bold text-gray-400 block tracking-wider">
                    Highest Neighbour
                  </span>
                  <span className="text-sm sm:text-base font-black text-sky-400 tabular-nums">
                    {geographicStats.highest && geographicStats.highest.value !== null
                      ? `${geographicStats.highest.value.toFixed(1)}${unit}`
                      : "—"}
                  </span>
                  <span className="text-[10px] text-gray-400 block truncate mt-0.5">
                    {geographicStats.highest ? geographicStats.highest.name : "—"}
                  </span>
                </div>
                <div className="bg-[#1A1D27]/90 border border-[#2D3148] rounded-xl p-3 text-center">
                  <span className="text-[9px] uppercase font-bold text-gray-400 block tracking-wider">
                    Lowest Neighbour
                  </span>
                  <span className="text-sm sm:text-base font-black text-cyan-400 tabular-nums">
                    {geographicStats.lowest && geographicStats.lowest.value !== null
                      ? `${geographicStats.lowest.value.toFixed(1)}${unit}`
                      : "—"}
                  </span>
                  <span className="text-[10px] text-gray-400 block truncate mt-0.5">
                    {geographicStats.lowest ? geographicStats.lowest.name : "—"}
                  </span>
                </div>
              </div>

              {/* ── Vertical Column Chart (Cluster View) ───────────────────── */}
              <div className="relative pt-2 pb-2">
                <div
                  ref={geographicChartRef}
                  className="relative w-full bg-black border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-2xl"
                >
                  {/* Chart Top Row: Legend */}
                  <div className="flex items-center justify-between gap-3 mb-4 sm:mb-5 pb-3 border-b border-zinc-800/80">
                    <div className="flex items-center gap-4 select-none">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-gradient-to-t from-orange-600 via-orange-500 to-amber-400 shadow-[0_0_8px_rgba(249,115,22,0.4)]" />
                        <span className="text-[11px] sm:text-xs font-semibold text-zinc-300">Visited District</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-gradient-to-t from-blue-700 via-sky-500 to-cyan-400 shadow-[0_0_8px_rgba(14,165,233,0.3)]" />
                        <span className="text-[11px] sm:text-xs font-semibold text-zinc-300">Neighbour Districts</span>
                      </div>
                    </div>
                  </div>

                  <div className="relative w-full flex">
                    {/* Y-axis tick labels */}
                    <div className="w-10 sm:w-12 flex-shrink-0 flex flex-col select-none">
                      <div className="h-56 sm:h-64 pt-6 pb-0 flex flex-col justify-between items-end pr-2 text-[10px] text-zinc-400 font-mono">
                        <span>{maxScaleValGeographic}{unit}</span>
                        <span>{Math.round(maxScaleValGeographic * 0.75)}{unit}</span>
                        <span>{Math.round(maxScaleValGeographic * 0.5)}{unit}</span>
                        <span>{Math.round(maxScaleValGeographic * 0.25)}{unit}</span>
                        <span className="leading-none -mb-1">0{unit}</span>
                      </div>
                      {/* Spacer below X-axis baseline matching label height */}
                      <div className="h-14" />
                    </div>

                    {/* Chart Plotting Area */}
                    <div className="relative flex-1 pl-3 pr-2 border-l border-zinc-700 overflow-hidden">
                      {/* Gridlines in background across the bar zone */}
                      <div className="absolute inset-x-0 top-0 h-56 sm:h-64 pt-6 pb-0 flex flex-col justify-between pointer-events-none pl-3 pr-2">
                        <div className="w-full border-t border-dashed border-zinc-800/80" />
                        <div className="w-full border-t border-dashed border-zinc-800/80" />
                        <div className="w-full border-t border-dashed border-zinc-800/80" />
                        <div className="w-full border-t border-dashed border-zinc-800/80" />
                        <div className="w-full border-b-2 border-zinc-600" />
                      </div>

                      {/* Horizontally scrollable row */}
                      <div className="relative z-10 flex items-start justify-start sm:justify-around gap-2.5 sm:gap-4 overflow-x-auto px-1">
                        {geographicBars.map((bar) => {
                          const hasVal = typeof bar.value === "number" && !isNaN(bar.value);
                          const pct = hasVal && bar.value !== null
                            ? Math.min(100, Math.max(0, (bar.value / maxScaleValGeographic) * 100))
                            : 0;
                          const isMain = bar.isMain;
                          const isSameState = bar.state_code === currentStateCode;

                          return (
                            <div
                              key={bar.id}
                              className="flex flex-col items-center flex-shrink-0 min-w-[68px] sm:min-w-[82px] max-w-[110px] group"
                            >
                              {/* 1. Bar Plotting Zone: extends flush to border-b-2 line */}
                              <div className="w-full h-56 sm:h-64 pt-6 pb-0 flex flex-col justify-end items-center relative border-b-2 border-zinc-600">
                                <div
                                  className={`w-8 sm:w-11 rounded-t-md transition-all duration-700 ease-out cursor-default relative flex flex-col items-center justify-start ${
                                    isMain
                                      ? "bg-gradient-to-t from-orange-600 via-orange-500 to-amber-400 shadow-[0_0_16px_rgba(249,115,22,0.35)]"
                                      : "bg-gradient-to-t from-blue-700 via-sky-500 to-cyan-400 shadow-[0_0_12px_rgba(14,165,233,0.25)] hover:brightness-110"
                                  }`}
                                  style={{
                                    height: hasVal ? `${Math.max(2, Math.min(100, pct))}%` : "0%",
                                  }}
                                >
                                  {/* Value + Delta on top of the bar */}
                                  <div className="absolute bottom-full mb-1.5 flex flex-col items-center pointer-events-none whitespace-nowrap select-none">
                                    <span
                                      className={`text-xs sm:text-sm font-black tabular-nums tracking-tight ${
                                        isMain
                                          ? "text-orange-400 drop-shadow-[0_0_8px_rgba(249,115,22,0.5)]"
                                          : "text-sky-300"
                                      }`}
                                    >
                                      {hasVal && bar.value !== null ? `${bar.value.toFixed(1)}${unit}` : "—"}
                                    </span>
                                    {!isMain && hasVal && mainDistrictValue !== null && (
                                      <span
                                        className={`text-[9px] font-bold px-1 rounded mt-0.5 tracking-tight ${
                                          bar.value! === mainDistrictValue
                                            ? "text-zinc-500"
                                            : bar.value! < mainDistrictValue
                                            ? isNegative
                                              ? "text-emerald-400 bg-emerald-500/10"
                                              : "text-rose-400 bg-rose-500/10"
                                            : isNegative
                                            ? "text-rose-400 bg-rose-500/10"
                                            : "text-emerald-400 bg-emerald-500/10"
                                        }`}
                                        title={`Gap vs ${currentDistrict.district_name}`}
                                      >
                                        {bar.value! > mainDistrictValue ? "+" : ""}
                                        {(bar.value! - mainDistrictValue).toFixed(1)}
                                        {unit === "%" ? "pp" : unit}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* 2. Below X-Axis Labels: Name on top, State/Visited badge underneath */}
                              <div className="pt-2.5 pb-1 text-center w-full px-0.5 flex flex-col items-center">
                                <p
                                  className={`text-[11px] sm:text-xs truncate w-full tracking-tight ${
                                    isMain ? "text-white font-extrabold" : "text-zinc-300 font-bold group-hover:text-white"
                                  }`}
                                  title={`${bar.name} (${bar.state_name})`}
                                >
                                  {bar.name}
                                </p>
                                <div className="mt-1 flex items-center justify-center">
                                  {isMain ? (
                                    <span className="text-[8px] sm:text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400 border border-orange-500/40 tracking-wider">
                                      Visited
                                    </span>
                                  ) : (
                                    <span
                                      className={`text-[8px] sm:text-[9px] font-semibold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                                        isSameState
                                          ? "bg-zinc-800 text-zinc-300 border border-zinc-700"
                                          : "bg-sky-500/15 text-sky-400 border border-sky-500/30"
                                      }`}
                                    >
                                      {isSameState ? "Same State" : bar.state_code}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ── Mode 2: MANUAL NATIONWIDE DIRECT COMPARISON ─────────────────────── */
        <>
          {/* Hero Cards Row: District 1 vs District 2 */}
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
            {/* District 1: Current District Hero Card */}
            <div className="md:col-span-5 relative bg-[#0F1117]/90 border border-orange-500/40 rounded-xl p-4 sm:p-5 shadow-lg overflow-hidden flex flex-col justify-between group">
              <div className="absolute top-0 left-0 w-1.5 h-full bg-gradient-to-b from-orange-400 to-orange-600" />
              <div className="pl-2">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-[10px] font-extrabold uppercase tracking-widest text-orange-400">
                    Current District
                  </span>
                </div>
                <h4 className="text-xl sm:text-2xl font-black text-white tracking-tight uppercase">
                  {currentDistrict.district_name}
                </h4>
                <p className="text-xs sm:text-sm font-semibold text-gray-400 mt-1">
                  {currentStateName} <span className="text-gray-500 font-normal">({currentStateCode})</span>
                </p>
              </div>
            </div>

            {/* Center "VS" Bridge */}
            <div className="md:col-span-2 flex items-center justify-center py-2 md:py-0">
              <div className="relative flex items-center justify-center">
                <div className="w-11 h-11 rounded-full bg-[#0F1117] border border-[#2D3148] flex items-center justify-center shadow-lg relative z-10">
                  <span className="text-xs font-black tracking-wider text-gray-300">VS</span>
                </div>
                <div className="absolute inset-0 rounded-full bg-gradient-to-r from-orange-500/20 to-sky-500/20 blur-sm pointer-events-none" />
              </div>
            </div>

            {/* District 2: Comparison District Selector / Hero Card */}
            <div className="md:col-span-5">
              {comparisonDistrictMeta ? (
                /* Selected Comparison District Hero Card */
                <div className="relative bg-[#0F1117]/90 border border-sky-500/40 rounded-xl p-4 sm:p-5 shadow-lg overflow-hidden flex items-center justify-between gap-3 group">
                  <div className="absolute top-0 left-0 w-1.5 h-full bg-gradient-to-b from-sky-400 to-blue-600" />
                  <div className="pl-2">
                    <div className="flex items-center gap-2 mb-2">
                      <span className="text-[10px] font-extrabold uppercase tracking-widest text-sky-400">
                        Compare With
                      </span>
                      {isCrossState && (
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-sky-500/10 text-sky-400 border border-sky-500/25 uppercase tracking-wider">
                          Cross-State
                        </span>
                      )}
                    </div>
                    <h4 className="text-xl sm:text-2xl font-black text-white tracking-tight uppercase">
                      {comparisonDistrictMeta.name}
                    </h4>
                    <p className="text-xs sm:text-sm font-semibold text-gray-400 mt-1">
                      {comparisonDistrictMeta.state_name}{" "}
                      <span className="text-gray-500 font-normal">({comparisonDistrictMeta.state_code})</span>
                    </p>
                  </div>

                  {/* Change / Clear Button */}
                  <button
                    type="button"
                    onClick={() => {
                      setComparisonDistrictMeta(null);
                      setComparisonDistrictData(null);
                      setTimeout(() => searchInputRef.current?.focus(), 50);
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-[#1A1D27] hover:bg-[#2D3148] text-gray-300 hover:text-white border border-[#2D3148] text-xs font-bold transition-all cursor-pointer flex-shrink-0 shadow-sm"
                  >
                    Change
                  </button>
                </div>
              ) : (
                /* Search Input with Autocomplete Dropdown in Manual Mode */
                <div ref={searchContainerRef} className="relative w-full">
                  <div className="relative">
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        setIsSearchOpen(true);
                      }}
                      onFocus={() => setIsSearchOpen(true)}
                      onKeyDown={handleKeyDown}
                      placeholder="Search any district across India..."
                      className="w-full bg-[#0F1117] text-white text-xs sm:text-sm pl-10 pr-4 py-3.5 rounded-xl border border-[#2D3148] focus:border-sky-500 focus:outline-none transition-all placeholder:text-gray-500 shadow-inner"
                    />
                    <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-gray-400">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2.5}
                          d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                        />
                      </svg>
                    </div>
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          searchInputRef.current?.focus();
                        }}
                        className="absolute inset-y-0 right-0 flex items-center pr-3 text-gray-400 hover:text-white text-xs cursor-pointer"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Same District Warning Banner */}
                  {sameDistrictWarning && (
                    <div className="absolute top-full left-0 right-0 mt-1 z-30 bg-amber-500/15 border border-amber-500/40 rounded-xl p-2.5 text-xs text-amber-300 flex items-center gap-2">
                      <span>⚠</span>
                      <span>This district is already selected as the active baseline.</span>
                    </div>
                  )}

                  {/* Suggestions Dropdown */}
                  {isSearchOpen && searchQuery.trim().length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-1.5 z-40 bg-[#1A1D27] border border-[#2D3148] rounded-xl shadow-2xl max-h-72 overflow-y-auto divide-y divide-[#2D3148]/60">
                      {searchResults.length > 0 ? (
                        searchResults.map((suggestion, index) => {
                          const isHighlighted = index === highlightedIndex;
                          const isSameState = suggestion.item.state_code === currentStateCode;

                          return (
                            <div
                              key={suggestion.item.id}
                              onClick={() => handleSelectDistrict(suggestion.item)}
                              onMouseEnter={() => setHighlightedIndex(index)}
                              className={`px-4 py-2.5 cursor-pointer transition-colors flex items-center justify-between ${
                                isHighlighted ? "bg-sky-500/15 text-white" : "hover:bg-[#242838] text-gray-200"
                              }`}
                            >
                              <div>
                                <p className="font-bold text-xs sm:text-sm">{suggestion.item.name}</p>
                                <p className="text-[11px] text-gray-400 font-medium">
                                  {suggestion.item.state_name}
                                </p>
                              </div>
                              <span
                                className={`text-[9px] font-bold px-2 py-0.5 rounded border uppercase tracking-wider ${
                                  isSameState
                                    ? "bg-[#0F1117] text-gray-400 border border-[#2D3148]"
                                    : "bg-sky-500/10 text-sky-400 border-sky-500/25"
                                }`}
                              >
                                {isSameState ? "Same State" : suggestion.item.state_code}
                              </span>
                            </div>
                          );
                        })
                      ) : (
                        <div className="p-4 text-center">
                          <p className="text-xs text-gray-400">No districts found matching &ldquo;{searchQuery}&rdquo;.</p>
                          {didYouMean && (
                            <div className="mt-2 pt-2 border-t border-[#2D3148]">
                              <p className="text-[11px] text-gray-400">Did you mean:</p>
                              <button
                                type="button"
                                onClick={() => handleSelectDistrict(didYouMean)}
                                className="mt-1 text-xs font-bold text-sky-400 hover:text-sky-300 underline cursor-pointer"
                              >
                                {didYouMean.name}, {didYouMean.state_name}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Unified Comparison Container for Manual Mode */}
          {loadingComparison ? (
            <div className="w-full h-72 bg-[#0F1117]/60 border border-[#2D3148] rounded-2xl flex flex-col items-center justify-center gap-3">
              <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-xs text-gray-400 font-semibold animate-pulse">
                Loading district data...
              </p>
            </div>
          ) : comparisonError ? (
            <div className="w-full p-6 bg-rose-500/10 border border-rose-500/30 rounded-2xl text-center space-y-2">
              <p className="text-sm font-bold text-rose-400">{comparisonError}</p>
              <p className="text-xs text-gray-400">Please choose another district to compare.</p>
            </div>
          ) : comparisonDistrictMeta ? (
            <div className="w-full bg-[#0F1117]/80 border border-[#2D3148] rounded-2xl p-5 sm:p-7 space-y-6 shadow-lg">
              {/* Indicator Context Header & Selector */}
              <div className="border-b border-[#2D3148]/60 pb-5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[10px] font-extrabold text-orange-400 uppercase tracking-widest">
                        Selected Indicator:
                      </span>
                      <h4 className="text-base sm:text-lg font-black text-white uppercase tracking-tight">
                        {selectedMeta?.label || selectedIndicator}
                      </h4>
                    </div>
                    <p className="text-xs text-gray-400 font-medium mt-1">
                      {selectedMeta?.description || "Verified NFHS survey indicator comparison."}
                    </p>
                  </div>

                  {/* Modern Search-First Indicator Selector */}
                  <div className="w-full lg:w-80 flex-shrink-0">
                    <IndicatorSearchSelector
                      selectedIndicator={selectedIndicator}
                      onSelectIndicator={(indicatorKey) => {
                        setSelectedIndicator(indicatorKey);
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Missing data fallback notice */}
              {(!hasCurrentVal || !hasComparisonVal) && (
                <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-300 flex items-center gap-2.5">
                  <span>⚠</span>
                  <span>
                    Data unavailable for {!hasCurrentVal ? currentDistrict.district_name : comparisonDistrictMeta.name} on{" "}
                    {selectedMeta?.label || selectedIndicator} ({activePeriod}).
                  </span>
                </div>
              )}

              {/* ── Vertical Dual-District Column Chart ── */}
              <div className="relative pt-2 pb-2">
                <div
                  ref={manualChartRef}
                  className="relative w-full bg-black border border-zinc-800 rounded-2xl p-4 sm:p-6 shadow-2xl"
                >
                  {/* Chart Top Row: Legend (Left) & District Gap Badge (Right) */}
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4 sm:mb-5 pb-3 border-b border-zinc-800/80">
                    {/* Left: Legend */}
                    <div className="flex items-center gap-4 select-none">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-gradient-to-t from-orange-600 via-orange-500 to-amber-400 shadow-[0_0_8px_rgba(249,115,22,0.4)]" />
                        <span className="text-[11px] sm:text-xs font-semibold text-zinc-300">Visited District</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="w-2.5 h-2.5 rounded-xs bg-gradient-to-t from-blue-700 via-sky-500 to-cyan-400 shadow-[0_0_8px_rgba(14,165,233,0.3)]" />
                        <span className="text-[11px] sm:text-xs font-semibold text-zinc-300">Comparison District</span>
                      </div>
                    </div>

                    {/* Right: Compact District Gap Badge */}
                    {districtGap !== null && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-zinc-900/90 border border-zinc-800 shadow-sm select-none">
                        <span className="text-[10px] font-extrabold uppercase tracking-wider text-zinc-400">
                          District Gap:
                        </span>
                        <span className="text-xs sm:text-sm font-black text-white tabular-nums">
                          {districtGap}
                        </span>
                        <span className="text-[10px] font-bold text-zinc-400">
                          {unit === "%" ? "pp" : unit}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="relative w-full flex">
                    {/* Y-axis tick labels */}
                    <div className="w-10 sm:w-12 flex-shrink-0 flex flex-col select-none">
                      <div className="h-56 sm:h-64 pt-6 pb-0 flex flex-col justify-between items-end pr-2 text-[10px] text-zinc-400 font-mono">
                        <span>{maxScaleVal}{unit}</span>
                        <span>{Math.round(maxScaleVal * 0.75)}{unit}</span>
                        <span>{Math.round(maxScaleVal * 0.5)}{unit}</span>
                        <span>{Math.round(maxScaleVal * 0.25)}{unit}</span>
                        <span className="leading-none -mb-1">0{unit}</span>
                      </div>
                      {/* Spacer below X-axis baseline matching label height */}
                      <div className="h-16" />
                    </div>

                    {/* Chart Plotting Area */}
                    <div className="relative flex-1 pl-3 pr-2 border-l border-zinc-700 overflow-hidden">
                      {/* Gridlines in background across the bar zone */}
                      <div className="absolute inset-x-0 top-0 h-56 sm:h-64 pt-6 pb-0 flex flex-col justify-between pointer-events-none pl-3 pr-2">
                        <div className="w-full border-t border-dashed border-zinc-800/80" />
                        <div className="w-full border-t border-dashed border-zinc-800/80" />
                        <div className="w-full border-t border-dashed border-zinc-800/80" />
                        <div className="w-full border-t border-dashed border-zinc-800/80" />
                        <div className="w-full border-b-2 border-zinc-600" />
                      </div>

                      {/* The 2 vertical columns with center gap */}
                      <div className="relative z-10 flex items-start justify-center gap-10 sm:gap-20 px-2">
                        {/* Current District Column */}
                        <div className="flex flex-col items-center flex-shrink-0 w-24 sm:w-32 group">
                          {/* 1. Bar Plotting Zone: extends flush to border-b-2 line */}
                          <div className="w-full h-56 sm:h-64 pt-6 pb-0 flex flex-col justify-end items-center relative border-b-2 border-zinc-600">
                            <div
                              className="w-12 sm:w-16 rounded-t-md bg-gradient-to-t from-orange-600 via-orange-500 to-amber-400 shadow-[0_0_16px_rgba(249,115,22,0.35)] transition-all duration-700 ease-out cursor-default relative flex flex-col items-center justify-start"
                              style={{ height: hasCurrentVal ? `${Math.max(2, Math.min(100, currentPct))}%` : "0%" }}
                            >
                              {/* Value Label on top of bar */}
                              <div className="absolute bottom-full mb-1.5 flex flex-col items-center pointer-events-none whitespace-nowrap select-none">
                                <span className="text-sm sm:text-base font-black text-orange-400 tabular-nums">
                                  {hasCurrentVal && currentVal !== null ? `${currentVal.toFixed(1)}${unit}` : "—"}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* 2. Below X-Axis Labels: Name on top, Badge underneath, State */}
                          <div className="pt-2.5 pb-1 text-center w-full flex flex-col items-center">
                            <p className="text-xs sm:text-sm font-black text-white truncate w-full">
                              {currentDistrict.district_name}
                            </p>
                            <div className="mt-1 flex items-center justify-center">
                              <span className="text-[8px] sm:text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-400 border border-orange-500/40 tracking-wider">
                                Visited
                              </span>
                            </div>
                            <p className="text-[10px] text-zinc-400 font-medium mt-0.5">
                              {currentStateName}
                            </p>
                          </div>
                        </div>

                        {/* Comparison District Column */}
                        <div className="flex flex-col items-center flex-shrink-0 w-24 sm:w-32 group">
                          {/* 1. Bar Plotting Zone: extends flush to border-b-2 line */}
                          <div className="w-full h-56 sm:h-64 pt-6 pb-0 flex flex-col justify-end items-center relative border-b-2 border-zinc-600">
                            <div
                              className="w-12 sm:w-16 rounded-t-md bg-gradient-to-t from-blue-700 via-sky-500 to-cyan-400 shadow-[0_0_12px_rgba(14,165,233,0.25)] hover:brightness-110 transition-all duration-700 ease-out cursor-default relative flex flex-col items-center justify-start"
                              style={{ height: hasComparisonVal ? `${Math.max(2, Math.min(100, comparisonPct))}%` : "0%" }}
                            >
                              {/* Value Label on top of bar */}
                              <div className="absolute bottom-full mb-1.5 flex flex-col items-center pointer-events-none whitespace-nowrap select-none">
                                <span className="text-sm sm:text-base font-black text-sky-400 tabular-nums">
                                  {hasComparisonVal && comparisonVal !== null ? `${comparisonVal.toFixed(1)}${unit}` : "—"}
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* 2. Below X-Axis Labels: Name on top, Badge underneath, State */}
                          <div className="pt-2.5 pb-1 text-center w-full flex flex-col items-center">
                            <p className="text-xs sm:text-sm font-black text-gray-200 group-hover:text-white truncate w-full">
                              {comparisonDistrictMeta.name}
                            </p>
                            <div className="mt-1 flex items-center justify-center">
                              <span className="text-[8px] sm:text-[9px] font-semibold px-1.5 py-0.5 rounded uppercase tracking-wider bg-zinc-800 text-zinc-300 border border-zinc-700">
                                {isCrossState ? comparisonDistrictMeta.state_code : "Same State"}
                              </span>
                            </div>
                            <p className="text-[10px] text-zinc-400 font-medium mt-0.5">
                              {comparisonDistrictMeta.state_name}
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Empty State with Prompt & Quick Preset Chips (Manual Mode) */
            <div className="w-full bg-[#0F1117]/60 border border-dashed border-[#2D3148] rounded-2xl p-8 sm:p-10 text-center space-y-4 shadow-inner">
              <div className="max-w-md mx-auto space-y-1">
                <h4 className="text-base sm:text-lg font-black text-white tracking-tight uppercase">
                  Compare With a District
                </h4>
                <p className="text-xs text-gray-400 leading-relaxed">
                  Search any district across India to view a direct comparison.
                </p>
              </div>

              {/* Quick Preset Exploration Chips */}
              {quickPresets.length > 0 && (
                <div className="pt-2">
                  <span className="text-[10px] text-gray-500 font-bold uppercase tracking-wider block mb-2.5">
                    Quick Suggestions:
                  </span>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {quickPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectDistrict(preset)}
                        className="px-3.5 py-1.5 rounded-lg bg-[#1A1D27] hover:bg-[#242838] border border-[#2D3148] hover:border-sky-500/40 text-xs font-semibold text-gray-300 hover:text-white transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                      >
                        <span>{preset.name}</span>
                        <span className="text-[10px] text-gray-500 font-normal">({preset.state_name})</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
