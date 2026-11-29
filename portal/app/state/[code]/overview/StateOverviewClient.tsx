"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { DistrictMetrics } from "@/lib/types/district";
import { STATE_BY_CODE } from "@/lib/constants";
import { fetchDistrictMetrics } from "@/lib/data-loader";
import { fetchMpiDistricts, type MpiDistrictRecord } from "@/lib/mpi-district-data";
import Breadcrumb from "@/components/ui/Breadcrumb";
import StateOverviewSection from "@/components/state/StateOverviewSection";

interface StateOverviewClientProps {
  stateCode: string;
}

export default function StateOverviewClient({ stateCode }: StateOverviewClientProps) {
  const [metrics, setMetrics] = useState<DistrictMetrics[] | null>(null);
  const [mpiDistricts, setMpiDistricts] = useState<Record<string, MpiDistrictRecord>>({});

  useEffect(() => {
    fetchDistrictMetrics(stateCode).then(setMetrics);
    fetchMpiDistricts().then(setMpiDistricts);
  }, [stateCode]);

  const stateInfo = STATE_BY_CODE[stateCode];
  const stateName = stateInfo?.name ?? stateCode;

  return (
    <div className="max-w-6xl mx-auto w-full px-4 sm:px-6 lg:px-8 py-8 space-y-6 animate-fade-in text-gray-200">
      {/* Header & Back to State Map */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-[#2D3148] pb-6">
        <div>
          <Breadcrumb
            items={[
              { label: "India", href: "/" },
              { label: stateName, href: `/state/${stateCode}` },
              { label: "State Overview" },
            ]}
          />
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white mt-2">
            {stateName}
          </h1>
        </div>

        <Link
          href={`/state/${stateCode}`}
          className="px-4 py-2 rounded-full bg-orange-500/10 text-orange-400 border border-orange-500/30 hover:bg-orange-500/20 hover:border-orange-500/50 text-xs font-semibold flex items-center gap-1.5 transition-all shadow-sm shadow-orange-500/5 flex-shrink-0"
        >
          <svg className="w-3.5 h-3.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
          </svg>
          Back to {stateName} Map
        </Link>
      </div>

      {/* State Overview Graph */}
      <StateOverviewSection
        stateCode={stateCode}
        stateName={stateName}
        metrics={metrics}
        mpiDistricts={mpiDistricts}
      />
    </div>
  );
}
