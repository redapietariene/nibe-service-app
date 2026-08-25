"use client";

import { useCallback, useEffect, useMemo, useRef } from "react";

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
const TICK_FORMAT: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" };

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatDuration(ms: number): string {
  const hours = ms / (1000 * 60 * 60);
  if (hours < 36) return `${Math.max(1, Math.round(hours))} h`;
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
    const deltaTime = ((e.clientX - drag.startX) / drag.trackWidth) * domainSpan;

    if (drag.mode === "move") {
      const rangeLen = drag.originEnd - drag.originStart;
      let nextStart = drag.originStart + deltaTime;
      let nextEnd = drag.originEnd + deltaTime;
      if (nextStart < domainStart) {
        nextStart = domainStart;
        nextEnd = domainStart + rangeLen;
      }
      if (nextEnd > domainEnd) {
        nextEnd = domainEnd;
        nextStart = domainEnd - rangeLen;
      }
      scheduleChange(nextStart, nextEnd);
    } else if (drag.mode === "resize-start") {
      const nextStart = clamp(drag.originStart + deltaTime, domainStart, drag.originEnd - effectiveMinRange);
      scheduleChange(nextStart, drag.originEnd);
    } else {
      const nextEnd = clamp(drag.originEnd + deltaTime, drag.originStart + effectiveMinRange, domainEnd);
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

    if (which === "resize-start") {
      if (e.key === "Home") return onChange(domainStart, end);
      if (e.key === "End") return onChange(end - effectiveMinRange, end);
      onChange(clamp(start + dir * step, domainStart, end - effectiveMinRange), end);
    } else {
      if (e.key === "Home") return onChange(start, start + effectiveMinRange);
      if (e.key === "End") return onChange(start, domainEnd);
      onChange(start, clamp(end + dir * step, start + effectiveMinRange, domainEnd));
    }
  };

  const startPct = ((start - domainStart) / domainSpan) * 100;
  const endPct = ((end - domainStart) / domainSpan) * 100;
  const isFullRange = start <= domainStart && end >= domainEnd;

  const ticks = useMemo(() => {
    const list: { pct: number; label: string }[] = [];
    for (let i = 0; i <= TICK_COUNT; i++) {
      const t = domainStart + (domainSpan * i) / TICK_COUNT;
      list.push({
        pct: (i / TICK_COUNT) * 100,
        label: new Date(t).toLocaleDateString(undefined, TICK_FORMAT),
      });
    }
    return list;
  }, [domainStart, domainSpan]);

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 font-mono text-[11px] uppercase tracking-wide text-muted">
        <span className="normal-case tracking-normal text-foreground">
          {new Date(start).toLocaleString(undefined, READOUT_FORMAT)}
          <span className="mx-1.5 text-muted">&rarr;</span>
          {new Date(end).toLocaleString(undefined, READOUT_FORMAT)}
        </span>
        <button
          type="button"
          onClick={() => onChange(domainStart, domainEnd)}
          disabled={isFullRange}
          className="text-cold underline underline-offset-4 hover:text-hot disabled:cursor-not-allowed disabled:text-muted disabled:no-underline"
        >
          Show full range
        </button>
      </div>

      <div
        ref={trackRef}
        className="relative mt-2 h-7 touch-none select-none rounded-sm border border-line bg-line/40"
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
          aria-valuemin={domainStart}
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
          aria-valuemax={domainEnd}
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
