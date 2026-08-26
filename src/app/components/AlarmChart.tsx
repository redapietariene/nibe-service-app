"use client";

import { useMemo, useState, type MouseEvent } from "react";
import type { AnalysisRecord } from "@/lib/db";
import {
  bucketStartMs,
  bucketStepMs,
  combineAlarmBuckets,
  deriveGranularity,
  getAlarmCodeSummary,
  getRecordsTimeRange,
  granularityLabel,
} from "@/lib/alarmChartData";
import { useAlarmCodeFilter } from "@/lib/useAlarmCodeFilter";
import { useDebouncedValue } from "@/lib/useDebouncedValue";
import { useResetOnKeyChange } from "@/lib/useResetOnKeyChange";
import { useTemperatureSeries } from "@/lib/useTemperatureSeries";
import { useTemperatureColumnFilter } from "@/lib/useTemperatureColumnFilter";
import {
  buildDomainBuckets,
  canPrecomputeDomain,
  formatTemperatureResolution,
  getTemperatureColumns,
  pickBucketMs,
  scanRawOrBucketed,
  sliceDomainBuckets,
  type TemperatureSeriesResult,
} from "@/lib/temperatureChartData";
import {
  buildPrioRuns,
  clipPrioRuns,
  downsamplePrioRuns,
  getPrioValues,
  type PrioDisplaySegment,
} from "@/lib/prioChartData";
import { getSeriesStyle } from "@/lib/seriesStyle";
import TimelineRuler from "@/app/components/TimelineRuler";

interface AlarmChartProps {
  records: AnalysisRecord[];
  // False inside the standalone /chart/[deviceId] view itself, so it can't
  // open another copy of itself.
  showExpandLink?: boolean;
  // Only offered in the large standalone view — the compact embedded card
  // stays alarms-only.
  enableTemperatureOverlay?: boolean;
}

const PLOT_HEIGHT_PX = 200;
// The large view stacks three panels (alarms, temperatures, activity) and
// is aimed at a laptop screen, so its bar/line plots run shorter than the
// compact embedded chart's — the goal is all three fitting without a
// vertical scrollbar.
const OVERLAY_PLOT_HEIGHT_PX = 130;
const PRIO_BAR_HEIGHT_PX = 36;
// Activity can switch far more often than there are pixels to show it —
// this caps how many segments the timeline ever renders, resampling
// denser data down to it (see downsamplePrioRuns).
const PRIO_MAX_COLUMNS = 800;
const LABEL_ROW_PX = 24;
const MAX_X_LABELS = 10;
const TOOLTIP_GAP_PX = 10;
// The ruler's own minimum selectable span. Deliberately independent of
// chart granularity — granularity is derived from the selection (see
// deriveGranularity), not the other way around. Set low enough to reach
// the temperature panel's raw per-sample mode (see buildTemperatureSeries),
// which needs to be able to zoom into a window of just a few seconds.
const MIN_SELECT_RANGE_MS = 1000;
const BAR_GAP_PX = 2;
// Fixed-pixel flex gaps don't shrink: past this many bars, their combined
// width can exceed the chart's own width and push everything off-screen.
const MAX_GAPPED_BARS = 200;

function niceMax(value: number): number {
  if (value <= 0) return 1;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const residual = value / magnitude;
  const niceResidual = residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
  return niceResidual * magnitude;
}

function barHeight(count: number, yMax: number, heightPx: number): number {
  if (count <= 0) return yMax > 0 ? 2 : 0;
  return Math.max(2, Math.round((count / yMax) * heightPx));
}

const PRIO_TIME_FORMAT = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatDuration(ms: number): string {
  const minutes = ms / 60000;
  if (minutes < 60) return `${Math.max(1, Math.round(minutes))} min`;
  const hours = minutes / 60;
  if (hours < 48) return `${Math.round(hours * 10) / 10} h`;
  return `${Math.round(hours / 24)} d`;
}

interface HoverTooltip {
  x: number;
  y: number;
  text: string | string[];
  placement: "above" | "below";
}

function formatTemp(value: number): string {
  return value.toFixed(1);
}

// Padded, evenly-split bounds for the temperature axis (unlike the alarm
// count axis, 0 isn't a meaningful floor here — outdoor temps go negative).
function paddedRange(min: number, max: number): { min: number; max: number } {
  if (min === max) return { min: min - 1, max: max + 1 };
  const pad = (max - min) * 0.1;
  return { min: min - pad, max: max + pad };
}

interface LinePoint {
  x: number;
  y: number | null;
}

// Splits a line's points into contiguous runs so a null (no sample in that
// bucket) breaks the line instead of interpolating across the gap.
function buildLineSegments(points: LinePoint[]): { x: number; y: number }[][] {
  const segments: { x: number; y: number }[][] = [];
  let current: { x: number; y: number }[] = [];
  for (const p of points) {
    if (p.y === null) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
    } else {
      current.push({ x: p.x, y: p.y });
    }
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

export default function AlarmChart({
  records,
  showExpandLink = true,
  enableTemperatureOverlay = false,
}: AlarmChartProps) {
  const [showTable, setShowTable] = useState(false);
  const [hoverTooltip, setHoverTooltip] = useState<HoverTooltip | null>(null);

  const deviceId = records[0]?.deviceId ?? null;
  const openLargeView = () => {
    if (deviceId == null) return;
    const url = `/chart/${deviceId}`;
    const opened = window.open(url, `nibe-chart-${deviceId}`, "width=1400,height=900,resizable=yes,scrollbars=yes");
    if (!opened) window.open(url, "_blank");
  };

  const alarmCodeSummaries = useMemo(() => getAlarmCodeSummary(records), [records]);
  const alarmCodes = useMemo(() => alarmCodeSummaries.map((s) => s.code), [alarmCodeSummaries]);
  const { enabledCodes, isEnabled, toggle, showAll, hideAll } = useAlarmCodeFilter(alarmCodes);

  const recordsRange = useMemo(() => getRecordsTimeRange(records), [records]);
  const domainStart = recordsRange?.start.getTime() ?? null;
  const domainEnd = recordsRange?.end.getTime() ?? null;
  const domainKey = domainStart != null && domainEnd != null ? `${domainStart}:${domainEnd}` : null;

  // The ruler defaults to (and resets to) the full analyzed period whenever
  // the underlying records change, but survives granularity/code toggles.
  const [selectedRange, setSelectedRange] = useResetOnKeyChange<{ start: number; end: number } | null>(
    domainKey,
    () => (domainStart != null && domainEnd != null ? { start: domainStart, end: domainEnd } : null)
  );

  // Chart resolution follows how narrow the ruler's current selection is —
  // no manual day/hour toggle needed. Falls back to the full analyzed span
  // before a selection exists.
  const visibleSpanMs = selectedRange
    ? selectedRange.end - selectedRange.start
    : domainStart != null && domainEnd != null
    ? domainEnd - domainStart
    : 0;
  const granularity = deriveGranularity(visibleSpanMs);
  const stepMs = bucketStepMs(granularity);

  // At "minute" granularity the selection is always under 6h (see
  // deriveGranularity) — bounding bucket generation to it, instead of the
  // full analyzed range, keeps zooming into a few minutes of a months-long
  // log cheap. Kept as plain numbers (not the selectedRange object) so the
  // memos below only recompute when they actually matter, not on every
  // ruler drag while day/hour granularity is active.
  const minuteRangeStart = granularity === "minute" ? selectedRange?.start ?? null : null;
  const minuteRangeEnd = granularity === "minute" ? selectedRange?.end ?? null : null;

  const data = useMemo(() => {
    const minuteRange =
      minuteRangeStart != null && minuteRangeEnd != null
        ? { start: new Date(minuteRangeStart), end: new Date(minuteRangeEnd) }
        : undefined;
    return combineAlarmBuckets(records, granularity, enabledCodes, minuteRange);
  }, [records, granularity, enabledCodes, minuteRangeStart, minuteRangeEnd]);

  const visibleData = useMemo(() => {
    if (!selectedRange) return data;
    return data.filter((point) => {
      const bucketStart = bucketStartMs(point.bucket);
      return bucketStart + stepMs > selectedRange.start && bucketStart < selectedRange.end;
    });
  }, [data, selectedRange, stepMs]);

  const yMax = useMemo(
    () => niceMax(visibleData.reduce((max, d) => Math.max(max, d.count), 0)),
    [visibleData]
  );
  const labelStride = Math.max(1, Math.ceil(visibleData.length / MAX_X_LABELS));
  const barGapPx = visibleData.length > MAX_GAPPED_BARS ? 0 : BAR_GAP_PX;
  const hasRuler = domainStart != null && domainEnd != null && domainEnd > domainStart && selectedRange;

  // Loaded from its own IndexedDB store on demand — see useTemperatureSeries
  // — so the compact embedded chart (enableTemperatureOverlay=false) never
  // pays for this fetch.
  const { seriesByAnalysisId, loading: temperatureLoading } = useTemperatureSeries(
    enableTemperatureOverlay ? records : []
  );
  const temperatureColumns = useMemo(
    () => (enableTemperatureOverlay ? getTemperatureColumns(seriesByAnalysisId) : []),
    [enableTemperatureOverlay, seriesByAnalysisId]
  );
  const temperatureKeys = useMemo(() => temperatureColumns.map((c) => c.key), [temperatureColumns]);
  const labelByTemperatureKey = useMemo(
    () => new Map(temperatureColumns.map((c) => [c.key, c.label])),
    [temperatureColumns]
  );
  const styleByTemperatureKey = useMemo(
    () => new Map(temperatureColumns.map((c, i) => [c.key, getSeriesStyle(i)])),
    [temperatureColumns]
  );
  const {
    enabledColumns: enabledTempColumns,
    isEnabled: isTempEnabled,
    toggle: toggleTemp,
    showAll: showAllTemp,
    hideAll: hideAllTemp,
  } = useTemperatureColumnFilter(temperatureKeys);

  // Which bucket width the live selection wants (see pickBucketMs) — cheap
  // arithmetic, updates live every render so the ruler's *position* never
  // lags. The ladder has ~20 steps, so a continuous shrink/grow drag can
  // cross several of them per second — debounced below into settledBucketMs
  // before it's allowed to trigger the expensive full-domain rebuild, so
  // that rebuild fires once after dragging pauses instead of on every
  // intermediate frame (which was blocking the drag itself).
  const tempSpanMs = selectedRange ? selectedRange.end - selectedRange.start : 0;
  const liveBucketMs = pickBucketMs(tempSpanMs);
  const settledBucketMs = useDebouncedValue(liveBucketMs, 200);
  const domainSpanMs = domainStart != null && domainEnd != null ? domainEnd - domainStart : 0;
  const useDomainPrecompute =
    domainStart != null && domainEnd != null && canPrecomputeDomain(domainSpanMs, settledBucketMs);

  // The expensive per-row aggregation (scans every loaded row) — but
  // memoized purely on the *settled* resolution tier and the loaded
  // records, never on the live selection, so dragging the ruler is a cheap
  // slice below instead of a rescan; the resolution itself briefly stays
  // at its last-settled value while dragging fast, then sharpens once it
  // stops. Mirrors how the alarm chart's own bucket data is cached per
  // granularity tier. Only used when the tier is coarse enough for a
  // full-domain array to be a reasonable size (see canPrecomputeDomain);
  // for finer tiers — which by construction only apply to an
  // already-narrow selection — scanning the live window directly (below)
  // is cheap enough to stay fully live, no debounce needed.
  const domainBuckets = useMemo(() => {
    if (!useDomainPrecompute || domainStart == null || domainEnd == null) return null;
    return buildDomainBuckets(seriesByAnalysisId, { start: domainStart, end: domainEnd }, settledBucketMs);
  }, [seriesByAnalysisId, useDomainPrecompute, domainStart, domainEnd, settledBucketMs]);

  // Deliberately independent of enabledTempColumns — a filter toggle must
  // not re-trigger the aggregation above. Which columns actually get drawn
  // is a separate, cheap decision made where the data is consumed below.
  const temperatureSeries = useMemo((): TemperatureSeriesResult => {
    if (!selectedRange) return { points: [], raw: false, bucketMs: null };
    if (domainBuckets) {
      return {
        points: sliceDomainBuckets(domainBuckets, selectedRange, settledBucketMs),
        raw: false,
        bucketMs: settledBucketMs,
      };
    }
    return scanRawOrBucketed(seriesByAnalysisId, selectedRange, liveBucketMs);
  }, [selectedRange, domainBuckets, seriesByAnalysisId, settledBucketMs, liveBucketMs]);
  const temperaturePoints = temperatureSeries.points;

  const temperatureRange = useMemo(() => {
    let min = Infinity;
    let max = -Infinity;
    for (const point of temperaturePoints) {
      for (const key of enabledTempColumns) {
        const value = point.values[key];
        if (value !== null) {
          if (value < min) min = value;
          if (value > max) max = value;
        }
      }
    }
    return Number.isFinite(min) && Number.isFinite(max) ? paddedRange(min, max) : null;
  }, [temperaturePoints, enabledTempColumns]);

  // Points are positioned by real elapsed time, not array index — raw
  // samples can have uneven gaps, and a bucket at the window's edge can be
  // partial-width, so index-based spacing would misplace them.
  const timeToPct = (timeMs: number): number => {
    if (!selectedRange) return 0;
    const span = selectedRange.end - selectedRange.start;
    return span > 0 ? ((timeMs - selectedRange.start) / span) * 100 : 0;
  };

  const [tempHoverIndex, setTempHoverIndex] = useState<number | null>(null);

  const handleTempHover = (e: MouseEvent<HTMLDivElement>) => {
    if (temperaturePoints.length === 0 || !selectedRange) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const fraction = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const targetMs = selectedRange.start + fraction * (selectedRange.end - selectedRange.start);
    // Points aren't evenly spaced (raw samples can have gaps; a bucket at
    // the window's edge can be partial), so find the nearest one by actual
    // time instead of assuming a fixed pixel-per-point width.
    let index = 0;
    let bestDelta = Infinity;
    for (let i = 0; i < temperaturePoints.length; i++) {
      const delta = Math.abs(temperaturePoints[i].timeMs - targetMs);
      if (delta < bestDelta) {
        bestDelta = delta;
        index = i;
      }
    }
    setTempHoverIndex(index);
    const point = temperaturePoints[index];
    const lines = [
      point.label,
      ...Array.from(enabledTempColumns).map((key) => {
        const value = point.values[key];
        return `${labelByTemperatureKey.get(key) ?? key}: ${value === null ? "–" : `${formatTemp(value)}°C`}`;
      }),
    ];
    setHoverTooltip({ x: e.clientX, y: rect.top, text: lines, placement: "above" });
  };

  const clearTempHover = () => {
    setTempHoverIndex(null);
    setHoverTooltip(null);
  };

  const plotHeightPx = enableTemperatureOverlay ? OVERLAY_PLOT_HEIGHT_PX : PLOT_HEIGHT_PX;

  // Same fetch as the temperature panel — `prio` rides along on the same
  // per-row series (see nibeLogParser.ts) — so no extra IndexedDB read.
  const prioRuns = useMemo(
    () => (enableTemperatureOverlay ? buildPrioRuns(seriesByAnalysisId) : []),
    [enableTemperatureOverlay, seriesByAnalysisId]
  );
  const prioValues = useMemo(() => getPrioValues(prioRuns), [prioRuns]);
  const styleByPrioValue = useMemo(
    () => new Map(prioValues.map((value, i) => [value, getSeriesStyle(i)])),
    [prioValues]
  );
  const visiblePrioRuns = useMemo(() => {
    if (!selectedRange) return prioRuns;
    return clipPrioRuns(prioRuns, selectedRange.start, selectedRange.end);
  }, [prioRuns, selectedRange]);

  // Resampled to a fixed column budget so a segment is never sub-pixel
  // wide, no matter how often activity switches or how wide the ruler is
  // open — see downsamplePrioRuns.
  const prioSegments = useMemo(() => {
    if (!selectedRange) return [];
    return downsamplePrioRuns(visiblePrioRuns, selectedRange.start, selectedRange.end, PRIO_MAX_COLUMNS);
  }, [visiblePrioRuns, selectedRange]);

  const showPrioTooltip = (target: HTMLElement, segment: PrioDisplaySegment) => {
    if (segment.value === null) return;
    const rect = target.getBoundingClientRect();
    const lines = [
      segment.isMixed ? `Activity ${segment.value} (most of this segment)` : `Activity ${segment.value}`,
      `${PRIO_TIME_FORMAT.format(segment.startMs)} → ${PRIO_TIME_FORMAT.format(segment.endMs)} (${formatDuration(segment.endMs - segment.startMs)})`,
    ];
    if (segment.breakdown) {
      const total = segment.breakdown.reduce((sum, b) => sum + b.ms, 0);
      lines.push(
        segment.breakdown
          .map((b) => `${b.value}: ${Math.round((b.ms / total) * 100)}%`)
          .join(" · ")
      );
    }
    setHoverTooltip({ x: rect.left + rect.width / 2, y: rect.top, text: lines, placement: "above" });
  };

  return (
    <div className="relative w-full rounded-md border border-line bg-surface p-5">
      {showExpandLink && (
        <button
          type="button"
          onClick={openLargeView}
          disabled={deviceId == null}
          aria-label="Open large view in a new window"
          title="Open large view in a new window"
          className="group absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded border border-line text-muted outline-none transition-colors hover:border-cold hover:bg-cold-soft hover:text-cold focus-visible:ring-2 focus-visible:ring-cold disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-line disabled:hover:bg-transparent disabled:hover:text-muted"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-3.5 w-3.5 transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
          >
            <path d="M13.5 6H5.75A1.75 1.75 0 0 0 4 7.75v10.5c0 .966.784 1.75 1.75 1.75h10.5A1.75 1.75 0 0 0 18 18.25V10.5" />
            <path d="M9 15 21 3M21 3h-5.5M21 3v5.5" />
          </svg>
        </button>
      )}
      <div className={enableTemperatureOverlay ? "flex flex-col gap-6 lg:flex-row" : undefined}>
        {enableTemperatureOverlay && (
          <aside className="w-full flex-shrink-0 lg:w-64">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-mono text-[11px] uppercase tracking-wide text-muted">
                Temperature lines
                {temperatureColumns.length > 0 && (
                  <span>
                    {" "}
                    ({enabledTempColumns.size}/{temperatureColumns.length})
                  </span>
                )}
              </h3>
            </div>

            {temperatureColumns.length > 0 && (
              <div className="mt-1 flex items-center gap-3 font-mono text-[11px] uppercase tracking-wide">
                <button
                  type="button"
                  onClick={showAllTemp}
                  disabled={enabledTempColumns.size === temperatureColumns.length}
                  className="text-cold underline underline-offset-4 hover:text-hot disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
                >
                  Show all
                </button>
                <button
                  type="button"
                  onClick={hideAllTemp}
                  disabled={enabledTempColumns.size === 0}
                  className="text-cold underline underline-offset-4 hover:text-hot disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
                >
                  Hide all
                </button>
              </div>
            )}

            <div className="mt-2 flex flex-col gap-1 lg:max-h-[520px] lg:overflow-y-auto">
              {temperatureColumns.map((col, i) => {
                const style = getSeriesStyle(i);
                const enabled = isTempEnabled(col.key);
                return (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => toggleTemp(col.key)}
                    aria-pressed={enabled}
                    title={col.label}
                    className={`flex items-center gap-2 rounded-md border px-2 py-1.5 text-left font-mono text-[11px] transition-colors ${
                      enabled
                        ? "border-line bg-background text-foreground"
                        : "border-line/60 bg-transparent text-muted hover:border-line"
                    }`}
                  >
                    <svg width="16" height="8" className="flex-shrink-0" aria-hidden="true">
                      <line
                        x1="0"
                        y1="4"
                        x2="16"
                        y2="4"
                        stroke={enabled ? style.colorVar : "var(--line)"}
                        strokeWidth={2}
                        strokeDasharray={style.dashArray}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="truncate">{col.label}</span>
                  </button>
                );
              })}
            </div>

            {!temperatureLoading && temperatureColumns.length === 0 && (
              <p className="mt-2 text-xs text-muted">
                No temperature data stored for these logs yet. Re-upload them to include temperature
                lines.
              </p>
            )}
          </aside>
        )}

        <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center justify-between gap-2 pr-9">
        <h2 className="font-display text-lg font-black uppercase tracking-tight text-foreground">
          Alarms over time
        </h2>
        <div className="flex items-center gap-3 font-mono text-xs">
          <span
            title="Resolution follows the timeline ruler's selected range below"
            className="rounded border border-line px-2 py-1 uppercase tracking-wide text-muted"
          >
            By {granularityLabel(granularity)}
          </span>
          <button
            type="button"
            onClick={() => setShowTable((v) => !v)}
            className="uppercase tracking-wide text-cold underline underline-offset-4 hover:text-hot"
          >
            {showTable ? "Show chart" : "Show as table"}
          </button>
        </div>
      </div>

      {alarmCodeSummaries.length > 0 && (
        <div className="mt-4 border-t border-line pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-mono text-[11px] uppercase tracking-wide text-muted">
              Alarm codes{" "}
              <span className="text-muted">
                ({enabledCodes.size}/{alarmCodeSummaries.length} shown)
              </span>
            </p>
            <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-wide">
              <button
                type="button"
                onClick={showAll}
                disabled={enabledCodes.size === alarmCodeSummaries.length}
                className="text-cold underline underline-offset-4 hover:text-hot disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
              >
                Show all
              </button>
              <button
                type="button"
                onClick={hideAll}
                disabled={enabledCodes.size === 0}
                className="text-cold underline underline-offset-4 hover:text-hot disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
              >
                Hide all
              </button>
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {alarmCodeSummaries.map(({ code, count }) => {
              const enabled = isEnabled(code);
              const chipTooltipText = `${count} occurrence${count === 1 ? "" : "s"} of alarm ${code}`;
              const showChipTooltip = (target: HTMLElement) => {
                const rect = target.getBoundingClientRect();
                setHoverTooltip({
                  x: rect.left + rect.width / 2,
                  y: rect.bottom,
                  text: chipTooltipText,
                  placement: "below",
                });
              };
              return (
                <button
                  key={code}
                  type="button"
                  onClick={() => toggle(code)}
                  aria-pressed={enabled}
                  aria-label={chipTooltipText}
                  onMouseEnter={(e) => showChipTooltip(e.currentTarget)}
                  onMouseLeave={() => setHoverTooltip(null)}
                  onFocus={(e) => showChipTooltip(e.currentTarget)}
                  onBlur={() => setHoverTooltip(null)}
                  className={`flex items-center gap-1.5 rounded-full border px-2 py-1 font-mono text-[11px] uppercase tracking-wide transition-colors ${
                    enabled
                      ? "border-cold bg-cold-soft text-foreground"
                      : "border-line bg-surface text-muted hover:border-cold/50"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${
                      enabled ? "bg-cold shadow-[0_0_4px_var(--cold)]" : "bg-line"
                    }`}
                  />
                  {code}
                  <span className="text-muted">×{count}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {data.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No log files analyzed yet.</p>
      ) : alarmCodeSummaries.length === 0 ? (
        <p className="mt-6 text-sm text-muted">No alarms recorded in the analyzed logs.</p>
      ) : enabledCodes.size === 0 ? (
        <p className="mt-6 text-sm text-muted">
          All alarm codes are switched off. Turn one back on above to see it on the chart.
        </p>
      ) : showTable ? (
        <div className="mt-4 max-h-64 overflow-y-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead>
              <tr className="text-muted">
                <th className="py-1 pr-4 font-normal uppercase tracking-wide">Time</th>
                <th className="py-1 font-normal uppercase tracking-wide">Alarms</th>
              </tr>
            </thead>
            <tbody>
              {visibleData.map((point) => (
                <tr key={point.bucket} className="border-t border-line">
                  <td className="py-1 pr-4 text-foreground">{point.label}</td>
                  <td className="py-1 text-foreground">{point.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="mt-4 flex gap-2">
          <div
            className="flex flex-shrink-0 flex-col justify-between text-right font-mono text-[10px] text-muted"
            style={{ height: plotHeightPx }}
          >
            <span>{yMax}</span>
            <span>{Math.round(yMax / 2)}</span>
            <span>0</span>
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="flex w-full items-end border-b border-line"
              style={{ height: plotHeightPx, gap: barGapPx }}
            >
              {visibleData.map((point) => {
                const codesText = point.codes
                  .map((c) => (c.count > 1 ? `${c.code} ×${c.count}` : c.code))
                  .join(", ");
                const tooltipText =
                  point.count > 0 ? `${codesText} · ${point.label}` : `No alarms · ${point.label}`;
                return (
                  <div key={point.bucket} className="flex h-full min-w-0 flex-1 items-end justify-center">
                    <div
                      tabIndex={0}
                      role="img"
                      aria-label={tooltipText}
                      onMouseEnter={(e) =>
                        setHoverTooltip({ x: e.clientX, y: e.clientY, text: tooltipText, placement: "above" })
                      }
                      onMouseMove={(e) =>
                        setHoverTooltip({ x: e.clientX, y: e.clientY, text: tooltipText, placement: "above" })
                      }
                      onMouseLeave={() => setHoverTooltip(null)}
                      onFocus={(e) => {
                        const rect = e.currentTarget.getBoundingClientRect();
                        setHoverTooltip({
                          x: rect.left + rect.width / 2,
                          y: rect.top,
                          text: tooltipText,
                          placement: "above",
                        });
                      }}
                      onBlur={() => setHoverTooltip(null)}
                      className={`mx-auto w-full max-w-[24px] rounded-t-[4px] outline-none focus-visible:ring-2 focus-visible:ring-cold ${
                        point.count > 0 ? "bg-cold" : "bg-line"
                      }`}
                      style={{ height: barHeight(point.count, yMax, plotHeightPx) }}
                    />
                  </div>
                );
              })}
            </div>

            {/* In the large view, the x-axis labels and ruler are shared by
                all three panels (see the bottom of this component) instead
                of repeating under each one — that's most of the vertical
                space this layout needs to save. */}
            {!enableTemperatureOverlay && (
              <>
                <div className="mt-1 flex w-full">
                  {visibleData.map((point, index) => (
                    <div
                      key={point.bucket}
                      className="flex-1 text-center font-mono text-[10px] text-muted"
                      style={{ height: LABEL_ROW_PX }}
                    >
                      {index % labelStride === 0 ? point.label : ""}
                    </div>
                  ))}
                </div>

                {hasRuler && selectedRange && (
                  <TimelineRuler
                    domainStart={domainStart as number}
                    domainEnd={domainEnd as number}
                    start={selectedRange.start}
                    end={selectedRange.end}
                    minRangeMs={MIN_SELECT_RANGE_MS}
                    onChange={(start, end) => setSelectedRange({ start, end })}
                  />
                )}
              </>
            )}
          </div>
        </div>
      )}

      {enableTemperatureOverlay && (
        <div className="mt-4 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-black uppercase tracking-tight text-foreground">
              Temperatures
            </h2>
            {temperatureRange && (
              <span className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wide text-muted">
                <span
                  title="Resolution follows the timeline ruler's selected range below"
                  className="rounded border border-line px-2 py-1"
                >
                  {formatTemperatureResolution(temperatureSeries)}
                </span>
                °C
              </span>
            )}
          </div>

          {temperatureLoading ? (
            <p className="mt-3 text-sm text-muted">Loading temperature data…</p>
          ) : temperatureColumns.length === 0 ? (
            <p className="mt-3 text-sm text-muted">
              No temperature data stored for these logs. Re-upload them to include temperature charts.
            </p>
          ) : enabledTempColumns.size === 0 ? (
            <p className="mt-3 text-sm text-muted">
              All temperature lines are switched off. Turn one on in the panel on the left to see it
              on the chart.
            </p>
          ) : (
            <div className="mt-3 flex gap-2">
              <div
                className="flex flex-shrink-0 flex-col justify-between text-right font-mono text-[10px] text-muted"
                style={{ height: plotHeightPx }}
              >
                <span>{temperatureRange ? formatTemp(temperatureRange.max) : ""}</span>
                <span>
                  {temperatureRange ? formatTemp((temperatureRange.max + temperatureRange.min) / 2) : ""}
                </span>
                <span>{temperatureRange ? formatTemp(temperatureRange.min) : ""}</span>
              </div>
              <div className="min-w-0 flex-1">
                <div
                  className="relative w-full border-b border-line"
                  style={{ height: plotHeightPx }}
                  onMouseMove={handleTempHover}
                  onMouseLeave={clearTempHover}
                >
                  {temperatureRange && temperaturePoints.length > 0 && (
                    <svg
                      viewBox={`0 0 100 ${plotHeightPx}`}
                      preserveAspectRatio="none"
                      className="absolute inset-0 h-full w-full"
                      aria-hidden="true"
                    >
                      {Array.from(enabledTempColumns).map((key) => {
                        const style = styleByTemperatureKey.get(key);
                        if (!style) return null;
                        const points: LinePoint[] = temperaturePoints.map((point) => {
                          const value = point.values[key];
                          return {
                            x: timeToPct(point.timeMs),
                            y:
                              value === null
                                ? null
                                : plotHeightPx -
                                  ((value - temperatureRange.min) /
                                    (temperatureRange.max - temperatureRange.min)) *
                                    plotHeightPx,
                          };
                        });
                        return buildLineSegments(points).map((segment, si) => (
                          <polyline
                            key={`${key}-${si}`}
                            points={segment.map((p) => `${p.x},${p.y}`).join(" ")}
                            fill="none"
                            stroke={style.colorVar}
                            strokeWidth={2}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            strokeDasharray={style.dashArray}
                            vectorEffect="non-scaling-stroke"
                          />
                        ));
                      })}
                    </svg>
                  )}

                  {temperatureRange &&
                    Array.from(enabledTempColumns).map((key) => {
                      const style = styleByTemperatureKey.get(key);
                      if (!style) return null;
                      let lastIndex = -1;
                      for (let i = temperaturePoints.length - 1; i >= 0; i--) {
                        if (temperaturePoints[i].values[key] !== null) {
                          lastIndex = i;
                          break;
                        }
                      }
                      if (lastIndex === -1) return null;
                      const value = temperaturePoints[lastIndex].values[key] as number;
                      const xPct = timeToPct(temperaturePoints[lastIndex].timeMs);
                      const yPx =
                        plotHeightPx -
                        ((value - temperatureRange.min) / (temperatureRange.max - temperatureRange.min)) *
                          plotHeightPx;
                      return (
                        <span
                          key={key}
                          aria-hidden="true"
                          className="pointer-events-none absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-surface"
                          style={{ left: `${xPct}%`, top: yPx, backgroundColor: style.colorVar }}
                        />
                      );
                    })}

                  {tempHoverIndex !== null && temperaturePoints[tempHoverIndex] && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 h-full w-px bg-foreground/20"
                      style={{
                        left: `${timeToPct(temperaturePoints[tempHoverIndex].timeMs)}%`,
                      }}
                    />
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {enableTemperatureOverlay && (
        <div className="mt-4 border-t border-line pt-3">
          <h2 className="font-display text-lg font-black uppercase tracking-tight text-foreground">
            Activity
          </h2>

          {temperatureLoading ? (
            <p className="mt-3 text-sm text-muted">Loading activity data…</p>
          ) : prioValues.length === 0 ? (
            <p className="mt-3 text-sm text-muted">
              No activity data stored for these logs. Re-upload them to include the activity timeline.
            </p>
          ) : (
            <div
              className="relative mt-3 flex w-full overflow-hidden rounded-sm bg-line/30"
              style={{ height: PRIO_BAR_HEIGHT_PX }}
            >
              {selectedRange &&
                prioSegments.map((segment, i) => {
                  if (segment.value === null) return null;
                  const rangeSpan = selectedRange.end - selectedRange.start;
                  const widthPct =
                    rangeSpan > 0 ? ((segment.endMs - segment.startMs) / rangeSpan) * 100 : 0;
                  const style = styleByPrioValue.get(segment.value);
                  return (
                    <div
                      key={`${segment.startMs}-${i}`}
                      tabIndex={0}
                      role="img"
                      aria-label={`Activity ${segment.value}, ${PRIO_TIME_FORMAT.format(segment.startMs)} to ${PRIO_TIME_FORMAT.format(segment.endMs)}`}
                      onMouseEnter={(e) => showPrioTooltip(e.currentTarget, segment)}
                      onMouseMove={(e) => showPrioTooltip(e.currentTarget, segment)}
                      onMouseLeave={() => setHoverTooltip(null)}
                      onFocus={(e) => showPrioTooltip(e.currentTarget, segment)}
                      onBlur={() => setHoverTooltip(null)}
                      className="flex h-full items-center justify-center overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-hot"
                      style={{ width: `${widthPct}%`, backgroundColor: style?.colorVar }}
                    >
                      {widthPct > 3 && (
                        <span className="truncate px-1 font-mono text-[10px] font-bold text-white">
                          {segment.value}
                        </span>
                      )}
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {enableTemperatureOverlay && hasRuler && selectedRange && (
        <div className="mt-4 border-t border-line pt-3">
          <TimelineRuler
            domainStart={domainStart as number}
            domainEnd={domainEnd as number}
            start={selectedRange.start}
            end={selectedRange.end}
            minRangeMs={MIN_SELECT_RANGE_MS}
            onChange={(start, end) => setSelectedRange({ start, end })}
          />
        </div>
      )}
        </div>
      </div>

      {hoverTooltip && (
        <div
          className="pointer-events-none fixed z-50 rounded-md bg-panel px-2.5 py-1.5 font-mono text-xs text-panel-foreground shadow-lg"
          style={{
            left: hoverTooltip.x,
            top: hoverTooltip.y,
            transform:
              hoverTooltip.placement === "above"
                ? `translate(-50%, calc(-100% - ${TOOLTIP_GAP_PX}px))`
                : `translate(-50%, ${TOOLTIP_GAP_PX}px)`,
          }}
        >
          {Array.isArray(hoverTooltip.text) ? (
            <div className="flex flex-col gap-0.5">
              {hoverTooltip.text.map((line, i) => (
                <div key={i} className={`whitespace-nowrap ${i === 0 ? "text-panel-muted" : ""}`}>
                  {line}
                </div>
              ))}
            </div>
          ) : (
            <span className="whitespace-nowrap">{hoverTooltip.text}</span>
          )}
        </div>
      )}
    </div>
  );
}
