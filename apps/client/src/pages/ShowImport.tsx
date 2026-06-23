import { useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Check, FileSpreadsheet, Loader2, Plus, Save, Trash2, Upload } from "lucide-react";
import { useAuth } from "../AuthContext";
import { SavedToast } from "../components/SavedToast";

type ShowStatus = "QUOTE" | "CONFIRMED" | "CANCELLED";
type ScheduleItemType = "load in" | "load out" | "show" | "prep";

type CsvRow = {
  id: string;
  values: string[];
  groupId: string | null;
  importedShowId?: string;
};

type MappingKey =
  | "ignore"
  | "showTitle"
  | "clientName"
  | "clientEmail"
  | "clientPhone"
  | "venueName"
  | "locationText"
  | "status"
  | "itemType"
  | "startDate"
  | "startTime"
  | "startDateTime"
  | "endDate"
  | "endTime"
  | "endDateTime"
  | "laborRate"
  | "notes"
  | "subtotal"
  | "discount";

type ImportDraft = {
  fileName: string;
  savedAt: string;
  headers: string[];
  rows: CsvRow[];
  mapping: Record<string, MappingKey>;
  defaultStatus: ShowStatus;
  defaultLaborRateId: string;
};

type LaborRate = {
  id: string;
  name: string;
};

type Venue = {
  id: string;
  name: string;
};

type Client = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  phone: string | null;
};

type SpreadsheetSheet = {
  name: string;
  rows: string[][];
};

const storageKey = "wsl.showImportDraft.v1";

const emptyDraft: ImportDraft = {
  fileName: "",
  savedAt: "",
  headers: [],
  rows: [],
  mapping: {},
  defaultStatus: "QUOTE",
  defaultLaborRateId: "",
};

const mappingOptions: Array<{ value: MappingKey; label: string }> = [
  { value: "ignore", label: "Ignore" },
  { value: "showTitle", label: "Show name" },
  { value: "clientName", label: "Client name" },
  { value: "clientEmail", label: "Client email" },
  { value: "clientPhone", label: "Client phone" },
  { value: "venueName", label: "Venue" },
  { value: "locationText", label: "Location text" },
  { value: "status", label: "Status" },
  { value: "itemType", label: "Schedule type" },
  { value: "startDate", label: "Start date" },
  { value: "startTime", label: "Start time" },
  { value: "startDateTime", label: "Start date/time" },
  { value: "endDate", label: "End date" },
  { value: "endTime", label: "End time" },
  { value: "endDateTime", label: "End date/time" },
  { value: "laborRate", label: "Labor rate" },
  { value: "notes", label: "Notes" },
  { value: "subtotal", label: "Subtotal" },
  { value: "discount", label: "Discount %" },
];

function fieldClass() {
  return "mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition focus:border-white/45";
}

function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (char === "\"") {
      if (inQuotes && next === "\"") {
        cell += "\"";
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === "," && !inQuotes) {
      row.push(cell.trim());
      cell = "";
      continue;
    }

    if ((char === "\n" || char === "\r") && !inQuotes) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row);
      row = [];
      cell = "";
      continue;
    }

    cell += char;
  }

  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function uint16(data: Uint8Array, offset: number) {
  return data[offset] | (data[offset + 1] << 8);
}

function uint32(data: Uint8Array, offset: number) {
  return (data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24)) >>> 0;
}

async function inflateRaw(data: Uint8Array) {
  if (!("DecompressionStream" in window)) {
    throw new Error("This browser cannot decompress ODS files.");
  }

  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readZipText(file: File, targetName: string) {
  const data = new Uint8Array(await file.arrayBuffer());
  let endOfCentralDirectory = -1;
  const minOffset = Math.max(0, data.length - 66000);

  for (let offset = data.length - 22; offset >= minOffset; offset -= 1) {
    if (uint32(data, offset) === 0x06054b50) {
      endOfCentralDirectory = offset;
      break;
    }
  }

  if (endOfCentralDirectory < 0) throw new Error("Could not read the ODS file.");

  const entryCount = uint16(data, endOfCentralDirectory + 10);
  let centralOffset = uint32(data, endOfCentralDirectory + 16);
  const decoder = new TextDecoder();

  for (let entryIndex = 0; entryIndex < entryCount; entryIndex += 1) {
    if (uint32(data, centralOffset) !== 0x02014b50) break;

    const compressionMethod = uint16(data, centralOffset + 10);
    const compressedSize = uint32(data, centralOffset + 20);
    const nameLength = uint16(data, centralOffset + 28);
    const extraLength = uint16(data, centralOffset + 30);
    const commentLength = uint16(data, centralOffset + 32);
    const localHeaderOffset = uint32(data, centralOffset + 42);
    const name = decoder.decode(data.slice(centralOffset + 46, centralOffset + 46 + nameLength));

    if (name === targetName) {
      if (uint32(data, localHeaderOffset) !== 0x04034b50) {
        throw new Error("Could not read the ODS file contents.");
      }

      const localNameLength = uint16(data, localHeaderOffset + 26);
      const localExtraLength = uint16(data, localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localNameLength + localExtraLength;
      const compressed = data.slice(dataStart, dataStart + compressedSize);
      const uncompressed = compressionMethod === 0
        ? compressed
        : compressionMethod === 8
          ? await inflateRaw(compressed)
          : null;

      if (!uncompressed) throw new Error("This ODS compression type is not supported.");
      return decoder.decode(uncompressed);
    }

    centralOffset += 46 + nameLength + extraLength + commentLength;
  }

  throw new Error("The ODS file does not contain content.xml.");
}

function xmlAttr(element: Element, localName: string) {
  for (const attr of Array.from(element.attributes)) {
    if (attr.localName === localName || attr.name.endsWith(`:${localName}`)) return attr.value;
  }

  return "";
}

function xmlChildren(element: Element, localName: string) {
  return Array.from(element.children).filter((child) => child.localName === localName || child.nodeName.endsWith(`:${localName}`));
}

function odsCellValue(cell: Element) {
  const dateValue = xmlAttr(cell, "date-value");
  const timeValue = xmlAttr(cell, "time-value");
  if (dateValue) {
    if (dateValue.includes("T")) return dateValue;

    const normalizedTime = normalizeTimeText(timeValue);
    return normalizedTime ? `${dateValue} ${normalizedTime}` : dateValue;
  }

  if (timeValue) return normalizeTimeText(timeValue);

  const typedValue = xmlAttr(cell, "string-value") || xmlAttr(cell, "value") || xmlAttr(cell, "boolean-value");
  if (typedValue) return typedValue;

  return Array.from(cell.getElementsByTagName("text:p"))
    .map((node) => node.textContent?.trim() ?? "")
    .filter(Boolean)
    .join("\n");
}

function trimTrailingEmptyCells(row: string[]) {
  const next = [...row];
  while (next.length > 0 && !next[next.length - 1]) next.pop();
  return next;
}

async function parseOds(file: File): Promise<SpreadsheetSheet[]> {
  const xml = await readZipText(file, "content.xml");
  const document = new DOMParser().parseFromString(xml, "application/xml");
  const parserError = document.getElementsByTagName("parsererror")[0];
  if (parserError) throw new Error("Could not parse the ODS file.");

  const tables = Array.from(document.getElementsByTagName("table:table"));
  const sheetElements = tables.length > 0
    ? tables
    : Array.from(document.getElementsByTagNameNS("*", "table"));

  return sheetElements.map((sheet, sheetIndex) => {
    const rows: string[][] = [];
    const rowElements = xmlChildren(sheet, "table-row");

    for (const rowElement of rowElements) {
      const row: string[] = [];
      const rowRepeat = Math.min(Number(xmlAttr(rowElement, "number-rows-repeated")) || 1, 1000);

      for (const cell of xmlChildren(rowElement, "table-cell")) {
        const value = odsCellValue(cell);
        const repeat = Math.min(Number(xmlAttr(cell, "number-columns-repeated")) || 1, value ? 200 : Math.max(1, 200 - row.length));

        for (let index = 0; index < repeat && row.length < 200; index += 1) {
          row.push(value);
        }
      }

      const trimmed = trimTrailingEmptyCells(row);
      if (trimmed.some(Boolean)) {
        for (let index = 0; index < rowRepeat; index += 1) rows.push(trimmed);
      }
    }

    return {
      name: xmlAttr(sheet, "name") || `Sheet ${sheetIndex + 1}`,
      rows,
    };
  }).filter((sheet) => sheet.rows.length > 0);
}

function inferMapping(header: string): MappingKey {
  const normalized = header.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (/(show|event).*(name|title)|title/.test(normalized)) return "showTitle";
  if (/client|customer|contact/.test(normalized) && /email/.test(normalized)) return "clientEmail";
  if (/client|customer|contact/.test(normalized) && /phone|mobile|cell/.test(normalized)) return "clientPhone";
  if (/client|customer|contact/.test(normalized) && /name/.test(normalized)) return "clientName";
  if (/venue/.test(normalized)) return "venueName";
  if (/location|address/.test(normalized)) return "locationText";
  if (/status/.test(normalized)) return "status";
  if (/(type|line|item)/.test(normalized)) return "itemType";
  if (/start.*date.*time|date.*time|start/.test(normalized) && /time/.test(normalized)) return "startDateTime";
  if (/end.*date.*time|out.*date.*time/.test(normalized)) return "endDateTime";
  if (/start.*date|date/.test(normalized)) return "startDate";
  if (/start.*time|time in|in time/.test(normalized)) return "startTime";
  if (/end.*date|out.*date/.test(normalized)) return "endDate";
  if (/end.*time|time out|out time/.test(normalized)) return "endTime";
  if (/rate|labor/.test(normalized)) return "laborRate";
  if (/note|description/.test(normalized)) return "notes";
  if (/subtotal|price|cost/.test(normalized)) return "subtotal";
  if (/discount/.test(normalized)) return "discount";
  return "ignore";
}

function valueFor(row: CsvRow, draft: ImportDraft, key: MappingKey) {
  const columnIndex = draft.headers.findIndex((_, index) => draft.mapping[String(index)] === key);
  return columnIndex >= 0 ? row.values[columnIndex]?.trim() ?? "" : "";
}

function normalizeStatus(value: string, fallback: ShowStatus): ShowStatus {
  const normalized = value.trim().toUpperCase();
  if (normalized === "CONFIRMED" || normalized === "BOOKED") return "CONFIRMED";
  if (normalized === "CANCELLED" || normalized === "CANCELED") return "CANCELLED";
  if (normalized === "QUOTE" || normalized === "QUOTED" || normalized === "NEW") return "QUOTE";
  return fallback;
}

function normalizeItemType(value: string): ScheduleItemType {
  const normalized = value.toLowerCase();
  if (/load\s*out|strike|out\b/.test(normalized)) return "load out";
  if (/load\s*in|loud\s*in|setup|in\b/.test(normalized)) return "load in";
  if (/prep|shop/.test(normalized)) return "prep";
  return "show";
}

function dateFromSpreadsheetSerial(value: string) {
  const serial = Number(value);
  if (!Number.isFinite(serial) || serial < 20000 || serial > 80000) return "";

  const wholeDays = Math.floor(serial);
  const date = new Date(Date.UTC(1899, 11, 30 + wholeDays));
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function timeFromSpreadsheetSerial(value: string) {
  const serial = Number(value);
  if (!Number.isFinite(serial)) return "";

  const fraction = serial >= 1 ? serial - Math.floor(serial) : serial;
  if (fraction <= 0 || fraction >= 1) return "";

  const totalMinutes = Math.round(fraction * 24 * 60) % (24 * 60);
  const hours = Math.floor(totalMinutes / 60) % 24;
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function normalizeDateText(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";

  const serialDate = dateFromSpreadsheetSerial(trimmed);
  if (serialDate) return serialDate;

  const isoDate = trimmed.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  if (isoDate) return isoDate;

  return trimmed;
}

function normalizeTimeText(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return "";

  const serialTime = timeFromSpreadsheetSerial(trimmed);
  if (serialTime) return serialTime;

  const odsDuration = trimmed.match(/^-?P(?:\d+D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/i);
  if (odsDuration) {
    const hours = Number(odsDuration[1] ?? 0);
    const minutes = Number(odsDuration[2] ?? 0);
    const seconds = Number(odsDuration[3] ?? 0);
    const totalMinutes = Math.round((hours * 60) + minutes + (seconds / 60)) % (24 * 60);
    const normalizedHours = Math.floor(totalMinutes / 60);
    const normalizedMinutes = totalMinutes % 60;
    return `${String(normalizedHours).padStart(2, "0")}:${String(normalizedMinutes).padStart(2, "0")}`;
  }

  const timeFromDateTime = trimmed.match(/(?:T|\s)(\d{1,2}:\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/);
  if (timeFromDateTime) return timeFromDateTime[1];

  return trimmed;
}

function toDateTime(dateValue: string, timeValue: string, dateTimeValue: string) {
  const directText = dateTimeValue.trim();
  if (directText) {
    const serialDate = dateFromSpreadsheetSerial(directText);
    const serialTime = timeFromSpreadsheetSerial(directText);
    const normalizedDirect = serialDate ? `${serialDate} ${serialTime || "00:00"}` : directText;
    const parsed = new Date(normalizedDirect);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString();
  }

  const date = normalizeDateText(dateValue);
  if (!date) return null;

  const time = normalizeTimeText(timeValue);
  const combined = time ? `${date} ${time}` : `${date} 00:00`;
  const parsed = new Date(combined);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function addDaysToDateText(dateValue: string, days: number) {
  const date = normalizeDateText(dateValue);
  if (!date) return "";

  const parsed = new Date(`${date} 00:00`);
  if (Number.isNaN(parsed.getTime())) return date;

  parsed.setDate(parsed.getDate() + days);
  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function dateTextFromIso(value: string) {
  if (!value) return "";

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";

  const year = parsed.getFullYear();
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const day = String(parsed.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function endDateTimeForRow(row: CsvRow, draft: ImportDraft) {
  const endDateTime = valueFor(row, draft, "endDateTime");
  const endDate = valueFor(row, draft, "endDate");
  const endTime = valueFor(row, draft, "endTime");

  if (!endDateTime.trim() && !endDate.trim() && !endTime.trim()) return null;

  if (endDateTime.trim() || endDate.trim()) return toDateTime(endDate, endTime, endDateTime);

  const startDateTime = toDateTime(
    valueFor(row, draft, "startDate"),
    valueFor(row, draft, "startTime"),
    valueFor(row, draft, "startDateTime")
  );
  const startDate = valueFor(row, draft, "startDate") || dateTextFromIso(startDateTime ?? "");
  const sameDayEndDateTime = toDateTime(startDate, endTime, "");

  if (startDateTime && sameDayEndDateTime && new Date(sameDayEndDateTime) < new Date(startDateTime)) {
    return toDateTime(addDaysToDateText(startDate, 1), endTime, "");
  }

  return sameDayEndDateTime;
}

function formatClientName(client: Client) {
  return [client.first_name, client.last_name].filter(Boolean).join(" ").trim() || client.company_name || client.email || "";
}

function splitClientName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return {
    first_name: parts[0] ?? "",
    last_name: parts.length > 1 ? parts.slice(1).join(" ") : "",
  };
}

function moneyToCents(value: string) {
  const amount = Number(value.replace(/[$,]/g, ""));
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) : null;
}

function numberFromText(value: string) {
  const amount = Number(value.replace("%", ""));
  return Number.isFinite(amount) ? amount : 0;
}

function displayCell(value: string) {
  return value || "—";
}

function uniqueGroupName(baseName: string, rows: CsvRow[]) {
  const normalizedBaseName = baseName.trim();
  const existingNames = new Set(rows.map((row) => row.groupId).filter(Boolean));
  if (!existingNames.has(normalizedBaseName)) return normalizedBaseName;

  let suffix = 2;
  let nextName = `${normalizedBaseName} (${suffix})`;
  while (existingNames.has(nextName)) {
    suffix += 1;
    nextName = `${normalizedBaseName} (${suffix})`;
  }

  return nextName;
}

export default function ShowImportPage() {
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [draft, setDraft] = useState<ImportDraft>(emptyDraft);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  const [laborRates, setLaborRates] = useState<LaborRate[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [odsFileName, setOdsFileName] = useState("");
  const [odsSheets, setOdsSheets] = useState<SpreadsheetSheet[]>([]);
  const [selectedOdsSheet, setSelectedOdsSheet] = useState("");
  const [parsingFile, setParsingFile] = useState(false);
  const [loadingLookups, setLoadingLookups] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) navigate("/login", { replace: true });
  }, [authLoading, navigate, user]);

  useEffect(() => {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return;

    try {
      const parsed = JSON.parse(raw) as ImportDraft;
      setDraft({
        ...emptyDraft,
        ...parsed,
        rows: Array.isArray(parsed.rows) ? parsed.rows : [],
        headers: Array.isArray(parsed.headers) ? parsed.headers : [],
        mapping: parsed.mapping && typeof parsed.mapping === "object" ? parsed.mapping : {},
      });
    } catch {
      window.localStorage.removeItem(storageKey);
    }
  }, []);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadLookups() {
      setLoadingLookups(true);
      try {
        const [ratesRes, venuesRes, clientsRes] = await Promise.all([
          fetch("/api/labor-rates", { credentials: "include" }),
          fetch("/api/venues", { credentials: "include" }),
          fetch("/api/clients", { credentials: "include" }),
        ]);
        const [ratesData, venuesData, clientsData] = await Promise.all([
          ratesRes.json().catch(() => ({})),
          venuesRes.json().catch(() => ({})),
          clientsRes.json().catch(() => ({})),
        ]);

        if (!cancelled) {
          setLaborRates(ratesData.labor_rates ?? []);
          setVenues(venuesData.venues ?? []);
          setClients(clientsData.clients ?? []);
        }
      } catch {
        if (!cancelled) setError("Unable to load venue, client, and labor rate options.");
      } finally {
        if (!cancelled) setLoadingLookups(false);
      }
    }

    void loadLookups();

    return () => {
      cancelled = true;
    };
  }, [authLoading, user]);

  useEffect(() => {
    const savedAt = new Date().toISOString();
    const nextDraft = { ...draft, savedAt };
    window.localStorage.setItem(storageKey, JSON.stringify(nextDraft));
  }, [draft]);

  useEffect(() => {
    if (!savedMessage) return;
    const timer = window.setTimeout(() => setSavedMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [savedMessage]);

  const groupedRows = useMemo(() => {
    const groups = new Map<string, CsvRow[]>();
    for (const row of draft.rows) {
      if (!row.groupId) continue;
      groups.set(row.groupId, [...(groups.get(row.groupId) ?? []), row]);
    }
    return [...groups.entries()].map(([id, rows]) => ({ id, rows }));
  }, [draft.rows]);

  const ungroupedCount = draft.rows.filter((row) => !row.groupId).length;
  const selectedRows = draft.rows.filter((row) => selectedRowIds.includes(row.id));

  function loadRowsIntoDraft(fileName: string, parsedRows: string[][], successMessage: string) {
    if (parsedRows.length < 2) {
      setError("That sheet needs a header row and at least one data row.");
      return;
    }

    const longestRowLength = Math.max(...parsedRows.map((row) => row.length));
    const headers = Array.from({ length: longestRowLength }, (_, index) => parsedRows[0][index] || `Column ${index + 1}`);
    const rows = parsedRows.slice(1).map((values, index) => ({
      id: `${Date.now()}-${index}`,
      values: headers.map((_, valueIndex) => values[valueIndex] ?? ""),
      groupId: null,
    }));

    setDraft({
      ...emptyDraft,
      fileName,
      headers,
      rows,
      mapping: Object.fromEntries(headers.map((header, index) => [String(index), inferMapping(header)])),
      savedAt: new Date().toISOString(),
    });
    setSelectedRowIds([]);
    setSavedMessage(successMessage);
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setOdsSheets([]);
    setSelectedOdsSheet("");
    setOdsFileName("");
    setParsingFile(true);

    try {
      if (file.name.toLowerCase().endsWith(".ods") || file.type === "application/vnd.oasis.opendocument.spreadsheet") {
        const sheets = await parseOds(file);
        if (sheets.length === 0) {
          setError("No readable sheets were found in that ODS file.");
          return;
        }

        setOdsFileName(file.name);
        setOdsSheets(sheets);
        setSelectedOdsSheet(sheets[0]?.name ?? "");
        setSavedMessage(`Found ${sheets.length} sheet${sheets.length === 1 ? "" : "s"} in ${file.name}.`);
        return;
      }

      const text = await file.text();
      loadRowsIntoDraft(file.name, parseCsv(text), "CSV loaded and draft saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not import that file.");
    } finally {
      setParsingFile(false);
    }
  }

  function loadSelectedOdsSheet() {
    const sheet = odsSheets.find((item) => item.name === selectedOdsSheet);
    if (!sheet) {
      setError("Choose a sheet to import.");
      return;
    }

    setError(null);
    loadRowsIntoDraft(`${odsFileName} - ${sheet.name}`, sheet.rows, `${sheet.name} loaded and draft saved.`);
  }

  function updateMapping(columnIndex: number, value: MappingKey) {
    setDraft((current) => ({
      ...current,
      mapping: {
        ...current.mapping,
        [String(columnIndex)]: value,
      },
    }));
  }

  function toggleRow(rowId: string) {
    setSelectedRowIds((current) => (
      current.includes(rowId)
        ? current.filter((id) => id !== rowId)
        : [...current, rowId]
    ));
  }

  function createGroup() {
    if (selectedRowIds.length === 0) return;
    const firstRow = selectedRows[0];
    const fallbackName = firstRow ? valueFor(firstRow, draft, "showTitle") || `Imported show ${groupedRows.length + 1}` : `Imported show ${groupedRows.length + 1}`;
    const requestedGroupName = (groupName.trim() || fallbackName).trim();

    setDraft((current) => {
      const nextGroupId = uniqueGroupName(requestedGroupName, current.rows);
      return {
        ...current,
        rows: current.rows.map((row) => (
          selectedRowIds.includes(row.id) ? { ...row, groupId: nextGroupId } : row
        )),
      };
    });
    setSelectedRowIds([]);
    setGroupName("");
    setSavedMessage("Rows grouped into one show.");
  }

  function clearGroup(groupId: string) {
    setDraft((current) => ({
      ...current,
      rows: current.rows.map((row) => (
        row.groupId === groupId ? { ...row, groupId: null, importedShowId: undefined } : row
      )),
    }));
  }

  function clearDraft() {
    if (!window.confirm("Clear this saved import draft?")) return;
    window.localStorage.removeItem(storageKey);
    setDraft(emptyDraft);
    setSelectedRowIds([]);
    setGroupName("");
    setOdsFileName("");
    setOdsSheets([]);
    setSelectedOdsSheet("");
  }

  function laborRateIdFor(row: CsvRow) {
    const mappedRate = valueFor(row, draft, "laborRate").toLowerCase();
    if (mappedRate) {
      const match = laborRates.find((rate) => rate.name.toLowerCase() === mappedRate);
      if (match) return match.id;
    }
    return draft.defaultLaborRateId;
  }

  function venueFor(rows: CsvRow[]) {
    const venueName = valueFor(rows[0], draft, "venueName");
    const match = venues.find((venue) => venue.name.toLowerCase() === venueName.toLowerCase());
    return {
      venueId: match?.id ?? "",
      locationText: venueName || valueFor(rows[0], draft, "locationText"),
    };
  }

  async function clientIdFor(rows: CsvRow[], knownClients: Client[]) {
    const firstRow = rows[0];
    const clientName = valueFor(firstRow, draft, "clientName").trim();
    const clientEmail = valueFor(firstRow, draft, "clientEmail").trim().toLowerCase();
    const clientPhone = valueFor(firstRow, draft, "clientPhone").trim();
    const normalizedName = clientName.toLowerCase();

    if (!clientName && !clientEmail) return "";

    const existing = knownClients.find((client) => {
      const existingEmail = client.email?.toLowerCase() ?? "";
      const existingName = formatClientName(client).toLowerCase();
      return (clientEmail && existingEmail === clientEmail) || (normalizedName && existingName === normalizedName);
    });

    if (existing) return existing.id;

    const splitName = splitClientName(clientName || clientEmail.split("@")[0] || "Imported");
    const res = await fetch("/api/clients", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...splitName,
        email: clientEmail,
        phone: clientPhone,
      }),
    });
    const data = await res.json().catch(() => ({}));

    if (!res.ok || !data.client?.id) {
      throw new Error(clientName ? `Could not create client ${clientName}.` : "Could not create imported client.");
    }

    knownClients.push(data.client);
    setClients((current) => {
      const withoutDuplicate = current.filter((client) => client.id !== data.client.id);
      return [...withoutDuplicate, data.client].sort((a, b) => formatClientName(a).localeCompare(formatClientName(b)));
    });

    return data.client.id as string;
  }

  async function publishGroups() {
    const pendingGroups = groupedRows.filter((group) => !group.rows.every((row) => row.importedShowId));
    if (pendingGroups.length === 0) return;

    setPublishing(true);
    setError(null);

    try {
      const knownClients = [...clients];

      for (const group of pendingGroups) {
        const firstRow = group.rows[0];
        const title = group.id;
        const status = normalizeStatus(valueFor(firstRow, draft, "status"), draft.defaultStatus);
        const { venueId, locationText } = venueFor(group.rows);
        const clientId = await clientIdFor(group.rows, knownClients);
        const clientUserIds = clientId ? [clientId] : [];
        const subtotalOverrideCents = moneyToCents(valueFor(firstRow, draft, "subtotal"));
        const discountPercent = numberFromText(valueFor(firstRow, draft, "discount"));

        const createRes = await fetch("/api/shows", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            status,
            venue_id: venueId,
            location_text: locationText,
            client_user_ids: clientUserIds,
          }),
        });
        const createData = await createRes.json().catch(() => ({}));

        if (!createRes.ok || !createData.show?.id) {
          throw new Error(`Could not create ${title}.`);
        }

        const showId = createData.show.id as string;
        const scheduleItems = group.rows.map((row) => ({
          id: null,
          item_type: normalizeItemType(valueFor(row, draft, "itemType")),
          starts_at: toDateTime(
            valueFor(row, draft, "startDate"),
            valueFor(row, draft, "startTime"),
            valueFor(row, draft, "startDateTime")
          ),
          ends_at: endDateTimeForRow(row, draft),
          labor_rate_id: laborRateIdFor(row),
          selected_labor_bonus_ids: [],
          notes: valueFor(row, draft, "notes"),
        }));

        const patchRes = await fetch(`/api/shows/${showId}`, {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title,
            status,
            venue_id: venueId,
            location_text: locationText,
            client_user_ids: clientUserIds,
            parameters: {},
            subtotal_override_cents: subtotalOverrideCents,
            discount_percent: discountPercent,
            schedule_items: scheduleItems,
            labor_entries: [],
            show_equipment_items: [],
          }),
        });
        const patchData = await patchRes.json().catch(() => ({}));

        if (!patchRes.ok && patchData.error === "google_calendar_sync_failed" && patchData.show?.id) {
          setDraft((current) => ({
            ...current,
            rows: current.rows.map((row) => (
              row.groupId === group.id ? { ...row, importedShowId: showId } : row
            )),
          }));
          setError(`Imported ${title} and saved its schedule, but Google Calendar sync failed.`);
          continue;
        }

        if (!patchRes.ok) {
          const reason = typeof patchData.error === "string" ? ` (${patchData.error})` : "";
          throw new Error(`Created ${title}, but could not save its schedule${reason}.`);
        }

        setDraft((current) => ({
          ...current,
          rows: current.rows.map((row) => (
            row.groupId === group.id ? { ...row, importedShowId: showId } : row
          )),
        }));
      }

      setSavedMessage("Imported groups published as shows.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish imported shows.");
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-4 pb-12 pt-28 text-white md:px-6">
      <main className="mx-auto max-w-7xl">
        <SavedToast message={savedMessage} />

        <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <Link to="/upcoming-shows" className="mb-4 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
              <ArrowLeft className="h-4 w-4" />
              Shows
            </Link>
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <h1 className="text-3xl font-semibold md:text-4xl">Import Shows</h1>
            <p className="mt-2 max-w-2xl text-sm text-white/70">
              Map spreadsheet columns, group multiple schedule lines into one show, and publish when the rows are ready.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 md:justify-end">
            <label className={`inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 ${parsingFile ? "cursor-not-allowed opacity-60" : "cursor-pointer"}`}>
              {parsingFile ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
              Upload CSV or ODS
              <input type="file" accept=".csv,.ods,text/csv,application/vnd.oasis.opendocument.spreadsheet" className="sr-only" onChange={importFile} disabled={parsingFile} />
            </label>
            <button
              type="button"
              onClick={clearDraft}
              disabled={draft.rows.length === 0}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-300/25 bg-red-500/10 px-3 py-2 text-sm text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              Clear
            </button>
          </div>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            {error}
          </div>
        )}

        <section className="mb-4 grid gap-3 md:grid-cols-4">
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold">{draft.rows.length}</div>
            <div className="mt-1 text-xs uppercase tracking-wide text-white/50">Rows</div>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold">{groupedRows.length}</div>
            <div className="mt-1 text-xs uppercase tracking-wide text-white/50">Show groups</div>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-2xl font-semibold">{ungroupedCount}</div>
            <div className="mt-1 text-xs uppercase tracking-wide text-white/50">Ungrouped</div>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="text-sm font-medium">{draft.fileName || "No file"}</div>
            <div className="mt-1 text-xs text-white/50">
              {draft.savedAt ? `Saved ${new Date(draft.savedAt).toLocaleString()}` : "Draft autosaves here"}
            </div>
          </div>
        </section>

        {odsSheets.length > 0 && (
          <section className="mb-4 rounded-2xl border border-white/15 bg-white/10 p-4">
            <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
              <label className="text-sm text-white/75">
                ODS sheet from {odsFileName}
                <select
                  value={selectedOdsSheet}
                  onChange={(event) => setSelectedOdsSheet(event.target.value)}
                  className={fieldClass()}
                >
                  {odsSheets.map((sheet) => (
                    <option key={sheet.name} value={sheet.name}>
                      {sheet.name} ({sheet.rows.length} rows)
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={loadSelectedOdsSheet}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <FileSpreadsheet className="h-4 w-4" />
                Load sheet
              </button>
            </div>
          </section>
        )}

        <section className="mb-4 rounded-2xl border border-white/15 bg-white/10 p-4">
          <div className="grid gap-4 md:grid-cols-3">
            <label className="text-sm text-white/75">
              Default status
              <select
                value={draft.defaultStatus}
                onChange={(event) => setDraft((current) => ({ ...current, defaultStatus: event.target.value as ShowStatus }))}
                className={fieldClass()}
              >
                <option value="QUOTE">QUOTE</option>
                <option value="CONFIRMED">CONFIRMED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
            </label>

            <label className="text-sm text-white/75">
              Default labor rate
              <select
                value={draft.defaultLaborRateId}
                onChange={(event) => setDraft((current) => ({ ...current, defaultLaborRateId: event.target.value }))}
                className={fieldClass()}
                disabled={loadingLookups}
              >
                <option value="">{loadingLookups ? "Loading rates..." : "No default rate"}</option>
                {laborRates.map((rate) => (
                  <option key={rate.id} value={rate.id}>{rate.name}</option>
                ))}
              </select>
            </label>

            <div className="flex items-end">
              <button
                type="button"
                onClick={publishGroups}
                disabled={publishing || groupedRows.length === 0}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {publishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Publish grouped shows
              </button>
            </div>
          </div>
        </section>

        {draft.headers.length > 0 && (
          <section className="mb-4 rounded-2xl border border-white/15 bg-white/10 p-4">
            <h2 className="text-lg font-semibold">Column Mapping</h2>
            <div className="mt-4 grid gap-3 md:grid-cols-3 lg:grid-cols-4">
              {draft.headers.map((header, index) => (
                <label key={`${header}-${index}`} className="text-sm text-white/75">
                  {header}
                  <select
                    value={draft.mapping[String(index)] ?? "ignore"}
                    onChange={(event) => updateMapping(index, event.target.value as MappingKey)}
                    className={fieldClass()}
                  >
                    {mappingOptions.map((option) => (
                      <option key={option.value} value={option.value}>{option.label}</option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </section>
        )}

        <section className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="rounded-2xl border border-white/15 bg-white/10">
            <div className="flex flex-col gap-3 border-b border-white/10 p-4 md:flex-row md:items-end md:justify-between">
              <div>
                <h2 className="text-lg font-semibold">CSV Rows</h2>
                <p className="mt-1 text-sm text-white/60">Select rows, then group them into one show.</p>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  value={groupName}
                  onChange={(event) => setGroupName(event.target.value)}
                  className="h-10 rounded-xl border border-white/15 bg-black/35 px-3 text-sm text-white outline-none focus:border-white/45"
                  placeholder="Group name"
                />
                <button
                  type="button"
                  onClick={createGroup}
                  disabled={selectedRowIds.length === 0}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Plus className="h-4 w-4" />
                  Group {selectedRowIds.length || ""}
                </button>
              </div>
            </div>

            {draft.rows.length === 0 ? (
              <div className="py-16 text-center text-sm text-white/65">Upload a CSV or ODS file to begin.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-sm">
                  <thead className="bg-black/30 text-xs uppercase tracking-wide text-white/50">
                    <tr>
                      <th className="w-12 px-4 py-3">Pick</th>
                      <th className="px-4 py-3">Group</th>
                      {draft.headers.map((header, index) => (
                        <th key={`${header}-head-${index}`} className="px-4 py-3">{header}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {draft.rows.map((row) => (
                      <tr key={row.id} className={row.importedShowId ? "bg-emerald-500/10" : selectedRowIds.includes(row.id) ? "bg-white/10" : ""}>
                        <td className="px-4 py-3">
                          <input
                            type="checkbox"
                            checked={selectedRowIds.includes(row.id)}
                            onChange={() => toggleRow(row.id)}
                            className="h-4 w-4 rounded border-white/30 bg-black/40"
                          />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-white/65">
                          {row.importedShowId ? (
                            <Link to={`/shows/${row.importedShowId}`} className="inline-flex items-center gap-1 text-emerald-200 hover:text-emerald-100">
                              <Check className="h-4 w-4" />
                              Imported
                            </Link>
                          ) : row.groupId || "Ungrouped"}
                        </td>
                        {draft.headers.map((header, index) => (
                          <td key={`${row.id}-${header}-${index}`} className="max-w-[18rem] truncate px-4 py-3 text-white/80">
                            {displayCell(row.values[index] ?? "")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <aside className="rounded-2xl border border-white/15 bg-white/10 p-4">
            <h2 className="text-lg font-semibold">Show Groups</h2>
            <div className="mt-4 space-y-3">
              {groupedRows.length === 0 && (
                <p className="text-sm text-white/60">No grouped rows yet.</p>
              )}
              {groupedRows.map((group) => {
                const firstRow = group.rows[0];
                const importedShowId = firstRow.importedShowId;

                return (
                  <article key={group.id} className="rounded-xl border border-white/15 bg-black/25 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-semibold">{group.id}</h3>
                        <p className="mt-1 text-xs text-white/55">
                          {group.rows.length} schedule item{group.rows.length === 1 ? "" : "s"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => clearGroup(group.id)}
                        className="rounded-lg border border-white/10 bg-white/5 p-2 text-white/60 hover:text-white"
                        aria-label="Ungroup rows"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="mt-3 text-xs text-white/60">
                      <div>{valueFor(firstRow, draft, "venueName") || valueFor(firstRow, draft, "locationText") || "Location TBD"}</div>
                      <div className="mt-1">{valueFor(firstRow, draft, "clientName") || valueFor(firstRow, draft, "clientEmail") || "Client TBD"}</div>
                      <div className="mt-1">{normalizeStatus(valueFor(firstRow, draft, "status"), draft.defaultStatus)}</div>
                    </div>
                    {importedShowId && (
                      <Link to={`/shows/${importedShowId}`} className="mt-3 inline-flex text-xs font-medium text-emerald-200 hover:text-emerald-100">
                        Open imported show
                      </Link>
                    )}
                  </article>
                );
              })}
            </div>
          </aside>
        </section>
      </main>
    </div>
  );
}
