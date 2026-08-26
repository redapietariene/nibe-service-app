"use client";

import { useState, type Dispatch, type SetStateAction } from "react";

// Holds a value that resets to a freshly-computed default whenever `key`
// changes, but is otherwise freely controlled by the caller in between.
// Used for state that should track the current record set (e.g. the
// timeline ruler's selection, or its own zoom window) without resetting on
// every unrelated re-render.
export function useResetOnKeyChange<T>(
  key: string | null,
  makeDefault: () => T
): [T, Dispatch<SetStateAction<T>>] {
  const [storedKey, setStoredKey] = useState(key);
  const [value, setValue] = useState<T>(makeDefault);
  if (key !== storedKey) {
    setStoredKey(key);
    setValue(makeDefault());
  }
  return [value, setValue];
}
