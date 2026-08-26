import type { TemperatureSeriesRecord } from "@/lib/db";

export interface TemperatureColumn {
  // Raw log header, e.g. "Framledning (BT2) [°C]" — used as the stable key
  // for filter state and color assignment.
  key: string;
  // Same header with the unit suffix trimmed, for display.
  label: string;
}

export interface TemperatureChartPoint {
  // The bucket's start time, or the sample's own timestamp in raw mode —
  // always a real point in time, never an array index, so points can be
  // positioned on the x-axis by actual elapsed time instead of assuming
  // even spacing (which raw samples, and a partial edge bucket, don't have).
  timeMs: number;
  label: string;
  // Bucket-average value per column key (or the exact sample value in raw
  // mode); null where no sample fell in the bucket/row, which renders as a
  // gap in that column's line.
  values: Record<string, number | null>;
}

export interface TemperatureSeriesResult {
  points: TemperatureChartPoint[];
  // True when `points` are exact log samples rather than bucket averages.
  raw: boolean;
  // The bucket width actually used, or null in raw mode.
  bucketMs: number | null;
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

// "Nice" bucket widths from 1 second up to a week. pickBucketMs chooses the
// finest one that keeps the bucket count within TARGET_POINTS, so
// resolution scales continuously with how far the ruler is zoomed in
// instead of jumping between a few fixed tiers.
const SECOND_MS = 1_000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const BUCKET_MS_LADDER = [
  1 * SECOND_MS,
  2 * SECOND_MS,
  5 * SECOND_MS,
  10 * SECOND_MS,
  15 * SECOND_MS,
  30 * SECOND_MS,
  1 * MINUTE_MS,
  2 * MINUTE_MS,
  5 * MINUTE_MS,
  10 * MINUTE_MS,
  15 * MINUTE_MS,
  30 * MINUTE_MS,
  1 * HOUR_MS,
  2 * HOUR_MS,
  3 * HOUR_MS,
  6 * HOUR_MS,
  12 * HOUR_MS,
  1 * DAY_MS,
  2 * DAY_MS,
  7 * DAY_MS,
];

// How many points the temperature panel targets when actively computing a
// window live — small enough to stay legible and keep the SVG polyline
// light, large enough that a selection narrow enough to contain fewer real
// log rows than this renders every row exactly (see scanRawOrBucketed).
const TARGET_POINTS = 250;
// Cap on a *cached, full-domain* bucket array (see buildDomainBuckets) —
// far higher than TARGET_POINTS because it's built once per resolution
// tier and then sliced live, not rebuilt on every ruler drag, so it can
// afford to hold much more than a single screen's worth of points.
const MAX_DOMAIN_BUCKETS = 50_000;

export function pickBucketMs(spanMs: number): number {
  for (const width of BUCKET_MS_LADDER) {
    if (spanMs / width <= TARGET_POINTS) return width;
  }
  return BUCKET_MS_LADDER[BUCKET_MS_LADDER.length - 1];
}

// Whether the full analyzed period can be pre-bucketed at `bucketMs` and
// cheaply sliced for any live selection, instead of rescanning raw rows on
// every ruler drag. False only for resolutions fine enough that the
// full-domain bucket count would be unreasonable to hold — which, by
// construction (pickBucketMs only returns something that fine for an
// already-narrow selection), only happens when the live window is narrow
// enough that scanning it directly is cheap anyway.
export function canPrecomputeDomain(domainSpanMs: number, bucketMs: number): boolean {
  return domainSpanMs / bucketMs <= MAX_DOMAIN_BUCKETS;
}

// Anchors bucket boundaries to local midnight so they land on round times
// (e.g. a 5-min bucket at :00/:05/:10, not offset by wherever the window
// happens to start) — matching how the day/hour buckets used to align to
// calendar boundaries.
function alignedBucketStart(rangeStartMs: number, bucketMs: number): number {
  const dayStart = new Date(rangeStartMs);
  dayStart.setHours(0, 0, 0, 0);
  const dayStartMs = dayStart.getTime();
  return dayStartMs + Math.floor((rangeStartMs - dayStartMs) / bucketMs) * bucketMs;
}

const SECOND_LABEL_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
const MINUTE_LABEL_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const DAY_LABEL_FORMAT = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });

function formatBucketLabel(timeMs: number, bucketMs: number): string {
  if (bucketMs < MINUTE_MS) return SECOND_LABEL_FORMAT.format(timeMs);
  if (bucketMs < DAY_MS) return MINUTE_LABEL_FORMAT.format(timeMs);
  return DAY_LABEL_FORMAT.format(timeMs);
}

// Human-readable resolution for display next to the chart, e.g. "5 min
// avg" or "Raw samples" — the direct counterpart to alarmChartData's
// granularityLabel, but for temperature's continuous ladder.
export function formatTemperatureResolution(result: Pick<TemperatureSeriesResult, "raw" | "bucketMs">): string {
  if (result.raw || result.bucketMs == null) return "Raw samples";
  const ms = result.bucketMs;
  if (ms < MINUTE_MS) return `${Math.round(ms / SECOND_MS)} s avg`;
  if (ms < HOUR_MS) return `${Math.round(ms / MINUTE_MS)} min avg`;
  if (ms < DAY_MS) return `${Math.round(ms / HOUR_MS)} h avg`;
  return `${Math.round(ms / DAY_MS)} d avg`;
}

// First index in a sorted ascending array whose value is >= target.
function lowerBound(sorted: number[], target: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sorted[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

// Calls `onRow` for every row of every series whose timestamp falls in
// `range`. Each series' timestamps are already time-ordered (rows are
// appended as the log is parsed top to bottom), so a binary search finds
// the in-range slice directly instead of scanning every row of every
// loaded log — cost scales with how many rows are actually in the window,
// not with how much history is loaded in total. This is what makes the
// live (non-debounced) path below cheap for any window narrow enough to
// need it.
function forEachRowInRange(
  seriesByAnalysisId: ReadonlyMap<number, TemperatureSeriesRecord>,
  range: { start: number; end: number },
  onRow: (series: TemperatureSeriesRecord, row: number, timeMs: number) => void
): void {
  for (const series of seriesByAnalysisId.values()) {
    const from = lowerBound(series.timestamps, range.start);
    const to = lowerBound(series.timestamps, range.end);
    for (let row = from; row < to; row++) {
      onRow(series, row, series.timestamps[row]);
    }
  }
}

// Pure bucket-average over `range` at a fixed `bucketMs`, no raw-mode
// detection. Used both to build the cached full-domain array (see
// buildDomainBuckets) and, indirectly, by scanRawOrBucketed below.
function bucketRange(
  seriesByAnalysisId: ReadonlyMap<number, TemperatureSeriesRecord>,
  range: { start: number; end: number },
  bucketMs: number,
  allKeys: ReadonlySet<string>
): TemperatureChartPoint[] {
  const alignedStart = alignedBucketStart(range.start, bucketMs);
  const bucketCount = Math.max(0, Math.ceil((range.end - alignedStart) / bucketMs));
  const sums: Map<string, { sum: number; count: number }>[] = new Array(bucketCount);

  forEachRowInRange(seriesByAnalysisId, range, (series, row, t) => {
    const bucketIndex = Math.floor((t - alignedStart) / bucketMs);
    if (bucketIndex < 0 || bucketIndex >= bucketCount) return;
    let byColumn = sums[bucketIndex];
    if (!byColumn) {
      byColumn = new Map();
      sums[bucketIndex] = byColumn;
    }
    series.columns.forEach((key, index) => {
      const value = series.values[index][row];
      if (value === null) return;
      const acc = byColumn.get(key) ?? { sum: 0, count: 0 };
      acc.sum += value;
      acc.count += 1;
      byColumn.set(key, acc);
    });
  });

  const points: TemperatureChartPoint[] = new Array(bucketCount);
  for (let i = 0; i < bucketCount; i++) {
    const timeMs = alignedStart + i * bucketMs;
    const byColumn = sums[i];
    const values: Record<string, number | null> = {};
    for (const key of allKeys) {
      const acc = byColumn?.get(key);
      values[key] = acc ? acc.sum / acc.count : null;
    }
    points[i] = { timeMs, label: formatBucketLabel(timeMs, bucketMs), values };
  }
  return points;
}

// Builds bucket averages across the *entire* analyzed period at a fixed
// resolution, in one pass over every loaded row. Expensive (touches every
// row of every loaded log), but callers memoize this purely on
// (records loaded, bucketMs) — not on the live ruler position — so it only
// reruns when the resolution tier actually changes, not on every drag
// frame. sliceDomainBuckets below is what handles live panning cheaply.
export function buildDomainBuckets(
  seriesByAnalysisId: ReadonlyMap<number, TemperatureSeriesRecord>,
  domain: { start: number; end: number },
  bucketMs: number
): TemperatureChartPoint[] {
  const allKeys = new Set<string>();
  for (const series of seriesByAnalysisId.values()) {
    for (const key of series.columns) allKeys.add(key);
  }
  if (allKeys.size === 0 || domain.end <= domain.start) return [];
  return bucketRange(seriesByAnalysisId, domain, bucketMs, allKeys);
}

// Cheap live slice of a buildDomainBuckets array to the visible window —
// index arithmetic plus an array slice, since the buckets are evenly
// spaced and sorted. No row scanning, safe to call on every ruler drag
// frame.
export function sliceDomainBuckets(
  domainBuckets: TemperatureChartPoint[],
  range: { start: number; end: number },
  bucketMs: number
): TemperatureChartPoint[] {
  if (domainBuckets.length === 0) return [];
  const firstStart = domainBuckets[0].timeMs;
  const startIdx = Math.max(0, Math.floor((range.start - firstStart) / bucketMs));
  const endIdx = Math.min(domainBuckets.length, Math.ceil((range.end - firstStart) / bucketMs));
  return domainBuckets.slice(startIdx, endIdx);
}

// Builds the temperature panel's plotted points for a *narrow* live
// window, at the finest resolution that fits within TARGET_POINTS:
//  - if the window contains that few actual log rows, every point is an
//    exact sample — true log resolution, right down to whatever interval
//    the device actually logged at (raw mode).
//  - otherwise, samples are averaged into bucketMs (from pickBucketMs).
//
// Only meant to be called live (on every ruler drag frame) for windows
// canPrecomputeDomain has already ruled out caching for — which, by how
// pickBucketMs picks resolution, are always narrow, so the bounded scan
// (see forEachRowInRange) stays cheap regardless of how much history is
// loaded in total.
export function scanRawOrBucketed(
  seriesByAnalysisId: ReadonlyMap<number, TemperatureSeriesRecord>,
  range: { start: number; end: number },
  bucketMs: number
): TemperatureSeriesResult {
  if (range.end <= range.start) return { points: [], raw: false, bucketMs: null };

  const allKeys = new Set<string>();
  for (const series of seriesByAnalysisId.values()) {
    for (const key of series.columns) allKeys.add(key);
  }
  if (allKeys.size === 0) return { points: [], raw: false, bucketMs: null };

  type RawRow = { timeMs: number; values: Record<string, number | null> };
  const rawRows: RawRow[] = [];

  forEachRowInRange(seriesByAnalysisId, range, (series, row, t) => {
    if (rawRows.length > TARGET_POINTS) return;
    const values: Record<string, number | null> = {};
    series.columns.forEach((key, index) => {
      values[key] = series.values[index][row];
    });
    rawRows.push({ timeMs: t, values });
  });

  if (rawRows.length <= TARGET_POINTS) {
    rawRows.sort((a, b) => a.timeMs - b.timeMs);
    return {
      raw: true,
      bucketMs: null,
      points: rawRows.map((r) => ({
        timeMs: r.timeMs,
        label: SECOND_LABEL_FORMAT.format(r.timeMs),
        values: r.values,
      })),
    };
  }

  return { points: bucketRange(seriesByAnalysisId, range, bucketMs, allKeys), raw: false, bucketMs };
}
