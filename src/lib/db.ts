const DB_NAME = "nibe-service-app";
const DB_VERSION = 4;
const STORE_NAME = "analyses";
const DEVICES_STORE = "devices";
const TEMPERATURE_STORE = "temperatureSeries";

export interface AnalysisRecord {
  id?: number;
  deviceId: number;
  fileName: string;
  uploadedAt: string;
  result: unknown;
  comment?: string;
}

export interface Device {
  id?: number;
  createdAt: string;
}

// Kept in its own store, separate from `analyses`, so that loading the
// alarm-chart list (getAnalyses, which reads every record) never has to
// pull full per-row temperature data along with it.
export interface TemperatureSeriesRecord {
  analysisId: number;
  columns: string[];
  timestamps: number[];
  values: (number | null)[][];
  // Optional because records saved before the priority timeline shipped
  // don't have it — those logs need re-uploading to back-fill it.
  prio?: (string | null)[];
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = request.result;
      const tx = request.transaction!;

      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(DEVICES_STORE)) {
        db.createObjectStore(DEVICES_STORE, { keyPath: "id", autoIncrement: true });
      }
      if (!db.objectStoreNames.contains(TEMPERATURE_STORE)) {
        db.createObjectStore(TEMPERATURE_STORE, { keyPath: "analysisId" });
      }

      // Devices didn't exist before v2 — give every pre-existing analysis a
      // home ("Device 1") and make sure at least one device always exists,
      // even on a fresh install with no analyses yet.
      if (event.oldVersion < 2) {
        const devicesStore = tx.objectStore(DEVICES_STORE);
        const addDeviceRequest = devicesStore.add({ createdAt: new Date().toISOString() });
        addDeviceRequest.onsuccess = () => {
          const defaultDeviceId = addDeviceRequest.result as number;
          const analysesStore = tx.objectStore(STORE_NAME);
          const cursorRequest = analysesStore.openCursor();
          cursorRequest.onsuccess = () => {
            const cursor = cursorRequest.result;
            if (!cursor) return;
            const record = cursor.value as AnalysisRecord;
            if (record.deviceId === undefined) {
              cursor.update({ ...record, deviceId: defaultDeviceId });
            }
            cursor.continue();
          };
        };
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getDevices(): Promise<Device[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEVICES_STORE, "readonly");
    const request = tx.objectStore(DEVICES_STORE).getAll();
    request.onsuccess = () => resolve(request.result as Device[]);
    request.onerror = () => reject(request.error);
  });
}

export async function addDevice(): Promise<number> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEVICES_STORE, "readwrite");
    const request = tx.objectStore(DEVICES_STORE).add({ createdAt: new Date().toISOString() });
    request.onsuccess = () => resolve(request.result as number);
    request.onerror = () => reject(request.error);
  });
}

export async function clearDeviceAnalyses(deviceId: number): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const cursorRequest = store.openCursor();
    cursorRequest.onsuccess = () => {
      const cursor = cursorRequest.result;
      if (!cursor) {
        resolve();
        return;
      }
      const record = cursor.value as AnalysisRecord;
      if (record.deviceId === deviceId) {
        cursor.delete();
        if (record.id !== undefined) void deleteTemperatureSeries(record.id);
      }
      cursor.continue();
    };
    cursorRequest.onerror = () => reject(cursorRequest.error);
  });
}

export async function deleteDevice(deviceId: number): Promise<void> {
  await clearDeviceAnalyses(deviceId);
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DEVICES_STORE, "readwrite");
    const request = tx.objectStore(DEVICES_STORE).delete(deviceId);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function saveTemperatureSeries(record: TemperatureSeriesRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TEMPERATURE_STORE, "readwrite");
    const request = tx.objectStore(TEMPERATURE_STORE).put(record);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function getTemperatureSeries(
  analysisId: number,
): Promise<TemperatureSeriesRecord | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TEMPERATURE_STORE, "readonly");
    const request = tx.objectStore(TEMPERATURE_STORE).get(analysisId);
    request.onsuccess = () => resolve(request.result as TemperatureSeriesRecord | undefined);
    request.onerror = () => reject(request.error);
  });
}

async function deleteTemperatureSeries(analysisId: number): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TEMPERATURE_STORE, "readwrite");
    const request = tx.objectStore(TEMPERATURE_STORE).delete(analysisId);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

export async function saveAnalysis(record: Omit<AnalysisRecord, "id">): Promise<number> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const request = tx.objectStore(STORE_NAME).add(record);
    request.onsuccess = () => resolve(request.result as number);
    request.onerror = () => reject(request.error);
  });
}

export async function getAnalyses(): Promise<AnalysisRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => resolve(request.result as AnalysisRecord[]);
    request.onerror = () => reject(request.error);
  });
}

export async function getAnalysis(id: number): Promise<AnalysisRecord | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result as AnalysisRecord | undefined);
    request.onerror = () => reject(request.error);
  });
}

export async function updateAnalysisComment(id: number, comment: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const getRequest = store.get(id);
    getRequest.onsuccess = () => {
      const record = getRequest.result as AnalysisRecord | undefined;
      if (!record) {
        resolve();
        return;
      }
      const putRequest = store.put({ ...record, comment });
      putRequest.onsuccess = () => resolve();
      putRequest.onerror = () => reject(putRequest.error);
    };
    getRequest.onerror = () => reject(getRequest.error);
  });
}

export async function deleteAnalysis(id: number): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const request = tx.objectStore(STORE_NAME).delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  await deleteTemperatureSeries(id);
}

export async function clearAllAnalyses(): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const request = tx.objectStore(STORE_NAME).clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
  const tx = db.transaction(TEMPERATURE_STORE, "readwrite");
  await new Promise<void>((resolve, reject) => {
    const request = tx.objectStore(TEMPERATURE_STORE).clear();
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}
