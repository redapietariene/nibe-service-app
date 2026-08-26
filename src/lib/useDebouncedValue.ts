"use client";

import { useEffect, useState } from "react";

// Returns `value`, updated only after it stops changing for `delayMs`. Used
// to keep expensive derived work (e.g. rebuilding a multi-million-row
// cache) from re-running on every intermediate frame while a fast-changing
// input — like a ruler drag still in progress — is still in motion.
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs);
    return () => clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}
