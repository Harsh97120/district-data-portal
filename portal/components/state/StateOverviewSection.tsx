"use client";

import { useMemo, useState, useRef } from "react";
import Link from "next/link";
import type { DistrictMetrics } from "@/lib/types/district";
import { METRIC_LABELS, INDICATOR_CATEGORIES } from "@/lib/constants";
import { getMetricsForYear, getStateAverage } from "@/lib/ml-utils";
import { STATE_MPI_DATA } from "@/lib/mpi-state-data";
import type { MpiDistrictRecord } from "@/lib/mpi-district-data";
import stateBenchmarksJson from "@/public/data/state-benchmarks.json";
import DownloadDropdown from "@/components/ui/DownloadDropdown";
import { downloadCsv, captureAndDownloadPng } from "@/lib/export-utils";

interface StateOverviewSectionProps {
  stateCode: string;
  stateName: string;
  metrics: DistrictMetrics[] | null;
  mpiDistricts: Record<string, MpiDistrictRecord>;
}

const ORDERED_CATEGORY_KEYS = ["health", "nutrition", "women", "education"] as const;

type StateBenchmarkEntry = {
  "NFHS-5"?: Record<string, number | null>;
  "NFHS-6"?: Record<string, number | null>;
};

const STATE_BENCHMARKS = stateBenchmarksJson as Record<string, StateBenchmarkEntry>;

export default function StateOverviewSection({
  stateCode,
  stateName,
  metrics,
  mpiDistricts,
}: StateOverviewSectionProps) {
  const [selectedIndicator, setSelectedIndicator] = useState<string>("mpi_hcr");
  const [activePeriod, setActivePeriod] = useState<"NFHS-5" | "NFHS-6">("NFHS-6");

  const isMpi = selectedIndicator === "mpi_hcr";
  const selectedMeta = METRIC_LABELS[selectedIndicator] ?? {
    label: selectedIndicator,
    unit: "%",
    description: "",
  };
  const unit = selectedMeta.unit || "%";
  const isPercent = unit === "%";

  // Build grouped indicator list for the dropdown menu (MPI + 22 core indicators)
  const indicatorGroups = useMemo(() => {
    const groups: {
      groupLabel: string;
      options: { key: string; label: string }[];
    }[] = [
        {
          groupLabel: "Multidimensional Poverty",
          options: [
            {
              key: "mpi_hcr",
              label: METRIC_LABELS.mpi_hcr?.label || "Multidimensional Poverty (MPI)",
            },
          ],
        },
      ];

    for (const catKey of ORDERED_CATEGORY_KEYS) {
      const cat = INDICATOR_CATEGORIES[catKey];
      if (!cat) continue;
      groups.push({
        groupLabel: cat.label,
        options: cat.indicators
          .filter((k) => Boolean(METRIC_LABELS[k]))
          .map((k) => ({
            key: k,
            label: METRIC_LABELS[k].label,
          })),
      });
    }

    return groups;
  }, []);

  // Compute state overall value (from official state-benchmarks.json / STATE_MPI_DATA) + all district values sorted descending
  const { stateValue, districtRows, maxScale } = useMemo(() => {
    if (!metrics || metrics.length === 0) {
      return {
        stateValue: null as number | null,
        districtRows: [] as { id: string; name: string; value: number | null }[],
        maxScale: 100,
      };
    }

    let overallVal: number | null = null;
    let rows: { id: string; name: string; value: number | null }[] = [];

    if (isMpi) {
      overallVal = STATE_MPI_DATA[stateCode]?.mpi_hcr ?? null;
      rows = metrics.map((d) => {
        const rec = mpiDistricts[d.district_id];
        const val =
          rec && typeof rec.mpi_hcr === "number" && !isNaN(rec.mpi_hcr)
            ? rec.mpi_hcr
            : null;
        return {
          id: d.district_id,
          name: d.district_name,
          value: val,
        };
      });
    } else {
      const yearMetrics = metrics.map((d) => getMetricsForYear(d, activePeriod));
      const benchmarkVal = STATE_BENCHMARKS[stateCode]?.[activePeriod]?.[selectedIndicator];
      if (typeof benchmarkVal === "number" && !isNaN(benchmarkVal)) {
        overallVal = benchmarkVal;
      } else {
        const stateAverages = getStateAverage(yearMetrics);
        const avg = stateAverages[selectedIndicator];
        overallVal = typeof avg === "number" && !isNaN(avg) ? avg : null;
      }

      rows = yearMetrics.map((d) => {
        const raw = d[selectedIndicator as keyof DistrictMetrics];
        const val = typeof raw === "number" && !isNaN(raw) ? raw : null;
        return {
          id: d.district_id,
          name: d.district_name,
          value: val,
        };
      });
    }

    // Sort districts in descending order of value (NA at the bottom)
    rows.sort((a, b) => {
      if (a.value === null && b.value === null) return a.name.localeCompare(b.name);
      if (a.value === null) return 1;
      if (b.value === null) return -1;
      if (b.value !== a.value) return b.value - a.value;
      return a.name.localeCompare(b.name);
    });

    const validValues = [
      ...(overallVal !== null ? [overallVal] : []),
      ...rows.map((r) => r.value).filter((v): v is number => v !== null),
    ];
    const highest = validValues.length > 0 ? Math.max(...validValues) : 100;
    const scale = isPercent ? 100 : Math.max(10, Math.ceil(highest * 1.1));

    return {
      stateValue: overallVal,
      districtRows: rows,
      maxScale: scale,
    };
  }, [metrics, mpiDistricts, stateCode, isMpi, selectedIndicator, activePeriod, isPercent]);

  const formatValue = (val: number | null) => {
    if (val === null || isNaN(val)) return "NA";
    return `${val.toFixed(1)}${unit}`;
  };

  const getBarWidthPct = (val: number | null) => {
    if (val === null || isNaN(val) || maxScale <= 0) return 0;
    return Math.min(100, Math.max(0, (val / maxScale) * 100));
  };

  const sectionRef = useRef<HTMLDivElement>(null);

  const handleDownloadCsv = () => {
    const filename = `${stateName.toLowerCase()}_${selectedIndicator}_${isMpi ? "mpi" : activePeriod.toLowerCase()}_rankings`;
    const headers = [
      "Rank",
      "District",
      "State",
      "Indicator",
      "Value",
      "Unit",
      "Survey Period",
      "Data Source",
    ];
    const rows = [
      [
        "State Overall",
        stateName,
        stateName,
        selectedMeta.label,
        stateValue !== null ? stateValue.toFixed(1) : "NA",
        unit,
        isMpi ? "National MPI" : activePeriod,
        isMpi ? "NITI Aayog National MPI" : `MoHFW (${activePeriod})`,
      ],
      ...districtRows.map((row, idx) => [
        idx + 1,
        row.name,
        stateName,
        selectedMeta.label,
        row.value !== null ? row.value.toFixed(1) : "NA",
        unit,
        isMpi ? "National MPI" : activePeriod,
        isMpi ? "NITI Aayog National MPI" : `MoHFW (${activePeriod})`,
      ]),
    ];

    downloadCsv(filename, headers, rows, {
      indicatorName: selectedMeta.label,
      stateName: stateName,
      stateCode: stateCode,
      surveyPeriod: isMpi ? "National MPI" : activePeriod,
    });
  };

  const handleDownloadPng = async () => {
    const filename = `${stateName.toLowerCase()}_${selectedIndicator}_${isMpi ? "mpi" : activePeriod.toLowerCase()}_rankings`;
    await captureAndDownloadPng(sectionRef.current, filename, {
      indicatorName: selectedMeta.label,
      stateName: stateName,
      stateCode: stateCode,
      surveyPeriod: isMpi ? "National MPI" : activePeriod,
    });
  };

  return (
    <div ref={sectionRef} className="bg-[#1A1D27] border border-[#2D3148] rounded-2xl p-5 sm:p-7 shadow-xl space-y-6">
      {/* Top Controls Row: Section Title + Indicator Dropdown + NFHS Toggle + Download */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-[#2D3148]/70">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            {selectedMeta.label}
          </h2>
          {selectedMeta.description && (
            <p className="text-xs text-gray-400 mt-1">
              {selectedMeta.description}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Download Dropdown */}
          <DownloadDropdown
            onDownloadPng={handleDownloadPng}
            onDownloadCsv={handleDownloadCsv}
          />

          {/* NFHS-5 / NFHS-6 Toggle (shown for NFHS indicators) */}
          {!isMpi && (
            <div className="flex items-center gap-1 bg-[#0F1117] border border-[#2D3148] p-1 rounded-xl self-start sm:self-auto">
              <button
                type="button"
                onClick={() => setActivePeriod("NFHS-5")}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-all cursor-pointer ${activePeriod === "NFHS-5"
                  ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                  : "text-gray-400 hover:text-white border border-transparent"
                  }`}
              >
                NFHS-5 (2019–21)
              </button>
              <button
                type="button"
                onClick={() => setActivePeriod("NFHS-6")}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-all cursor-pointer ${activePeriod === "NFHS-6"
                  ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                  : "text-gray-400 hover:text-white border border-transparent"
                  }`}
              >
                NFHS-6 (2023–24)
              </button>
            </div>
          )}

          {/* Indicator Dropdown Menu */}
          <div className="relative min-w-[240px] sm:w-72">
            <label htmlFor="state-overview-indicator-select" className="sr-only">
              Select Indicator
            </label>
            <select
              id="state-overview-indicator-select"
              value={selectedIndicator}
              onChange={(e) => setSelectedIndicator(e.target.value)}
              className="w-full appearance-none rounded-xl bg-[#0F1117] border border-[#2D3148] hover:border-orange-500/50 focus:border-orange-500 focus:outline-none text-xs sm:text-sm font-medium text-white pl-3.5 pr-9 py-2.5 cursor-pointer transition-colors"
            >
              {indicatorGroups.map((group) => (
                <optgroup
                  key={group.groupLabel}
                  label={group.groupLabel}
                  className="bg-[#0F1117] text-gray-400 font-semibold"
                >
                  {group.options.map((opt) => (
                    <option
                      key={opt.key}
                      value={opt.key}
                      className="bg-[#1A1D27] text-white font-normal"
                    >
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <svg
              className="w-4 h-4 text-gray-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </div>
        </div>
      </div>

      {/* Horizontal Bar Graph */}
      {!metrics ? (
        <div className="py-16 flex flex-col items-center justify-center gap-3 text-gray-400">
          <div className="w-6 h-6 border-2 border-orange-500 border-t-transparent rounded-full animate-spin" />
          <span className="text-xs font-medium">Loading {stateName} indicator data...</span>
        </div>
      ) : (
        <div className="bg-[#0F1117]/80 border border-[#2D3148] rounded-xl p-4 sm:p-6 space-y-3">
          {/* Row 1: Overall State Bar (Amber / Orange) */}
          <div className="grid grid-cols-[130px_1fr_56px] sm:grid-cols-[200px_1fr_68px] items-center gap-3 sm:gap-5 pb-3 border-b border-[#2D3148]/60">
            <div className="text-xs sm:text-sm font-bold text-white truncate" title={stateName}>
              {stateName}
            </div>
            <div className="w-full h-4 sm:h-[18px] bg-white/[0.07] rounded-[3px] overflow-hidden">
              <div
                className="h-full bg-amber-500 rounded-[3px] transition-all duration-500 ease-out"
                style={{ width: `${getBarWidthPct(stateValue)}%` }}
              />
            </div>
            <div className="text-right text-xs sm:text-sm font-bold text-white tabular-nums">
              {formatValue(stateValue)}
            </div>
          </div>

          {/* Rows 2..N: All Districts in State (Blue Bars, Descending Order) */}
          <div className="space-y-2.5 pt-1 max-h-[520px] overflow-y-auto pr-1" data-scroll-container="true">
            {districtRows.map((row) => (
              <div
                key={row.id}
                className="grid grid-cols-[130px_1fr_56px] sm:grid-cols-[200px_1fr_68px] items-center gap-3 sm:gap-5 group"
              >
                <Link
                  href={`/district/${encodeURIComponent(row.id)}`}
                  className="text-xs sm:text-sm text-gray-300 group-hover:text-white hover:underline truncate transition-colors"
                  title={row.name}
                >
                  {row.name}
                </Link>
                <div className="w-full h-4 sm:h-[18px] bg-white/[0.07] rounded-[3px] overflow-hidden">
                  <div
                    className="h-full bg-blue-600 group-hover:bg-blue-500 rounded-[3px] transition-all duration-500 ease-out"
                    style={{ width: `${getBarWidthPct(row.value)}%` }}
                  />
                </div>
                <div className="text-right text-xs sm:text-sm font-medium text-gray-200 tabular-nums">
                  {formatValue(row.value)}
                </div>
              </div>
            ))}
          </div>

          {/* Clean Chart Footer */}
          <div className="pt-4 mt-2 border-t border-[#2D3148]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px] text-gray-500">
            <span>
              Source: {isMpi ? "NITI Aayog National MPI" : `MoHFW (${activePeriod})`}
            </span>
            <span className="font-medium text-gray-400">
              {stateName} · {districtRows.length} Districts
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
