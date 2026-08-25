"use client";

import { useMemo, useState } from "react";
import type { AnalysisRecord } from "@/lib/db";
import {
  bucketStartMs,
  combineAlarmBuckets,
  getAlarmCodeSummary,
  getRecordsTimeRange,
  type AlarmChartGranularity,
} from "@/lib/alarmChartData";
import { useAlarmCodeFilter } from "@/lib/useAlarmCodeFilter";
import TimelineRuler from "@/app/components/TimelineRuler";

interface AlarmChartProps {
  records: AnalysisRecord[];
  // False inside the standalone /chart/[deviceId] view itself, so it can't
  // open another copy of itself.
  showExpandLink?: boolean;
}

const PLOT_HEIGHT_PX = 200;
const LABEL_ROW_PX = 24;
const MAX_X_LABELS = 10;
const TOOLTIP_GAP_PX = 10;
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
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

function barHeight(count: number, yMax: number): number {
  if (count <= 0) return yMax > 0 ? 2 : 0;
  return Math.max(2, Math.round((count / yMax) * PLOT_HEIGHT_PX));
}

interface HoverTooltip {
  x: number;
  y: number;
  text: string;
  placement: "above" | "below";
}

export default function AlarmChart({ records, showExpandLink = true }: AlarmChartProps) {
  const [granularity, setGranularity] = useState<AlarmChartGranularity>("day");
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

  const data = useMemo(
    () => combineAlarmBuckets(records, granularity, enabledCodes),
    [records, granularity, enabledCodes]
  );

  const recordsRange = useMemo(() => getRecordsTimeRange(records), [records]);
  const domainStart = recordsRange?.start.getTime() ?? null;
  const domainEnd = recordsRange?.end.getTime() ?? null;
  const domainKey = domainStart != null && domainEnd != null ? `${domainStart}:${domainEnd}` : null;

  // The ruler defaults to (and resets to) the full analyzed period whenever
  // the underlying records change, but survives granularity/code toggles.
  const [rangeKey, setRangeKey] = useState<string | null>(null);
  const [selectedRange, setSelectedRange] = useState<{ start: number; end: number } | null>(null);
  if (domainKey !== rangeKey) {
    setRangeKey(domainKey);
    setSelectedRange(domainStart != null && domainEnd != null ? { start: domainStart, end: domainEnd } : null);
  }

  const stepMs = granularity === "day" ? DAY_MS : HOUR_MS;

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
      <div className="flex flex-wrap items-center justify-between gap-2 pr-9">
        <h2 className="font-display text-lg font-black uppercase tracking-tight text-foreground">
          Alarms over time
        </h2>
        <div className="flex items-center gap-3 font-mono text-xs">
          <div className="flex overflow-hidden rounded border border-line">
            <button
              type="button"
              onClick={() => setGranularity("day")}
              aria-pressed={granularity === "day"}
              className={`px-2 py-1 uppercase tracking-wide ${
                granularity === "day" ? "bg-panel text-panel-foreground" : "text-muted"
              }`}
            >
              By day
            </button>
            <button
              type="button"
              onClick={() => setGranularity("hour")}
              aria-pressed={granularity === "hour"}
              className={`border-l border-line px-2 py-1 uppercase tracking-wide ${
                granularity === "hour" ? "bg-panel text-panel-foreground" : "text-muted"
              }`}
            >
              By hour
            </button>
          </div>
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
            style={{ height: PLOT_HEIGHT_PX }}
          >
            <span>{yMax}</span>
            <span>{Math.round(yMax / 2)}</span>
            <span>0</span>
          </div>
          <div className="min-w-0 flex-1">
            <div
              className="flex w-full items-end border-b border-line"
              style={{ height: PLOT_HEIGHT_PX, gap: barGapPx }}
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
                      style={{ height: barHeight(point.count, yMax) }}
                    />
                  </div>
                );
              })}
            </div>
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
                minRangeMs={stepMs}
                onChange={(start, end) => setSelectedRange({ start, end })}
              />
            )}
          </div>
        </div>
      )}

      {hoverTooltip && (
        <div
          className="pointer-events-none fixed z-50 whitespace-nowrap rounded-md bg-panel px-2.5 py-1.5 font-mono text-xs text-panel-foreground shadow-lg"
          style={{
            left: hoverTooltip.x,
            top: hoverTooltip.y,
            transform:
              hoverTooltip.placement === "above"
                ? `translate(-50%, calc(-100% - ${TOOLTIP_GAP_PX}px))`
                : `translate(-50%, ${TOOLTIP_GAP_PX}px)`,
          }}
        >
          {hoverTooltip.text}
        </div>
      )}
    </div>
  );
}
