import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { STATE_BY_CODE, STATES } from "@/lib/constants";
import StateOverviewClient from "./StateOverviewClient";

interface StateOverviewPageProps {
  params: Promise<{ code: string }>;
}

export async function generateStaticParams() {
  return STATES.map((s) => ({ code: s.code }));
}

export async function generateMetadata({ params }: StateOverviewPageProps): Promise<Metadata> {
  const { code } = await params;
  const stateInfo = STATE_BY_CODE[code.toUpperCase()];
  const name = stateInfo?.name ?? code;
  return {
    title: `${name} — State Overview`,
    description: `Indicator-by-indicator state overview and district comparison chart for ${name}.`,
  };
}

export default async function StateOverviewPage({ params }: StateOverviewPageProps) {
  const { code } = await params;
  const stateCode = code.toUpperCase();
  const stateInfo = STATE_BY_CODE[stateCode];

  if (!stateInfo) {
    notFound();
  }

  return <StateOverviewClient stateCode={stateCode} />;
}
