"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import AlarmChart from "./components/AlarmChart";
import AnalysisList from "./components/AnalysisList";
import DeviceTabs from "./components/DeviceTabs";
import FileUploader from "./components/FileUploader";
import HeatPumpInfo from "./components/HeatPumpInfo";
import Symptoms from "./components/Symptoms";
import {
  addDevice,
  clearDeviceAnalyses,
  deleteAnalysis,
  deleteDevice,
  getAnalyses,
  getDevices,
  updateAnalysisComment,
  type AnalysisRecord,
  type Device,
} from "@/lib/db";
import type { NibeLogAnalysis } from "@/lib/nibeLogParser";
import { deleteSymptomsForSerial } from "@/lib/symptoms";

const ACTIVE_DEVICE_KEY = "nibe:activeDeviceId";

export default function Home() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [records, setRecords] = useState<AnalysisRecord[]>([]);
  const [storedActiveDeviceId, setStoredActiveDeviceId] = useState<number | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(ACTIVE_DEVICE_KEY);
    return raw ? Number(raw) : null;
  });

  const loadDevices = useCallback(async () => {
    setDevices(await getDevices());
  }, []);

  const loadRecords = useCallback(async () => {
    setRecords(await getAnalyses());
  }, []);

  useEffect(() => {
    // Loading initial state from IndexedDB (an external store) on mount,
    // not deriving state from props/state — the sanctioned effect case.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadDevices();
    void loadRecords();
  }, [loadDevices, loadRecords]);

  const sortedDevices = [...devices].sort((a, b) => (a.id ?? 0) - (b.id ?? 0));
  const activeDeviceId =
    storedActiveDeviceId !== null && devices.some((d) => d.id === storedActiveDeviceId)
      ? storedActiveDeviceId
      : (sortedDevices[0]?.id ?? null);
  const deviceRecords =
    activeDeviceId === null ? [] : records.filter((r) => r.deviceId === activeDeviceId);
  const activeSerialNumber =
    (deviceRecords[0]?.result as NibeLogAnalysis | undefined)?.serialNumber ?? null;

  const selectDevice = (id: number) => {
    setStoredActiveDeviceId(id);
    window.localStorage.setItem(ACTIVE_DEVICE_KEY, String(id));
  };

  const handleAddDevice = async () => {
    const newId = await addDevice();
    await loadDevices();
    selectDevice(newId);
  };

  const handleDeleteDevice = async (deviceId: number) => {
    if (devices.length <= 1) return;
    if (
      !window.confirm(
        "Delete this device and all its uploaded log analyses? This cannot be undone.",
      )
    )
      return;
    const deviceSerial = (
      records.find((r) => r.deviceId === deviceId)?.result as NibeLogAnalysis | undefined
    )?.serialNumber;
    if (deviceSerial) await deleteSymptomsForSerial(deviceSerial);
    await deleteDevice(deviceId);
    await loadDevices();
    await loadRecords();
  };

  const handleClearDeviceLogs = async () => {
    if (activeDeviceId === null) return;
    if (!window.confirm("Delete all uploaded log analyses for this device? This cannot be undone.")) return;
    await clearDeviceAnalyses(activeDeviceId);
    await loadRecords();
  };

  const handleDeleteLog = async (id: number) => {
    if (!window.confirm("Delete this log analysis? This cannot be undone.")) return;
    await deleteAnalysis(id);
    await loadRecords();
  };

  const handleCommentChange = async (id: number, comment: string) => {
    await updateAnalysisComment(id, comment);
    await loadRecords();
  };

  return (
    <div className="flex w-full flex-col gap-10">
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
            Log workspace
          </p>
          <h2 className="mt-1 font-display text-2xl font-black uppercase tracking-tight text-foreground">
            Upload &amp; review
          </h2>
        </div>
        <Link
          href="/tasks"
          className="mt-1 justify-self-end font-mono text-xs uppercase tracking-wide text-cold underline underline-offset-4 hover:text-hot"
        >
          Tasks →
        </Link>
      </div>

      {activeDeviceId !== null && (
        <section className="flex flex-col gap-4">
          <DeviceTabs
            devices={devices}
            records={records}
            activeDeviceId={activeDeviceId}
            onSelect={selectDevice}
            onAddDevice={handleAddDevice}
            onDeleteDevice={handleDeleteDevice}
          />
          <div>
            <FileUploader deviceId={activeDeviceId} onAnalyzed={loadRecords} />
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={handleClearDeviceLogs}
                disabled={deviceRecords.length === 0}
                className="font-mono text-xs uppercase tracking-wide text-hot underline underline-offset-4 hover:opacity-80 disabled:cursor-not-allowed disabled:text-muted disabled:no-underline disabled:opacity-100"
              >
                Clear all logs
              </button>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <HeatPumpInfo records={deviceRecords} />
        <Symptoms serialNumber={activeSerialNumber} />
      </div>
      <AlarmChart records={deviceRecords} />
      <AnalysisList
        records={deviceRecords}
        onDelete={handleDeleteLog}
        onCommentChange={handleCommentChange}
      />
    </div>
  );
}
