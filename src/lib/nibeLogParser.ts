export interface NibeAlarm {
  code: string;
  firstSeen: string;
  lastSeen: string;
  count: number;
  startTimes: string[];
}

export interface AlarmCountBucket {
  bucket: string;
  count: number;
}

export interface NibeLogAnalysis {
  serialNumber: string | null;
  softwareVersion: string | null;
  dateFrom: string | null;
  dateTo: string | null;
  alarms: NibeAlarm[];
  alarmCountsByDay: AlarmCountBucket[];
  alarmCountsByHour: AlarmCountBucket[];
}

// Columnar rather than row-of-objects: one values array per column, indexed
// in parallel with `timestamps`, so charts can pull a single series without
// walking every row. `prio` rides along the same timestamps — it's the
// heat pump's current task ("Prio" column), not a temperature, but it's
// sampled on the same rows so there's no reason to duplicate the row walk.
export interface TemperatureSeries {
  columns: string[];
  timestamps: number[];
  values: (number | null)[][];
  prio: (string | null)[];
}

export interface NibeLogParseResult {
  analysis: NibeLogAnalysis;
  temperatureSeries: TemperatureSeries;
}

const TIMESTAMP_COLUMN = 0;
const NO_ALARM_VALUES = new Set(["0", "-"]);
const TEMPERATURE_UNIT = /\[°C\]/;

function parseTimestamp(raw: string): number | null {
  const ms = new Date(raw.replace(" ", "T")).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function parseNibeLog(text: string): NibeLogAnalysis {
  return parseNibeLogFull(text).analysis;
}

export function parseNibeLogFull(text: string): NibeLogParseResult {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);

  const emptyResult: NibeLogParseResult = {
    analysis: {
      serialNumber: null,
      softwareVersion: null,
      dateFrom: null,
      dateTo: null,
      alarms: [],
      alarmCountsByDay: [],
      alarmCountsByHour: [],
    },
    temperatureSeries: { columns: [], timestamps: [], values: [], prio: [] },
  };

  if (lines.length < 2) {
    return emptyResult;
  }

  const header = lines[0].split("\t");
  const larmIndex = header.indexOf("Larmnummer");
  const serialIndex = header.indexOf("Serienummer");
  const softwareIndex = header.indexOf("Mjukvaruversion");
  const prioIndex = header.indexOf("Prio");
  const temperatureColumnIndexes = header
    .map((label, index) => (TEMPERATURE_UNIT.test(label) ? index : -1))
    .filter((index) => index >= 0);

  const dataRows = lines.slice(1).map((line) => line.split("\t"));
  const firstRow = dataRows[0];
  const lastRow = dataRows[dataRows.length - 1];

  // Logs can start with placeholder rows where every column is "-" (device
  // hasn't reported a sample yet), so pull these from the first row that
  // actually has a value rather than assuming dataRows[0] is populated.
  const firstValueAt = (columnIndex: number): string | null => {
    if (columnIndex < 0) return null;
    for (const row of dataRows) {
      const value = row[columnIndex];
      if (value && value !== "-") return value;
    }
    return null;
  };

  // An alarm "occurrence" is counted when the alarm code changes to a new
  // non-empty value, not on every sample row it stays active for.
  const alarmsByCode = new Map<string, NibeAlarm>();
  const countsByDay = new Map<string, number>();
  const countsByHour = new Map<string, number>();
  let previousCode: string | null = null;

  const timestamps: number[] = [];
  const temperatureValues: (number | null)[][] = temperatureColumnIndexes.map(() => []);
  const prioValues: (string | null)[] = [];

  for (const row of dataRows) {
    const code = larmIndex >= 0 ? row[larmIndex] : undefined;
    const isAlarm = Boolean(code) && !NO_ALARM_VALUES.has(code as string);
    const isNewOccurrence = isAlarm && code !== previousCode;
    previousCode = isAlarm ? (code as string) : null;

    if (isNewOccurrence) {
      const timestamp = row[TIMESTAMP_COLUMN];
      const existing = alarmsByCode.get(code as string);
      if (existing) {
        existing.lastSeen = timestamp;
        existing.count += 1;
        existing.startTimes.push(timestamp);
      } else {
        alarmsByCode.set(code as string, {
          code: code as string,
          firstSeen: timestamp,
          lastSeen: timestamp,
          count: 1,
          startTimes: [timestamp],
        });
      }

      const dayBucket = timestamp.slice(0, 10);
      const hourBucket = `${timestamp.slice(0, 13)}:00`;
      countsByDay.set(dayBucket, (countsByDay.get(dayBucket) ?? 0) + 1);
      countsByHour.set(hourBucket, (countsByHour.get(hourBucket) ?? 0) + 1);
    }

    const parsedTimestamp = parseTimestamp(row[TIMESTAMP_COLUMN]);
    if (parsedTimestamp === null) continue;
    timestamps.push(parsedTimestamp);
    temperatureColumnIndexes.forEach((columnIndex, i) => {
      const raw = row[columnIndex];
      const value = raw && raw !== "-" ? Number.parseFloat(raw) : null;
      temperatureValues[i].push(value !== null && Number.isNaN(value) ? null : value);
    });
    const prioRaw = prioIndex >= 0 ? row[prioIndex] : undefined;
    prioValues.push(prioRaw && prioRaw !== "-" ? prioRaw : null);
  }

  const toSortedBuckets = (counts: Map<string, number>): AlarmCountBucket[] =>
    Array.from(counts.entries())
      .map(([bucket, count]) => ({ bucket, count }))
      .sort((a, b) => a.bucket.localeCompare(b.bucket));

  return {
    analysis: {
      serialNumber: firstValueAt(serialIndex),
      softwareVersion: firstValueAt(softwareIndex),
      dateFrom: firstRow[TIMESTAMP_COLUMN] ?? null,
      dateTo: lastRow[TIMESTAMP_COLUMN] ?? null,
      alarms: Array.from(alarmsByCode.values()),
      alarmCountsByDay: toSortedBuckets(countsByDay),
      alarmCountsByHour: toSortedBuckets(countsByHour),
    },
    temperatureSeries: {
      columns: temperatureColumnIndexes.map((index) => header[index]),
      timestamps,
      values: temperatureValues,
      prio: prioValues,
    },
  };
}
