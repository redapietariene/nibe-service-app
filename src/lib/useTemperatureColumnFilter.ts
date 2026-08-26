"use client";

import { useCallback, useMemo, useState } from "react";

const STORAGE_KEY = "nibe:disabledTemperatureColumns";

function readDisabledColumns(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? new Set(parsed.filter((value): value is string => typeof value === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

function writeDisabledColumns(columns: Set<string>) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(columns)));
}

interface TemperatureColumnFilter {
  enabledColumns: Set<string>;
  isEnabled: (key: string) => boolean;
  toggle: (key: string) => void;
  showAll: () => void;
  hideAll: () => void;
}

// Temperature lines are shown by default; switching one off hides it, and
// the choice is remembered in this browser the next time the app opens —
// same convention as the alarm code filter.
export function useTemperatureColumnFilter(keys: string[]): TemperatureColumnFilter {
  const [disabledColumns, setDisabledColumns] = useState<Set<string>>(() => readDisabledColumns());

  const toggle = useCallback((key: string) => {
    setDisabledColumns((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      writeDisabledColumns(next);
      return next;
    });
  }, []);

  const showAll = useCallback(() => {
    setDisabledColumns(new Set());
    writeDisabledColumns(new Set());
  }, []);

  const hideAll = useCallback(() => {
    const next = new Set(keys);
    setDisabledColumns(next);
    writeDisabledColumns(next);
  }, [keys]);

  const isEnabled = useCallback((key: string) => !disabledColumns.has(key), [disabledColumns]);

  const enabledColumns = useMemo(
    () => new Set(keys.filter((key) => !disabledColumns.has(key))),
    [keys, disabledColumns]
  );

  return { enabledColumns, isEnabled, toggle, showAll, hideAll };
}
