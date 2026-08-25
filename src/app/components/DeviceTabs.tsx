"use client";

import type { AnalysisRecord, Device } from "@/lib/db";

interface DeviceTabsProps {
  devices: Device[];
  records: AnalysisRecord[];
  activeDeviceId: number;
  onSelect: (deviceId: number) => void;
  onAddDevice: () => void;
  onDeleteDevice: (deviceId: number) => void;
}

export default function DeviceTabs({
  devices,
  records,
  activeDeviceId,
  onSelect,
  onAddDevice,
  onDeleteDevice,
}: DeviceTabsProps) {
  const sortedDevices = [...devices].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  const activeDeviceHasLogs = records.some((r) => r.deviceId === activeDeviceId);
  const canDeleteDevice = sortedDevices.length > 1;

  return (
    <div className="flex flex-wrap items-center gap-2">
      {sortedDevices.map((device, index) => {
        const active = device.id === activeDeviceId;
        return (
          <div
            key={device.id}
            className={`flex items-center gap-1 rounded-full border py-1 pl-3 pr-1 font-mono text-xs font-bold uppercase tracking-wide transition-colors ${
              active
                ? "border-hot bg-hot-soft text-foreground"
                : "border-line bg-surface text-muted hover:border-hot/50"
            }`}
          >
            <button
              type="button"
              onClick={() => device.id !== undefined && onSelect(device.id)}
              aria-pressed={active}
              className="flex items-center gap-1.5 py-0.5"
            >
              <span
                aria-hidden="true"
                className={`h-1.5 w-1.5 rounded-full ${
                  active ? "bg-hot shadow-[0_0_4px_var(--hot)]" : "bg-line"
                }`}
              />
              Device {index + 1}
            </button>
            <button
              type="button"
              onClick={() => device.id !== undefined && onDeleteDevice(device.id)}
              disabled={!canDeleteDevice}
              aria-label={`Delete device ${index + 1}`}
              title={
                canDeleteDevice
                  ? `Delete device ${index + 1} and its logs`
                  : "At least one device must remain"
              }
              className="rounded-full px-1.5 text-sm leading-none text-muted transition-colors hover:text-hot disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:text-muted"
            >
              ×
            </button>
          </div>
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
