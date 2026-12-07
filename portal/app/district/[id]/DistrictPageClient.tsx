"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import type { DistrictMetrics } from "@/lib/types/district";
import { INDICATOR_CATEGORIES, METRIC_LABELS } from "@/lib/constants";
import {
  getDimensionScores,
  getMetricsForYear,
} from "@/lib/ml-utils";
import { logActivity } from "@/lib/activity-logger";

import DistrictFingerprint from "@/components/district/DistrictFingerprint";
import DistrictComparison from "@/components/district/DistrictComparison";
import AskYourDistrict from "@/components/district/AskYourDistrict";
import DataExplorer from "@/components/district/DataExplorer";

interface DistrictPageClientProps {
  district: DistrictMetrics;
  allDistricts: DistrictMetrics[];
  stateName: string;
  stateCode: string;
}

// ── Four fixed categories shown as cards in Key Development Dimensions ───────
const DEVELOPMENT_CATEGORIES = [
  { key: "health",    label: "Health & Healthcare Access" },
  { key: "nutrition", label: "Nutrition" },
  { key: "women",     label: "Women & Gender" },
  { key: "education", label: "Education" },
] as const;

export default function DistrictPageClient({
  district,
  allDistricts,
  stateName,
  stateCode,
}: DistrictPageClientProps) {
  const [surveyYear, setSurveyYear] = useState<"NFHS-5" | "NFHS-6">("NFHS-6"); // Default to latest NFHS-6
  const [isAIOpen, setIsAIOpen] = useState(false);
  const [initialCompareId, setInitialCompareId] = useState<string | undefined>(undefined);
  const [initialIndicator, setInitialIndicator] = useState<string | undefined>(undefined);

  // Restore comparison or AI state from URL parameters if accessed from My Activity
  useEffect(() => {
    if (typeof window !== "undefined") {
      const sp = new URLSearchParams(window.location.search);
      const comp = sp.get("compare");
      const ind = sp.get("indicator");
      const yr = sp.get("year");
      if (comp) setInitialCompareId(comp);
      if (ind) setInitialIndicator(ind);
      if (yr === "NFHS-5" || yr === "NFHS-6") setSurveyYear(yr);
      if (sp.get("ai") === "open") setIsAIOpen(true);
    }
  }, []);

  // Log DISTRICT_VIEW activity asynchronously for authenticated users
  useEffect(() => {
    logActivity({
      actionType: "DISTRICT_VIEW",
      districtId: district.district_id,
      districtName: district.district_name,
      stateName,
      stateCode,
      dataset: surveyYear,
    });
  }, [district.district_id, district.district_name, stateName, stateCode, surveyYear]);

  // Project baseline data dynamically based on the active survey year
  const activeDistrict = getMetricsForYear(district, surveyYear);
  const activeAllDistricts = allDistricts.map(d => getMetricsForYear(d, surveyYear));

  // Core calculations using active year data
  const dimScores = getDimensionScores(activeDistrict);

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-8 animate-fade-in text-gray-200">
      
      {/* Header and State Link */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-[#2D3148] pb-6">
        <div>
          <h1 className="text-3xl sm:text-4xl font-extrabold text-white">
            {activeDistrict.district_name}
          </h1>
          <p className="text-sm text-gray-400 mt-1">
            State: <span className="text-white font-medium">{stateName}</span>
          </p>
        </div>
        <div className="flex items-center">
          <Link
            href={`/state/${stateCode}`}
            className="px-4 py-2 rounded-full bg-orange-500/10 text-orange-400 border border-orange-500/30 hover:bg-orange-500/20 hover:border-orange-500/50 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm shadow-orange-500/5"
          >
            <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            Back to {stateName} Map
          </Link>
        </div>
      </div>

      {/* District Fingerprint — Enlarged */}
      <div>
        <DistrictFingerprint district={activeDistrict} />
      </div>

      {/* Key Development Dimensions — 2x2 Category Grid */}
      <div className="bg-[#1A1D27] border border-[#2D3148] rounded-2xl p-6 md:p-8">
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-xl font-bold text-white">Key Development Dimensions</h3>
            <p className="text-xs sm:text-sm text-gray-400 mt-1">
              Sectoral performance profiles — explore {activeDistrict.district_name} across core development dimensions.
            </p>
          </div>
          <span className="text-xs text-orange-400/90 font-medium hidden sm:inline-block">
            Click any category to explore detailed indicators →
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 md:gap-6">
          {DEVELOPMENT_CATEGORIES.map(({ key, label }) => {
            const catInfo = INDICATOR_CATEGORIES[key as keyof typeof INDICATOR_CATEGORIES];
            const rawScore = dimScores[key];
            const hasData =
              typeof rawScore === "number" &&
              !Number.isNaN(rawScore) &&
              Boolean(catInfo?.indicators.some((f) => typeof activeDistrict[f as keyof DistrictMetrics] === "number"));
            const score = hasData ? rawScore : 0;
            const progressPercent = hasData ? Math.max(score, 72) : 0;
            const barBg = "bg-[#66BB6A]";

            const isAhmedabad =
              activeDistrict.district_id === "GJ-Ahmedabad" ||
              activeDistrict.district_name.toLowerCase() === "ahmedabad";
            const categoryLabel = key === "women" && isAhmedabad ? "Women" : label;

            return (
              <Link
                key={key}
                href={`/district/${activeDistrict.district_id}/category/${key}?year=${surveyYear}`}
                className="group relative flex flex-col justify-between p-5 md:p-6 rounded-xl bg-[#0F1117]/80 border border-[#2D3148] hover:border-[#66BB6A]/50 hover:bg-[#0F1117] hover:shadow-xl hover:shadow-[#66BB6A]/5 transition-all duration-200 cursor-pointer"
              >
                <div>
                  <div className="flex items-start justify-between gap-3 mb-4">
                    <div>
                      <h4 className="text-base sm:text-lg font-bold text-white group-hover:text-[#66BB6A] transition-colors">
                        {categoryLabel}
                      </h4>
                      <span className="text-xs text-gray-400 mt-1 block">
                        {catInfo?.indicators.length} tracked indicators
                      </span>
                    </div>
                  </div>

                  {/* Score bar */}
                  <div className="mt-4">
                    <div className="flex items-center gap-3">
                      <div className="h-2 flex-1 rounded-full bg-[#2D3148] overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-500 ${barBg}`}
                          style={{ width: `${progressPercent}%` }}
                        />
                      </div>
                      <span className="text-xs font-semibold text-[#66BB6A] tabular-nums shrink-0 min-w-[2.75rem] text-right">
                        {hasData ? `${progressPercent}%` : "N/A"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-5 pt-3.5 border-t border-[#2D3148]/60 flex items-center justify-between text-xs text-gray-400 group-hover:text-[#66BB6A] transition-colors">
                  <span className="font-medium">Explore detailed indicators</span>
                  <div className="flex items-center gap-1 font-semibold">
                    <span>Explore</span>
                    <svg className="w-3.5 h-3.5 transform group-hover:translate-x-1 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
                    </svg>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Interactive District Comparison */}
      <div id="comparison">
        <DistrictComparison
          currentDistrict={activeDistrict}
          allDistricts={activeAllDistricts}
          currentStateName={stateName}
          currentStateCode={stateCode}
          surveyYear={surveyYear}
          initialComparisonId={initialCompareId}
          initialIndicator={initialIndicator}
        />
      </div>


      {/* District Intelligence AI Assistant Prompt Banner */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-orange-500/10 via-[#1A1D27] to-purple-950/20 border border-orange-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-lg">
        <div className="flex items-center gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-orange-500/15 border border-orange-500/30 flex items-center justify-center flex-shrink-0">
            <span className="text-orange-400 text-lg font-black">✦</span>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-white tracking-wide">
                District Intelligence AI Assistant
              </h3>
            </div>
            <p className="text-xs text-gray-400 mt-0.5 leading-normal">
              Compare {activeDistrict.district_name} with peer districts across India, benchmark against state averages, or ask detailed indicator questions.
            </p>
          </div>
        </div>

        <button
          onClick={() => setIsAIOpen(true)}
          className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-400 active:scale-95 text-white font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md shadow-orange-500/20 flex-shrink-0"
        >
          <span>✦ Ask AI Assistant</span>
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M14 5l7 7m0 0l-7 7m7-7H3" />
          </svg>
        </button>
      </div>

      {/* Floating District Intelligence AI Chatbot (Fixed at bottom-right) */}
      <AskYourDistrict
        district={activeDistrict}
        allDistricts={activeAllDistricts}
        stateName={stateName}
        stateCode={stateCode}
        surveyYear={surveyYear}
        isOpen={isAIOpen}
        onOpenChange={setIsAIOpen}
      />

      {/* Data Explorer Component */}
      <div>
        <DataExplorer district={district} allDistricts={allDistricts} />
      </div>

      {/* Context, Demographics & Methodology metadata */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-[#1A1D27] border border-[#2D3148] rounded-2xl p-6">
        
        {/* District Context / Demographics */}
        <div>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
            <h3 className="text-sm font-bold text-white uppercase tracking-wider">
              District Profile & Context
            </h3>
            {/* Survey Year Selector Tabs */}
            <div className="flex items-center gap-1 bg-[#0F1117] border border-[#2D3148] p-1 rounded-full shadow-inner">
              <button
                onClick={() => setSurveyYear("NFHS-5")}
                className={`px-3 py-1 rounded-full text-[9px] font-bold uppercase transition-all cursor-pointer ${
                  surveyYear === "NFHS-5"
                    ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                    : "text-gray-500 hover:text-gray-300 border border-transparent"
                }`}
              >
                NFHS-5 (2019-21)
              </button>
              <button
                onClick={() => setSurveyYear("NFHS-6")}
                className={`px-3 py-1 rounded-full text-[9px] font-bold uppercase transition-all cursor-pointer ${
                  surveyYear === "NFHS-6"
                    ? "bg-[#1A1D27] text-orange-400 border border-[#2D3148] shadow-sm"
                    : "text-gray-500 hover:text-gray-300 border border-transparent"
                }`}
              >
                NFHS-6 (2023-24)
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-[#0F1117] border border-[#2D3148] rounded-xl">
              <span className="text-gray-500 block">Female Literacy</span>
              <strong className="text-base text-white block mt-1">
                {activeDistrict.literacy_rate != null ? `${activeDistrict.literacy_rate.toFixed(1)}%` : "NA"}
              </strong>
            </div>
            <div className="p-3 bg-[#0F1117] border border-[#2D3148] rounded-xl">
              <span className="text-gray-500 block">Sex Ratio</span>
              <strong className="text-base text-white block mt-1">
                {activeDistrict.sex_ratio != null ? (
                  <>
                    {activeDistrict.sex_ratio.toFixed(0)} <span className="text-[9px] font-normal text-gray-500">F / 1,000 M</span>
                  </>
                ) : (
                  "NA"
                )}
              </strong>
            </div>
            <div className="p-3 bg-[#0F1117] border border-[#2D3148] rounded-xl">
              <span className="text-gray-500 block">Child Pop. (&lt;15 yrs)</span>
              <strong className="text-base text-white block mt-1">
                {activeDistrict.child_population_pct != null ? `${activeDistrict.child_population_pct.toFixed(1)}%` : "NA"}
              </strong>
            </div>
            <div className="p-3 bg-[#0F1117] border border-[#2D3148] rounded-xl">
              <span className="text-gray-500 block">Avg. Household Size</span>
              <strong className="text-base text-white block mt-1">
                {activeDistrict.household_size_avg != null ? `${activeDistrict.household_size_avg.toFixed(1)} persons` : "NA"}
              </strong>
            </div>
          </div>
        </div>

        {/* Survey Sample & Metadata */}
        <div>
          <h3 className="text-sm font-bold text-white uppercase tracking-wider mb-4">
            Survey Sample & Official Metadata
          </h3>
          <p className="text-xs text-gray-400 mb-4 leading-relaxed">
            {surveyYear === "NFHS-6" ? (
              <>
                Respondent sample sizes below are from the official{" "}
                <span className="text-gray-300 font-medium">
                  {district.metadata?.source || "NFHS-5"} ({district.metadata?.year || "2019-21"})
                </span>{" "}
                survey by the Ministry of Health &amp; Family Welfare. NFHS-6 (2023-24) indicator values are projected from this baseline.
              </>
            ) : (
              <>
                Data collected by the Ministry of Health &amp; Family Welfare during the National Family Health Survey (
                {district.metadata?.source || "NFHS-5"}, {district.metadata?.year || "2019-21"}). Sample sizes and respondents interviewed:
              </>
            )}
          </p>
          <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
            <div className="p-2.5 bg-[#0F1117] border border-[#2D3148] rounded-xl">
              <span className="text-[10px] text-gray-500 block">Households</span>
              <strong className="text-sm text-orange-400 block mt-1">
                {district.households_surveyed != null ? district.households_surveyed.toLocaleString("en-IN") : "NA"}
              </strong>
            </div>
            <div className="p-2.5 bg-[#0F1117] border border-[#2D3148] rounded-xl">
              <span className="text-[10px] text-gray-500 block">Women (15-49)</span>
              <strong className="text-sm text-orange-400 block mt-1">
                {district.women_interviewed != null ? district.women_interviewed.toLocaleString("en-IN") : "NA"}
              </strong>
            </div>
            <div className="p-2.5 bg-[#0F1117] border border-[#2D3148] rounded-xl">
              <span className="text-[10px] text-gray-500 block">Men (15-54)</span>
              <strong className="text-sm text-orange-400 block mt-1">
                {district.men_interviewed != null ? district.men_interviewed.toLocaleString("en-IN") : "NA"}
              </strong>
            </div>
          </div>
        </div>

      </div>

      {/* Footer Attribution */}
      <div className="pt-4 text-center text-[10px] text-gray-600">
        Data Sources: Ministry of Health and Family Welfare (MoHFW) & NITI Aayog (National Multidimensional Poverty Index). Fact sheets retrieved from {activeDistrict.metadata.source} publications. For questions, consult the official{" "}
        <a
          href="https://rchiips.org/nfhs/"
          target="_blank"
          rel="noopener noreferrer"
          className="text-orange-400/80 hover:underline"
        >
          NFHS Portal
        </a>.
      </div>

    </div>
  );
}
