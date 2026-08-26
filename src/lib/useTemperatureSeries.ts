"use client";

import { useEffect, useState } from "react";
import { getTemperatureSeries, type AnalysisRecord, type TemperatureSeriesRecord } from "@/lib/db";

interface TemperatureSeriesState {
  seriesByAnalysisId: Map<number, TemperatureSeriesRecord>;
  loading: boolean;
}

// Loaded on demand from its own IndexedDB store (see db.ts) rather than
// alongside `records`, so the alarm chart's data load never has to pull
// full per-row temperature series with it.
export function useTemperatureSeries(records: AnalysisRecord[]): TemperatureSeriesState {
  const ids = records
    .map((r) => r.id)
    .filter((id): id is number => id !== undefined)
    .sort((a, b) => a - b);
  const idsKey = ids.join(",");

  // `loadedIdsKey` tracks which fetch the current `seriesByAnalysisId`
  // belongs to, so `loading` can be derived instead of set imperatively —
  // it's true whenever a fetch for the current `records` is still in flight.
  const [{ loadedIdsKey, seriesByAnalysisId }, setResult] = useState<{
    loadedIdsKey: string;
    seriesByAnalysisId: Map<number, TemperatureSeriesRecord>;
  }>({ loadedIdsKey: "", seriesByAnalysisId: new Map() });

  useEffect(() => {
    let cancelled = false;

    void Promise.all(ids.map((id) => getTemperatureSeries(id))).then((results) => {
      if (cancelled) return;
      const map = new Map<number, TemperatureSeriesRecord>();
      ids.forEach((id, i) => {
        const series = results[i];
        if (series) map.set(id, series);
      });
      setResult({ loadedIdsKey: idsKey, seriesByAnalysisId: map });
    });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey]);

  return { seriesByAnalysisId, loading: loadedIdsKey !== idsKey };
}
