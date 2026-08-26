import type { TemperatureSeriesRecord } from "@/lib/db";

export interface PrioRun {
  value: string;
  startMs: number;
  endMs: number;
}

// Samples more than this far apart are treated as a real gap (device
// offline, or the boundary between two separately uploaded log files) —
// bridging across it would draw a task as still running when there's
// simply no data.
const GAP_THRESHOLD_MS = 30 * 60 * 1000;

// Merges every device's per-row Prio samples (across all its analyses)
// into contiguous runs, sorted by time. Computed once from the raw rows —
// independent of the timeline ruler's selected range — so dragging the
// ruler only has to filter this small run list, never re-scan raw rows.
export function buildPrioRuns(seriesByAnalysisId: ReadonlyMap<number, TemperatureSeriesRecord>): PrioRun[] {
  const points: { t: number; v: string }[] = [];
  for (const series of seriesByAnalysisId.values()) {
    if (!series.prio) continue;
    for (let i = 0; i < series.timestamps.length; i++) {
      const v = series.prio[i];
      if (v !== null && v !== undefined) points.push({ t: series.timestamps[i], v });
    }
  }
  if (points.length === 0) return [];
  points.sort((a, b) => a.t - b.t);

  const runs: PrioRun[] = [];
  let current: PrioRun = { value: points[0].v, startMs: points[0].t, endMs: points[0].t };

  for (let i = 1; i < points.length; i++) {
    const { t, v } = points[i];
    const gap = t - current.endMs;
    if (v === current.value && gap <= GAP_THRESHOLD_MS) {
      current.endMs = t;
      continue;
    }
    // Bridge the run's end up to the next sample when the gap is small —
    // the value simply changed, not a real data gap. A large gap is left
    // as-is, showing as empty space between segments.
    if (gap <= GAP_THRESHOLD_MS) current.endMs = t;
    runs.push(current);
    current = { value: v, startMs: t, endMs: t };
  }
  runs.push(current);

  return runs;
}

// Distinct Prio values in first-seen (chronological) order — the stable
// order color slots are assigned from, independent of the ruler's
// currently visible sub-range.
export function getPrioValues(runs: PrioRun[]): string[] {
  const seen = new Set<string>();
  for (const run of runs) seen.add(run.value);
  return Array.from(seen);
}

// Clips runs to a time window, trimming the boundary runs rather than
// dropping them, so a task that was already running when the window
// starts still shows (truncated) instead of disappearing.
export function clipPrioRuns(runs: PrioRun[], start: number, end: number): PrioRun[] {
  const clipped: PrioRun[] = [];
  for (const run of runs) {
    if (run.endMs <= start || run.startMs >= end) continue;
    clipped.push({
      value: run.value,
      startMs: Math.max(run.startMs, start),
      endMs: Math.min(run.endMs, end),
    });
  }
  return clipped;
}

export interface PrioDisplaySegment {
  // null means no sample fell in this slice at all — a real gap, rendered
  // as empty space rather than guessing a value.
  value: string | null;
  startMs: number;
  endMs: number;
  // True when this segment's time slice covers more than one raw value —
  // `value` is whichever one covered the most time in it.
  isMixed: boolean;
  breakdown?: { value: string; ms: number }[];
}

// Real activity can switch far more often than a chart has pixels for
// (heat pumps here switch every ~30 min on average, sometimes every few
// seconds) — rendering one element per raw run then means most of them
// are sub-pixel wide, and any separator between them ends up being all
// that's visible. This resamples to a fixed column budget instead: each
// column shows whichever value covered the most time in its slice, so
// every rendered segment is at least ~1px wide regardless of zoom level
// or how choppy the underlying data is.
export function downsamplePrioRuns(
  runs: PrioRun[],
  start: number,
  end: number,
  maxColumns: number
): PrioDisplaySegment[] {
  if (runs.length === 0 || end <= start) return [];

  // Plenty of pixel budget for every real run — show them as-is, exact
  // durations, no aggregation loss.
  if (runs.length <= maxColumns) {
    return runs.map((r) => ({ value: r.value, startMs: r.startMs, endMs: r.endMs, isMixed: false }));
  }

  const colWidth = (end - start) / maxColumns;
  const columns: { dominant: string | null; breakdown: Map<string, number> }[] = new Array(maxColumns);

  let runIdx = 0;
  for (let c = 0; c < maxColumns; c++) {
    const colStart = start + c * colWidth;
    const colEnd = colStart + colWidth;
    const breakdown = new Map<string, number>();

    while (runIdx < runs.length && runs[runIdx].endMs <= colStart) runIdx++;
    for (let j = runIdx; j < runs.length && runs[j].startMs < colEnd; j++) {
      const overlapStart = Math.max(runs[j].startMs, colStart);
      const overlapEnd = Math.min(runs[j].endMs, colEnd);
      if (overlapEnd > overlapStart) {
        breakdown.set(runs[j].value, (breakdown.get(runs[j].value) ?? 0) + (overlapEnd - overlapStart));
      }
    }

    let dominant: string | null = null;
    let dominantMs = 0;
    for (const [value, ms] of breakdown) {
      if (ms > dominantMs) {
        dominant = value;
        dominantMs = ms;
      }
    }
    columns[c] = { dominant, breakdown };
  }

  // Merge adjacent columns that share the same (non-mixed) dominant value
  // into a single segment, so a long uniform stretch renders as one block
  // instead of hundreds of identically-colored slivers.
  const segments: PrioDisplaySegment[] = [];
  for (let c = 0; c < maxColumns; c++) {
    const colStart = start + c * colWidth;
    const colEnd = colStart + colWidth;
    const { dominant, breakdown } = columns[c];
    const isMixed = breakdown.size > 1;
    const last = segments[segments.length - 1];

    if (last && !isMixed && !last.isMixed && last.value === dominant) {
      last.endMs = colEnd;
      continue;
    }
    segments.push({
      value: dominant,
      startMs: colStart,
      endMs: colEnd,
      isMixed,
      breakdown: isMixed
        ? Array.from(breakdown.entries())
            .map(([value, ms]) => ({ value, ms }))
            .sort((a, b) => b.ms - a.ms)
        : undefined,
    });
  }

  return segments;
}
