"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";
import { useResetOnKeyChange } from "@/lib/useResetOnKeyChange";

interface TimelineRulerProps {
  domainStart: number;
  domainEnd: number;
  start: number;
  end: number;
  minRangeMs: number;
  onChange: (start: number, end: number) => void;
}

type DragMode = "move" | "resize-start" | "resize-end";

interface DragState {
  mode: DragMode;
  pointerId: number;
  trackWidth: number;
  originStart: number;
  originEnd: number;
  startX: number;
}

const TICK_COUNT = 6;
const READOUT_FORMAT: Intl.DateTimeFormatOptions = {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
};
const TICK_FORMAT_DATE: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };
const TICK_FORMAT_TIME: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false };
// Once the ruler is zoomed to under a day, date-only tick labels ("Aug 4"
// repeated six times) stop being useful — switch to time-of-day instead.
const TICK_FORMAT_THRESHOLD_MS = 24 * 60 * 60 * 1000;

// Extra span added on each side when zooming the ruler's view to the
// current selection, so the selection's edges aren't flush against the
// track edges (nothing left to grab there) and a little surrounding
// context stays visible.
const ZOOM_MARGIN_FRACTION = 0.2;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatDuration(ms: number): string {
  const minutes = ms / (1000 * 60);
  if (minutes < 90) return `${Math.max(1, Math.round(minutes))} min`;
  const hours = ms / (1000 * 60 * 60);
  if (hours < 36) return `${Math.round(hours)} h`;
  return `${Math.round(hours / 24)} d`;
}

export default function TimelineRuler({
  domainStart,
  domainEnd,
  start,
  end,
  minRangeMs,
  onChange,
}: TimelineRulerProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const pendingRef = useRef<{ start: number; end: number } | null>(null);
  const rafRef = useRef<number | null>(null);

  const domainSpan = Math.max(1, domainEnd - domainStart);
  const effectiveMinRange = Math.min(minRangeMs, domainSpan);

  // The ruler's own zoom window — the span of the domain the track
  // currently renders across its full width. Independent of the selected
  // range: this is what lets a selection be narrowed down to minutes even
  // when the analyzed period spans weeks (see zoomToSelection below).
  // Resets to the full domain whenever the underlying records change.
  const domainKey = `${domainStart}:${domainEnd}`;
  const [view, setView] = useResetOnKeyChange(domainKey, () => ({ start: domainStart, end: domainEnd }));

  const viewStart = clamp(view.start, domainStart, domainEnd);
  const viewEnd = clamp(view.end, domainStart, domainEnd);
  const viewSpan = Math.max(1, viewEnd - viewStart);
  const isZoomedOut = viewStart <= domainStart && viewEnd >= domainEnd;

  useEffect(
    () => () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    },
    []
  );

  const flush = useCallback(() => {
    rafRef.current = null;
    const pending = pendingRef.current;
    if (pending) onChange(pending.start, pending.end);
  }, [onChange]);

  const scheduleChange = useCallback(
    (nextStart: number, nextEnd: number) => {
      pendingRef.current = { start: nextStart, end: nextEnd };
      if (rafRef.current == null) rafRef.current = requestAnimationFrame(flush);
    },
    [flush]
  );

  const beginDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const mode = e.currentTarget.dataset.dragMode as DragMode | undefined;
    const track = trackRef.current;
    if (!mode || !track) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      mode,
      pointerId: e.pointerId,
      trackWidth: track.getBoundingClientRect().width,
      originStart: start,
      originEnd: end,
      startX: e.clientX,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId || drag.trackWidth <= 0) return;
    // Scaled by the current zoom window (viewSpan), not the full domain —
    // once zoomed in, the same pixel delta maps to a much smaller time
    // delta, which is what makes fine dragging possible.
    const deltaTime = ((e.clientX - drag.startX) / drag.trackWidth) * viewSpan;

    // Bounded by the current view, not the full domain: the track only has
    // pixels for what's currently zoomed in on, so dragging past its edge
    // would otherwise keep changing the selection while the handle — drawn
    // from a 0-100% clamp against the view — visibly freezes at the edge.
    // "Zoom out" is the way to reach further than the current view.
    if (drag.mode === "move") {
      const rangeLen = drag.originEnd - drag.originStart;
      let nextStart = drag.originStart + deltaTime;
      let nextEnd = drag.originEnd + deltaTime;
      if (nextStart < viewStart) {
        nextStart = viewStart;
        nextEnd = viewStart + rangeLen;
      }
      if (nextEnd > viewEnd) {
        nextEnd = viewEnd;
        nextStart = viewEnd - rangeLen;
      }
      scheduleChange(nextStart, nextEnd);
    } else if (drag.mode === "resize-start") {
      const nextStart = clamp(drag.originStart + deltaTime, viewStart, drag.originEnd - effectiveMinRange);
      scheduleChange(nextStart, drag.originEnd);
    } else {
      const nextEnd = clamp(drag.originEnd + deltaTime, drag.originStart + effectiveMinRange, viewEnd);
      scheduleChange(drag.originStart, nextEnd);
    }
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  };

  const nudge = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const which = e.currentTarget.dataset.dragMode as "resize-start" | "resize-end" | undefined;
    if (!which || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const step = (e.shiftKey ? 5 : 1) * effectiveMinRange;
    const dir = e.key === "ArrowRight" ? 1 : -1;

    // Bounded by the current view, not the full domain — same reasoning as
    // onPointerMove above, so keyboard nudging can't drift the selection
    // past what the ruler is currently showing either.
    if (which === "resize-start") {
      if (e.key === "Home") return onChange(viewStart, end);
      if (e.key === "End") return onChange(end - effectiveMinRange, end);
      onChange(clamp(start + dir * step, viewStart, end - effectiveMinRange), end);
    } else {
      if (e.key === "Home") return onChange(start, start + effectiveMinRange);
      if (e.key === "End") return onChange(start, viewEnd);
      onChange(start, clamp(end + dir * step, start + effectiveMinRange, viewEnd));
    }
  };

  const rawStartPct = ((start - viewStart) / viewSpan) * 100;
  const rawEndPct = ((end - viewStart) / viewSpan) * 100;
  const startPct = clamp(rawStartPct, 0, 100);
  const endPct = clamp(rawEndPct, 0, 100);
  const isFullRange = start <= domainStart && end >= domainEnd;

  const showFullRange = () => {
    onChange(domainStart, domainEnd);
    setView({ start: domainStart, end: domainEnd });
  };

  const zoomToSelection = () => {
    const selSpan = Math.max(effectiveMinRange, end - start);
    const margin = selSpan * ZOOM_MARGIN_FRACTION;
    setView({
      start: clamp(start - margin, domainStart, domainEnd),
      end: clamp(end + margin, domainStart, domainEnd),
    });
  };

  const zoomOut = () => setView({ start: domainStart, end: domainEnd });

  const ticks = useMemo(() => {
    const format = viewSpan < TICK_FORMAT_THRESHOLD_MS ? TICK_FORMAT_TIME : TICK_FORMAT_DATE;
    const list: { pct: number; label: string }[] = [];
    for (let i = 0; i <= TICK_COUNT; i++) {
      const t = viewStart + (viewSpan * i) / TICK_COUNT;
      list.push({
        pct: (i / TICK_COUNT) * 100,
        label: new Date(t).toLocaleString(undefined, format),
      });
    }
    return list;
  }, [viewStart, viewSpan]);

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-wide text-muted">
        <span className="normal-case tracking-normal text-foreground">
          {new Date(start).toLocaleString(undefined, READOUT_FORMAT)}
          <span className="mx-1.5 text-muted">&rarr;</span>
          {new Date(end).toLocaleString(undefined, READOUT_FORMAT)}
        </span>
        <span className="flex items-center gap-3">
          <button
            type="button"
            onClick={zoomToSelection}
            disabled={isFullRange}
            className="text-cold underline underline-offset-4 hover:text-hot disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
          >
            Zoom to selection
          </button>
          <button
            type="button"
            onClick={zoomOut}
            disabled={isZoomedOut}
            className="text-cold underline underline-offset-4 hover:text-hot disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
          >
            Zoom out
          </button>
          <button
            type="button"
            onClick={showFullRange}
            disabled={isFullRange}
            className="text-cold underline underline-offset-4 hover:text-hot disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
          >
            Show full range
          </button>
        </span>
      </div>

      <div
        ref={trackRef}
        className="relative mt-2 h-7 touch-none select-none overflow-hidden rounded-sm border border-line bg-line/40"
      >
        {ticks.map((tick, i) => (
          <div
            key={i}
            aria-hidden="true"
            className="absolute top-0 h-full w-px bg-line"
            style={{ left: `${tick.pct}%` }}
          />
        ))}

        <div
          data-drag-mode="move"
          onPointerDown={beginDrag}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          className="absolute top-0 h-full cursor-grab touch-none border-y-2 border-cold bg-cold-soft active:cursor-grabbing"
          style={{ left: `${startPct}%`, width: `${Math.max(0, endPct - startPct)}%` }}
        >
          {endPct - startPct > 12 && (
            <span className="pointer-events-none flex h-full items-center justify-center font-mono text-[10px] uppercase tracking-wide text-cold">
              {formatDuration(end - start)}
            </span>
          )}
        </div>

        <div
          role="slider"
          tabIndex={0}
          aria-label="Range start"
          aria-valuemin={viewStart}
          aria-valuemax={end - effectiveMinRange}
          aria-valuenow={start}
          data-drag-mode="resize-start"
          onPointerDown={beginDrag}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={nudge}
          className="absolute top-0 flex h-full w-3 -translate-x-1/2 touch-none cursor-ew-resize items-center justify-center gap-[2px] rounded-sm bg-cold outline-none focus-visible:ring-2 focus-visible:ring-hot"
          style={{ left: `${startPct}%` }}
        >
          <span className="h-3 w-px bg-cold-soft" />
          <span className="h-3 w-px bg-cold-soft" />
        </div>

        <div
          role="slider"
          tabIndex={0}
          aria-label="Range end"
          aria-valuemin={start + effectiveMinRange}
          aria-valuemax={viewEnd}
          aria-valuenow={end}
          data-drag-mode="resize-end"
          onPointerDown={beginDrag}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onLostPointerCapture={endDrag}
          onKeyDown={nudge}
          className="absolute top-0 flex h-full w-3 -translate-x-1/2 touch-none cursor-ew-resize items-center justify-center gap-[2px] rounded-sm bg-cold outline-none focus-visible:ring-2 focus-visible:ring-hot"
          style={{ left: `${endPct}%` }}
        >
          <span className="h-3 w-px bg-cold-soft" />
          <span className="h-3 w-px bg-cold-soft" />
        </div>
      </div>

      <div className="relative mt-1 h-4">
        {ticks.map((tick, i) => (
          <span
            key={i}
            className="absolute whitespace-nowrap font-mono text-[10px] text-muted first:translate-x-0 last:-translate-x-full [&:not(:first-child):not(:last-child)]:-translate-x-1/2"
            style={{ left: `${tick.pct}%` }}
          >
            {tick.label}
          </span>
        ))}
      </div>
    </div>
  );
}
