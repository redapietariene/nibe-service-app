"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import AlarmChart from "@/app/components/AlarmChart";
import { getAnalyses, type AnalysisRecord } from "@/lib/db";
import type { NibeLogAnalysis } from "@/lib/nibeLogParser";

// A standalone, chrome-free view of one device's alarm chart, meant to be
// opened via window.open() from AlarmChart's "Open large view" link so it
// can fill its own browser window instead of the app's centered column.
export default function LargeChartPage() {
  const params = useParams<{ deviceId: string }>();
  const router = useRouter();
  const deviceId = Number(params.deviceId);
  const [records, setRecords] = useState<AnalysisRecord[] | null>(null);

  useEffect(() => {
    void getAnalyses().then((all) => setRecords(all.filter((r) => r.deviceId === deviceId)));
  }, [deviceId]);

  const close = () => {
    if (window.opener) window.close();
    else router.push("/");
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const serialNumber =
    records && records.length > 0
      ? ((records[0].result as NibeLogAnalysis).serialNumber ?? null)
      : null;

  return (
    <div className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-background">
      <div className="flex items-center justify-between border-b border-line bg-panel px-4 py-3 sm:px-6">
        <div className="min-w-0 font-mono text-[11px] uppercase tracking-[0.2em] text-panel-muted">
          Nibe Log Analyser {serialNumber && <span className="text-panel-foreground">— {serialNumber}</span>}
        </div>
        <button
          type="button"
          onClick={close}
          className="flex-shrink-0 font-mono text-xs uppercase tracking-wide text-hot underline underline-offset-4 hover:opacity-80"
        >
          Close
        </button>
      </div>

      <div className="flex-1 p-4 sm:p-6">
        {records === null ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : records.length === 0 ? (
          <p className="text-sm text-muted">No log files analyzed yet for this device.</p>
        ) : (
          <AlarmChart records={records} showExpandLink={false} enableTemperatureOverlay />
        )}
      </div>
    </div>
  );
}
