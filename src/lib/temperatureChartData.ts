import type { TemperatureSeriesRecord } from "@/lib/db";
import { buildBucketSequence, bucketStartMs, type AlarmChartGranularity, type ChartBucket } from "@/lib/alarmChartData";

export interface TemperatureColumn {
  // Raw log header, e.g. "Framledning (BT2) [°C]" — used as the stable key
  // for filter state and color assignment.
  key: string;
  // Same header with the unit suffix trimmed, for display.
  label: string;
}

export interface TemperatureChartPoint {
  bucket: string;
  label: string;
  // Bucket-average value per column key; null where no sample fell in the
  // bucket, which renders as a gap in that column's line.
  values: Record<string, number | null>;
}

const UNIT_SUFFIX = /\s*\[°C\]\s*$/;

// Columns present across every analysis for this device, in stable
// first-seen order (so color/pattern assignment never shifts as records
// load), limited to ones that ever reported a real value and have a
// human-readable name — logs carry unconnected sensor slots as blank
// headers ("[°C]") that are always "-" and aren't useful to plot.
export function getTemperatureColumns(
  seriesByAnalysisId: ReadonlyMap<number, TemperatureSeriesRecord>
): TemperatureColumn[] {
  const seen = new Map<string, boolean>(); // key -> has any non-null value yet

  for (const series of seriesByAnalysisId.values()) {
    series.columns.forEach((key, columnIndex) => {
      const label = key.replace(UNIT_SUFFIX, "").trim();
      if (!label) return;
      if (seen.get(key)) return;
      const hasValue = series.values[columnIndex]?.some((v) => v !== null) ?? false;
      if (hasValue) seen.set(key, true);
      else if (!seen.has(key)) seen.set(key, false);
    });
  }

  const columns: TemperatureColumn[] = [];
  for (const series of seriesByAnalysisId.values()) {
    for (const key of series.columns) {
      if (columns.some((c) => c.key === key)) continue;
      if (!seen.get(key)) continue;
      const label = key.replace(UNIT_SUFFIX, "").trim();
      columns.push({ key, label });
    }
  }
  return columns;
}

// Bucket-averages every column across all of the device's analyses, against
// the exact same bucket sequence the alarm chart builds for the same
// range/granularity, so the two panels line up under one x-axis.
//
// Deliberately computes every column, not just the enabled ones: this is
// the expensive pass (one scan per log row), so it's memoized on
// (seriesByAnalysisId, range, granularity) only — switching a filter
// on/off never re-triggers it. Picking which columns to draw/label from
// the result is a cheap lookup done at render time instead.
export function combineTemperatureBuckets(
  seriesByAnalysisId: ReadonlyMap<number, TemperatureSeriesRecord>,
  range: { start: Date; end: Date },
  granularity: AlarmChartGranularity
): TemperatureChartPoint[] {
  const buckets: ChartBucket[] = buildBucketSequence(range, granularity);
  if (buckets.length === 0) return [];
  const stepMs = granularity === "day" ? 24 * 60 * 60 * 1000 : 60 * 60 * 1000;
  const bucketStarts = buckets.map((b) => bucketStartMs(b.bucket));

  const allKeys = new Set<string>();
  for (const series of seriesByAnalysisId.values()) {
    for (const key of series.columns) allKeys.add(key);
  }

  // bucket index -> column key -> running {sum, count}
  const sums: Map<number, Map<string, { sum: number; count: number }>> = new Map();

  for (const series of seriesByAnalysisId.values()) {
    for (let row = 0; row < series.timestamps.length; row++) {
      const t = series.timestamps[row];
      // Buckets are sorted and evenly spaced, so a bucket index can be
      // computed directly instead of scanning — important for logs with
      // tens of thousands of rows.
      const bucketIndex = Math.floor((t - bucketStarts[0]) / stepMs);
      if (bucketIndex < 0 || bucketIndex >= buckets.length) continue;

      let byColumn = sums.get(bucketIndex);
      if (!byColumn) {
        byColumn = new Map();
        sums.set(bucketIndex, byColumn);
      }
      series.columns.forEach((key, index) => {
        const value = series.values[index][row];
        if (value === null) return;
        const acc = byColumn!.get(key) ?? { sum: 0, count: 0 };
        acc.sum += value;
        acc.count += 1;
        byColumn!.set(key, acc);
      });
    }
  }

  return buckets.map(({ bucket, label }, i) => {
    const byColumn = sums.get(i);
    const values: Record<string, number | null> = {};
    for (const key of allKeys) {
      const acc = byColumn?.get(key);
      values[key] = acc ? acc.sum / acc.count : null;
    }
    return { bucket, label, values };
  });
}
