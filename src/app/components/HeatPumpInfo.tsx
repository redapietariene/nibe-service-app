import type { AnalysisRecord } from "@/lib/db";
import type { NibeLogAnalysis } from "@/lib/nibeLogParser";
import { decodeSerialNumber } from "@/lib/serialNumber";

interface HeatPumpInfoProps {
  records: AnalysisRecord[];
}

export default function HeatPumpInfo({ records }: HeatPumpInfoProps) {
  if (records.length === 0) return null;

  const analysis = records[0].result as NibeLogAnalysis;
  const serialInfo = decodeSerialNumber(analysis.serialNumber);

  return (
    <section className="rounded-md border border-line bg-surface p-4">
      <h2 className="font-display text-lg font-black uppercase tracking-tight text-foreground">
        Heat pump info
      </h2>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 font-mono text-xs sm:grid-cols-4">
        <dt className="uppercase tracking-wide text-muted">Serial number</dt>
        <dd className="text-foreground">{analysis.serialNumber ?? "—"}</dd>
        <dt className="uppercase tracking-wide text-muted">Article number</dt>
        <dd className="text-foreground">{serialInfo?.articleNumber ?? "—"}</dd>
        <dt className="uppercase tracking-wide text-muted">Date of manufacturing</dt>
        <dd className="text-foreground">{serialInfo?.manufactureDate ?? "—"}</dd>
        <dt className="uppercase tracking-wide text-muted">Software version</dt>
        <dd className="text-foreground">{analysis.softwareVersion ?? "—"}</dd>
      </dl>
    </section>
  );
}
