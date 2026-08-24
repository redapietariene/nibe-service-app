"use client";

import type { AnalysisRecord, Device } from "@/lib/db";

interface DeviceTabsProps {
  devices: Device[];
  records: AnalysisRecord[];
  activeDeviceId: number;
  onSelect: (deviceId: number) => void;
  onAddDevice: () => void;
}

export default function DeviceTabs({
  devices,
  records,
  activeDeviceId,
  onSelect,
  onAddDevice,
}: DeviceTabsProps) {
  const sortedDevices = [...devices].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  const activeDeviceHasLogs = records.some((r) => r.deviceId === activeDeviceId);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {sortedDevices.map((device, index) => {
        const active = device.id === activeDeviceId;
        return (
          <button
            key={device.id}
            type="button"
            onClick={() => device.id !== undefined && onSelect(device.id)}
            aria-pressed={active}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-xs font-bold uppercase tracking-wide transition-colors ${
              active
                ? "border-hot bg-hot-soft text-foreground"
                : "border-line bg-surface text-muted hover:border-hot/50"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                active ? "bg-hot shadow-[0_0_4px_var(--hot)]" : "bg-line"
              }`}
            />
            Device {index + 1}
          </button>
        );
      })}
      <button
        type="button"
        onClick={onAddDevice}
        disabled={!activeDeviceHasLogs}
        title={
          activeDeviceHasLogs
            ? "Add another device"
            : "Upload logs for this device before adding another"
        }
        className="flex items-center gap-1.5 rounded-full border border-dashed border-line px-3 py-1.5 font-mono text-xs uppercase tracking-wide text-muted transition-colors hover:border-hot hover:text-hot disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-line disabled:hover:text-muted"
      >
        + Add device
      </button>
    </div>
  );
}
