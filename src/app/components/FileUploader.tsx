"use client";

import { useRef, useState } from "react";
import { getAnalyses, saveAnalysis, saveTemperatureSeries } from "@/lib/db";
import { parseNibeLogFull, type NibeLogAnalysis, type TemperatureSeries } from "@/lib/nibeLogParser";

interface FileUploaderProps {
  deviceId: number;
  onAnalyzed: () => void;
}

const MAX_TOTAL_BYTES = 500 * 1024 * 1024;

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// Each device tab can only hold logs from one heat pump. If this device
// already has records, their serial number wins; otherwise the most common
// serial number among the newly parsed files establishes it.
function pickTargetSerial(
  existingSerials: (string | null)[],
  parsedSerials: (string | null)[],
): string | null {
  const existing = existingSerials.find((s): s is string => Boolean(s));
  if (existing) return existing;

  const counts = new Map<string, number>();
  for (const serial of parsedSerials) {
    if (!serial) continue;
    counts.set(serial, (counts.get(serial) ?? 0) + 1);
  }

  let best: string | null = null;
  let bestCount = 0;
  for (const [serial, count] of counts) {
    if (count > bestCount) {
      best = serial;
      bestCount = count;
    }
  }
  return best;
}

export default function FileUploader({ deviceId, onAnalyzed }: FileUploaderProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [excludedNotice, setExcludedNotice] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const resetInput = () => {
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleFiles = (fileList: FileList | null) => {
    const selected = Array.from(fileList ?? []);
    if (selected.length === 0) return;

    const totalSize = selected.reduce((sum, f) => sum + f.size, 0);
    if (totalSize > MAX_TOTAL_BYTES) {
      setError(
        `The selected files total ${formatMb(totalSize)}, which is over the 500 MB upload limit. Please select fewer or smaller files and try again.`,
      );
      setFiles([]);
      resetInput();
      return;
    }

    setFiles(selected);
    setError(null);
    setExcludedNotice(null);
  };

  const handleOk = async () => {
    if (files.length === 0) return;
    setIsSaving(true);
    setError(null);
    setExcludedNotice(null);

    const parsed: { file: File; result: NibeLogAnalysis; temperatureSeries: TemperatureSeries }[] =
      [];
    const failed: string[] = [];
    for (const file of files) {
      try {
        const text = await file.text();
        const { analysis, temperatureSeries } = parseNibeLogFull(text);
        parsed.push({ file, result: analysis, temperatureSeries });
      } catch (err) {
        console.error(`Failed to analyze ${file.name}:`, err);
        failed.push(file.name);
      }
    }

    const existing = (await getAnalyses()).filter((r) => r.deviceId === deviceId);
    const targetSerial = pickTargetSerial(
      existing.map((r) => (r.result as NibeLogAnalysis).serialNumber),
      parsed.map(({ result }) => result.serialNumber),
    );

    const excluded: string[] = [];
    for (const { file, result, temperatureSeries } of parsed) {
      if (targetSerial && result.serialNumber && result.serialNumber !== targetSerial) {
        excluded.push(file.name);
        continue;
      }
      const analysisId = await saveAnalysis({
        deviceId,
        fileName: file.name,
        uploadedAt: new Date().toISOString(),
        result,
      });
      await saveTemperatureSeries({ analysisId, ...temperatureSeries });
    }

    setFiles([]);
    resetInput();
    setIsSaving(false);
    if (failed.length > 0) {
      setError(
        `Could not analyze ${failed.length === 1 ? "this file" : "these files"}: ${failed.join(", ")}. Please check they're valid Nibe log exports.`,
      );
    }
    if (excluded.length > 0) {
      setExcludedNotice(
        `A device tab can only hold logs from one heat pump. ${
          excluded.length === 1 ? "This log belongs" : "These logs belong"
        } to a different heat pump, so ${
          excluded.length === 1 ? "it has" : "they have"
        } not been analyzed and won't appear in the chart or list below: ${excluded.join(", ")}. Add another device tab to analyze it separately.`,
      );
    }
    onAnalyzed();
  };

  return (
    <div className="w-full">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        className={`flex w-full cursor-pointer flex-col justify-center gap-2 rounded-md border-2 border-dashed p-10 text-center transition-colors ${
          isDragging ? "border-hot bg-hot-soft" : "border-line bg-surface"
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".csv,.txt"
          multiple
          className="hidden"
          onChange={(e) => handleFiles(e.target.files)}
        />
        {files.length > 0 ? (
          <ul className="w-full text-left font-mono text-xs text-muted">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="truncate">
                {f.name} ({formatMb(f.size)})
              </li>
            ))}
          </ul>
        ) : (
          <p className="w-full text-sm text-muted">
            Drag and drop log files here, or click to browse (up to 500 MB total)
          </p>
        )}
      </div>

      {error && <p className="mt-2 text-sm text-hot">{error}</p>}
      {excludedNotice && <p className="mt-2 text-sm text-hot">{excludedNotice}</p>}

      <button
        type="button"
        disabled={files.length === 0 || isSaving}
        onClick={handleOk}
        className="mt-4 rounded-md bg-hot px-5 py-2.5 font-mono text-xs font-bold uppercase tracking-wide text-white transition-colors hover:bg-hot/90 disabled:cursor-not-allowed disabled:bg-line disabled:text-muted"
      >
        {isSaving ? "Analyzing…" : "OK"}
      </button>
    </div>
  );
}
