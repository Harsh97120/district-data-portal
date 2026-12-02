"use client";

import { useState, useMemo, useEffect, useRef } from "react";
import Link from "next/link";
import type { DistrictMetrics } from "@/lib/types/district";
import { INDICATOR_CATEGORIES, METRIC_LABELS } from "@/lib/constants";
import { getDimensionScores, getMetricsForYear, getNormalizedScore } from "@/lib/ml-utils";
import { logActivity } from "@/lib/activity-logger";
import { fetchStateBenchmarkByCode, type StateBenchmarkEntry } from "@/lib/data-loader";
import Breadcrumb from "@/components/ui/Breadcrumb";
import DownloadDropdown from "@/components/ui/DownloadDropdown";
import { downloadCsv, captureAndDownloadPng } from "@/lib/export-utils";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  ResponsiveContainer,
} from "recharts";

// ── Types ──────────────────────────────────────────────────────────────────

type CategoryKey = "health" | "nutrition" | "women" | "education";

interface BenchmarkChartItem {
  category: string;
  district?: number;
  stateAvg?: number;
  districtFormatted?: string;
  stateAvgFormatted?: string;
  nfhs5?: number;
  nfhs6?: number;
  nfhs5Formatted?: string;
  nfhs6Formatted?: string;
}

interface CategoryConfig {
  label: string;
  description: string;
  accentColor: string;
  gradientFrom: string;
}

// ── Category Configuration ─────────────────────────────────────────────────

const CATEGORY_CONFIG: Record<CategoryKey, CategoryConfig> = {
  health: {
    label: "Health & Healthcare Access",
    description: "Maternal care, child vaccination, disease screening and insurance coverage",
    accentColor: "#38BDF8",
    gradientFrom: "rgba(56,189,248,0.08)",
  },
  nutrition: {
    label: "Nutrition",
    description: "Child malnutrition, anaemia prevalence, breastfeeding and dietary practices",
    accentColor: "#34D399",
    gradientFrom: "rgba(52,211,153,0.08)",
  },
  women: {
    label: "Women & Gender",
    description: "Women education, empowerment, reproductive autonomy and financial inclusion",
    accentColor: "#A78BFA",
    gradientFrom: "rgba(167,139,250,0.08)",
  },
  education: {
    label: "Education",
    description: "Literacy rates, school attendance, learning outcomes and student retention",
    accentColor: "#FB923C",
    gradientFrom: "rgba(251,146,60,0.08)",
  },
};

const ALL_CATEGORIES: CategoryKey[] = ["health", "nutrition", "women", "education"];

// ── Props ──────────────────────────────────────────────────────────────────

interface CategoryDetailClientProps {
  district: DistrictMetrics;
  allDistricts: DistrictMetrics[];
  categoryKey: CategoryKey;
  stateName: string;
  stateCode: string;
  districtId: string;
  defaultYear?: "NFHS-5" | "NFHS-6";
  stateBenchmark?: StateBenchmarkEntry | null;
}

// ── Component ──────────────────────────────────────────────────────────────

export default function CategoryDetailClient({
  district,
  allDistricts,
  categoryKey,
  stateName,
  stateCode,
  districtId,
  stateBenchmark,
}: CategoryDetailClientProps) {
  // Official Excel state benchmark state
  const [benchmark, setBenchmark] = useState<StateBenchmarkEntry | null>(stateBenchmark || null);

  useEffect(() => {
    if (!benchmark && stateCode) {
      fetchStateBenchmarkByCode(stateCode).then((data) => {
        if (data) setBenchmark(data);
      });
    }
  }, [benchmark, stateCode]);

  // ── Baseline NFHS-5 and Latest NFHS-6 Datasets ───────────────────────────
  const districtNFHS5 = useMemo(() => getMetricsForYear(district, "NFHS-5"), [district]);
  const districtNFHS6 = useMemo(() => getMetricsForYear(district, "NFHS-6"), [district]);

  const allDistrictsNFHS5 = useMemo(
    () => allDistricts.map((d) => getMetricsForYear(d, "NFHS-5")),
    [allDistricts]
  );
  const allDistrictsNFHS6 = useMemo(
    () => allDistricts.map((d) => getMetricsForYear(d, "NFHS-6")),
    [allDistricts]
  );

  // Active district for score hero (latest NFHS-6 status)
  const activeDistrict = districtNFHS6;
  const activeAllDistricts = allDistrictsNFHS6;

  const config = CATEGORY_CONFIG[categoryKey];
  const catInfo = INDICATOR_CATEGORIES[categoryKey as keyof typeof INDICATOR_CATEGORIES];

  // ── Composite dimension scores (NFHS-6 Latest) ───────────────────────────
  const districtDimScores = useMemo(() => getDimensionScores(activeDistrict), [activeDistrict]);
  const districtCatScore = districtDimScores[categoryKey] ?? 0;

  const stateCatScore = useMemo(() => {
    // 1. Try official Excel benchmark values for NFHS-6
    const officialYear = benchmark?.["NFHS-6"] || benchmark?.["NFHS-5"];
    if (officialYear) {
      let sum = 0;
      let count = 0;
      for (const field of catInfo.indicators) {
        const val = officialYear[field];
        if (typeof val === "number") {
          sum += getNormalizedScore(field, val);
          count++;
        }
      }
      if (count > 0) {
        return parseFloat((sum / count).toFixed(1));
      }
    }

    // 2. Fallback to mean of all districts in state
    const scores = activeAllDistricts.map((d) => getDimensionScores(d)[categoryKey] ?? 0);
    return scores.length > 0
      ? parseFloat((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1))
      : 0;
  }, [activeAllDistricts, categoryKey, benchmark, catInfo.indicators]);

  const scoreDiff = parseFloat((districtCatScore - stateCatScore).toFixed(1));
  const scoreColor =
    districtCatScore >= 70 ? "#66BB6A" : districtCatScore >= 50 ? "#FFA726" : "#EF5350";

  // ── Selected indicator state for single-indicator overview ───────────────────
  const [selectedField, setSelectedField] = useState<string>(catInfo.indicators[0] || "");
  const [chartGrouping, setChartGrouping] = useState<"period" | "entity">("period");

  const activeField = (catInfo.indicators as readonly string[]).includes(selectedField)
    ? selectedField
    : catInfo.indicators[0];

  const selectedMeta = METRIC_LABELS[activeField];
  const unit = selectedMeta?.unit ?? "%";
  const isNegative = selectedMeta?.direction === "negative";

  // Restore indicator selection from URL query if navigated from My Activity
  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const ind = sp.get("indicator");
      if (ind && (catInfo.indicators as readonly string[]).includes(ind)) {
        setSelectedField(ind);
      }
    }
  }, [catInfo.indicators]);

  // Log INDICATOR_VIEW activity asynchronously for authenticated users
  useEffect(() => {
    if (activeField && districtId) {
      logActivity({
        actionType: "INDICATOR_VIEW",
        districtId,
        districtName: district.district_name,
        stateName,
        stateCode,
        indicatorId: activeField,
        indicatorLabel: selectedMeta?.label,
        category: categoryKey,
        dataset: "NFHS-6",
      });
    }
  }, [activeField, districtId, district.district_name, stateName, stateCode, categoryKey, selectedMeta?.label]);

  const districtVal5 = districtNFHS5[activeField as keyof DistrictMetrics] as number | null;
  const districtVal6 = districtNFHS6[activeField as keyof DistrictMetrics] as number | null;

  const stateAvg5 = useMemo(() => {
    const official = benchmark?.["NFHS-5"]?.[activeField];
    if (typeof official === "number") return official;

    const values = allDistrictsNFHS5
      .map((d) => d[activeField as keyof DistrictMetrics])
      .filter((v): v is number => typeof v === "number");
    return values.length > 0
      ? parseFloat((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1))
      : null;
  }, [allDistrictsNFHS5, activeField, benchmark]);

  const stateAvg6 = useMemo(() => {
    const official = benchmark?.["NFHS-6"]?.[activeField];
    if (typeof official === "number") return official;

    const values = allDistrictsNFHS6
      .map((d) => d[activeField as keyof DistrictMetrics])
      .filter((v): v is number => typeof v === "number");
    return values.length > 0
      ? parseFloat((values.reduce((a, b) => a + b, 0) / values.length).toFixed(1))
      : null;
  }, [allDistrictsNFHS6, activeField, benchmark]);

  const districtChange =
    districtVal5 !== null && districtVal6 !== null
      ? parseFloat((districtVal6 - districtVal5).toFixed(1))
      : null;

  const stateChange =
    stateAvg5 !== null && stateAvg6 !== null
      ? parseFloat((stateAvg6 - stateAvg5).toFixed(1))
      : null;

  // Chart data grouped by Survey Period: NFHS-5 (2019–21) and NFHS-6 (2023–24)
  const periodChartData = useMemo<BenchmarkChartItem[]>(
    () => [
      {
        category: "NFHS-5 (2019–21)",
        district: districtVal5 ?? 0,
        stateAvg: stateAvg5 ?? 0,
        districtFormatted: districtVal5 !== null ? `${districtVal5.toFixed(1)}${unit}` : "—",
        stateAvgFormatted: stateAvg5 !== null ? `${stateAvg5.toFixed(1)}${unit}` : "—",
      },
      {
        category: "NFHS-6 (2023–24)",
        district: districtVal6 ?? 0,
        stateAvg: stateAvg6 ?? 0,
        districtFormatted: districtVal6 !== null ? `${districtVal6.toFixed(1)}${unit}` : "—",
        stateAvgFormatted: stateAvg6 !== null ? `${stateAvg6.toFixed(1)}${unit}` : "—",
      },
    ],
    [districtVal5, districtVal6, stateAvg5, stateAvg6, unit]
  );

  // Chart data grouped by Entity: Selected District vs State Benchmark
  const entityChartData = useMemo<BenchmarkChartItem[]>(
    () => [
      {
        category: activeDistrict.district_name,
        nfhs5: districtVal5 ?? 0,
        nfhs6: districtVal6 ?? 0,
        nfhs5Formatted: districtVal5 !== null ? `${districtVal5.toFixed(1)}${unit}` : "—",
        nfhs6Formatted: districtVal6 !== null ? `${districtVal6.toFixed(1)}${unit}` : "—",
      },
      {
        category: `${stateName} Benchmark`,
        nfhs5: stateAvg5 ?? 0,
        nfhs6: stateAvg6 ?? 0,
        nfhs5Formatted: stateAvg5 !== null ? `${stateAvg5.toFixed(1)}${unit}` : "—",
        nfhs6Formatted: stateAvg6 !== null ? `${stateAvg6.toFixed(1)}${unit}` : "—",
      },
    ],
    [activeDistrict.district_name, stateName, districtVal5, districtVal6, stateAvg5, stateAvg6, unit]
  );

  const yDomainMax = useMemo(() => {
    const vals = [districtVal5, districtVal6, stateAvg5, stateAvg6].filter(
      (v): v is number => typeof v === "number"
    );
    const maxVal = vals.length > 0 ? Math.max(...vals) : 100;
    return unit === "%" ? 100 : Math.max(100, Math.ceil((maxVal * 1.15) / 10) * 10);
  }, [districtVal5, districtVal6, stateAvg5, stateAvg6, unit]);

  const renderBarTopLabel = (props: any) => {
    const { x, y, width, value } = props;
    if (value === undefined || value === null || value === 0) return null;
    return (
      <text
        x={x + width / 2}
        y={y - 8}
        fill="var(--text-primary)"
        textAnchor="middle"
        fontSize={11}
        fontWeight={700}
      >
        {`${Number(value).toFixed(1)}${unit}`}
      </text>
    );
  };

  const chartCardRef = useRef<HTMLDivElement>(null);

  const handleDownloadCsv = () => {
    const filename = `${activeDistrict.district_name.toLowerCase()}_${categoryKey}_${activeField}_performance`;
    const headers = [
      "District Name",
      "State Name",
      "Category",
      "Indicator Name",
      "Survey Period",
      "District Value",
      "State Benchmark",
      "Unit",
      "District Change",
      "Data Source",
    ];
    const rows = [
      [
        activeDistrict.district_name,
        stateName,
        config.label,
        selectedMeta?.label || activeField,
        "NFHS-5 (2019-21)",
        districtVal5 !== null ? districtVal5.toFixed(1) : "NA",
        stateAvg5 !== null ? stateAvg5.toFixed(1) : "NA",
        unit,
        "—",
        "NFHS-5 Survey",
      ],
      [
        activeDistrict.district_name,
        stateName,
        config.label,
        selectedMeta?.label || activeField,
        "NFHS-6 (2023-24)",
        districtVal6 !== null ? districtVal6.toFixed(1) : "NA",
        stateAvg6 !== null ? stateAvg6.toFixed(1) : "NA",
        unit,
        districtChange !== null ? `${districtChange > 0 ? "+" : ""}${districtChange} pp` : "—",
        "NFHS-6 Survey",
      ],
    ];

    downloadCsv(filename, headers, rows, {
      indicatorName: selectedMeta?.label || activeField,
      districtName: activeDistrict.district_name,
      districtId: districtId,
      stateName: stateName,
      stateCode: stateCode,
      surveyPeriod: "NFHS-5 & NFHS-6",
    });
  };

  const handleDownloadPng = async () => {
    const filename = `${activeDistrict.district_name.toLowerCase()}_${categoryKey}_${activeField}_performance`;
    await captureAndDownloadPng(chartCardRef.current, filename, {
      indicatorName: selectedMeta?.label || activeField,
      districtName: activeDistrict.district_name,
      districtId: districtId,
      stateName: stateName,
      stateCode: stateCode,
      surveyPeriod: "NFHS-5 & NFHS-6",
    });
  };

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-8 animate-fade-in text-gray-200">
      {/* ── Breadcrumb + Page Header ────────────────────────────────────────── */}
      <div>
        <Breadcrumb
          items={[
            { label: "India", href: "/" },
            { label: stateName, href: `/state/${stateCode}` },
            { label: activeDistrict.district_name, href: `/district/${districtId}` },
            { label: config.label },
          ]}
        />

        <div className="mt-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight">
              {config.label}
            </h1>
            <p className="text-sm text-gray-400 mt-1 leading-relaxed">{config.description}</p>
            <p className="text-xs text-orange-400 font-semibold mt-1.5">
              {activeDistrict.district_name} &middot; {stateName}
            </p>
          </div>

          <div className="flex items-center gap-3 flex-shrink-0">
            <Link
              href={`/district/${districtId}`}
              className="px-4 py-2 rounded-full bg-[#1A1D27] border border-[#2D3148] text-xs text-gray-300 hover:text-white hover:border-orange-500/40 font-semibold flex items-center gap-1.5 transition-all shadow-sm"
            >
              <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2.5}
                  d="M10 19l-7-7m0 0l7-7m-7 7h18"
                />
              </svg>
              Full Report
            </Link>
          </div>
        </div>
      </div>


      {/* ── Indicator Overview (Dropdown + District Survey Trend) ── */}
      <div className="bg-[#1A1D27] border border-[#2D3148] rounded-2xl p-6 md:p-8 space-y-6">
        {/* Section Header with Indicator Dropdown */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-[#2D3148]">
          <div>
            <div className="flex items-center gap-2.5">
              <h2 className="text-lg md:text-xl font-bold text-white">Indicator Overview</h2>
              <span className="text-xs text-gray-400 font-medium bg-[#0F1117] px-2.5 py-1 rounded-lg border border-[#2D3148]">
                No of indicator: {catInfo.indicators.length}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-gray-400 mt-1">
              Select an indicator to inspect survey figures and progress for {activeDistrict.district_name}.
            </p>
          </div>

          {/* Indicator Dropdown Menu */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 flex-shrink-0">
            <label htmlFor="indicator-select" className="text-xs text-gray-400 font-semibold whitespace-nowrap">
              Select Indicator:
            </label>
            <div className="relative min-w-[260px] sm:min-w-[320px]">
              <select
                id="indicator-select"
                value={activeField}
                onChange={(e) => setSelectedField(e.target.value)}
                className="w-full appearance-none bg-[#0F1117] text-white text-xs font-semibold pl-4 pr-10 py-3 rounded-xl border border-[#2D3148] hover:border-orange-500/50 focus:border-orange-500 focus:outline-none transition-all cursor-pointer shadow-lg shadow-black/20"
              >
                {catInfo.indicators.map((field) => {
                  const meta = METRIC_LABELS[field];
                  return (
                    <option key={field} value={field} className="bg-[#1A1D27] text-white py-1">
                      {meta?.label || field}
                    </option>
                  );
                })}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center px-3.5 text-orange-400">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M19 9l-7 7-7-7" />
                </svg>
              </div>
            </div>
          </div>
        </div>

        {/* Selected Indicator Description Banner */}
        <div className="p-4 rounded-xl bg-[#0F1117]/80 border border-[#2D3148] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-base sm:text-lg font-bold text-white">
                {selectedMeta?.label || activeField}
              </span>
              {isNegative ? (
                <span className="text-xs text-gray-400 font-medium bg-[#0F1117] px-2.5 py-1 rounded-lg border border-[#2D3148]">
                  Lower = Better outcome
                </span>
              ) : (
                <span className="text-xs text-gray-400 font-medium bg-[#0F1117] px-2.5 py-1 rounded-lg border border-[#2D3148]">
                  Higher = Better outcome
                </span>
              )}
            </div>
            <p className="text-xs text-gray-400 font-medium leading-relaxed">
              {selectedMeta?.description || "Verified NFHS survey indicator data."}
            </p>
          </div>
        </div>

        {/* District Survey Trend (Full Width) */}
        <div ref={chartCardRef} className="w-full bg-[#0F1117]/70 border border-[#2D3148] rounded-2xl p-5 sm:p-6 space-y-4">
          {/* Chart Header & Metadata */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#2D3148]/60 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs sm:text-sm font-extrabold text-white uppercase tracking-wider">
                  District Survey Performance
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2 mt-1.5">
                <p className="text-xs text-gray-400 font-medium">
                  {activeDistrict.district_name} &bull; {selectedMeta?.label || activeField}
                </p>
                {districtChange !== null && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#1A1D27] border border-[#2D3148] text-gray-300">
                    <span className="text-orange-400">Change:</span>
                    <span className={districtChange >= 0 ? "text-emerald-400" : "text-rose-400"}>
                      {districtChange > 0 ? "+" : ""}{districtChange} pp
                    </span>
                  </span>
                )}
              </div>
            </div>
            <div className="self-start sm:self-auto flex items-center">
              <DownloadDropdown
                onDownloadPng={handleDownloadPng}
                onDownloadCsv={handleDownloadCsv}
              />
            </div>
          </div>

          {/* Bar Chart Area */}
          <div className="h-[320px] sm:h-[360px] w-full pt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={[
                  {
                    category: "NFHS-5 (2019–21)",
                    value: districtVal5 ?? 0,
                    formatted: districtVal5 !== null ? `${districtVal5.toFixed(1)}${unit}` : "—",
                  },
                  {
                    category: "NFHS-6 (2023–24)",
                    value: districtVal6 ?? 0,
                    formatted: districtVal6 !== null ? `${districtVal6.toFixed(1)}${unit}` : "—",
                  },
                ]}
                margin={{ top: 25, right: 24, left: 0, bottom: 10 }}
                barCategoryGap="40%"
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--border)"
                  vertical={false}
                  horizontal={true}
                />
                <XAxis
                  dataKey="category"
                  tick={{ fill: "var(--text-primary)", fontSize: 12, fontWeight: 700 }}
                  tickLine={false}
                  axisLine={{ stroke: "var(--border)" }}
                  dy={6}
                />
                <YAxis
                  domain={[0, yDomainMax]}
                  tick={{ fill: "var(--text-secondary)", fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  tickFormatter={(v) => `${v}${unit}`}
                />
                <Bar
                  dataKey="value"
                  name={activeDistrict.district_name}
                  fill="#F97316"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={64}
                  label={renderBarTopLabel}
                  activeBar={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Legend */}
          <div className="flex flex-wrap items-center justify-center gap-6 text-xs border-t border-[#2D3148]/60 pt-3">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded bg-[#F97316]" />
              <span className="text-white font-semibold">{activeDistrict.district_name}</span>
              <span className="text-gray-400 text-[11px]">(Survey Rounds)</span>
            </div>
          </div>
        </div>
      </div>

      {/* ── Footer Navigation ──────────────────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pt-2 border-t border-[#2D3148]">
        {/* Other category shortcuts */}
        <div>
          <p className="text-[10px] text-gray-600 uppercase tracking-widest font-bold mb-2">
            Explore other categories
          </p>
          <div className="flex flex-wrap gap-2">
            {ALL_CATEGORIES.filter((k) => k !== categoryKey).map((k) => {
              const conf = CATEGORY_CONFIG[k];
              return (
                <Link
                  key={k}
                  href={`/district/${districtId}/category/${k}`}
                  className="px-3.5 py-1.5 rounded-lg bg-[#0F1117] border border-[#2D3148] text-xs text-gray-400 hover:text-white hover:border-[#3D4168] transition-all font-medium flex items-center"
                >
                  <span>{conf.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

        <Link
          href={`/district/${districtId}`}
          className="px-5 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 active:scale-95 text-white text-xs font-bold flex items-center gap-2 transition-all shadow-md shadow-orange-500/20 flex-shrink-0"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2.5}
              d="M10 19l-7-7m0 0l7-7m-7 7h18"
            />
          </svg>
          Back to Full District Report
        </Link>
      </div>
    </div>
  );
}