"use client";

import { useEffect, useState } from "react";
import type { AnalysisRecord } from "@/lib/db";
import type { NibeLogAnalysis } from "@/lib/nibeLogParser";
import { decodeSerialNumber } from "@/lib/serialNumber";

interface HeatPumpInfoProps {
  records: AnalysisRecord[];
}

export default function HeatPumpInfo({ records }: HeatPumpInfoProps) {
  const analysis = records[0]?.result as NibeLogAnalysis | undefined;
  const serialNumber = analysis?.serialNumber ?? null;

  // Keyed by serial number rather than a single value, so a model name
  // already fetched for one device tab keeps showing when you switch back
  // to it, instead of being wiped by whichever serial is active now.
  const [modelNamesBySerial, setModelNamesBySerial] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modelName = serialNumber ? (modelNamesBySerial[serialNumber] ?? null) : null;

  useEffect(() => {
    // An error belongs to whichever serial number triggered it — don't let
    // it linger when switching to a different device tab.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError(null);
  }, [serialNumber]);

  if (!analysis) return null;

  const serialInfo = decodeSerialNumber(serialNumber);

  const handleGetModelName = async () => {
    if (!serialNumber) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/heat-pump-model?serial=${encodeURIComponent(serialNumber)}`,
      );
      const data = await response.json();
      if (!response.ok || !data.modelName) {
        setError("Could not find model name for this serial number.");
        return;
      }
      setModelNamesBySerial((prev) => ({ ...prev, [serialNumber]: data.modelName }));
    } catch (err) {
      console.error("Failed to fetch heat pump model name:", err);
      setError("Could not find model name for this serial number.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="rounded-md border border-line bg-surface p-4">
      <h2 className="font-display text-lg font-black uppercase tracking-tight text-foreground">
        Heat pump info
      </h2>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-xs">
        <dt className="uppercase tracking-wide text-muted">Serial number</dt>
        <dd className="text-foreground">{serialNumber ?? "—"}</dd>
        <dt className="uppercase tracking-wide text-muted">Article number</dt>
        <dd className="text-foreground">{serialInfo?.articleNumber ?? "—"}</dd>
        <dt className="uppercase tracking-wide text-muted">Date of manufacturing</dt>
        <dd className="text-foreground">{serialInfo?.manufactureDate ?? "—"}</dd>
        <dt className="uppercase tracking-wide text-muted">Software version</dt>
        <dd className="text-foreground">{analysis.softwareVersion ?? "—"}</dd>
        <dt className="uppercase tracking-wide text-muted">Model</dt>
        <dd className="text-foreground">{modelName ?? "—"}</dd>
      </dl>

      {!modelName && (
        <div className="mt-3 flex items-center gap-3">
          <button
            type="button"
            onClick={handleGetModelName}
            disabled={!serialNumber || loading}
            className="rounded-md bg-hot px-4 py-2 font-mono text-xs font-bold uppercase tracking-wide text-white transition-colors hover:bg-hot/90 disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
          >
            {loading ? "Looking up…" : "Get model name"}
          </button>
          {error && <p className="text-sm text-hot">{error}</p>}
        </div>
      )}
    </section>
  );
}
