# Known issues

Findings from a code review of the alarm-chart filter/tooltip feature
(`chart-ux-improve`, commits `226d22c`/`f3b5f24` vs `master`). Filed for
later — not yet fixed.

- [ ] **`src/lib/useAlarmCodeFilter.ts:22`** — `writeDisabledCodes()` has no
      try/catch around `localStorage.setItem`, unlike the read side. If the
      write throws (Safari private mode, quota exceeded, a privacy
      extension), it throws during a state update with no ErrorBoundary
      anywhere in the app — the first filter click blanks the whole page.

- [ ] **`src/lib/useAlarmCodeFilter.ts:43`** — `toggle()` runs the
      `localStorage` write inside the functional `setState` updater, which
      React requires to be pure. React can invoke that updater more than
      once (StrictMode double-invoke, discarded renders in concurrent
      mode), so the persisted value can desync from the committed state.
      Fix: move the write into a `useEffect` keyed on `disabledCodes`.

- [ ] **`src/app/components/AlarmChart.tsx:268`** — `hoverTooltip` never
      clears if the hovered bar unmounts without a `mouseleave` firing
      (e.g. switching "by hour"/"by day"/table view, or toggling a chip
      while hovering). The tooltip keeps showing stale label/codes over
      the new chart state — misleading when diagnosing alarms.

- [ ] **`src/app/components/AlarmChart.tsx:227`** — `onMouseMove` calls
      `setHoverTooltip` on every pixel of movement, not just when the
      hovered bucket changes. With thousands of hour-granularity bars this
      re-renders the whole chart dozens of times/sec, undercutting the
      "fast hover tooltip" goal. Fix: gate the update on `point.bucket`
      changing.

- [ ] **`src/lib/alarmChartData.ts:78`** — `combineAlarmBuckets` now
      recomputes buckets from `alarms[].startTimes`, leaving
      `nibeLogParser.ts`'s `alarmCountsByDay`/`alarmCountsByHour`
      computation dead code that still runs on every log upload — wasted
      work, and a future edit to one counting path won't be caught as out
      of sync with the other.
