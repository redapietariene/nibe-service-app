// Fixed categorical hue order (--series-1..8 in globals.css), validated for
// CVD separation and contrast against this app's chart surface — see
// dataviz color-formula: 8 hues, fixed order, never cycled or reassigned by
// filter state. A device can report more than 8 real temperature columns,
// so columns past the 8th reuse a hue paired with a distinct dash pattern
// (composite encoding) rather than generating or cycling a 9th hue.
const HUE_COUNT = 8;
const DASH_PATTERNS: (string | undefined)[] = [undefined, "6 4", "2 3"];

export interface SeriesStyle {
  colorVar: string;
  dashArray?: string;
}

// `index` is the column's stable position (first-seen order across the
// device's logs) — never its position within the currently-enabled subset,
// so a series keeps its color/pattern as other series are toggled off.
export function getSeriesStyle(index: number): SeriesStyle {
  const hueSlot = (index % HUE_COUNT) + 1;
  const patternGroup = Math.floor(index / HUE_COUNT) % DASH_PATTERNS.length;
  return {
    colorVar: `var(--series-${hueSlot})`,
    dashArray: DASH_PATTERNS[patternGroup],
  };
}
