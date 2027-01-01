import QuoteGenerationStatus from "../components/QuoteGenerationStatus";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Archive, ArrowLeft, Check, ChevronDown, Clipboard, Clock, Download, ExternalLink, FileDown, FileSignature, FileText, Globe2, Image, Loader2, Minus, Plus, ReceiptText, Save, Sparkles, Trash2, Upload, Video, X } from "lucide-react";
import { useAuth } from "../AuthContext";
import { useCompressionJobs, type CompressionJob, type CompressionMedia } from "../CompressionJobsContext";
import { SavedToast } from "../components/SavedToast";
import { ShowNavigation } from "../components/ShowNavigation";
import { findInventoryStockConflicts, resolveShowInventory, type InventoryRecord, type InventoryRelation, type InventoryStockConflict, type PackingItem } from "../utils/inventory";

type ShowStatus = "QUOTE" | "CONFIRMED" | "CANCELLED";
type ShowImportance = "setup_support" | "a2" | "v1" | "l1" | "l2" | "a1" | "monitor_tech_a2" | "unimportant_stagehand" | "support_role" | "standard_support" | "featured_production" | "full_waddell_production";
type ScheduleItemType = "load in" | "load out" | "show" | "travel day" | "prep";
type ShowSection = "overview" | "llm" | "clients" | "media" | "eventPage" | "scheduled" | "actual" | "equipment" | "expenses" | "costs" | "parameters";

type ParameterOption = {
  id: number;
  key: string;
  label: string;
  sort_order: number;
};

type ShowParameter = {
  id: number;
  key: string;
  label: string;
  description: string | null;
  data_type: "text" | "date" | "int" | "bool" | "json" | "select" | "multi_select";
  is_required: boolean;
  sort_order: number;
  value: string;
  options: ParameterOption[];
};

type ShowForm = {
  title: string;
  status: ShowStatus;
  show_importance: ShowImportance;
  client_user_ids: string[];
  venue_id: string;
  location_text: string;
  subtotal_override: string;
  discount_percent: string;
  paid_amount: string;
  paid_in_full: boolean;
  parameters: Record<string, string>;
  schedule_items: ScheduleItemForm[];
  labor_entries: LaborEntryForm[];
  show_equipment_items: ShowEquipmentItemForm[];
  show_expenses: ShowExpenseForm[];
};

type ParsedSchedule = {
  starts_at: string | null;
  ends_at: string | null;
  notes: string;
};

type ParsedQuote = ParsedSchedule & {
  show_notes: string;
  title: string;
  location_text: string;
  status: ShowStatus | "";
  schedule_action: "add" | "update" | "none";
  target_schedule_index: number | null;
  item_type: ScheduleItemType | "";
  venue_id: string | null;
  venue_name: string;
  suggested_new_venue: SuggestedVenue | null;
};

type SuggestedVenue = {
  name: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
};

type ScheduleItemForm = {
  id: string | null;
  item_type: ScheduleItemType;
  start_date: string;
  start_year: string;
  start_time: string;
  end_date: string;
  end_year: string;
  end_time: string;
  starts_at: string;
  ends_at: string;
  auto_end_at: string;
  labor_rate_id: string;
  labor_bonuses: AppliedLaborBonus[];
  notes: string;
};

type ScheduleItemResponse = {
  id: string;
  item_type: ScheduleItemType;
  starts_at: string | null;
  ends_at: string | null;
  labor_rate_id: string | null;
  labor_bonuses: AppliedLaborBonus[];
  notes: string | null;
};

type LaborEntryForm = {
  id: string | null;
  schedule_item_id: string;
  person_user_id: string;
  rate_id: string;
  labor_bonuses: AppliedLaborBonus[];
  clock_in_at: string;
  clock_out_at: string;
};

type LaborEntryResponse = {
  id: string;
  schedule_item_id: string | null;
  person_user_id: string | null;
  rate_id: string | null;
  labor_bonuses: AppliedLaborBonus[];
  clock_in_at: string | null;
  clock_out_at: string | null;
};

type ShowEquipmentTargetType = "equipment" | "package";

type ShowEquipmentItemForm = {
  id: string | null;
  target_type: ShowEquipmentTargetType;
  target_id: string;
  quantity: string;
  price: string;
};

type ShowEquipmentItemResponse = {
  id: string;
  package_id: string | null;
  equipment_id: string | null;
  quantity: number;
  price_cents: number | null;
};

type ShowExpenseForm = {
  id: string | null;
  name: string;
  amount: string;
  is_reimbursable: boolean;
  receipt_media_upload_id: string;
};

type ShowExpenseResponse = {
  id: string;
  name: string;
  amount_cents: number;
  is_reimbursable: boolean;
  receipt_media_upload_id: string | null;
};

type LaborRate = {
  id: string;
  name: string;
  rate_cents: number;
  pays_before_scheduled_time: boolean;
  charges_by_hour: boolean;
  flat_minimum_hours: boolean;
  hourly_rounding_threshold_minutes: number;
  possible_minimum_hours: Array<string | number> | null;
  effective_rate_changes: EffectiveRateChange[] | null;
  overtime_days: string[] | null;
  overtime_time_ranges: OvertimeTimeRange[] | null;
  overtime_after_hours: string | number | null;
  double_time_after_hours: string | number | null;
  two_point_five_time_after_hours: string | number | null;
  triple_time_after_hours: string | number | null;
  bonuses: LaborRateBonus[];
};

type EffectiveRateChange = {
  effective_date: string;
  rate_cents?: number | null;
  possible_minimum_hours?: Array<string | number> | null;
  flat_minimum_hours?: boolean | null;
  charges_by_hour?: boolean | null;
  hourly_rounding_threshold_minutes?: number | null;
};

type OvertimeTimeRange = {
  start: string;
  end: string;
};

type LaborRateBonus = {
  id: string;
  name: string;
  amount_cents: number;
};

type AppliedLaborBonus = { id: string; name: string | null; amount_cents: number | null; is_applied: boolean };

function availableLaborBonuses(rate: LaborRate | undefined, applied: AppliedLaborBonus[] = []) {
  return Array.from(new Map([...(rate?.bonuses ?? []).map((bonus) => ({ ...bonus, is_applied: false })), ...applied].map((bonus) => [bonus.id, bonus])).values());
}

type InventoryItemOption = InventoryRecord & {
  default_rental_price_cents: number;
};

type PackageOption = {
  id: string;
  package_name: string;
  default_rental_price_cents: number;
  items?: InventoryRelation[];
};

type VenueOption = {
  id: string;
  name: string;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
};

type NewVenueForm = {
  name: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
};

type ClientOption = {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  is_created?: boolean;
};

type NewClientForm = {
  first_name: string;
  last_name: string;
  company_name: string;
  email: string;
};

type MediaUpload = {
  id: string;
  show_id: string | null;
  venue_id: string | null;
  uploaded_by_user_id: string | null;
  filename: string;
  original_filename: string;
  mime_type: string;
  byte_size: number | null;
  taken_at: string | null;
  uploaded_at: string;
  compressed_at?: string | null;
  compressed_from_media_upload_id?: string | null;
  view_url: string;
  download_url: string;
  compression_status?: "queued" | "started" | "finished" | "failed" | null;
  compression_error?: string | null;
};

type EventPage = {
  id: string;
  show_id: string;
  slug: string;
  title: string;
  event_type: string | null;
  city: string;
  state: string | null;
  venue_name: string | null;
  services_provided: string[];
  equipment_used: string | null;
  summary: string | null;
  quote_cta: string;
  media_upload_ids: string[];
  social_posts: SocialPost[];
  ai_writing_notes?: string;
  is_published: boolean;
  published_at: string | null;
};

type SocialPost = {
  id?: string;
  platform: string;
  post_type: string;
  text: string;
  photo_ids: string[];
  notes: string;
};

type LlmJob = {
  id: string;
  job_type: string;
  status: "queued" | "running" | "completed" | "failed";
  show_id: string | null;
  target_id: string | null;
  result: {
    event_page?: EventPage;
    social_post?: SocialPost & { id?: string };
  } | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

type EventPageForm = {
  slug: string;
  title: string;
  event_type: string;
  city: string;
  state: string;
  venue_name: string;
  services_provided: string;
  equipment_used: string;
  summary: string;
  quote_cta: string;
  media_upload_ids: string[];
  social_posts: SocialPost[];
  is_published: boolean;
};

type ShowResponse = {
  id: string;
  title?: string | null;
  status?: ShowStatus;
  show_importance?: ShowImportance | null;
  client_user_ids?: string[];
  show_clients?: ClientOption[];
  venue_id?: string | null;
  location_text?: string | null;
  subtotal_override_cents?: number | null;
  discount_percent?: string | number | null;
  paid_amount_cents?: number | null;
  paid_in_full?: boolean | null;
  created_at?: string;
  updated_at?: string;
  venue_name?: string | null;
  parameters?: ShowParameter[];
  schedule_items?: ScheduleItemResponse[];
  labor_entries?: LaborEntryResponse[];
  show_equipment_items?: ShowEquipmentItemResponse[];
  show_expenses?: ShowExpenseResponse[];
  labor_rates?: LaborRate[];
  inventory_items?: InventoryItemOption[];
  packages?: PackageOption[];
  venues?: VenueOption[];
  clients?: ClientOption[];
  media_uploads?: MediaUpload[];
};

const showImportanceOptions: Array<{ value: ShowImportance; label: string; description: string }> = [
  {
    value: "setup_support",
    label: "Setup support",
    description: "Setup or strike support.",
  },
  {
    value: "a2",
    label: "A2",
    description: "Assistant audio role.",
  },
  {
    value: "v1",
    label: "V1",
    description: "Primary video role.",
  },
  {
    value: "l1",
    label: "L1",
    description: "Primary lighting role.",
  },
  {
    value: "l2",
    label: "L2",
    description: "Assistant lighting role.",
  },
  {
    value: "a1",
    label: "A1",
    description: "Primary audio role.",
  },
  {
    value: "monitor_tech_a2",
    label: "Monitor Tech/A2",
    description: "Monitor engineer or A2 role.",
  },
];

const marketingServiceOptions = ["A1", "A2", "L1", "L2", "Systems Tech", "Full Production"] as const;

function marketingServiceSelectValue(value: string) {
  return marketingServiceOptions.some((option) => option === value) ? value : "other";
}

function showImportanceLabel(value: ShowImportance) {
  return showImportanceOptions.find((option) => option.value === value)?.label ?? "Setup support";
}

const emptyForm: ShowForm = {
  title: "",
  status: "QUOTE",
  show_importance: "setup_support",
  client_user_ids: [],
  venue_id: "",
  location_text: "",
  subtotal_override: "",
  discount_percent: "0",
  paid_amount: "",
  paid_in_full: false,
  parameters: {},
  schedule_items: [],
  labor_entries: [],
  show_equipment_items: [],
  show_expenses: [],
};

const emptyNewVenueForm: NewVenueForm = {
  name: "",
  address_line1: "",
  address_line2: "",
  city: "",
  state: "",
  postal_code: "",
  contact_name: "",
  contact_email: "",
  contact_phone: "",
};

const emptyNewClientForm: NewClientForm = {
  first_name: "",
  last_name: "",
  company_name: "",
  email: "",
};

const scheduleItemTypeOptions: Array<{ value: ScheduleItemType; label: string }> = [
  { value: "load in", label: "Load in" },
  { value: "load out", label: "Load out" },
  { value: "show", label: "Show" },
  { value: "travel day", label: "Travel day" },
  { value: "prep", label: "Prep" },
];

const configuredShowMediaChunkMb = Number(import.meta.env.VITE_SHOW_MEDIA_UPLOAD_CHUNK_MB ?? import.meta.env.VITE_AUTO_MATCH_UPLOAD_CHUNK_MB);
const showMediaChunkMb = Number.isFinite(configuredShowMediaChunkMb)
  ? Math.min(128, Math.max(1, configuredShowMediaChunkMb))
  : 32;
const showMediaChunkBytes = showMediaChunkMb * 1024 * 1024;
const showMediaChunkUploadAttempts = 3;

function toDatetimeLocal(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offsetMs = date.getTimezoneOffset() * 60 * 1000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function fromDatetimeLocal(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function pad2(value: number) {
  return String(value).padStart(2, "0");
}

function datePartFromDatetimeLocal(value: string) {
  return value.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? "";
}

function yearFromDatePart(value: string) {
  return value.match(/^(\d{4})-\d{2}-\d{2}$/)?.[1] ?? "";
}

function yearFromDatetimeLocal(value: string) {
  return yearFromDatePart(datePartFromDatetimeLocal(value));
}

function timePartFromDatetimeLocal(value: string) {
  return value.match(/T(\d{2}:\d{2})/)?.[1] ?? "";
}

function timestampFromFile(file: File) {
  const date = new Date(file.lastModified);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function showMediaUploadIdForFile(file: File) {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.round(Math.random() * 1e9)}`;
  return `${random}-${file.name}-${file.size}`.replace(/[^\w-]/g, "-").slice(0, 80);
}

function wait(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function uploadErrorMessage(data: Record<string, unknown>, fallback: string) {
  if (typeof data.message === "string" && data.message.trim()) return data.message;
  if (typeof data.error === "string" && data.error.trim()) return `${fallback}: ${data.error}`;
  return fallback;
}

function compressionErrorMessage(data: Record<string, unknown>) {
  if (data.error === "compression_tool_missing") {
    const tools = Array.isArray(data.missing_tools)
      ? data.missing_tools.filter((tool): tool is string => typeof tool === "string" && tool.trim().length > 0)
      : [];
    const toolText = tools.length > 0 ? tools.join(", ") : "a required compression tool";
    return `Media compression is not available because ${toolText} is not installed on the server.`;
  }

  if (typeof data.message === "string" && data.message.trim()) return data.message;
  if (typeof data.error === "string" && data.error.trim()) return `Could not compress media: ${data.error}`;
  return "Could not compress media.";
}

function compressionJobFromResponse(data: Record<string, unknown>) {
  const startedJob = data.compression_job as CompressionJob | undefined;
  if (startedJob?.id) {
    return startedJob;
  }

  if (data.summary || data.media) {
    return {
      id: "completed",
      status: "completed",
      total: Number((data.summary as { total?: unknown } | undefined)?.total ?? 0),
      completed: Number((data.summary as { total?: unknown } | undefined)?.total ?? 0),
      summary: data.summary as CompressionJob["summary"],
      media: Array.isArray(data.media) ? data.media as MediaUpload[] : [],
      error: null,
    } satisfies CompressionJob;
  }

  throw new Error("Could not start media compression.");
}

function formatFileSize(value: number | null | undefined) {
  if (!value || value < 1) return "";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function formatMediaDate(value: string | null | undefined) {
  if (!value) return "Date unknown";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unknown";
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function isImage(media: MediaUpload) {
  return media.mime_type.startsWith("image/");
}

function isVideo(media: MediaUpload) {
  return media.mime_type.startsWith("video/");
}

function isPdf(media: MediaUpload) {
  return media.mime_type === "application/pdf" || media.original_filename.toLowerCase().endsWith(".pdf");
}

function canCompressMedia(media: MediaUpload) {
  return isImage(media) || isVideo(media);
}

function isCompressedDisplayMedia(media: MediaUpload, originalIdsWithCompressedCopies: Set<string>) {
  return Boolean(media.compressed_from_media_upload_id)
    || (Boolean(media.compressed_at) && !originalIdsWithCompressedCopies.has(media.id));
}

function eventPageFormFromPage(page: EventPage | null): EventPageForm {
  return {
    slug: page?.slug ?? "",
    title: page?.title ?? "",
    event_type: page?.event_type ?? "",
    city: page?.city ?? "",
    state: page?.state ?? "",
    venue_name: page?.venue_name ?? "",
    services_provided: (page?.services_provided ?? []).join(", "),
    equipment_used: page?.equipment_used ?? "",
    summary: page?.summary ?? "",
    quote_cta: page?.quote_cta ?? "Request a quote for your event",
    media_upload_ids: page?.media_upload_ids ?? [],
    social_posts: page?.social_posts ?? [],
    is_published: Boolean(page?.is_published),
  };
}

function parseCommaList(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function socialPostDestinationLinks(platform: string) {
  const normalized = platform.toLowerCase();

  if (normalized.includes("instagram")) {
    return [
      { label: "Meta composer", url: "https://business.facebook.com/latest/composer" },
      { label: "Instagram", url: "https://www.instagram.com/" },
    ];
  }

  if (normalized.includes("facebook")) {
    return [
      { label: "Meta composer", url: "https://business.facebook.com/latest/composer" },
      { label: "Facebook pages", url: "https://www.facebook.com/pages/?category=your_pages" },
    ];
  }

  if (normalized.includes("nextdoor")) {
    return [
      { label: "Nextdoor", url: "https://nextdoor.com/news_feed/" },
    ];
  }

  if (normalized.includes("linkedin")) {
    return [
      { label: "LinkedIn feed", url: "https://www.linkedin.com/feed/" },
      { label: "Company admin", url: "https://www.linkedin.com/company/admin/" },
    ];
  }

  if (normalized.includes("google")) {
    return [
      { label: "Business Profile", url: "https://business.google.com/" },
    ];
  }

  if (normalized.includes("threads")) {
    return [
      { label: "Threads", url: "https://www.threads.net/" },
    ];
  }

  return [];
}

function monthDayFromDatePart(value: string) {
  const match = value.match(/^\d{4}-(\d{2})-(\d{2})$/);
  return match ? `${match[1]}/${match[2]}` : "";
}

function monthDayFromDatetimeLocal(value: string) {
  return monthDayFromDatePart(datePartFromDatetimeLocal(value));
}

function parseScheduleYear(value: string) {
  const year = Number(value.trim());
  return Number.isInteger(year) && year >= 1900 && year <= 9999 ? year : new Date().getFullYear();
}

function parseMonthDay(value: string, year = new Date().getFullYear()) {
  const text = value.trim();
  const match = text.match(/^(\d{1,2})(?:\D+)?(\d{1,2})$/);
  if (!match) return "";

  const month = Number(match[1]);
  const day = Number(match[2]);
  if (!Number.isInteger(month) || !Number.isInteger(day)) return "";

  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return "";

  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function formatMonthDayInput(value: string, year = new Date().getFullYear()) {
  const datePart = parseMonthDay(value, year);
  return monthDayFromDatePart(datePart) || value.trim();
}

function nextDatePart(value: string) {
  const date = new Date(`${value}T00:00`);
  if (Number.isNaN(date.getTime())) return value;

  date.setDate(date.getDate() + 1);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function schedulePartsFromDatetimeLocal(value: string) {
  const datePart = datePartFromDatetimeLocal(value);

  return {
    date: monthDayFromDatePart(datePart),
    year: yearFromDatePart(datePart) || String(new Date().getFullYear()),
    time: timePartFromDatetimeLocal(value),
  };
}

function maxMinimumHours(rate: LaborRate | undefined) {
  return Math.max(
    0,
    ...(rate?.possible_minimum_hours ?? []).map((value) => numberFromInput(value))
  );
}

function addHoursToDatetimeLocal(value: string, hours: number) {
  if (!value || hours <= 0) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  date.setMinutes(date.getMinutes() + Math.round(hours * 60));
  return toDatetimeLocal(date.toISOString());
}

function autoScheduleEndAt(item: ScheduleItemForm, laborRates: LaborRate[]) {
  const hours = maxMinimumHours(laborRates.find((rate) => rate.id === item.labor_rate_id)) || 10;
  return addHoursToDatetimeLocal(item.starts_at, hours);
}

function normalizeScheduleDateTime(item: ScheduleItemForm, laborRates: LaborRate[] = []) {
  const startDate = item.start_date;
  const startYear = item.start_year || String(new Date().getFullYear());
  const startTime = item.start_time;
  let endDate = item.end_date || startDate;
  let endYear = item.end_year || startYear;
  const endTime = item.end_time;
  const startDatePart = parseMonthDay(startDate, parseScheduleYear(startYear));
  const startsAt = startDatePart && startTime ? `${startDatePart}T${startTime}` : "";
  const previousAutoEndAt = item.auto_end_at;
  let autoEndAt = "";

  if (startDate && !item.end_date) {
    endDate = startDate;
  }
  if (startYear && !item.end_year) {
    endYear = startYear;
  }

  let endDatePart = parseMonthDay(endDate, parseScheduleYear(endYear));
  let endsAt = endDatePart && endTime ? `${endDatePart}T${endTime}` : "";
  const nextItem = {
    ...item,
    start_date: startDate,
    start_year: startYear,
    end_date: endDate,
    end_year: endYear,
    starts_at: startsAt,
    ends_at: endsAt,
  };
  const shouldAutoFillEnd = !item.ends_at
    || !endsAt
    || (!!previousAutoEndAt && item.ends_at === previousAutoEndAt);

  if (shouldAutoFillEnd) {
    autoEndAt = autoScheduleEndAt(nextItem, laborRates);

    if (autoEndAt) {
      const autoEnd = schedulePartsFromDatetimeLocal(autoEndAt);
      endDate = autoEnd.date;
      endYear = autoEnd.year;
      endsAt = autoEndAt;
      nextItem.end_date = endDate;
      nextItem.end_year = endYear;
      nextItem.end_time = autoEnd.time;
      nextItem.ends_at = endsAt;
    }
  }

  if (startsAt && endTime) {
    if (!endsAt) {
      endDate = startDate;
      endDatePart = startDatePart;
      endYear = startYear;
      endsAt = endDatePart && endTime ? `${endDatePart}T${endTime}` : "";
    }

    if (endsAt && new Date(endsAt) < new Date(startsAt)) {
      endDatePart = endTime < startTime ? nextDatePart(startDatePart) : startDatePart;

      endDate = monthDayFromDatePart(endDatePart);
      endYear = yearFromDatePart(endDatePart);
      endsAt = endDatePart && endTime ? `${endDatePart}T${endTime}` : "";
    }
  }

  if (endsAt && startsAt && new Date(endsAt) < new Date(startsAt)) {
    endDate = startDate;
    endYear = startYear;
    endsAt = startDatePart && startTime ? `${startDatePart}T${startTime}` : "";
  }

  return {
    ...nextItem,
    start_date: startDate,
    start_year: startYear,
    end_date: endDate,
    end_year: endYear,
    starts_at: startsAt,
    ends_at: endsAt,
    auto_end_at: autoEndAt,
  };
}

function shiftDatetimeLocal(value: string, minutes: number) {
  if (!value) return "";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  date.setMinutes(date.getMinutes() + minutes);
  return toDatetimeLocal(date.toISOString());
}

function actualDefaultsForScheduleItem(scheduleItem: ScheduleItemForm | undefined) {
  return {
    schedule_item_id: scheduleItem?.id ?? "",
    rate_id: scheduleItem?.labor_rate_id ?? "",
    labor_bonuses: scheduleItem?.labor_bonuses ?? [],
    clock_in_at: shiftDatetimeLocal(scheduleItem?.starts_at ?? "", -15),
    clock_out_at: scheduleItem?.ends_at ?? "",
  };
}

function nextScheduleItemForActualTime(scheduleItems: ScheduleItemForm[], laborEntries: LaborEntryForm[]) {
  const savedScheduleItems = scheduleItems.filter((item) => item.id);
  if (savedScheduleItems.length === 0) return scheduleItems[0];

  const usedScheduleItemIds = new Set(laborEntries.map((entry) => entry.schedule_item_id).filter(Boolean));
  return savedScheduleItems.find((item) => item.id && !usedScheduleItemIds.has(item.id))
    ?? savedScheduleItems[savedScheduleItems.length - 1];
}

function fieldClass() {
  return "mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45";
}

function formatParsedDateTime(value: string | null) {
  if (!value) return "Not found";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Not found";
  return date.toLocaleString();
}

function parsedValue(value: string | null | undefined) {
  return value?.trim() || "Not found";
}

function suggestedVenueAddress(venue: SuggestedVenue) {
  return [
    venue.address_line1,
    [venue.city, venue.state, venue.postal_code].filter(Boolean).join(", "),
  ].filter(Boolean).join(" ");
}

function formatLaborRate(rate: LaborRate) {
  const amount = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(rate.rate_cents / 100);
  const details = [];

  if (rate.overtime_after_hours != null) {
    details.push(`OT after ${rate.overtime_after_hours}h`);
  } else if ((rate.possible_minimum_hours ?? []).length > 0) {
    details.push("OT after minimum");
  }

  if (rate.double_time_after_hours != null) details.push(`2x after ${rate.double_time_after_hours}h`);
  if (rate.two_point_five_time_after_hours != null) details.push(`2.5x after ${rate.two_point_five_time_after_hours}h`);
  if (rate.triple_time_after_hours != null) details.push(`3x after ${rate.triple_time_after_hours}h`);
  if (rate.flat_minimum_hours) details.push("flat minimum");
  if ((rate.effective_rate_changes ?? []).length > 0) details.push(`${(rate.effective_rate_changes ?? []).length} dated change${(rate.effective_rate_changes ?? []).length === 1 ? "" : "s"}`);
  if ((rate.overtime_days ?? []).length > 0) details.push(`OT dates: ${(rate.overtime_days ?? []).join(", ")}`);
  if ((rate.overtime_time_ranges ?? []).length > 0) {
    details.push(`OT windows: ${(rate.overtime_time_ranges ?? []).map((range) => `${range.start}-${range.end}`).join(", ")}`);
  }
  if (rate.charges_by_hour) details.push(`Hourly rounding at ${rate.hourly_rounding_threshold_minutes ?? 1}m`);

  return `${rate.name} - ${amount}${details.length ? ` (${details.join("; ")})` : ""}`;
}

function formatCurrencyFromCents(cents: number | null | undefined) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format((cents ?? 0) / 100);
}

function formatClientName(client: ClientOption) {
  const name = [client.first_name, client.last_name].filter(Boolean).join(" ").trim();
  if (name && client.email) return `${name} (${client.email})`;
  return name || client.company_name || client.email || "Unnamed client";
}

function compactSummary(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function normalizedVenueTokens(value: string) {
  const stopWords = new Set(["a", "an", "and", "at", "by", "for", "in", "of", "on", "the", "venue"]);
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter((token) => token && !stopWords.has(token));
}

function normalizedVenuePhrase(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function locationNamePhraseCandidates(value: string) {
  const firstSegment = value.split(",")[0] ?? value;
  const normalized = normalizedVenuePhrase(firstSegment);
  if (!normalized) return [];

  const candidates = new Set([normalized]);
  const atIndex = normalized.indexOf(" at ");
  if (atIndex > 0) candidates.add(normalized.slice(0, atIndex).trim());
  return Array.from(candidates).filter(Boolean);
}

function findSimilarVenue(locationText: string, venues: VenueOption[]) {
  const locationTokens = normalizedVenueTokens(locationText);
  if (locationTokens.length === 0) return null;

  const locationNormalized = locationTokens.join(" ");
  const namePhraseCandidates = locationNamePhraseCandidates(locationText);
  let bestMatch: { venue: VenueOption; score: number } | null = null;

  for (const venue of venues) {
    const venueTokens = normalizedVenueTokens(venue.name);
    if (venueTokens.length === 0) continue;

    const venueNormalized = venueTokens.join(" ");
    const venuePhrase = normalizedVenuePhrase(venue.name);
    if (
      venuePhrase
      && namePhraseCandidates.some((candidate) => (
        candidate === venuePhrase
        || candidate.startsWith(`${venuePhrase} at `)
        || candidate.startsWith(`${venuePhrase} in `)
      ))
    ) {
      return venue;
    }

    const locationTokenSet = new Set(locationTokens);
    const sharedCount = venueTokens.filter((token) => locationTokenSet.has(token)).length;
    const coverage = sharedCount / Math.max(venueTokens.length, 1);
    const reverseCoverage = sharedCount / Math.max(locationTokens.length, 1);
    const venueTokenSet = new Set(venueTokens);
    const shortLocationAlias = locationTokens.length <= 2
      && locationTokens.every((token) => token.length >= 4 && venueTokenSet.has(token));
    const strongMultiTokenOverlap = sharedCount >= 2 && reverseCoverage >= 0.67 && coverage >= 0.5;
    if (shortLocationAlias || strongMultiTokenOverlap) {
      return venue;
    }

    if (coverage === 1 && sharedCount >= 2 && venueTokens.length <= 3) {
      return venue;
    }

    const contains = locationNormalized.includes(venueNormalized) || venueNormalized.includes(locationNormalized);
    const exact = locationNormalized === venueNormalized;
    const score = (exact ? 1 : 0)
      + (contains ? 0.75 : 0)
      + coverage
      + reverseCoverage;

    if (sharedCount >= 2 && (!bestMatch || score > bestMatch.score)) {
      bestMatch = { venue, score };
    }
  }

  return bestMatch && bestMatch.score >= 1.35 ? bestMatch.venue : null;
}

function CollapsibleSection({
  title,
  summary,
  open,
  onToggle,
  children,
}: {
  title: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-white/15 bg-black/20">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-white/[0.03] md:px-4"
      >
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white md:text-base">{title}</div>
          <p className="mt-0.5 line-clamp-2 text-xs leading-5 text-white/55 md:text-sm">
            {summary}
          </p>
        </div>
        <ChevronDown className={`h-5 w-5 shrink-0 text-white/55 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="border-t border-white/10 p-3 md:p-4">
          {children}
        </div>
      )}
    </section>
  );
}

function dollarsFromCents(cents: number | null | undefined) {
  return cents == null ? "" : String((cents / 100).toFixed(2));
}

function centsFromDollars(value: string) {
  const text = value.trim();
  if (!text) return null;

  const amount = Number(text);
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
}

function numberFromInput(value: string | number | null | undefined) {
  if (value == null || value === "") return 0;
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function hoursBetween(startValue: string, endValue: string) {
  if (!startValue || !endValue) return 0;

  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return 0;

  return (end.getTime() - start.getTime()) / 36e5;
}

function dateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseTimeOfDayMinutes(value: string) {
  const match = value.trim().match(/^(\d{1,2}):([0-5]\d)\s*(AM|PM)?$/i);
  if (!match) return null;

  let hours = Number(match[1]);
  const minutes = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();

  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (hours === 12) hours = 0;
    if (meridiem === "PM") hours += 12;
  } else if (hours < 0 || hours > 23) {
    return null;
  }

  return hours * 60 + minutes;
}

function overtimeRangeMinutes(range: OvertimeTimeRange) {
  let startMinutes = parseTimeOfDayMinutes(range.start);
  const endMinutes = parseTimeOfDayMinutes(range.end);
  if (startMinutes == null || endMinutes == null) return null;

  if (startMinutes === 12 * 60 && endMinutes < startMinutes && !/AM|PM/i.test(range.start)) {
    startMinutes = 0;
  }

  return { startMinutes, endMinutes };
}

function overlapMs(start: Date, end: Date, windowStart: Date, windowEnd: Date) {
  const startMs = Math.max(start.getTime(), windowStart.getTime());
  const endMs = Math.min(end.getTime(), windowEnd.getTime());
  return Math.max(endMs - startMs, 0);
}

function overtimeWindowHours(startValue: string, endValue: string, ranges: OvertimeTimeRange[]) {
  if (!startValue || !endValue || ranges.length === 0) return 0;

  const start = new Date(startValue);
  const end = new Date(endValue);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return 0;

  let totalMs = 0;
  const cursor = new Date(start);
  cursor.setHours(0, 0, 0, 0);
  cursor.setDate(cursor.getDate() - 1);

  const lastDay = new Date(end);
  lastDay.setHours(0, 0, 0, 0);
  lastDay.setDate(lastDay.getDate() + 1);

  while (cursor <= lastDay) {
    for (const range of ranges) {
      const parsedRange = overtimeRangeMinutes(range);
      if (!parsedRange) continue;

      const { startMinutes, endMinutes } = parsedRange;
      const windowStart = new Date(cursor);
      windowStart.setMinutes(startMinutes);
      const windowEnd = new Date(cursor);
      windowEnd.setMinutes(endMinutes);

      if (endMinutes <= startMinutes) {
        windowEnd.setDate(windowEnd.getDate() + 1);
      }

      totalMs += overlapMs(start, end, windowStart, windowEnd);
    }

    cursor.setDate(cursor.getDate() + 1);
  }

  return totalMs / 36e5;
}

function isOvertimeDay(startValue: string, rate: LaborRate) {
  if (!startValue || (rate.overtime_days ?? []).length === 0) return false;

  const start = new Date(startValue);
  if (Number.isNaN(start.getTime())) return false;
  return (rate.overtime_days ?? []).includes(dateKey(start));
}

function workedTimePremiumHours(hours: number, rate: LaborRate) {
  const overtimeAfterHours = rate.overtime_after_hours == null
    ? minimumBillableHours(rate)
    : numberFromInput(rate.overtime_after_hours);
  const tiers = [
    { threshold: overtimeAfterHours, multiplier: 1.5 },
    { threshold: rate.double_time_after_hours, multiplier: 2 },
    { threshold: rate.two_point_five_time_after_hours, multiplier: 2.5 },
    { threshold: rate.triple_time_after_hours, multiplier: 3 },
  ].filter((tier) => tier.threshold != null && Number.isFinite(Number(tier.threshold)));
  const boundaries = [...new Set([
    0,
    hours,
    ...tiers.map((tier) => Math.min(Math.max(numberFromInput(tier.threshold), 0), hours)),
  ])].sort((a, b) => a - b);

  return boundaries.slice(0, -1).reduce((total, segmentStart, index) => {
    const segmentEnd = boundaries[index + 1];
    const multiplier = tiers.reduce((highest, tier) => (
      segmentStart >= numberFromInput(tier.threshold) ? Math.max(highest, tier.multiplier) : highest
    ), 1);

    return total + ((segmentEnd - segmentStart) * (multiplier - 1));
  }, 0);
}

function minimumBillableHours(rate: LaborRate) {
  const minimums = (rate.possible_minimum_hours ?? [])
    .map((value) => numberFromInput(value))
    .filter((value) => value > 0)
    .sort((a, b) => a - b);

  return minimums[0] ?? 0;
}

function billableMinimumHours(chargeableHours: number, rate: LaborRate, actualHours = chargeableHours) {
  const minimums = (rate.possible_minimum_hours ?? [])
    .map((value) => numberFromInput(value))
    .filter((value) => value > 0)
    .sort((a, b) => a - b);

  if (rate.flat_minimum_hours) {
    return minimums.find((minimum) => actualHours <= minimum) ?? minimums.at(-1) ?? actualHours;
  }

  return minimums.find((minimum) => chargeableHours <= minimum) ?? chargeableHours;
}

function billableHours(hours: number, rate: LaborRate, scheduledHours = 0) {
  if (rate.flat_minimum_hours) hours = Math.max(hours, scheduledHours);
  if (hours <= 0) return 0;

  let chargeableHours = hours;
  if (rate.charges_by_hour) {
    const wholeHours = Math.floor(hours);
    const partialMinutes = (hours - wholeHours) * 60;
    const thresholdMinutes = rate.hourly_rounding_threshold_minutes ?? 1;
    chargeableHours = partialMinutes > 0 && partialMinutes + 1e-9 >= thresholdMinutes
      ? wholeHours + 1
      : wholeHours;
  }

  return billableMinimumHours(chargeableHours, rate, hours);
}

function dateValue(value: string) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function effectiveLaborRate(rate: LaborRate, startValue: string): LaborRate {
  const start = dateValue(startValue);
  if (!start) return rate;
  const startKey = dateKey(start);

  const effectiveChange = (rate.effective_rate_changes ?? [])
    .filter((change) => /^\d{4}-\d{2}-\d{2}$/.test(String(change.effective_date ?? "")))
    .filter((change) => change.effective_date <= startKey)
    .sort((a, b) => String(b.effective_date).localeCompare(String(a.effective_date)))[0];

  if (!effectiveChange) return rate;

  return {
    ...rate,
    rate_cents: effectiveChange.rate_cents ?? rate.rate_cents,
    possible_minimum_hours: effectiveChange.possible_minimum_hours ?? rate.possible_minimum_hours,
    flat_minimum_hours: effectiveChange.flat_minimum_hours ?? rate.flat_minimum_hours,
    charges_by_hour: effectiveChange.charges_by_hour ?? rate.charges_by_hour,
    hourly_rounding_threshold_minutes: effectiveChange.hourly_rounding_threshold_minutes ?? rate.hourly_rounding_threshold_minutes,
  };
}

function laborCostForTimeRange(
  startValue: string,
  endValue: string,
  rateId: string,
  appliedBonuses: AppliedLaborBonus[],
  laborRates: LaborRate[],
  chainStartValue = startValue,
  previousChainActualHours = 0,
  previousChainScheduledHours = 0,
  chainScheduledHours = 0
) {
  const baseRate = laborRates.find((candidate) => candidate.id === rateId);
  if (!baseRate) return 0;

  const rate = effectiveLaborRate(baseRate, chainStartValue || startValue);
  const actualHours = hoursBetween(startValue, endValue);
  const previousBillableHours = billableHours(previousChainActualHours, rate, previousChainScheduledHours);
  const chainBillableHours = billableHours(previousChainActualHours + actualHours, rate, chainScheduledHours);
  const hours = Math.max(chainBillableHours - previousBillableHours, 0);
  const workedTimePremium = Math.max(
    workedTimePremiumHours(chainBillableHours, rate) - workedTimePremiumHours(previousBillableHours, rate),
    0
  );
  const timeOfDayPremium = Math.min(overtimeWindowHours(startValue, endValue, rate.overtime_time_ranges ?? []), hours) * 0.5;
  const overtimeDatePremium = isOvertimeDay(chainStartValue, rate) ? hours * 0.5 : 0;
  const selectedBonusTotalCents = appliedBonuses
    .filter((bonus) => bonus.is_applied)
    .reduce((total, bonus) => total + (bonus.amount_cents ?? 0), 0);

  return Math.round(
    (hours + workedTimePremium + timeOfDayPremium + overtimeDatePremium) * rate.rate_cents
  ) + selectedBonusTotalCents;
}

function sameLocalDay(firstValue: string, secondValue: string) {
  if (!firstValue || !secondValue) return false;

  const first = new Date(firstValue);
  const second = new Date(secondValue);
  if (Number.isNaN(first.getTime()) || Number.isNaN(second.getTime())) return false;

  return dateKey(first) === dateKey(second);
}

function isBackToBack(firstEndValue: string, secondStartValue: string) {
  if (!firstEndValue || !secondStartValue) return false;

  const firstEnd = new Date(firstEndValue);
  const secondStart = new Date(secondStartValue);
  if (Number.isNaN(firstEnd.getTime()) || Number.isNaN(secondStart.getTime())) return false;

  return Math.abs(firstEnd.getTime() - secondStart.getTime()) < 1000;
}

function laborCostByChainedItems<T extends {
  starts_at: string;
  ends_at: string;
  labor_rate_id: string;
  labor_bonuses: AppliedLaborBonus[];
  schedule_item_id?: string;
  scheduled_hours?: number;
}>(
  items: T[],
  laborRates: LaborRate[]
) {
  const costs = new Map<T, number>();
  let chainRateId = "";
  let chainStart = "";
  let chainEnd = "";
  let previousChainActualHours = 0;
  let chainScheduledHours = 0;
  let scheduledIds = new Set<string>();

  for (const item of items) {
    const continuesChain = Boolean(
      chainRateId
      && item.labor_rate_id
      && item.labor_rate_id === chainRateId
      && sameLocalDay(chainStart, item.starts_at)
      && isBackToBack(chainEnd, item.starts_at)
    );

    if (!continuesChain) {
      chainRateId = item.labor_rate_id;
      chainStart = item.starts_at;
      previousChainActualHours = 0;
      chainScheduledHours = 0;
      scheduledIds = new Set<string>();
    }
    const previousChainScheduledHours = chainScheduledHours;
    if (item.schedule_item_id && !scheduledIds.has(item.schedule_item_id)) {
      chainScheduledHours += item.scheduled_hours ?? 0;
      scheduledIds.add(item.schedule_item_id);
    }

    const cost = laborCostForTimeRange(
      item.starts_at,
      item.ends_at,
      item.labor_rate_id,
      item.labor_bonuses,
      laborRates,
      chainStart,
      previousChainActualHours,
      previousChainScheduledHours,
      chainScheduledHours
    );

    costs.set(item, cost);
    previousChainActualHours += hoursBetween(item.starts_at, item.ends_at);
    chainEnd = item.ends_at;
  }

  return costs;
}

function laborCostByChainedEntries(entries: LaborEntryForm[], laborRates: LaborRate[], scheduleItems: ScheduleItemForm[]) {
  const entryItems = entries.map((entry) => {
    const rate = laborRates.find((candidate) => candidate.id === entry.rate_id);
    const scheduleItem = scheduleItems.find((item) => item.id === entry.schedule_item_id);
    const scheduledStart = scheduleItem?.starts_at;
    const billedStart = !rate?.pays_before_scheduled_time
      && entry.clock_in_at
      && scheduledStart
      && new Date(entry.clock_in_at) < new Date(scheduledStart)
      ? scheduledStart
      : entry.clock_in_at;

    return {
      entry,
      schedule_item_id: entry.schedule_item_id,
      scheduled_hours: hoursBetween(scheduleItem?.starts_at ?? "", scheduleItem?.ends_at ?? ""),
      starts_at: billedStart,
      ends_at: entry.clock_out_at,
      labor_rate_id: entry.rate_id,
      labor_bonuses: entry.labor_bonuses ?? [],
    };
  });
  const itemCosts = laborCostByChainedItems(entryItems, laborRates);

  return new Map(entryItems.map((item) => [item.entry, itemCosts.get(item) ?? 0]));
}

function optionValue(parameterKey: string, optionKey: string) {
  const prefix = `${parameterKey}:`;
  return optionKey.startsWith(prefix) ? optionKey.slice(prefix.length) : optionKey;
}

function formFromShow(show: ShowResponse): ShowForm {
  return {
    title: show.title ?? "",
    status: show.status ?? "QUOTE",
    show_importance: show.show_importance ?? "setup_support",
    client_user_ids: show.client_user_ids ?? [],
    venue_id: show.venue_id ?? "",
    location_text: show.location_text ?? "",
    subtotal_override: dollarsFromCents(show.subtotal_override_cents),
    discount_percent: String(show.discount_percent ?? 0),
    paid_amount: dollarsFromCents(show.paid_amount_cents),
    paid_in_full: Boolean(show.paid_in_full),
    parameters: Object.fromEntries(
      (show.parameters ?? []).map((parameter) => [parameter.key, parameter.value ?? ""])
    ),
    schedule_items: (show.schedule_items ?? []).map((item) => ({
      id: item.id,
      item_type: item.item_type ?? "show",
      start_date: monthDayFromDatetimeLocal(toDatetimeLocal(item.starts_at)),
      start_year: yearFromDatetimeLocal(toDatetimeLocal(item.starts_at)) || String(new Date().getFullYear()),
      start_time: timePartFromDatetimeLocal(toDatetimeLocal(item.starts_at)),
      end_date: monthDayFromDatetimeLocal(toDatetimeLocal(item.ends_at)),
      end_year: yearFromDatetimeLocal(toDatetimeLocal(item.ends_at)) || yearFromDatetimeLocal(toDatetimeLocal(item.starts_at)) || String(new Date().getFullYear()),
      end_time: timePartFromDatetimeLocal(toDatetimeLocal(item.ends_at)),
      starts_at: toDatetimeLocal(item.starts_at),
      ends_at: toDatetimeLocal(item.ends_at),
      auto_end_at: "",
      labor_rate_id: item.labor_rate_id ?? "",
      labor_bonuses: item.labor_bonuses ?? [],
      notes: item.notes ?? "",
    })),
    labor_entries: (show.labor_entries ?? []).map((entry) => {
      return {
        id: entry.id,
        schedule_item_id: entry.schedule_item_id ?? "",
        person_user_id: entry.person_user_id ?? "",
        rate_id: entry.rate_id ?? "",
        labor_bonuses: entry.labor_bonuses ?? [],
        clock_in_at: toDatetimeLocal(entry.clock_in_at),
        clock_out_at: toDatetimeLocal(entry.clock_out_at),
      };
    }),
    show_equipment_items: (show.show_equipment_items ?? []).map((item) => ({
      id: item.id,
      target_type: item.package_id ? "package" : "equipment",
      target_id: item.package_id ?? item.equipment_id ?? "",
      quantity: String(item.quantity),
      price: dollarsFromCents(item.price_cents),
    })),
    show_expenses: (show.show_expenses ?? []).map((expense) => ({
      id: expense.id,
      name: expense.name ?? "",
      amount: dollarsFromCents(expense.amount_cents),
      is_reimbursable: Boolean(expense.is_reimbursable),
      receipt_media_upload_id: expense.receipt_media_upload_id ?? "",
    })),
  };
}

function getReturnTo(state: unknown) {
  const returnTo = (state as { returnTo?: unknown } | null)?.returnTo;
  return typeof returnTo === "string" && returnTo.startsWith("/") ? returnTo : "/upcoming-shows";
}

function withSavedParam(path: string) {
  const [pathname, search = ""] = path.split("?");
  const params = new URLSearchParams(search);
  params.set("saved", "show");
  const query = params.toString();

  return query ? `${pathname}?${query}` : pathname;
}

function showEquipmentPrice(item: ShowEquipmentItemForm, inventory: InventoryItemOption[], packages: PackageOption[]) {
  const equipment = inventory.find((entry) => entry.id === item.target_id);
  if (item.target_type === "equipment" && (equipment?.is_rentable === false || equipment?.is_container)) return 0;
  const defaultPrice = item.target_type === "package"
    ? packages.find((pkg) => pkg.id === item.target_id)?.default_rental_price_cents
    : equipment?.default_rental_price_cents;
  return centsFromDollars(item.price) ?? defaultPrice ?? 0;
}

function resolveEquipmentItems(items: ShowEquipmentItemForm[], inventory: InventoryItemOption[], packages: PackageOption[]) {
  return resolveShowInventory(items
    .filter((item) => item.target_id && Number.isInteger(Number(item.quantity)) && Number(item.quantity) > 0)
    .map((item) => ({
      equipment_id: item.target_type === "equipment" ? item.target_id : null,
      package_id: item.target_type === "package" ? item.target_id : null,
      quantity: Number(item.quantity),
    })), inventory, packages);
}

function stockConflictMessage(conflicts: InventoryStockConflict[]) {
  return conflicts.map((item) => `${item.name}: ${item.requested_quantity} required, but only ${item.total_quantity} owned.`).join(" ");
}

export default function ShowDetailPage() {
  const { id } = useParams();
  return <ShowDetailEditor key={id} />;
}

function ShowDetailEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const { jobs: compressionJobs, startTracking, applyMediaStatuses, mediaUpdates } = useCompressionJobs();
  const [form, setForm] = useState<ShowForm>(emptyForm);
  const [savedForm, setSavedForm] = useState("");
  const [parameters, setParameters] = useState<ShowParameter[]>([]);
  const [laborRates, setLaborRates] = useState<LaborRate[]>([]);
  const [inventoryItems, setInventoryItems] = useState<InventoryItemOption[]>([]);
  const [packages, setPackages] = useState<PackageOption[]>([]);
  const [equipmentAddError, setEquipmentAddError] = useState<string | null>(null);
  const [clients, setClients] = useState<ClientOption[]>([]);
  const [selectedClientId, setSelectedClientId] = useState("");
  const [addingClient, setAddingClient] = useState(false);
  const [newClient, setNewClient] = useState<NewClientForm>(emptyNewClientForm);
  const [creatingClient, setCreatingClient] = useState(false);
  const [venues, setVenues] = useState<VenueOption[]>([]);
  const [addingVenue, setAddingVenue] = useState(false);
  const [newVenue, setNewVenue] = useState<NewVenueForm>(emptyNewVenueForm);
  const [creatingVenue, setCreatingVenue] = useState(false);
  const [creatingSuggestedVenue, setCreatingSuggestedVenue] = useState(false);
  const [createdAt, setCreatedAt] = useState("");
  const [mediaUploads, setMediaUploads] = useState<MediaUpload[]>([]);
  const [mediaUploading, setMediaUploading] = useState(false);
  const [mediaCompressing, setMediaCompressing] = useState(false);
  const [mediaCompressingId, setMediaCompressingId] = useState<string | null>(null);
  const [mediaRemovingUncompressed, setMediaRemovingUncompressed] = useState(false);
  const [showOriginalAndCompressedMedia, setShowOriginalAndCompressedMedia] = useState(false);
  const [mediaDeleteId, setMediaDeleteId] = useState<string | null>(null);
  const [mediaDeleteConfirmation, setMediaDeleteConfirmation] = useState("");
  const [mediaDeletingId, setMediaDeletingId] = useState<string | null>(null);
  const [eventPage, setEventPage] = useState<EventPage | null>(null);
  const [eventPageForm, setEventPageForm] = useState<EventPageForm>(() => eventPageFormFromPage(null));
  const [eventPageLlmInstructions, setEventPageLlmInstructions] = useState("");
  const [eventPageSaving, setEventPageSaving] = useState(false);
  const [eventPageGenerating, setEventPageGenerating] = useState(false);
  const [eventPageFinalizing, setEventPageFinalizing] = useState(false);
  const [eventPageFinalPreview, setEventPageFinalPreview] = useState(false);
  const [eventPageFinalizedForApproval, setEventPageFinalizedForApproval] = useState(false);
  const [eventPageFinalizeJob, setEventPageFinalizeJob] = useState<LlmJob | null>(null);
  const [eventPageClearing, setEventPageClearing] = useState(false);
  const [eventPageClearConfirming, setEventPageClearConfirming] = useState(false);
  const [socialPostRevisionRequests, setSocialPostRevisionRequests] = useState<Record<string, string>>({});
  const [socialPostRevisingId, setSocialPostRevisingId] = useState<string | null>(null);
  const [socialPostRevisionJobs, setSocialPostRevisionJobs] = useState<Record<string, LlmJob>>({});
  const [expandedSections, setExpandedSections] = useState<Record<ShowSection, boolean>>({
    overview: true,
    llm: false,
    clients: false,
    media: false,
    eventPage: false,
    scheduled: false,
    actual: false,
    equipment: false,
    expenses: false,
    costs: false,
    parameters: false,
  });
  const [loading, setLoading] = useState(true);
  const [showLoaded, setShowLoaded] = useState(false);
  const [llmDescription, setLlmDescription] = useState("");
  const [pendingParsedQuote, setPendingParsedQuote] = useState<ParsedQuote | null>(null);
  const [llmParsing, setLlmParsing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [clocking, setClocking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);
  const [reportedCompressionFailureJobIds, setReportedCompressionFailureJobIds] = useState<string[]>([]);
  const returnTo = getReturnTo(location.state);
  const showEventPageMarketingSection = location.hash === "#event-page";

  useEffect(() => {
    const hashSection = location.hash === "#media"
      ? "media"
      : location.hash === "#event-page"
        ? "eventPage"
        : null;
    if (!hashSection) return;

    setExpandedSections((current) => ({ ...current, [hashSection]: true }));
    window.setTimeout(() => {
      document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "start" });
    }, 0);
  }, [location.hash]);

  const equipmentCostCents = useMemo(() => (
    form.show_equipment_items.reduce((total, item) => {
      const quantity = Number(item.quantity) || 0;
      const effectivePriceCents = showEquipmentPrice(item, inventoryItems, packages);
      return total + effectivePriceCents * quantity;
    }, 0)
  ), [form.show_equipment_items, inventoryItems, packages]);
  const packingList = useMemo((): { items: PackingItem[]; error: string | null } => {
    try {
      return { items: resolveEquipmentItems(form.show_equipment_items, inventoryItems, packages), error: null };
    } catch {
      return { items: [], error: "Unable to expand this equipment list. Check inventory links and quantities in Settings." };
    }
  }, [form.show_equipment_items, inventoryItems, packages]);
  const equipmentStockConflicts = findInventoryStockConflicts(packingList.items, inventoryItems);
  const equipmentStockError = packingList.error || stockConflictMessage(equipmentStockConflicts);
  const scheduleLaborCosts = useMemo(
    () => laborCostByChainedItems(form.schedule_items, laborRates),
    [form.schedule_items, laborRates]
  );
  const laborCostCents = useMemo(() => (
    form.schedule_items.reduce((total, item) => total + (scheduleLaborCosts.get(item) ?? 0), 0)
  ), [form.schedule_items, scheduleLaborCosts]);
  const actualLaborCosts = useMemo(
    () => laborCostByChainedEntries(form.labor_entries, laborRates, form.schedule_items),
    [form.labor_entries, form.schedule_items, laborRates]
  );
  const actualLaborCostCents = useMemo(() => (
    form.labor_entries.reduce((total, entry) => total + (actualLaborCosts.get(entry) ?? 0), 0)
  ), [actualLaborCosts, form.labor_entries]);
  const hasActualLabor = form.labor_entries.some((entry) => entry.clock_in_at && entry.clock_out_at);
  const effectiveLaborCostCents = hasActualLabor ? actualLaborCostCents : laborCostCents;
  const calculatedSubtotalCents = effectiveLaborCostCents + equipmentCostCents;
  const expenseCostCents = useMemo(() => (
    form.show_expenses.reduce((total, expense) => total + (centsFromDollars(expense.amount) ?? 0), 0)
  ), [form.show_expenses]);
  const reimbursableExpenseCostCents = useMemo(() => (
    form.show_expenses.reduce((total, expense) => (
      expense.is_reimbursable ? total + (centsFromDollars(expense.amount) ?? 0) : total
    ), 0)
  ), [form.show_expenses]);
  const agreedSubtotalCents = centsFromDollars(form.subtotal_override);
  const effectiveSubtotalCents = agreedSubtotalCents ?? calculatedSubtotalCents;
  const discountPercent = Math.min(Math.max(numberFromInput(form.discount_percent), 0), 100);
  const discountCents = Math.round(effectiveSubtotalCents * (discountPercent / 100));
  const serviceTotalCents = Math.max(effectiveSubtotalCents - discountCents, 0);
  const totalCents = serviceTotalCents + reimbursableExpenseCostCents;
  const paidAmountCents = centsFromDollars(form.paid_amount) ?? 0;
  const balanceDueCents = form.paid_in_full ? 0 : Math.max(totalCents - paidAmountCents, 0);
  const selectedClients = clients.filter((client) => form.client_user_ids.includes(client.id));
  const availableClients = clients.filter((client) => !form.client_user_ids.includes(client.id));
  const openLaborEntry = form.labor_entries.find((entry) => entry.clock_in_at && !entry.clock_out_at);
  const selectedVenue = venues.find((venue) => venue.id === form.venue_id);
  const showHeading = form.title.trim()
    || selectedVenue?.name
    || form.location_text.trim()
    || (id && id !== "new" ? `Show ${id.slice(0, 8)}` : "New show");
  const showSubheading = compactSummary([
    form.status,
    selectedVenue?.name || form.location_text || "",
    createdAt ? `Created ${new Date(createdAt).toLocaleDateString()}` : "",
  ].filter(Boolean).join(" · "));
  const overviewSummary = compactSummary([
    form.title || "Untitled show",
    form.status,
    showImportanceLabel(form.show_importance),
    selectedVenue?.name || form.location_text || "Location TBD",
  ].filter(Boolean).join(" · "));
  const llmSummary = pendingParsedQuote
    ? "Parsed fields are ready for review."
    : llmDescription.trim()
      ? "Text is ready to parse."
      : "Paste a text or email and apply found fields to this show.";
  const pendingVenueMatch = pendingParsedQuote
    ? (
        pendingParsedQuote.venue_id
          ? venues.find((venue) => venue.id === pendingParsedQuote.venue_id) ?? null
          : findSimilarVenue(pendingParsedQuote.location_text, venues)
      )
    : null;
  const clientsSummary = selectedClients.length
    ? selectedClients.map(formatClientName).join(", ")
    : "No clients attached yet.";
  const mediaSummary = mediaUploads.length === 0
    ? "No media attached."
    : `${mediaUploads.length} file${mediaUploads.length === 1 ? "" : "s"} attached.`;
  const visibleMediaUploads = useMemo(() => {
    const withStatuses = applyMediaStatuses(mediaUploads);
    const compressedByOriginalId = new Map(
      withStatuses
        .filter((media) => media.compressed_from_media_upload_id)
        .map((media) => [media.compressed_from_media_upload_id, media])
    );

    if (showOriginalAndCompressedMedia) {
      return withStatuses
        .filter((media) => !media.compressed_from_media_upload_id)
        .flatMap((media) => {
          const compressed = compressedByOriginalId.get(media.id);
          return compressed ? [media, compressed] : [media];
        });
    }

    return withStatuses
      .filter((media) => !media.compressed_from_media_upload_id)
      .map((media) => compressedByOriginalId.get(media.id) ?? media);
  }, [applyMediaStatuses, mediaUploads, showOriginalAndCompressedMedia]);
  const uncompressedMediaWithCompressedCopies = useMemo(() => {
    const compressedOriginalIds = new Set(
      mediaUploads
        .map((media) => media.compressed_from_media_upload_id)
        .filter((mediaId): mediaId is string => Boolean(mediaId))
    );
    return mediaUploads.filter((media) => (
      !media.compressed_from_media_upload_id
      && compressedOriginalIds.has(media.id)
    ));
  }, [mediaUploads]);
  const originalIdsWithCompressedCopies = useMemo(() => new Set(
    mediaUploads
      .map((media) => media.compressed_from_media_upload_id)
      .filter((mediaId): mediaId is string => Boolean(mediaId))
  ), [mediaUploads]);
  const eventPageImageMediaUploads = mediaUploads.filter((media) => (
    isImage(media) && isCompressedDisplayMedia(media, originalIdsWithCompressedCopies)
  ));
  const selectedEventPageMedia = eventPageForm.media_upload_ids
    .map((mediaId) => eventPageImageMediaUploads.find((media) => media.id === mediaId))
    .filter((media): media is MediaUpload => Boolean(media));
  const eventPageSocialPosts = eventPageForm.social_posts ?? [];
  const eventPagePhotoCount = eventPageForm.media_upload_ids.length;
  const eventPageLocationLabel = [eventPageForm.venue_name, [eventPageForm.city, eventPageForm.state].filter(Boolean).join(", ")].filter(Boolean).join(" in ");
  const eventPagePlaceLabel = [eventPageForm.city, eventPageForm.state].filter(Boolean).join(", ");
  const eventPageDetailCount = Number(Boolean(eventPageForm.event_type)) + Number(Boolean(eventPageLocationLabel));
  const eventPageServicesClass = eventPageDetailCount >= 2 ? "md:col-span-2" : eventPageDetailCount === 1 ? "md:col-span-3" : "md:col-span-4";
  const eventPageProductionDetails = eventPageForm.equipment_used;
  const eventPageFinalizeJobRunning = eventPageFinalizeJob?.status === "queued" || eventPageFinalizeJob?.status === "running";
  const eventPageSummary = eventPage?.is_published
    ? `Published at /events/${eventPage.slug} with ${eventPagePhotoCount} photo${eventPagePhotoCount === 1 ? "" : "s"}.`
    : eventPage
      ? `Draft ready with ${eventPagePhotoCount} selected photo${eventPagePhotoCount === 1 ? "" : "s"}.`
      : "No event page draft yet.";
  const scheduleSummary = form.schedule_items.length === 0
    ? "No scheduled events yet."
    : `${form.schedule_items.length} scheduled event${form.schedule_items.length === 1 ? "" : "s"} · Estimated labor ${formatCurrencyFromCents(laborCostCents)}.`;
  const actualSummary = form.labor_entries.length === 0
    ? "No actual work logged."
    : `${form.labor_entries.length} actual entr${form.labor_entries.length === 1 ? "y" : "ies"} · Actual labor ${formatCurrencyFromCents(actualLaborCostCents)}.`;
  const equipmentSummary = form.show_equipment_items.length === 0
    ? "No equipment or packages added."
    : `${form.show_equipment_items.length} line${form.show_equipment_items.length === 1 ? "" : "s"} · Equipment ${formatCurrencyFromCents(equipmentCostCents)}.`;
  const expensesSummary = form.show_expenses.length === 0
    ? "No expenses added."
    : `${form.show_expenses.length} expense${form.show_expenses.length === 1 ? "" : "s"} · Reimbursable ${formatCurrencyFromCents(reimbursableExpenseCostCents)}.`;
  const costsSummary = `Total ${formatCurrencyFromCents(totalCents)} · Balance due ${formatCurrencyFromCents(balanceDueCents)}.`;
  const parametersSummary = parameters.length === 0
    ? "No custom show parameters."
    : `${parameters.length} configurable parameter${parameters.length === 1 ? "" : "s"}.`;

  function toggleSection(section: ShowSection) {
    setExpandedSections((current) => ({
      ...current,
      [section]: !current[section],
    }));
  }

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!savedMessage) return;

    const timer = window.setTimeout(() => {
      setSavedMessage(null);
    }, 3500);

    return () => {
      window.clearTimeout(timer);
    };
  }, [savedMessage]);

  useEffect(() => {
    if (!user || authLoading || !id) return;

    let cancelled = false;

    async function loadShow() {
      setLoading(true);
      setShowLoaded(false);
      setError(null);
      setSavedMessage(null);

      try {
        const res = await fetch(`/api/shows/${id}`, {
          credentials: "include",
        });

        if (res.status === 404) {
          setError("Show not found.");
          return;
        }

        if (!res.ok) {
          setError("Failed to load show.");
          return;
        }

        const data = await res.json();
        const show: ShowResponse = data.show;
        if (cancelled) return;

        setForm(formFromShow(show));
        setSavedForm(JSON.stringify(formFromShow(show)));
        setParameters(show.parameters ?? []);
        setLaborRates(show.labor_rates ?? []);
        setInventoryItems(show.inventory_items ?? []);
        setPackages(show.packages ?? []);
        setClients(show.clients ?? show.show_clients ?? []);
        setSelectedClientId("");
        setVenues(show.venues ?? []);
        setMediaUploads(show.media_uploads ?? []);
        setCreatedAt(show.created_at ?? "");
        setShowLoaded(true);

        const eventPageRes = await fetch(`/api/shows/${id}/event-page`, {
          credentials: "include",
        });
        if (eventPageRes.ok) {
          const eventPageData = await eventPageRes.json();
          const loadedEventPage: EventPage | null = eventPageData.event_page ?? null;
          if (!cancelled) {
            setEventPage(loadedEventPage);
            setEventPageForm(eventPageFormFromPage(loadedEventPage));
          }
        }

        const latestGenerateJobRes = await fetch(`/api/shows/${id}/event-page/llm-jobs/latest?type=event_page_generate`, {
          credentials: "include",
        });
        if (latestGenerateJobRes.ok && !cancelled) {
          const latestGenerateJobData = await latestGenerateJobRes.json().catch(() => ({}));
          const latestGenerateJob = latestGenerateJobData.llm_job as LlmJob | null;
          const createdAt = latestGenerateJob?.created_at ? new Date(latestGenerateJob.created_at).getTime() : 0;
          const recent = createdAt > 0 && Date.now() - createdAt < 6 * 60 * 60 * 1000;
          if (latestGenerateJob && recent) {
            if (latestGenerateJob.status === "completed") {
              applyCompletedEventPageJob(latestGenerateJob, "AI finished the event page draft while you were away.");
            } else if (latestGenerateJob.status !== "failed") {
              setSavedMessage("AI is still drafting on the server. You can leave this page and come back.");
              void pollEventPageLlmJob(latestGenerateJob, {
                successMessage: "Event page draft generated.",
                failureMessage: "Could not generate event page",
              });
            }
          }
        }

        const latestFinalizeJobRes = await fetch(`/api/shows/${id}/event-page/llm-jobs/latest?type=event_page_finalize`, {
          credentials: "include",
        });
        if (latestFinalizeJobRes.ok && !cancelled) {
          const latestFinalizeJobData = await latestFinalizeJobRes.json().catch(() => ({}));
          const latestFinalizeJob = latestFinalizeJobData.llm_job as LlmJob | null;
          const createdAt = latestFinalizeJob?.created_at ? new Date(latestFinalizeJob.created_at).getTime() : 0;
          const recent = createdAt > 0 && Date.now() - createdAt < 6 * 60 * 60 * 1000;
          if (latestFinalizeJob && recent) {
            setEventPageFinalizeJob(latestFinalizeJob);
            if (latestFinalizeJob.status === "completed") {
              applyCompletedEventPageJob(latestFinalizeJob, "AI finished the event page while you were away.");
            } else if (latestFinalizeJob.status !== "failed") {
              setSavedMessage("AI is still writing on the server. You can leave this page and come back.");
              void pollEventPageLlmJob(latestFinalizeJob, {
                successMessage: "Event page finalized for approval.",
                failureMessage: "Could not finalize event page",
              });
            }
          }
        }
      } catch {
        if (!cancelled) setError("Unable to reach the server.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadShow();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading, id]);

  async function parseLlmDescription() {
    if (!llmDescription.trim()) {
      setError("Paste a text, email, or show description first.");
      return;
    }

    setLlmParsing(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch("/api/shows/parse-update", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          description: llmDescription,
          title: form.title,
          status: form.status,
          location_text: form.location_text,
          venue_id: form.venue_id || null,
          show_notes: form.parameters.notes ?? "",
          schedule_items: form.schedule_items.map((item) => ({
            item_type: item.item_type,
            starts_at: fromDatetimeLocal(item.starts_at),
            ends_at: fromDatetimeLocal(item.ends_at),
            notes: item.notes,
          })),
          venues: venues.map((venue) => ({
            id: venue.id,
            venue_id: venue.id,
            name: venue.name,
            address_line1: venue.address_line1,
            city: venue.city,
            state: venue.state,
            postal_code: venue.postal_code,
          })),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.update) {
        setError(data.error ? `Could not parse description: ${data.error}` : "Could not parse description.");
        return;
      }

      const quote = data.update as {
        title?: string;
        location_text?: string;
        status?: ShowStatus;
        schedule_action?: "add" | "update" | "none";
        target_schedule_index?: number | null;
        item_type?: ScheduleItemType | "";
        venue_id?: string | null;
        venue_name?: string | null;
        suggested_new_venue?: SuggestedVenue | null;
        starts_at?: string | null;
        ends_at?: string | null;
        notes?: string | null;
        show_notes?: string | null;
      };

      setPendingParsedQuote({
        title: quote.title ?? "",
        location_text: quote.location_text ?? "",
        status: quote.status ?? "",
        schedule_action: quote.schedule_action ?? "none",
        target_schedule_index: quote.target_schedule_index ?? null,
        item_type: quote.item_type ?? "",
        venue_id: quote.venue_id ?? null,
        venue_name: quote.venue_name ?? "",
        suggested_new_venue: quote.suggested_new_venue ?? null,
        starts_at: quote.starts_at ?? null,
        ends_at: quote.ends_at ?? null,
        notes: quote.notes ?? "",
        show_notes: quote.show_notes ?? "",
      });
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setLlmParsing(false);
    }
  }

  function removePendingParsedField(field: keyof ParsedQuote) {
    setPendingParsedQuote((current) => {
      if (!current) return current;

      if (field === "starts_at" || field === "ends_at") {
        return { ...current, [field]: null };
      }

      if (field === "target_schedule_index") {
        return { ...current, target_schedule_index: null };
      }

      if (field === "schedule_action") {
        return { ...current, schedule_action: "none" };
      }

      if (field === "venue_id") {
        return { ...current, venue_id: null, venue_name: "" };
      }

      if (field === "suggested_new_venue") {
        return { ...current, suggested_new_venue: null };
      }

      return { ...current, [field]: "" };
    });
  }

  function rejectParsedQuote() {
    setPendingParsedQuote(null);
    setError(null);
  }

  function approveParsedQuote() {
    if (!pendingParsedQuote) return;

    const startsAt = toDatetimeLocal(pendingParsedQuote.starts_at);
    const endsAt = toDatetimeLocal(pendingParsedQuote.ends_at);
    const startParts = schedulePartsFromDatetimeLocal(startsAt);
    const endParts = schedulePartsFromDatetimeLocal(endsAt);
    const llmVenue = pendingParsedQuote.venue_id
      ? venues.find((venue) => venue.id === pendingParsedQuote.venue_id)
      : null;
    const matchedVenue = llmVenue ?? findSimilarVenue(pendingParsedQuote.location_text, venues);

    setForm((current) => {
      const nextScheduleItems = [...current.schedule_items];
      const targetIndex = pendingParsedQuote.target_schedule_index != null
        ? pendingParsedQuote.target_schedule_index - 1
        : -1;

      if (pendingParsedQuote.schedule_action === "update" && targetIndex >= 0 && targetIndex < nextScheduleItems.length) {
        const existing = nextScheduleItems[targetIndex];
        nextScheduleItems[targetIndex] = {
          ...existing,
          item_type: pendingParsedQuote.item_type || existing.item_type,
          start_date: startsAt ? startParts.date : existing.start_date,
          start_year: startsAt ? startParts.year : existing.start_year,
          start_time: startsAt ? startParts.time : existing.start_time,
          end_date: endsAt ? endParts.date : existing.end_date,
          end_year: endsAt ? endParts.year : existing.end_year,
          end_time: endsAt ? endParts.time : existing.end_time,
          starts_at: startsAt || existing.starts_at,
          ends_at: endsAt || existing.ends_at,
          notes: pendingParsedQuote.notes.trim() || existing.notes,
        };
      } else if (
        pendingParsedQuote.schedule_action === "add"
        && (startsAt || endsAt || pendingParsedQuote.notes.trim() || pendingParsedQuote.item_type)
      ) {
        nextScheduleItems.push({
          id: null,
          item_type: pendingParsedQuote.item_type || "show",
          start_date: startParts.date,
          start_year: startParts.year,
          start_time: startParts.time,
          end_date: endParts.date || startParts.date,
          end_year: endParts.year || startParts.year,
          end_time: endParts.time,
          starts_at: startsAt,
          ends_at: endsAt,
          auto_end_at: "",
          labor_rate_id: "",
          labor_bonuses: [],
          notes: pendingParsedQuote.notes,
        });
      }

      return {
        ...current,
        title: pendingParsedQuote.title || current.title,
        status: pendingParsedQuote.status || current.status,
        venue_id: matchedVenue?.id || (pendingParsedQuote.location_text ? "" : current.venue_id),
        location_text: matchedVenue ? current.location_text : pendingParsedQuote.location_text || current.location_text,
        schedule_items: nextScheduleItems,
        parameters: pendingParsedQuote.show_notes
          ? { ...current.parameters, notes: pendingParsedQuote.show_notes }
          : current.parameters,
      };
    });

    setPendingParsedQuote(null);
    setError(null);
    setSavedMessage(matchedVenue
      ? `Parsed fields applied and venue matched to ${matchedVenue.name}. Save the show to keep them.`
      : "Parsed fields applied. Save the show to keep them."
    );
    setExpandedSections((current) => ({
      ...current,
      overview: true,
      scheduled: true,
      parameters: Boolean(pendingParsedQuote.show_notes) || current.parameters,
    }));
  }

  async function createSuggestedVenue() {
    const suggestedVenue = pendingParsedQuote?.suggested_new_venue;
    if (!suggestedVenue?.name) return;

    setCreatingSuggestedVenue(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch("/api/venues", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(suggestedVenue),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.venue?.id) {
        setError(data.error ? `Could not create venue: ${data.error}` : "Could not create venue.");
        return;
      }

      const venue: VenueOption = data.venue;
      setVenues((current) => [...current, venue].sort((a, b) => a.name.localeCompare(b.name)));
      updateField("venue_id", venue.id);
      setPendingParsedQuote((current) => current
        ? {
            ...current,
            venue_id: venue.id,
            venue_name: venue.name,
            suggested_new_venue: null,
          }
        : current
      );
      setSavedMessage("Venue added.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setCreatingSuggestedVenue(false);
    }
  }

  function updateField<K extends keyof Omit<ShowForm, "parameters">>(key: K, value: ShowForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateParameter(key: string, value: string) {
    setForm((current) => ({
      ...current,
      parameters: {
        ...current.parameters,
        [key]: value,
      },
    }));
  }

  function updateNewVenueField<K extends keyof NewVenueForm>(key: K, value: NewVenueForm[K]) {
    setNewVenue((current) => ({ ...current, [key]: value }));
  }

  function updateNewClientField<K extends keyof NewClientForm>(key: K, value: NewClientForm[K]) {
    setNewClient((current) => ({ ...current, [key]: value }));
  }

  function addSelectedClient() {
    if (!selectedClientId) return;

    setForm((current) => ({
      ...current,
      client_user_ids: current.client_user_ids.includes(selectedClientId)
        ? current.client_user_ids
        : [...current.client_user_ids, selectedClientId],
    }));
    setSelectedClientId("");
  }

  function removeClient(clientId: string) {
    setForm((current) => ({
      ...current,
      client_user_ids: current.client_user_ids.filter((id) => id !== clientId),
    }));
  }

  async function createClient() {
    setCreatingClient(true);
    setError(null);

    try {
      const res = await fetch("/api/clients", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(newClient),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.client?.id) {
        setError(data.error ? `Could not create client: ${data.error}` : "Could not create client.");
        return;
      }

      const client: ClientOption = data.client;
      setClients((current) => {
        const withoutDuplicate = current.filter((item) => item.id !== client.id);
        return [...withoutDuplicate, client].sort((a, b) => formatClientName(a).localeCompare(formatClientName(b)));
      });
      setForm((current) => ({
        ...current,
        client_user_ids: current.client_user_ids.includes(client.id)
          ? current.client_user_ids
          : [...current.client_user_ids, client.id],
      }));
      setNewClient(emptyNewClientForm);
      setAddingClient(false);
      setSavedMessage("Client added.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setCreatingClient(false);
    }
  }

  async function createVenue() {
    setCreatingVenue(true);
    setError(null);

    try {
      const res = await fetch("/api/venues", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(newVenue),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.venue?.id) {
        setError(data.error ? `Could not create venue: ${data.error}` : "Could not create venue.");
        return;
      }

      const venue: VenueOption = data.venue;
      setVenues((current) => [...current, venue].sort((a, b) => a.name.localeCompare(b.name)));
      updateField("venue_id", venue.id);
      setNewVenue(emptyNewVenueForm);
      setAddingVenue(false);
      setSavedMessage("Venue added.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setCreatingVenue(false);
    }
  }

  function mergeMediaUploads(nextMedia: MediaUpload[]) {
    setMediaUploads((current) => {
      const byId = new Map(current.map((media) => [media.id, media]));
      nextMedia.forEach((media) => byId.set(media.id, media));
      return Array.from(byId.values()).sort((a, b) => {
        const aDate = new Date(a.taken_at || a.uploaded_at).getTime();
        const bDate = new Date(b.taken_at || b.uploaded_at).getTime();
        return bDate - aDate;
      });
    });
  }

  function isCompleteMediaUpload(media: CompressionMedia): media is MediaUpload {
    return Boolean(
      media.id
        && media.show_id
        && media.filename
        && media.original_filename
        && media.mime_type
        && media.uploaded_at
        && media.view_url
        && media.download_url
    );
  }

  useEffect(() => {
    if (!id) return;
    const updates = Object.values(mediaUpdates).filter((media): media is MediaUpload => (
      media.show_id === id && isCompleteMediaUpload(media)
    ));
    if (updates.length === 0) return;
    setMediaUploads((current) => {
      const byId = new Map(current.map((media) => [media.id, media]));
      updates.forEach((media) => byId.set(media.id, media));
      return Array.from(byId.values()).sort((a, b) => {
        const aDate = new Date(a.taken_at || a.uploaded_at).getTime();
        const bDate = new Date(b.taken_at || b.uploaded_at).getTime();
        return bDate - aDate;
      });
    });
  }, [id, mediaUpdates]);

  useEffect(() => {
    const mediaIds = new Set(mediaUploads.flatMap((media) => [
      media.id,
      media.compressed_from_media_upload_id,
    ].filter(Boolean) as string[]));
    const failedJob = compressionJobs.find((job) => (
      job.status === "failed"
      && !reportedCompressionFailureJobIds.includes(job.id)
      && (job.media_ids ?? []).some((mediaId) => mediaIds.has(mediaId))
    ));
    if (!failedJob) return;

    setReportedCompressionFailureJobIds((current) => [...current, failedJob.id]);
    setSavedMessage(null);
    setError("Media compression failed. Check the compression job result or server logs for details.");
  }, [compressionJobs, mediaUploads, reportedCompressionFailureJobIds]);

  function setMediaCompressionStatus(mediaIds: string[], status: MediaUpload["compression_status"]) {
    if (mediaIds.length === 0) return;
    const ids = new Set(mediaIds);
    setMediaUploads((current) => current.map((media) => (
      ids.has(media.id) ? { ...media, compression_status: status } : media
    )));
  }

  async function uploadMediaFiles(files: FileList | null) {
    if (!id || !files || files.length === 0) return;

    setMediaUploading(true);
    setError(null);
    setSavedMessage(null);

    const selectedFiles = Array.from(files);
    const directFiles = selectedFiles.filter((file) => file.size <= showMediaChunkBytes);
    const chunkedFiles = selectedFiles.filter((file) => file.size > showMediaChunkBytes);

    try {
      const uploadedMedia: MediaUpload[] = [];

      if (directFiles.length > 0) {
        const body = new FormData();
        directFiles.forEach((file) => body.append("media", file));
        body.append("taken_at", JSON.stringify(directFiles.map(timestampFromFile)));

        const res = await fetch(`/api/shows/${id}/media`, {
          method: "POST",
          credentials: "include",
          body,
        });
        const data = await res.json().catch(() => ({}));

        if (!res.ok) {
          setError(uploadErrorMessage(data, "Could not upload media"));
          return;
        }

        uploadedMedia.push(...((data.media ?? []) as MediaUpload[]));
      }

      for (const file of chunkedFiles) {
        const totalChunks = Math.ceil(file.size / showMediaChunkBytes);
        const uploadId = showMediaUploadIdForFile(file);

        for (let index = 0; index < totalChunks; index += 1) {
          const start = index * showMediaChunkBytes;
          const end = Math.min(file.size, start + showMediaChunkBytes);
          const body = new FormData();
          body.append("chunk", file.slice(start, end), file.name);
          body.append("upload_id", uploadId);
          body.append("chunk_index", String(index));
          body.append("total_chunks", String(totalChunks));
          body.append("original_filename", file.name);
          body.append("mime_type", file.type || "application/octet-stream");
          body.append("taken_at", timestampFromFile(file));

          let uploaded = false;
          for (let attempt = 1; attempt <= showMediaChunkUploadAttempts; attempt += 1) {
            let res: Response;
            let data: Record<string, unknown>;
            try {
              res = await fetch(`/api/shows/${id}/media/chunk`, {
                method: "POST",
                credentials: "include",
                body,
              });
              data = await res.json().catch(() => ({}));
            } catch {
              if (attempt < showMediaChunkUploadAttempts) {
                await wait(750 * attempt);
                continue;
              }
              throw new Error("chunk_upload_network_error");
            }

            if (res.status === 499 && attempt < showMediaChunkUploadAttempts) {
              await wait(750 * attempt);
              continue;
            }

            if (!res.ok) {
              setError(uploadErrorMessage(data, `Could not upload ${file.name} chunk ${index + 1} of ${totalChunks}`));
              return;
            }

            uploaded = true;
            if (data.complete) {
              uploadedMedia.push(...((data.media ?? []) as MediaUpload[]));
            }
            break;
          }

          if (!uploaded) {
            setError(`Could not upload ${file.name} chunk ${index + 1} of ${totalChunks}.`);
            return;
          }
        }
      }

      mergeMediaUploads(uploadedMedia);
      if (!eventPage && uploadedMedia.some(isImage)) {
        const eventPageRes = await fetch(`/api/shows/${id}/event-page`, { credentials: "include" });
        if (eventPageRes.ok) {
          const eventPageData = await eventPageRes.json();
          const page: EventPage | null = eventPageData.event_page ?? null;
          setEventPage(page);
          setEventPageForm(eventPageFormFromPage(page));
        }
      }
      setSavedMessage(`Uploaded ${uploadedMedia.length} media file${uploadedMedia.length === 1 ? "" : "s"}.`);
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setMediaUploading(false);
    }
  }

  async function compressShowMedia() {
    if (!id || mediaCompressing || mediaUploads.length === 0) return;

    setMediaCompressing(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}/media/compress`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(compressionErrorMessage(data));
        return;
      }

      const startedJob = data.compression_job as CompressionJob | undefined;
      if (startedJob?.id) {
        setMediaCompressionStatus(startedJob.media_ids ?? [], startedJob.status === "running" ? "started" : "queued");
        startTracking(startedJob);
        setSavedMessage(`Compression queued for ${startedJob.total} file${startedJob.total === 1 ? "" : "s"}.`);
        return;
      }

      const job = await compressionJobFromResponse(data);
      mergeMediaUploads(((job.media ?? []) as MediaUpload[]).map((media) => ({ ...media, compression_status: "finished" })));
      const summary = job.summary ?? {};
      const savedSize = formatFileSize(summary.saved_bytes ?? 0) || "0 B";
      setSavedMessage(`Compressed ${summary.compressed ?? 0} file${summary.compressed === 1 ? "" : "s"} and saved ${savedSize}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reach the server.");
    } finally {
      setMediaCompressing(false);
    }
  }

  async function compressSingleMedia(media: MediaUpload) {
    if (!id || mediaCompressingId || !canCompressMedia(media)) return;

    setMediaCompressingId(media.id);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}/media/${media.id}/compress`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(compressionErrorMessage(data));
        return;
      }

      const startedJob = data.compression_job as CompressionJob | undefined;
      if (startedJob?.id) {
        setMediaCompressionStatus(startedJob.media_ids ?? [media.id], startedJob.status === "running" ? "started" : "queued");
        startTracking({ ...startedJob, media_ids: startedJob.media_ids ?? [media.id] });
        setSavedMessage("Compression queued.");
        return;
      }

      const job = await compressionJobFromResponse(data);
      mergeMediaUploads(((job.media ?? []) as MediaUpload[]).map((media) => ({ ...media, compression_status: "finished" })));
      const summary = job.summary ?? {};
      const savedSize = formatFileSize(summary.saved_bytes ?? 0) || "0 B";
      if ((summary.compressed ?? 0) > 0) {
        setSavedMessage(`Compressed media and saved ${savedSize}.`);
      } else if ((summary.skipped ?? 0) > 0) {
        setSavedMessage("Media was already small enough or cannot be compressed further.");
      } else {
        setError("Could not compress media.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to reach the server.");
    } finally {
      setMediaCompressingId(null);
    }
  }

  function beginMediaDelete(mediaId: string) {
    setMediaDeleteId(mediaId);
    setMediaDeleteConfirmation("");
    setSavedMessage(null);
  }

  function cancelMediaDelete() {
    setMediaDeleteId(null);
    setMediaDeleteConfirmation("");
  }

  async function deleteMedia(media: MediaUpload) {
    if (!id || mediaDeleteConfirmation !== "DELETE MEDIA") return;

    setMediaDeletingId(media.id);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}/media/${media.id}`, {
        method: "DELETE",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ confirmation: mediaDeleteConfirmation }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error ? `Could not delete media: ${data.error}` : "Could not delete media.");
        return;
      }

      setMediaUploads((current) => current.filter((item) => item.id !== media.id));
      setEventPageForm((current) => ({
        ...current,
        media_upload_ids: current.media_upload_ids.filter((mediaId) => mediaId !== media.id),
      }));
      setMediaDeleteId(null);
      setMediaDeleteConfirmation("");
      setSavedMessage("Media deleted.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setMediaDeletingId(null);
    }
  }

  async function removeUncompressedMedia() {
    if (!id || mediaRemovingUncompressed || uncompressedMediaWithCompressedCopies.length === 0) return;

    const count = uncompressedMediaWithCompressedCopies.length;
    if (!window.confirm(`Remove ${count} uncompressed original file${count === 1 ? "" : "s"} that already have compressed copies?`)) return;

    setMediaRemovingUncompressed(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}/media/uncompressed`, {
        method: "DELETE",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ confirmation: "REMOVE UNCOMPRESSED" }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error ? `Could not remove uncompressed media: ${data.error}` : "Could not remove uncompressed media.");
        return;
      }

      const nextMedia = Array.isArray(data.media) ? data.media as MediaUpload[] : [];
      const removed = Array.isArray(data.removed) ? data.removed as Array<{ id?: string; replacement_media_upload_id?: string; removed_compressed_variant_id?: string }> : [];
      const replacements = new Map(
        removed.flatMap((item) => {
          if (!item.id || !item.replacement_media_upload_id) return [];
          return [
            [item.id, item.replacement_media_upload_id],
            item.removed_compressed_variant_id ? [item.removed_compressed_variant_id, item.replacement_media_upload_id] : null,
          ].filter((entry): entry is [string, string] => Boolean(entry));
        })
      );

      setMediaUploads(nextMedia);
      setEventPageForm((current) => ({
        ...current,
        media_upload_ids: current.media_upload_ids.map((mediaId) => replacements.get(mediaId) ?? mediaId),
      }));
      setShowOriginalAndCompressedMedia(false);
      setSavedMessage(`Removed ${removed.length} uncompressed original file${removed.length === 1 ? "" : "s"}.`);
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setMediaRemovingUncompressed(false);
    }
  }

  function updateEventPageField<K extends keyof EventPageForm>(key: K, value: EventPageForm[K]) {
    setEventPageFinalPreview(false);
    setEventPageClearConfirming(false);
    setEventPageForm((current) => ({ ...current, [key]: value }));
  }

  function toggleEventPageMedia(mediaId: string) {
    setEventPageFinalPreview(false);
    setEventPageClearConfirming(false);
    setEventPageForm((current) => {
      const selected = current.media_upload_ids.includes(mediaId);
      const nextMediaIds = selected
        ? current.media_upload_ids.filter((id) => id !== mediaId)
        : [...current.media_upload_ids, mediaId].slice(0, 10);
      return { ...current, media_upload_ids: nextMediaIds };
    });
  }

  async function copyEventPageText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setSavedMessage(`${label} copied.`);
    } catch {
      setError("Could not copy text to clipboard.");
    }
  }

  function socialPostKey(post: SocialPost, index: number) {
    return post.id || `${post.platform}-${post.post_type}-${index}`;
  }

  function updateSocialPostRevisionRequest(key: string, value: string) {
    setSocialPostRevisionRequests((current) => ({ ...current, [key]: value }));
  }

  function applyCompletedEventPageJob(job: LlmJob, message?: string) {
    const page = job.result?.event_page;
    if (!page) return false;
    setEventPage(page);
    setEventPageForm(eventPageFormFromPage(page));
    setEventPageLlmInstructions(page.ai_writing_notes || "");
    setEventPageFinalPreview(job.job_type === "event_page_finalize");
    if (job.job_type === "event_page_finalize") setEventPageFinalizedForApproval(true);
    if (job.job_type === "event_page_generate") setEventPageFinalizedForApproval(false);
    if (message) setSavedMessage(message);
    return true;
  }

  async function fetchEventPageLlmJob(jobId: string) {
    if (!id) return null;
    const res = await fetch(`/api/shows/${id}/event-page/llm-jobs/${jobId}`, { credentials: "include" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.llm_job) return null;
    return data.llm_job as LlmJob;
  }

  async function pollEventPageLlmJob(initialJob: LlmJob, options: { socialPostKey?: string; successMessage: string; failureMessage: string }) {
    let job = initialJob;
    if (job.job_type === "event_page_finalize") {
      setEventPageFinalizeJob(job);
      setEventPageFinalizing(job.status !== "completed" && job.status !== "failed");
    }
    if (job.job_type === "event_page_generate") {
      setEventPageGenerating(job.status !== "completed" && job.status !== "failed");
    }
    if (options.socialPostKey) {
      setSocialPostRevisionJobs((current) => ({ ...current, [options.socialPostKey!]: job }));
      setSocialPostRevisingId(job.target_id);
    }

    try {
      while (job.status !== "completed" && job.status !== "failed") {
        await wait(2000);
        const nextJob = await fetchEventPageLlmJob(job.id);
        if (!nextJob) throw new Error("job_unavailable");
        job = nextJob;
        if (job.job_type === "event_page_finalize") setEventPageFinalizeJob(job);
        if (job.job_type === "event_page_generate") setEventPageGenerating(job.status !== "completed" && job.status !== "failed");
        if (options.socialPostKey) {
          setSocialPostRevisionJobs((current) => ({ ...current, [options.socialPostKey!]: job }));
        }
      }

      if (job.status === "failed") {
        setError(job.error ? `${options.failureMessage}: ${job.error}` : options.failureMessage);
        return;
      }

      applyCompletedEventPageJob(job, options.successMessage);
      if (options.socialPostKey) {
        setSocialPostRevisionRequests((current) => ({ ...current, [options.socialPostKey!]: "" }));
      }
    } catch {
      setSavedMessage("AI job is still running on the server. You can leave this page and come back.");
    } finally {
      if (job.job_type === "event_page_finalize") setEventPageFinalizing(false);
      if (job.job_type === "event_page_generate") setEventPageGenerating(false);
      if (options.socialPostKey) setSocialPostRevisingId(null);
    }
  }

  async function reviseSocialPost(post: SocialPost, index: number) {
    if (!id || !post.id) return;
    const key = socialPostKey(post, index);
    const revisionInstructions = (socialPostRevisionRequests[key] || "").trim();
    if (!revisionInstructions) {
      setError("Add revision notes for that social post first.");
      return;
    }

    setSocialPostRevisingId(post.id);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}/event-page/social-posts/${post.id}/revise`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ revision_instructions: revisionInstructions }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 202 && data.llm_job) {
        const job = data.llm_job as LlmJob;
        setSavedMessage(`${post.platform} revision started. You can leave this page while AI works.`);
        void pollEventPageLlmJob(job, {
          socialPostKey: key,
          successMessage: `${post.platform} post revised.`,
          failureMessage: `Could not revise ${post.platform} post`,
        });
        return;
      }

      if (!res.ok || !data.event_page) {
        setError(data.error ? `Could not revise social post: ${data.error}` : "Could not revise social post.");
        return;
      }

      const page: EventPage = data.event_page;
      setEventPage(page);
      setEventPageForm(eventPageFormFromPage(page));
      setSocialPostRevisionRequests((current) => ({ ...current, [key]: "" }));
      setSavedMessage(`${post.platform} post revised.`);
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setSocialPostRevisingId(null);
    }
  }

  function renderEventPageSocialPosts() {
    return (
      <div>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Social media posts</h3>
            <p className="mt-1 text-xs text-white/50">Copy the caption and use the event page photos for each platform.</p>
          </div>
        </div>

        {eventPageSocialPosts.length === 0 ? (
          <div className="mt-3 rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
            Generate or save the event page to create social posts.
          </div>
        ) : (
          <div className="mt-3 space-y-3">
            {eventPageSocialPosts.map((post, index) => {
              const key = socialPostKey(post, index);
              const postPhotos = selectedEventPageMedia;
              const revisionJob = socialPostRevisionJobs[key];
              const revising = Boolean(
                post.id
                && (
                  socialPostRevisingId === post.id
                  || revisionJob?.status === "queued"
                  || revisionJob?.status === "running"
                )
              );
              const destinationLinks = socialPostDestinationLinks(post.platform);
              return (
                <details key={key} className="group rounded-xl border border-white/15 bg-black/25">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <div className="font-semibold text-white">{post.platform}</div>
                      <div className="mt-1 text-xs text-white/50">{post.post_type === "Feed caption" ? "Post" : post.post_type}</div>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-white/45">
                      {postPhotos.length} photo{postPhotos.length === 1 ? "" : "s"}
                      <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
                    </div>
                  </summary>
                  <div className="border-t border-white/10 px-4 pb-4 pt-3">
                    <div className="flex flex-wrap justify-end gap-2">
                      {destinationLinks.map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                        >
                          <ExternalLink className="h-4 w-4" />
                          {link.label}
                        </a>
                      ))}
                      <button
                        type="button"
                        onClick={() => void copyEventPageText(post.text, `${post.platform} post`)}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                      >
                        <Clipboard className="h-4 w-4" />
                        Copy
                      </button>
                    </div>
                    <textarea
                      value={post.text}
                      readOnly
                      rows={8}
                      className="mt-3 w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm leading-6 text-white/80 outline-none"
                    />
                    {post.notes && <p className="mt-2 text-xs text-white/50">{post.notes}</p>}
                    {postPhotos.length > 0 && (
                      <>
                        <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6">
                          {postPhotos.slice(0, 6).map((media) => (
                            <img key={media.id} src={media.view_url} alt={media.original_filename} className="aspect-square rounded-lg object-cover" loading="lazy" />
                          ))}
                        </div>
                        <div className="mt-2 text-xs text-white/45">
                          Photos mirror the event page selection: {postPhotos.map((media) => media.original_filename).join(", ")}
                        </div>
                      </>
                    )}
                    <div className="mt-4 border-t border-white/10 pt-4">
                      <label className="text-sm text-white/75">
                        Revision notes
                        <textarea
                          value={socialPostRevisionRequests[key] || ""}
                          onChange={(event) => updateSocialPostRevisionRequest(key, event.target.value)}
                          rows={3}
                          className={fieldClass()}
                          placeholder={`Example: Make the ${post.platform} post warmer and shorter, with less sales language.`}
                        />
                      </label>
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          onClick={() => void reviseSocialPost(post, index)}
                          disabled={!post.id || revising || eventPageSaving || eventPageGenerating || eventPageFinalizing}
                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          {revising ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                          Revise this post
                        </button>
                      </div>
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  async function generateEventPage() {
    if (!id) return;

    setEventPageGenerating(true);
    setError(null);
    setSavedMessage(null);
    setEventPageClearConfirming(false);

    try {
      const res = await fetch(`/api/shows/${id}/event-page/generate`, {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 202 && data.llm_job) {
        const job = data.llm_job as LlmJob;
        setSavedMessage("Event page draft generation started on the server. You can leave this page and come back.");
        void pollEventPageLlmJob(job, {
          successMessage: "Event page draft generated.",
          failureMessage: "Could not generate event page",
        });
        return;
      }

      if (!res.ok || !data.event_page) {
        setError(data.error ? `Could not generate event page: ${data.error}` : "Could not generate event page.");
        return;
      }

      const page: EventPage = data.event_page;
      setEventPage(page);
      setEventPageForm(eventPageFormFromPage(page));
      setEventPageLlmInstructions(page.ai_writing_notes || data.ai_writing_notes || "");
      setEventPageFinalPreview(false);
      setEventPageFinalizedForApproval(false);
      setExpandedSections((current) => ({ ...current, eventPage: true }));
      setSavedMessage("Event page draft generated.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setEventPageGenerating(false);
    }
  }

  async function clearEventPage() {
    if (!id) return;

    if (!eventPageClearConfirming) {
      setEventPageClearConfirming(true);
      setSavedMessage(null);
      return;
    }

    setEventPageClearing(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}/event-page`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error ? `Could not clear event page: ${data.error}` : "Could not clear event page.");
        return;
      }

      setEventPage(null);
      setEventPageForm(eventPageFormFromPage(null));
      setEventPageFinalPreview(false);
      setEventPageFinalizedForApproval(false);
      setEventPageClearConfirming(false);
      setSavedMessage("Event page cleared. You can start from scratch.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setEventPageClearing(false);
    }
  }

  async function saveEventPage(publish: boolean) {
    if (!id) return;

    const nextIsPublished = publish || eventPageForm.is_published;

    setEventPageSaving(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}/event-page`, {
        method: "PUT",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...eventPageForm,
          services_provided: parseCommaList(eventPageForm.services_provided),
          equipment_used_is_description: eventPageFinalizedForApproval,
          is_published: nextIsPublished,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.event_page) {
        setError(data.error ? `Could not save event page: ${data.error}` : "Could not save event page.");
        return;
      }

      const page: EventPage = data.event_page;
      setEventPage(page);
      setEventPageForm(eventPageFormFromPage(page));
      setSavedMessage(nextIsPublished ? "Event page published." : "Event page saved as a draft.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setEventPageSaving(false);
    }
  }

  async function finalizeEventPage() {
    if (!id) return;

    setEventPageFinalizing(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}/event-page/finalize`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...eventPageForm,
          services_provided: parseCommaList(eventPageForm.services_provided),
          llm_instructions: eventPageLlmInstructions,
          is_published: false,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 202 && data.llm_job) {
        const job = data.llm_job as LlmJob;
        setEventPageFinalizeJob(job);
        setSavedMessage("AI writing started on the server. You can leave this page and come back.");
        void pollEventPageLlmJob(job, {
          successMessage: "Event page finalized for approval.",
          failureMessage: "Could not finalize event page",
        });
        return;
      }

      if (!res.ok || !data.event_page) {
        setError(data.error ? `Could not finalize event page: ${data.error}` : "Could not finalize event page.");
        return;
      }

      const page: EventPage = data.event_page;
      setEventPage(page);
      setEventPageForm(eventPageFormFromPage(page));
      setEventPageFinalPreview(true);
      setEventPageFinalizedForApproval(true);
      setSavedMessage("Event page finalized for approval.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setEventPageFinalizing(false);
    }
  }

  function addScheduleItem(itemType: ScheduleItemType = "show") {
    setForm((current) => ({
      ...current,
      schedule_items: [
        ...current.schedule_items,
        {
          id: null,
          item_type: itemType,
          start_date: "",
          start_year: String(new Date().getFullYear()),
          start_time: "",
          end_date: "",
          end_year: String(new Date().getFullYear()),
          end_time: "",
          starts_at: "",
          ends_at: "",
          auto_end_at: "",
          labor_rate_id: "",
          labor_bonuses: [],
          notes: "",
        },
      ],
    }));
  }

  function updateScheduleItem(index: number, updates: Partial<ScheduleItemForm>) {
    setForm((current) => ({
      ...current,
      schedule_items: current.schedule_items.map((item, itemIndex) => {
        if (itemIndex !== index) return item;

        const nextUpdates = { ...updates };
        if (updates.start_date !== undefined && (!item.end_date || item.end_date === item.start_date)) {
          nextUpdates.end_date = updates.start_date;
        }
        if (updates.start_year !== undefined && (!item.end_year || item.end_year === item.start_year)) {
          nextUpdates.end_year = updates.start_year;
        }
        if (
          updates.end_date !== undefined
          || updates.end_year !== undefined
          || updates.end_time !== undefined
        ) {
          nextUpdates.auto_end_at = "";
        }

        return normalizeScheduleDateTime({ ...item, ...nextUpdates }, laborRates);
      }),
    }));
  }

  function removeScheduleItem(index: number) {
    setForm((current) => ({
      ...current,
      schedule_items: current.schedule_items.filter((_, itemIndex) => itemIndex !== index),
    }));
  }

  function toggleScheduleItemBonus(index: number, bonus: AppliedLaborBonus, checked: boolean) {
    setForm((current) => ({
      ...current,
      schedule_items: current.schedule_items.map((item, itemIndex) => (
        itemIndex === index ? {
          ...item,
          labor_bonuses: [...item.labor_bonuses.filter((saved) => saved.id !== bonus.id), { ...bonus, is_applied: checked }],
        } : item
      )),
    }));
  }

  function addLaborEntry() {
    setForm((current) => {
      const defaultScheduleItem = nextScheduleItemForActualTime(current.schedule_items, current.labor_entries);
      const defaults = actualDefaultsForScheduleItem(defaultScheduleItem);

      return {
        ...current,
        labor_entries: [
          ...current.labor_entries,
          {
            id: null,
            person_user_id: user?.id ?? "",
            ...defaults,
          },
        ],
      };
    });
  }

  function updateLaborEntry(index: number, updates: Partial<LaborEntryForm>) {
    setForm((current) => ({
      ...current,
      labor_entries: current.labor_entries.map((entry, entryIndex) => (
        entryIndex === index ? { ...entry, ...updates } : entry
      )),
    }));
  }

  function toggleLaborEntryBonus(index: number, bonus: AppliedLaborBonus, checked: boolean) {
    setForm((current) => ({
      ...current,
      labor_entries: current.labor_entries.map((entry, entryIndex) => (
        entryIndex === index ? {
          ...entry,
          labor_bonuses: [...entry.labor_bonuses.filter((saved) => saved.id !== bonus.id), { ...bonus, is_applied: checked }],
        } : entry
      )),
    }));
  }

  function removeLaborEntry(index: number) {
    setForm((current) => ({
      ...current,
      labor_entries: current.labor_entries.filter((_, entryIndex) => entryIndex !== index),
    }));
  }

  function scheduleItemLabel(scheduleItem: ScheduleItemForm, index: number) {
    const startsAt = scheduleItem.starts_at
      ? new Date(scheduleItem.starts_at).toLocaleString()
      : "time TBD";
    return `#${index + 1} ${scheduleItem.item_type} - ${startsAt || "time TBD"}`;
  }

  async function runLaborClock(action: "clock_in" | "clock_out") {
    if (!id) return;

    setClocking(true);
    setError(null);
    setSavedMessage(null);

    const defaultScheduleItem = form.schedule_items.find((item) => item.id && item.labor_rate_id)
      ?? form.schedule_items.find((item) => item.id);

    try {
      const res = await fetch(`/api/shows/${id}/labor-clock`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action,
          labor_entry_id: action === "clock_out" ? openLaborEntry?.id : undefined,
          schedule_item_id: action === "clock_in" ? defaultScheduleItem?.id : undefined,
          rate_id: action === "clock_in" ? defaultScheduleItem?.labor_rate_id : undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error ? `Could not update actual work: ${data.error}` : "Could not update actual work.");
        return;
      }

      const show: ShowResponse = data.show;
      setForm(formFromShow(show));
      setSavedForm(JSON.stringify(formFromShow(show)));
      setParameters(show.parameters ?? []);
      setLaborRates(show.labor_rates ?? []);
      setInventoryItems(show.inventory_items ?? []);
      setPackages(show.packages ?? []);
      setClients(show.clients ?? show.show_clients ?? []);
      setVenues(show.venues ?? []);
      setMediaUploads(show.media_uploads ?? []);
      setSavedMessage(action === "clock_in" ? "Clocked in." : "Clocked out. You can edit the actual times below.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setClocking(false);
    }
  }

  function addShowEquipmentItem(targetType: ShowEquipmentTargetType = "equipment") {
    const candidates = targetType === "package" ? packages : inventoryItems;
    let message = "No stock is available to add to this show.";
    for (const candidate of candidates) {
      if (targetType === "package" && !packages.find((pkg) => pkg.id === candidate.id)?.items?.length) continue;
      const line: ShowEquipmentItemForm = { id: null, target_type: targetType, target_id: candidate.id, quantity: "1", price: "" };
      try {
        const requirements = resolveEquipmentItems([...form.show_equipment_items, line], inventoryItems, packages);
        const conflicts = findInventoryStockConflicts(requirements, inventoryItems);
        if (conflicts.length) {
          message = stockConflictMessage(conflicts);
          continue;
        }
        setEquipmentAddError(null);
        setForm((current) => ({ ...current, show_equipment_items: [...current.show_equipment_items, line] }));
        return;
      } catch {
        message = "Unable to expand this equipment. Check inventory links and quantities in Settings.";
      }
    }
    setEquipmentAddError(message);
  }

  function updateShowEquipmentItem(index: number, updates: Partial<ShowEquipmentItemForm>) {
    setEquipmentAddError(null);
    setForm((current) => ({
      ...current,
      show_equipment_items: current.show_equipment_items.map((item, itemIndex) => (
        itemIndex === index ? { ...item, ...updates, ...(updates.target_id !== undefined || updates.target_type !== undefined ? { price: "" } : {}) } : item
      )),
    }));
  }

  function updateShowEquipmentTargetType(index: number, targetType: ShowEquipmentTargetType) {
    const targetId = targetType === "package" ? packages[0]?.id ?? "" : inventoryItems[0]?.id ?? "";
    updateShowEquipmentItem(index, { target_type: targetType, target_id: targetId });
  }

  function removeShowEquipmentItem(index: number) {
    setEquipmentAddError(null);
    setForm((current) => ({
      ...current,
      show_equipment_items: current.show_equipment_items.filter((_, itemIndex) => itemIndex !== index),
    }));
  }

  function updateShowPackageItemQuantity(index: number, inventoryItemId: string, nextQuantity: number) {
    setEquipmentAddError(null);
    setForm((current) => {
      const line = current.show_equipment_items[index];
      if (line?.target_type !== "package") return current;
      const pkg = packages.find((entry) => entry.id === line.target_id);
      const quantity = Number(line.quantity);
      const selectedPart = pkg?.items?.find((part) => part.inventory_item_id === inventoryItemId);
      if (!selectedPart || !pkg?.items
        || !Number.isSafeInteger(quantity) || quantity <= 0
        || !Number.isSafeInteger(nextQuantity) || nextQuantity < 0 || nextQuantity >= selectedPart.quantity * quantity
        || pkg.items.some((part) => !Number.isSafeInteger(part.quantity * quantity) || part.quantity * quantity > 2147483647)) return current;

      const remainingItems: ShowEquipmentItemForm[] = pkg.items
        .map((part): ShowEquipmentItemForm => ({
          id: null,
          target_type: "equipment",
          target_id: part.inventory_item_id,
          quantity: String(part.inventory_item_id === inventoryItemId ? nextQuantity : part.quantity * quantity),
          price: "",
        }))
        .filter((part) => Number(part.quantity) > 0);

      return {
        ...current,
        show_equipment_items: current.show_equipment_items.flatMap((item, itemIndex) => (
          itemIndex === index ? remainingItems : [item]
        )),
      };
    });
  }

  function showEquipmentDefaultPrice(item: ShowEquipmentItemForm) {
    if (item.target_type === "package") {
      return packages.find((pkg) => pkg.id === item.target_id)?.default_rental_price_cents ?? 0;
    }

    return inventoryItems.find((equipment) => equipment.id === item.target_id)?.default_rental_price_cents ?? 0;
  }

  function showEquipmentIsRentable(item: ShowEquipmentItemForm) {
    if (item.target_type === "package") return true;
    const equipment = inventoryItems.find((entry) => entry.id === item.target_id);
    return equipment?.is_rentable !== false && !equipment?.is_container;
  }

  function addShowExpense() {
    setForm((current) => ({
      ...current,
      show_expenses: [
        ...current.show_expenses,
        {
          id: null,
          name: "",
          amount: "",
          is_reimbursable: false,
          receipt_media_upload_id: "",
        },
      ],
    }));
  }

  function updateShowExpense(index: number, updates: Partial<ShowExpenseForm>) {
    setForm((current) => ({
      ...current,
      show_expenses: current.show_expenses.map((expense, expenseIndex) => (
        expenseIndex === index ? { ...expense, ...updates } : expense
      )),
    }));
  }

  function removeShowExpense(index: number) {
    setForm((current) => ({
      ...current,
      show_expenses: current.show_expenses.filter((_, expenseIndex) => expenseIndex !== index),
    }));
  }

  async function saveShow({ stayOnPage }: { stayOnPage: boolean }) {
    if (!id) return false;
    if (equipmentStockError) {
      setError(equipmentStockError);
      return false;
    }
    if (pendingParsedQuote) {
      setError("Approve or reject the parsed result before saving the show.");
      return false;
    }

    setSaving(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/shows/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...form,
          subtotal_override_cents: centsFromDollars(form.subtotal_override),
          discount_percent: numberFromInput(form.discount_percent),
          paid_amount_cents: centsFromDollars(form.paid_amount) ?? 0,
          paid_in_full: form.paid_in_full,
          schedule_items: form.schedule_items.map((item) => ({
            id: item.id,
            item_type: item.item_type,
            starts_at: fromDatetimeLocal(item.starts_at),
            ends_at: fromDatetimeLocal(item.ends_at),
            labor_rate_id: item.labor_rate_id,
            labor_bonuses: item.labor_bonuses,
            notes: item.notes,
          })),
          labor_entries: form.labor_entries.map((entry) => ({
            ...entry,
            schedule_item_id: entry.schedule_item_id || null,
            person_user_id: entry.person_user_id || user?.id || null,
            rate_id: entry.rate_id || null,
            clock_in_at: fromDatetimeLocal(entry.clock_in_at),
            clock_out_at: fromDatetimeLocal(entry.clock_out_at),
          })),
          show_equipment_items: form.show_equipment_items.map((item) => ({
            package_id: item.target_type === "package" ? item.target_id : null,
            equipment_id: item.target_type === "equipment" ? item.target_id : null,
            quantity: Number(item.quantity),
            price_cents: showEquipmentIsRentable(item) ? centsFromDollars(item.price) : 0,
          })),
          show_expenses: form.show_expenses
            .filter((expense) => expense.name.trim() || expense.amount.trim() || expense.receipt_media_upload_id)
            .map((expense) => ({
              name: expense.name,
              amount_cents: centsFromDollars(expense.amount) ?? 0,
              is_reimbursable: expense.is_reimbursable,
              receipt_media_upload_id: expense.receipt_media_upload_id || null,
            })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error === "show_quantity_exceeds_stock" && Array.isArray(data.stock_conflicts)
          ? stockConflictMessage(data.stock_conflicts) : "Failed to save show.");
        return false;
      }

      const show: ShowResponse = data.show;
      setForm(formFromShow(show));
      setSavedForm(JSON.stringify(formFromShow(show)));
      setParameters(show.parameters ?? []);
      setLaborRates(show.labor_rates ?? []);
      setInventoryItems(show.inventory_items ?? []);
      setPackages(show.packages ?? []);
      setClients(show.clients ?? show.show_clients ?? []);
      setSelectedClientId("");
      setVenues(show.venues ?? []);
      setMediaUploads(show.media_uploads ?? []);

      if (stayOnPage) {
        setSavedMessage("Show saved.");
      } else {
        navigate(withSavedParam(returnTo));
      }
      return true;
    } catch {
      setError("Unable to reach the server.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function generateDocument(documentType: "quote" | "invoice" | "contract") {
    if (!id) return;

    const saved = await saveShow({ stayOnPage: true });
    if (saved) {
      navigate(`/shows/${id}/document?type=${documentType}`);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pendingParsedQuote) {
      setError("Approve or reject the parsed result before saving the show.");
      return;
    }

    await saveShow({ stayOnPage: false });
  }

  function renderParameter(parameter: ShowParameter) {
    const value = form.parameters[parameter.key] ?? "";
    const label = (
      <span>
        {parameter.label}
        {parameter.is_required && <span className="text-red-300"> *</span>}
      </span>
    );

    if (parameter.data_type === "select") {
      return (
        <label key={parameter.id} className="text-sm text-white/75">
          {label}
          <select
            value={value}
            onChange={(event) => updateParameter(parameter.key, event.target.value)}
            className={fieldClass()}
          >
            <option value="">Not set</option>
            {parameter.options.map((option) => (
              <option key={option.id} value={optionValue(parameter.key, option.key)}>
                {option.label}
              </option>
            ))}
          </select>
          {parameter.description && <p className="mt-1 text-xs text-white/45">{parameter.description}</p>}
        </label>
      );
    }

    if (parameter.data_type === "multi_select" && parameter.options.length > 0) {
      const selectedValues = value.split(",").map((item) => item.trim()).filter(Boolean);

      return (
        <label key={parameter.id} className="text-sm text-white/75">
          {label}
          <select
            multiple
            value={selectedValues}
            onChange={(event) => {
              const nextValue = Array.from(event.target.selectedOptions)
                .map((option) => option.value)
                .join(",");
              updateParameter(parameter.key, nextValue);
            }}
            className={`${fieldClass()} min-h-28`}
          >
            {parameter.options.map((option) => (
              <option key={option.id} value={optionValue(parameter.key, option.key)}>
                {option.label}
              </option>
            ))}
          </select>
          {parameter.description && <p className="mt-1 text-xs text-white/45">{parameter.description}</p>}
        </label>
      );
    }

    if (parameter.data_type === "bool") {
      return (
        <label key={parameter.id} className="flex items-center gap-3 rounded-xl border border-white/15 bg-black/20 px-3 py-2 text-sm text-white/75">
          <input
            type="checkbox"
            checked={value === "true"}
            onChange={(event) => updateParameter(parameter.key, event.target.checked ? "true" : "false")}
            className="h-4 w-4"
          />
          {label}
        </label>
      );
    }

    if (parameter.data_type === "json" || parameter.data_type === "multi_select" || parameter.key === "notes") {
      return (
        <label key={parameter.id} className="text-sm text-white/75 md:col-span-2">
          {label}
          <textarea
            value={value}
            onChange={(event) => updateParameter(parameter.key, event.target.value)}
            rows={parameter.key === "notes" ? 6 : 4}
            className={fieldClass()}
          />
          {parameter.description && <p className="mt-1 text-xs text-white/45">{parameter.description}</p>}
        </label>
      );
    }

    return (
      <label key={parameter.id} className="text-sm text-white/75">
        {label}
        <input
          type={parameter.data_type === "date" ? "date" : parameter.data_type === "int" ? "number" : "text"}
          value={parameter.data_type === "date" ? value.slice(0, 10) : value}
          onChange={(event) => updateParameter(parameter.key, event.target.value)}
          className={fieldClass()}
        />
        {parameter.description && <p className="mt-1 text-xs text-white/45">{parameter.description}</p>}
      </label>
    );
  }

  return (
    <div className="min-h-screen bg-black px-2 pb-10 pt-8 text-white sm:px-4 md:px-6 md:pb-12">
      <main className="mx-auto max-w-7xl">
        <SavedToast message={savedMessage} />
        {user?.is_master && id && <QuoteGenerationStatus id={id} />}

        <div className="mb-4 flex flex-col gap-3 md:mb-6 md:flex-row md:items-end md:justify-between">
          <div>
            <Link to={returnTo} className="mb-3 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
              <ArrowLeft className="h-4 w-4" />
              Shows
            </Link>
            <h1 className="max-w-4xl truncate text-xl font-semibold md:text-2xl">{showHeading}</h1>
            <p className="mt-1 text-xs text-white/60 md:text-sm">
              {showSubheading || "Update show details."}
            </p>
          </div>

          {id && id !== "new" && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => generateDocument("quote")}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                <FileText className="h-4 w-4" />
                Generate quote
              </button>
              <button
                type="button"
                onClick={() => generateDocument("invoice")}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                <ReceiptText className="h-4 w-4" />
                Generate invoice
              </button>
              <button
                type="button"
                onClick={() => generateDocument("contract")}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                <FileSignature className="h-4 w-4" />
                Generate contract
              </button>
            </div>
          )}
        </div>

        {id && id !== "new" && (
          <ShowNavigation id={id} returnTo={returnTo} disabled={loading || saving || llmParsing}
            hasUnsavedChanges={Boolean(savedForm && JSON.stringify(form) !== savedForm)
              || Boolean(pendingParsedQuote || llmDescription.trim())
              || JSON.stringify(eventPageForm) !== JSON.stringify(eventPageFormFromPage(eventPage))} />
        )}

        {loading && (
          <div className="flex items-center justify-center rounded-2xl border border-white/15 bg-white/10 py-16">
            <div className="inline-flex items-center gap-2 text-sm text-white/75">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading show...
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="mb-4 rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            {error}
          </div>
        )}

        {!loading && showLoaded && (
          <fieldset disabled={!user?.is_master}><legend>{!user?.is_master ? "Show details (read only)" : ""}</legend><form onSubmit={handleSubmit} className="space-y-3">
            <CollapsibleSection
              title="Overview"
              summary={overviewSummary}
              open={expandedSections.overview}
              onToggle={() => toggleSection("overview")}
            >
            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm text-white/75">
                Title
                <input
                  value={form.title}
                  onChange={(event) => updateField("title", event.target.value)}
                  className={fieldClass()}
                />
              </label>

              <label className="text-sm text-white/75">
                Status
                <select
                  value={form.status}
                  onChange={(event) => updateField("status", event.target.value as ShowStatus)}
                  className={fieldClass()}
                >
                  <option value="QUOTE">QUOTE</option>
                  <option value="CONFIRMED">CONFIRMED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
              </label>

              <label className="text-sm text-white/75 md:col-span-2">
                Importance
                <select
                  value={form.show_importance}
                  onChange={(event) => updateField("show_importance", event.target.value as ShowImportance)}
                  className={fieldClass()}
                >
                  {showImportanceOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <span className="mt-1 block text-xs text-white/45">
                  {showImportanceOptions.find((option) => option.value === form.show_importance)?.description}
                </span>
              </label>

              <div className="text-sm text-white/75">
                <div className="flex items-center justify-between gap-3">
                  <span>Venue</span>
                  <button
                    type="button"
                    onClick={() => setAddingVenue((current) => !current)}
                    className="inline-flex items-center gap-1.5 text-xs text-white/60 transition hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add venue
                  </button>
                </div>
                <select
                  value={form.venue_id}
                  onChange={(event) => updateField("venue_id", event.target.value)}
                  className={fieldClass()}
                >
                  <option value="">{venues.length === 0 ? "No venues yet" : "Select venue"}</option>
                  {venues.map((venue) => (
                    <option key={venue.id} value={venue.id}>
                      {venue.name}
                    </option>
                  ))}
                </select>
              </div>

              <label className="text-sm text-white/75">
                Show location text
                <input
                  value={form.location_text}
                  onChange={(event) => updateField("location_text", event.target.value)}
                  className={fieldClass()}
                />
              </label>

            </div>

            </CollapsibleSection>

            <CollapsibleSection
              title="LLM"
              summary={llmSummary}
              open={expandedSections.llm}
              onToggle={() => toggleSection("llm")}
            >
            <div className="space-y-4">
              <label className="text-sm text-white/75">
                Paste a text, email, or show description
                <textarea
                  value={llmDescription}
                  onChange={(event) => {
                    setLlmDescription(event.target.value);
                    setPendingParsedQuote(null);
                  }}
                  className={`${fieldClass()} min-h-32 resize-y`}
	                  placeholder="Examples: Change the first event to start at 8:30am. There is another event load out starts at 5pm."
                />
              </label>

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-white/50">
                  Parsed fields apply to this draft only until you save.
                </div>
                <button
                  type="button"
                  onClick={parseLlmDescription}
                  disabled={llmParsing}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white transition hover:border-white/40 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {llmParsing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                  Parse with LLM
                </button>
              </div>

              {pendingParsedQuote && (
	                <div className="rounded-xl border border-amber-300/30 bg-amber-300/10 p-4">
	                  <div className="grid gap-3 text-sm sm:grid-cols-2">
	                    <div>
	                      <div className="flex items-center justify-between gap-2">
	                        <div className="text-xs uppercase text-white/45">Action</div>
	                        <button
	                          type="button"
	                          onClick={() => removePendingParsedField("schedule_action")}
	                          aria-label="Remove parsed schedule action"
	                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
	                        >
	                          <X className="h-3.5 w-3.5" />
	                        </button>
	                      </div>
	                      <div className="mt-1 text-white">{parsedValue(pendingParsedQuote.schedule_action)}</div>
	                    </div>

	                    <div>
	                      <div className="flex items-center justify-between gap-2">
	                        <div className="text-xs uppercase text-white/45">Target Event</div>
	                        <button
	                          type="button"
	                          onClick={() => removePendingParsedField("target_schedule_index")}
	                          aria-label="Remove parsed target event"
	                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
	                        >
	                          <X className="h-3.5 w-3.5" />
	                        </button>
	                      </div>
	                      <div className="mt-1 text-white">
	                        {pendingParsedQuote.target_schedule_index
	                          ? `#${pendingParsedQuote.target_schedule_index}`
	                          : "Not found"}
	                      </div>
	                    </div>

	                    <div className="sm:col-span-2">
	                      <div className="flex items-center justify-between gap-2">
	                        <div className="text-xs uppercase text-white/45">Event Type</div>
	                        <button
	                          type="button"
	                          onClick={() => removePendingParsedField("item_type")}
	                          aria-label="Remove parsed event type"
	                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
	                        >
	                          <X className="h-3.5 w-3.5" />
	                        </button>
	                      </div>
	                      <div className="mt-1 text-white">{parsedValue(pendingParsedQuote.item_type)}</div>
	                    </div>

	                    <div>
	                      <div className="flex items-center justify-between gap-2">
	                        <div className="text-xs uppercase text-white/45">Title</div>
                        <button
                          type="button"
                          onClick={() => removePendingParsedField("title")}
                          aria-label="Remove parsed title"
                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 text-white">{parsedValue(pendingParsedQuote.title)}</div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs uppercase text-white/45">Status</div>
                        <button
                          type="button"
                          onClick={() => removePendingParsedField("status")}
                          aria-label="Remove parsed status"
                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 text-white">{parsedValue(pendingParsedQuote.status)}</div>
                    </div>

	                    <div className="sm:col-span-2">
	                      <div className="flex items-center justify-between gap-2">
	                        <div className="text-xs uppercase text-white/45">Location</div>
                        <button
                          type="button"
                          onClick={() => removePendingParsedField("location_text")}
                          aria-label="Remove parsed location"
                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
	                      </div>
	                      <div className="mt-1 text-white">{parsedValue(pendingParsedQuote.location_text)}</div>
	                    </div>

		                    <div className="sm:col-span-2">
		                      <div className="flex items-center justify-between gap-2">
		                        <div className="text-xs uppercase text-white/45">Previous Venue</div>
	                        <button
	                          type="button"
	                          onClick={() => {
	                            removePendingParsedField("venue_id");
	                            removePendingParsedField("location_text");
	                          }}
	                          aria-label="Remove parsed previous venue"
	                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
	                        >
	                          <X className="h-3.5 w-3.5" />
	                        </button>
	                      </div>
	                      <div className="mt-1 text-white">
		                        {pendingVenueMatch ? `${pendingVenueMatch.name} (based on what we found)` : "Not found"}
		                      </div>
		                    </div>

		                    {pendingParsedQuote.suggested_new_venue && (
		                      <div className="sm:col-span-2 rounded-xl border border-sky-300/30 bg-sky-300/10 p-3">
		                        <div className="flex items-start justify-between gap-3">
		                          <div>
		                            <div className="text-xs uppercase text-white/45">Suggested New Venue</div>
		                            <div className="mt-1 font-medium text-white">{pendingParsedQuote.suggested_new_venue.name}</div>
		                            <div className="mt-1 text-xs text-white/65">
		                              {suggestedVenueAddress(pendingParsedQuote.suggested_new_venue) || "Address not found"}
		                            </div>
		                          </div>
		                          <button
		                            type="button"
		                            onClick={() => removePendingParsedField("suggested_new_venue")}
		                            aria-label="Remove suggested new venue"
		                            className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
		                          >
		                            <X className="h-3.5 w-3.5" />
		                          </button>
		                        </div>
		                        <button
		                          type="button"
		                          onClick={createSuggestedVenue}
		                          disabled={creatingSuggestedVenue}
		                          className="mt-3 inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
		                        >
		                          {creatingSuggestedVenue ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
		                          Add venue
		                        </button>
		                      </div>
		                    )}

		                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs uppercase text-white/45">Start</div>
                        <button
                          type="button"
                          onClick={() => removePendingParsedField("starts_at")}
                          aria-label="Remove parsed start"
                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 text-white">{formatParsedDateTime(pendingParsedQuote.starts_at)}</div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs uppercase text-white/45">End</div>
                        <button
                          type="button"
                          onClick={() => removePendingParsedField("ends_at")}
                          aria-label="Remove parsed end"
                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 text-white">{formatParsedDateTime(pendingParsedQuote.ends_at)}</div>
                    </div>

                    <div className="sm:col-span-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs uppercase text-white/45">Show notes</div>
                        <button type="button" onClick={() => removePendingParsedField("show_notes")}
                          aria-label="Remove parsed show notes" className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <div className="mt-1 whitespace-pre-wrap text-white">{parsedValue(pendingParsedQuote.show_notes)}</div>
                    </div>

	                    <div className="sm:col-span-2">
	                      <div className="flex items-center justify-between gap-2">
	                        <div className="text-xs uppercase text-white/45">Event notes</div>
                        <button
                          type="button"
                          onClick={() => removePendingParsedField("notes")}
                          aria-label="Remove parsed notes"
                          className="rounded-full p-1 text-white/55 transition hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
	                      </div>
	                      <div className="mt-1 whitespace-pre-wrap text-white">{parsedValue(pendingParsedQuote.notes)}</div>
	                    </div>
	                  </div>

	                  <div className="mt-4">
	                    <div className="text-xs uppercase text-white/45">Parsed JSON</div>
	                    <pre className="mt-2 max-h-64 overflow-auto rounded-xl border border-white/10 bg-black/35 p-3 text-xs leading-5 text-white/80">
	                      {JSON.stringify(pendingParsedQuote, null, 2)}
	                    </pre>
	                  </div>

	                  <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <button
                      type="button"
                      onClick={rejectParsedQuote}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/20 px-3 py-2 text-sm font-medium text-white transition hover:border-white/40 hover:bg-white/10"
                    >
                      <X className="h-4 w-4" />
                      Reject
                    </button>
                    <button
                      type="button"
                      onClick={approveParsedQuote}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
                    >
                      <Check className="h-4 w-4" />
                      Approve
                    </button>
                  </div>
                </div>
              )}
            </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Clients"
              summary={clientsSummary}
              open={expandedSections.clients}
              onToggle={() => toggleSection("clients")}
            >
            <div className="rounded-xl border border-white/15 bg-black/20 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-base font-semibold">Clients</h2>
                  <p className="mt-1 text-xs text-white/45">Attach one or more clients to this show.</p>
                </div>
                <button
                  type="button"
                  onClick={() => setAddingClient((current) => !current)}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                  Add new client
                </button>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <label className="text-sm text-white/75">
                  Select existing client
                  <select
                    value={selectedClientId}
                    onChange={(event) => setSelectedClientId(event.target.value)}
                    className={fieldClass()}
                  >
                    <option value="">{availableClients.length === 0 ? "No available clients" : "Choose client"}</option>
                    {availableClients.map((client) => (
                      <option key={client.id} value={client.id}>
                        {formatClientName(client)}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={addSelectedClient}
                  disabled={!selectedClientId}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/75 transition hover:border-white/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" />
                  Add
                </button>
              </div>

              {selectedClients.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-5 text-center text-sm text-white/55">
                  No clients attached yet.
                </div>
              ) : (
                <div className="mt-4 flex flex-wrap gap-2">
                  {selectedClients.map((client) => (
                    <div key={client.id} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/75">
                      <span>{formatClientName(client)}</span>
                      <button
                        type="button"
                        onClick={() => removeClient(client.id)}
                        aria-label={`Remove ${formatClientName(client)}`}
                        title="Remove client"
                        className="text-white/45 transition hover:text-red-100"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {addingClient && (
                <div className="mt-4 rounded-xl border border-white/15 bg-black/25 p-4">
                  <div className="grid gap-4 md:grid-cols-2">
                    <label className="text-sm text-white/75">
                      First name
                      <input
                        value={newClient.first_name}
                        onChange={(event) => updateNewClientField("first_name", event.target.value)}
                        className={fieldClass()}
                      />
                    </label>

                    <label className="text-sm text-white/75">
                      Last name
                      <input
                        value={newClient.last_name}
                        onChange={(event) => updateNewClientField("last_name", event.target.value)}
                        className={fieldClass()}
                      />
                    </label>

                    <label className="text-sm text-white/75">
                      Company name
                      <input
                        value={newClient.company_name}
                        onChange={(event) => updateNewClientField("company_name", event.target.value)}
                        className={fieldClass()}
                      />
                    </label>

                    <label className="text-sm text-white/75">
                      Email
                      <input
                        value={newClient.email}
                        onChange={(event) => updateNewClientField("email", event.target.value)}
                        className={fieldClass()}
                        inputMode="email"
                      />
                    </label>
                  </div>

                  <div className="mt-4 flex flex-wrap justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddingClient(false);
                        setNewClient(emptyNewClientForm);
                      }}
                      className="inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={createClient}
                      disabled={creatingClient || (!newClient.first_name.trim() && !newClient.company_name.trim())}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {creatingClient ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                      Save client
                    </button>
                  </div>
                </div>
              )}
            </div>
            </CollapsibleSection>

            {addingVenue && (
              <div className="mt-4 rounded-xl border border-white/15 bg-black/20 p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="text-base font-semibold">Add Venue</h2>
                  <button
                    type="button"
                    onClick={() => {
                      setAddingVenue(false);
                      setNewVenue(emptyNewVenueForm);
                    }}
                    className="text-sm text-white/55 transition hover:text-white"
                  >
                    Cancel
                  </button>
                </div>

                <div className="mt-4 grid gap-4 md:grid-cols-2">
                  <label className="text-sm text-white/75">
                    Venue name
                    <input
                      value={newVenue.name}
                      onChange={(event) => updateNewVenueField("name", event.target.value)}
                      className={fieldClass()}
                      placeholder="The venue name"
                    />
                  </label>

                  <label className="text-sm text-white/75">
                    Address line 1
                    <input
                      value={newVenue.address_line1}
                      onChange={(event) => updateNewVenueField("address_line1", event.target.value)}
                      className={fieldClass()}
                    />
                  </label>

                  <label className="text-sm text-white/75">
                    Address line 2
                    <input
                      value={newVenue.address_line2}
                      onChange={(event) => updateNewVenueField("address_line2", event.target.value)}
                      className={fieldClass()}
                    />
                  </label>

                  <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_5rem_7rem]">
                    <label className="text-sm text-white/75">
                      City
                      <input
                        value={newVenue.city}
                        onChange={(event) => updateNewVenueField("city", event.target.value)}
                        className={fieldClass()}
                      />
                    </label>

                    <label className="text-sm text-white/75">
                      State
                      <input
                        value={newVenue.state}
                        onChange={(event) => updateNewVenueField("state", event.target.value)}
                        className={fieldClass()}
                      />
                    </label>

                    <label className="text-sm text-white/75">
                      ZIP
                      <input
                        value={newVenue.postal_code}
                        onChange={(event) => updateNewVenueField("postal_code", event.target.value)}
                        className={fieldClass()}
                      />
                    </label>
                  </div>

                  <label className="text-sm text-white/75">
                    Contact name
                    <input
                      value={newVenue.contact_name}
                      onChange={(event) => updateNewVenueField("contact_name", event.target.value)}
                      className={fieldClass()}
                    />
                  </label>

                  <label className="text-sm text-white/75">
                    Contact email
                    <input
                      value={newVenue.contact_email}
                      onChange={(event) => updateNewVenueField("contact_email", event.target.value)}
                      className={fieldClass()}
                      inputMode="email"
                    />
                  </label>

                  <label className="text-sm text-white/75">
                    Contact phone
                    <input
                      value={newVenue.contact_phone}
                      onChange={(event) => updateNewVenueField("contact_phone", event.target.value)}
                      className={fieldClass()}
                    />
                  </label>
                </div>

                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={createVenue}
                    disabled={creatingVenue || !newVenue.name.trim()}
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {creatingVenue ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Save venue
                  </button>
                </div>
              </div>
            )}

            <div id="media" className="scroll-mt-24">
              <CollapsibleSection
                title="Media"
                summary={mediaSummary}
                open={expandedSections.media}
                onToggle={() => toggleSection("media")}
              >
            <div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Media</h2>
                  <p className="mt-1 text-sm text-white/55">Photos, video, PDFs, and files attached to this show.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <label className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white ${mediaUploading ? "cursor-not-allowed opacity-60" : ""}`}>
                    {mediaUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    Upload here
                    <input
                      type="file"
                      multiple
                      className="sr-only"
                      disabled={mediaUploading}
                      onChange={(event) => {
                        void uploadMediaFiles(event.target.files);
                        event.target.value = "";
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void compressShowMedia()}
                    disabled={mediaCompressing || mediaUploads.length === 0}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {mediaCompressing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
                    Compress show media
                  </button>
                  <button
                    type="button"
                    onClick={() => void removeUncompressedMedia()}
                    disabled={mediaRemovingUncompressed || uncompressedMediaWithCompressedCopies.length === 0}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-300/25 bg-red-500/10 px-3 py-2 text-sm text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {mediaRemovingUncompressed ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    Remove uncompressed
                  </button>
                  <a
                    href={id ? `/api/shows/${id}/media/download` : "#"}
                    className={`inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white ${mediaUploads.length === 0 ? "pointer-events-none opacity-60" : ""}`}
                    aria-disabled={mediaUploads.length === 0}
                  >
                    <Download className="h-4 w-4" />
                    Download all
                  </a>
                  <button
                    type="button"
                    onClick={() => setShowOriginalAndCompressedMedia((current) => !current)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                  >
                    {showOriginalAndCompressedMedia ? "Show display media" : "Show originals + compressed"}
                  </button>
                  <Link
                    to="/media-marketing/auto-match"
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
                  >
                    <Clock className="h-4 w-4" />
                    Auto-match dates
                  </Link>
                </div>
              </div>

              {visibleMediaUploads.length === 0 ? (
                <div className="mt-4 rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                  No media attached yet.
                </div>
              ) : (
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {visibleMediaUploads.map((media) => {
                    const fileSize = formatFileSize(media.byte_size);
                    const title = media.original_filename || media.filename;
                    const confirmingDelete = mediaDeleteId === media.id;
                    const deleting = mediaDeletingId === media.id;
                    const compressing = mediaCompressingId === media.id;
                    const deleteEnabled = mediaDeleteConfirmation === "DELETE MEDIA";
                    const compressionStatus = media.compression_status;
                    const compressionError = media.compression_error;
                    const isCompressedVariant = Boolean(media.compressed_from_media_upload_id);

                    return (
                      <article key={media.id} className="overflow-hidden rounded-xl border border-white/15 bg-black/20">
                        <div className="flex aspect-video items-center justify-center bg-black/35">
                          {isImage(media) ? (
                            <img
                              src={media.view_url}
                              alt={title}
                              className="h-full w-full object-cover"
                              loading="lazy"
                            />
                          ) : isVideo(media) ? (
                            <video
                              src={media.view_url}
                              controls
                              className="h-full w-full object-contain"
                            />
                          ) : isPdf(media) ? (
                            <iframe
                              src={media.view_url}
                              title={title}
                              className="h-full w-full border-0 bg-white"
                            />
                          ) : (
                            <div className="flex flex-col items-center gap-2 text-white/65">
                              <FileDown className="h-8 w-8" />
                              <span className="px-4 text-center text-xs">{media.mime_type || "Download file"}</span>
                            </div>
                          )}
                        </div>

                        <div className="p-3">
                          <div className="flex items-start gap-2">
                            {isImage(media) ? (
                              <Image className="mt-0.5 h-4 w-4 shrink-0 text-white/55" />
                            ) : isVideo(media) ? (
                              <Video className="mt-0.5 h-4 w-4 shrink-0 text-white/55" />
                            ) : (
                              <FileText className="mt-0.5 h-4 w-4 shrink-0 text-white/55" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-sm font-medium text-white" title={title}>{title}</div>
                              <div className="mt-1 text-xs text-white/45">
                                {formatMediaDate(media.taken_at || media.uploaded_at)}{fileSize ? ` · ${fileSize}` : ""}
                              </div>
                              <div className={`mt-2 inline-flex rounded-full border px-2 py-0.5 text-[11px] ${
                                isCompressedVariant
                                  ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-100"
                                  : "border-white/15 bg-white/10 text-white/65"
                              }`}>
                                {isCompressedVariant ? "Compressed display" : "Original"}
                              </div>
                              {compressionStatus && (
                                <div className={`mt-2 inline-flex rounded-full border px-2 py-0.5 text-[11px] ${
                                  compressionStatus === "failed"
                                    ? "border-red-300/30 bg-red-500/10 text-red-100"
                                    : compressionStatus === "finished"
                                      ? "border-emerald-300/30 bg-emerald-400/10 text-emerald-100"
                                      : compressionStatus === "started"
                                        ? "border-amber-300/30 bg-amber-400/10 text-amber-100"
                                        : "border-sky-300/30 bg-sky-400/10 text-sky-100"
                                }`}>
                                  {compressionStatus === "queued"
                                    ? "Compression queued"
                                    : compressionStatus === "started"
                                      ? "Compression started"
                                      : compressionStatus === "finished"
                                        ? "Compression finished"
                                        : "Compression failed"}
                                </div>
                              )}
                              {compressionStatus === "failed" && compressionError && (
                                <div className="mt-1 text-xs text-red-100/80">
                                  {compressionError}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="mt-3 flex flex-wrap gap-2">
                            <a
                              href={isImage(media) || isVideo(media) || isPdf(media) ? media.view_url : media.download_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white/80 transition hover:border-white/40 hover:text-white"
                            >
                              <FileText className="h-3.5 w-3.5" />
                              View
                            </a>
                            <a
                              href={media.download_url}
                              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white/80 transition hover:border-white/40 hover:text-white"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Download
                            </a>
                            {canCompressMedia(media) && (
                              <button
                                type="button"
                                onClick={() => void compressSingleMedia(media)}
                                disabled={Boolean(mediaCompressingId) || mediaCompressing}
                                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {compressing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Archive className="h-3.5 w-3.5" />}
                                Compress
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => confirmingDelete ? cancelMediaDelete() : beginMediaDelete(media.id)}
                              disabled={deleting}
                              className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-300/25 bg-red-500/10 px-3 py-2 text-xs text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              {confirmingDelete ? "Cancel delete" : "Delete"}
                            </button>
                          </div>

                          {confirmingDelete && (
                            <div className="mt-3 rounded-xl border border-red-300/25 bg-red-500/10 p-3">
                              <div className="text-xs font-medium text-red-100">Permanent delete</div>
                              <p className="mt-1 text-xs text-red-100/70">
                                Type DELETE MEDIA to remove this file from the show and storage.
                              </p>
                              <input
                                value={mediaDeleteConfirmation}
                                onChange={(event) => setMediaDeleteConfirmation(event.target.value)}
                                className="mt-3 w-full rounded-xl border border-red-200/25 bg-black/40 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/30 focus:border-red-100/60"
                                placeholder="DELETE MEDIA"
                                autoComplete="off"
                              />
                              <button
                                type="button"
                                onClick={() => void deleteMedia(media)}
                                disabled={!deleteEnabled || deleting}
                                className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-red-200/40 bg-red-200 px-3 py-2 text-sm font-medium text-black transition hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                                Permanently delete
                              </button>
                            </div>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
              </CollapsibleSection>
            </div>

            {showEventPageMarketingSection && (
              <div id="event-page" className="scroll-mt-24">
                <CollapsibleSection
                  title="Event Page"
                  summary={eventPageSummary}
                  open={expandedSections.eventPage}
                  onToggle={() => toggleSection("eventPage")}
                >
              <div>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">Event page</h2>
                    <p className="mt-1 text-sm text-white/55">Add the event facts, choose photos, then let AI write the public event post.</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {eventPage?.is_published && (
                      <Link
                        to={`/events/${eventPage.slug}`}
                        target="_blank"
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                      >
                        <ExternalLink className="h-4 w-4" />
                        View page
                      </Link>
                    )}
                    {(eventPage || eventPageForm.title) && (
                      <button
                        type="button"
                        onClick={() => void clearEventPage()}
                        disabled={eventPageClearing || eventPageGenerating || eventPageSaving || eventPageFinalizing}
                        className={`inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm transition disabled:cursor-not-allowed disabled:opacity-60 ${
                          eventPageClearConfirming
                            ? "border-red-200/40 bg-red-200 text-black hover:bg-red-100"
                            : "border-red-300/25 bg-red-500/10 text-red-100 hover:border-red-200/50 hover:bg-red-500/20"
                        }`}
                      >
                        {eventPageClearing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                        {eventPageClearConfirming ? "Click again to clear" : "Clear page"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void generateEventPage()}
                      disabled={eventPageGenerating || eventPageSaving || eventPageClearing || eventPageFinalizing}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {eventPageGenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                      Generate draft
                    </button>
                  </div>
                </div>

                {!eventPage && !eventPageForm.title ? (
                  <div className="mt-4 rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                    Generate a draft after the event, add rough facts about what happened, then let AI polish it for approval.
                  </div>
                ) : (
                  <div className="mt-4 space-y-5">
                    {eventPageFinalPreview ? (
                      <>
                        <div className="overflow-hidden rounded-xl border border-white/15 bg-neutral-950">
                          <header className="relative min-h-[520px] overflow-hidden">
                            {selectedEventPageMedia[0] ? (
                              <img src={selectedEventPageMedia[0].view_url} alt={`${eventPageForm.title} event production`} className="absolute inset-0 h-full w-full object-cover" />
                            ) : (
                              <div className="absolute inset-0 bg-neutral-900" />
                            )}
                            <div className="absolute inset-0 bg-gradient-to-t from-neutral-950 via-black/45 to-black/30" />
                            <div className="relative flex min-h-[520px] flex-col justify-end px-5 pb-10 pt-24 md:px-8">
                              <div className="mb-4 flex flex-wrap gap-2 text-sm text-white/85">
                                {eventPagePlaceLabel && (
                                  <span className="rounded-full border border-white/25 bg-black/45 px-3 py-1 backdrop-blur">
                                    {eventPagePlaceLabel}
                                  </span>
                                )}
                                {eventPageForm.event_type && (
                                  <span className="rounded-full border border-white/25 bg-black/45 px-3 py-1 backdrop-blur">{eventPageForm.event_type}</span>
                                )}
                              </div>
                              <h1 className="max-w-4xl text-4xl font-semibold leading-tight md:text-6xl">{eventPageForm.title}</h1>
                              <p className="mt-5 max-w-2xl text-lg leading-8 text-white/88">{eventPageForm.summary}</p>
                              <div className="mt-7 flex flex-wrap gap-3">
                                <span className="inline-flex items-center justify-center rounded-lg bg-white px-5 py-3 text-sm font-semibold text-black">
                                  {eventPageForm.quote_cta}
                                </span>
                                <span className="inline-flex items-center justify-center rounded-lg border border-white/25 bg-black/35 px-5 py-3 text-sm font-semibold text-white">
                                  More past work
                                </span>
                              </div>
                            </div>
                          </header>

                          <section className="border-y border-white/10 bg-black py-8">
                            <div className="grid gap-4 px-5 md:grid-cols-4 md:px-8">
                              {eventPageForm.event_type && (
                                <div>
                                  <div className="text-xs uppercase tracking-wider text-white/45">Event type</div>
                                  <div className="mt-2 text-lg font-semibold">{eventPageForm.event_type}</div>
                                </div>
                              )}
                              {eventPageLocationLabel && (
                                <div>
                                  <div className="text-xs uppercase tracking-wider text-white/45">Location</div>
                                  <div className="mt-2 text-lg font-semibold">{eventPageLocationLabel}</div>
                                </div>
                              )}
                              <div className={eventPageServicesClass}>
                                <div className="text-xs uppercase tracking-wider text-white/45">Services</div>
                                <div className="mt-2 flex flex-wrap gap-2">
                                  {parseCommaList(eventPageForm.services_provided).map((service) => (
                                    <span key={service} className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-sm">
                                      <Check className="h-4 w-4" />
                                      {service}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </section>

                          <section className="px-5 py-10 md:px-8">
                            <div className="grid gap-8 lg:grid-cols-[0.9fr_1.1fr]">
                              <div>
                                {eventPageProductionDetails && (
                                  <>
                                    <h2 className="text-2xl font-semibold">Production Details</h2>
                                    <p className="mt-4 leading-8 text-white/72">{eventPageProductionDetails}</p>
                                  </>
                                )}
                                <span className="mt-6 inline-flex items-center rounded-lg bg-white px-4 py-2.5 text-sm font-semibold text-black">
                                  Request a quote
                                </span>
                              </div>
                              <div className="grid gap-3 sm:grid-cols-2">
                                {selectedEventPageMedia.slice(0, 10).map((media, index) => (
                                  <figure key={media.id} className={index === 0 ? "sm:col-span-2" : ""}>
                                    <img src={media.view_url} alt={`${eventPageForm.title} photo ${index + 1}`} className="aspect-video w-full rounded-lg object-cover" loading={index === 0 ? "eager" : "lazy"} />
                                  </figure>
                                ))}
                              </div>
                            </div>
                          </section>
                        </div>

                        <div className="flex flex-col gap-2 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
                          <button
                            type="button"
                            onClick={() => setEventPageFinalPreview(false)}
                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                          >
                            Edit finalized text
                          </button>
                          <button
                            type="button"
                            onClick={() => void saveEventPage(true)}
                            disabled={eventPageSaving || eventPageGenerating || eventPageFinalizing}
                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {eventPageSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe2 className="h-4 w-4" />}
                            Approve and publish
                          </button>
                        </div>
                        {renderEventPageSocialPosts()}
                      </>
                    ) : (
                      <>
                        <div className="grid gap-4 md:grid-cols-2">
                          <label className="text-sm text-white/75">
                            Page title
                            <input value={eventPageForm.title} onChange={(event) => updateEventPageField("title", event.target.value)} className={fieldClass()} />
                          </label>
                          <label className="text-sm text-white/75">
                            URL slug
                            <input value={eventPageForm.slug} onChange={(event) => updateEventPageField("slug", event.target.value)} className={fieldClass()} />
                          </label>
                          <label className="text-sm text-white/75">
                            Event type
                            <input value={eventPageForm.event_type} onChange={(event) => updateEventPageField("event_type", event.target.value)} className={fieldClass()} placeholder="Wedding, corporate event, concert" />
                          </label>
                          <label className="text-sm text-white/75">
                            Quote button text
                            <input value={eventPageForm.quote_cta} onChange={(event) => updateEventPageField("quote_cta", event.target.value)} className={fieldClass()} />
                          </label>
                          <label className="text-sm text-white/75 md:col-span-2">
                            Services provided
                            <select
                              value={marketingServiceSelectValue(eventPageForm.services_provided)}
                              onChange={(event) => updateEventPageField("services_provided", event.target.value === "other" ? "" : event.target.value)}
                              className={fieldClass()}
                            >
                              {marketingServiceOptions.map((option) => (
                                <option key={option} value={option}>{option}</option>
                              ))}
                              <option value="other">Other</option>
                            </select>
                            {marketingServiceSelectValue(eventPageForm.services_provided) === "other" && (
                              <input
                                value={eventPageForm.services_provided}
                                onChange={(event) => updateEventPageField("services_provided", event.target.value)}
                                className={fieldClass()}
                                placeholder="Enter another service"
                              />
                            )}
                          </label>
                          <label className="text-sm text-white/75 md:col-span-2">
                            {eventPageFinalizedForApproval ? "Detailed event description" : "Equipment provided"}
                            <textarea value={eventPageForm.equipment_used} onChange={(event) => updateEventPageField("equipment_used", event.target.value)} rows={5} className={fieldClass()} />
                          </label>
                          <label className="text-sm text-white/75 md:col-span-2">
                            Brief text below headline
                            <textarea value={eventPageForm.summary} onChange={(event) => updateEventPageField("summary", event.target.value)} rows={2} className={fieldClass()} />
                          </label>
                          <label className="text-sm text-white/75 md:col-span-2">
                            Event facts for AI writing
                            <textarea
                              value={eventPageLlmInstructions}
                              onChange={(event) => setEventPageLlmInstructions(event.target.value)}
                              rows={5}
                              className={fieldClass()}
                              placeholder="Example: I did A1 for the ceremony and reception at Springfield Manor. Provided wireless mics for vows, ran speeches, and kept dinner music balanced. Labor-only for ABC Productions. Do not mention rental gear."
                            />
                          </label>
                        </div>

                        <div>
                          <div className="flex items-center justify-between gap-3">
                            <div>
                              <h3 className="text-sm font-semibold text-white">Photos</h3>
                              <p className="mt-1 text-xs text-white/50">Select up to 10 compressed images from show media for the public page.</p>
                            </div>
                            <div className="rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs text-white/75">
                              {eventPagePhotoCount}/10 selected
                            </div>
                          </div>

                          {eventPageImageMediaUploads.length === 0 ? (
                            <div className="mt-3 rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                              Compress show images in Media before publishing this page.
                            </div>
                          ) : (
                            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                              {eventPageImageMediaUploads.map((media) => {
                                const selected = eventPageForm.media_upload_ids.includes(media.id);
                                return (
                                  <button
                                    type="button"
                                    key={media.id}
                                    onClick={() => toggleEventPageMedia(media.id)}
                                    className={`group overflow-hidden rounded-xl border text-left transition ${selected ? "border-white bg-white/15" : "border-white/15 bg-black/20 hover:border-white/35"}`}
                                  >
                                    <div className="relative aspect-video bg-black/35">
                                      <img src={media.view_url} alt={media.original_filename} className="h-full w-full object-cover" loading="lazy" />
                                      <div className={`absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full border ${selected ? "border-white bg-white text-black" : "border-white/40 bg-black/65 text-white"}`}>
                                        {selected ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                                      </div>
                                    </div>
                                    <div className="truncate px-3 py-2 text-xs text-white/70">{media.original_filename}</div>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        {renderEventPageSocialPosts()}

                        <div className="flex flex-col gap-2 border-t border-white/10 pt-4 sm:flex-row sm:items-center sm:justify-between">
                          <label className="inline-flex items-center gap-2 text-sm text-white/75">
                            <input type="checkbox" checked={eventPageForm.is_published} onChange={(event) => updateEventPageField("is_published", event.target.checked)} className="h-4 w-4 rounded border-white/20 bg-black" />
                            Published
                          </label>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => void saveEventPage(false)}
                              disabled={eventPageSaving || eventPageGenerating || eventPageFinalizing}
                              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {eventPageSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                              Save draft
                            </button>
                            <button
                              type="button"
                              onClick={() => void finalizeEventPage()}
                              disabled={eventPageSaving || eventPageGenerating || eventPageFinalizing || eventPageFinalizeJobRunning}
                              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                              {eventPageFinalizing || eventPageFinalizeJobRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                              {eventPageFinalizeJobRunning ? "Refining with AI..." : "Refine with AI"}
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>
                </CollapsibleSection>
              </div>
            )}

            <CollapsibleSection
              title="Scheduled Events"
              summary={scheduleSummary}
              open={expandedSections.scheduled}
              onToggle={() => toggleSection("scheduled")}
            >
            <div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Scheduled Events</h2>
                  <p className="mt-1 text-sm text-white/55">Track load in, show, travel day, prep, load out, and other work tied to this show.</p>
                </div>
                <button
                  type="button"
                  onClick={() => addScheduleItem()}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                  Add event
                </button>
              </div>

              <div className="mt-4 space-y-4">
                {form.schedule_items.length === 0 && (
                  <div className="rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                    No scheduled events yet.
                  </div>
                )}

                {form.schedule_items.map((item, index) => {
                  const selectedLaborRate = laborRates.find((rate) => rate.id === item.labor_rate_id);
                  const availableBonuses = availableLaborBonuses(selectedLaborRate, item.labor_bonuses);
                  const estimatedCostCents = scheduleLaborCosts.get(item) ?? 0;

                  return (
                  <div key={item.id ?? index} className="rounded-xl border border-white/15 bg-black/20 p-4">
                    <div className="grid gap-4 md:grid-cols-[12rem_minmax(14rem,1fr)_2.5rem] md:items-end">
                      <label className="text-sm text-white/75">
                        Type
                        <select
                          value={item.item_type}
                          onChange={(event) => updateScheduleItem(index, { item_type: event.target.value as ScheduleItemType })}
                          className={`${fieldClass()} h-10`}
                        >
                          {scheduleItemTypeOptions.map((option) => (
                            <option key={option.value} value={option.value}>{option.label}</option>
                          ))}
                        </select>
                      </label>

                      <label className="text-sm text-white/75">
                        Labor rate
                        <select
                          value={item.labor_rate_id}
                          onChange={(event) => updateScheduleItem(index, {
                            labor_rate_id: event.target.value,
                            labor_bonuses: [],
                          })}
                          className={`${fieldClass()} h-10`}
                        >
                          <option value="">{laborRates.length === 0 ? "No labor rates available" : "No rate"}</option>
                          {laborRates.map((rate) => (
                            <option key={rate.id} value={rate.id}>
                              {formatLaborRate(rate)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="flex items-end">
                        <button
                          type="button"
                          onClick={() => removeScheduleItem(index)}
                          aria-label={`Remove ${item.item_type} scheduled event`}
                          title="Remove event"
                          className="mt-1 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-300/25 bg-red-500/10 text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(7rem,1fr)_5.5rem_minmax(8rem,1fr)_minmax(7rem,1fr)_5.5rem_minmax(8rem,1fr)]">
                      <label className="text-sm text-white/75">
                        Start date
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="MM/DD"
                          value={item.start_date}
                          onChange={(event) => updateScheduleItem(index, { start_date: event.target.value })}
                          onBlur={(event) => updateScheduleItem(index, {
                            start_date: formatMonthDayInput(event.target.value, parseScheduleYear(item.start_year)),
                          })}
                          className={fieldClass()}
                        />
                      </label>

                      <label className="text-sm text-white/75">
                        Year
                        <input
                          type="text"
                          inputMode="numeric"
                          tabIndex={-1}
                          value={item.start_year}
                          onChange={(event) => updateScheduleItem(index, { start_year: event.target.value })}
                          className={fieldClass()}
                        />
                      </label>

                      <label className="text-sm text-white/75">
                        Start time
                        <input
                          type="time"
                          value={item.start_time}
                          onChange={(event) => updateScheduleItem(index, { start_time: event.target.value })}
                          className={fieldClass()}
                        />
                      </label>

                      <label className="text-sm text-white/75">
                        End date
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder={item.start_date || "MM/DD"}
                          value={item.end_date}
                          onChange={(event) => updateScheduleItem(index, { end_date: event.target.value })}
                          onBlur={(event) => updateScheduleItem(index, {
                            end_date: formatMonthDayInput(event.target.value, parseScheduleYear(item.end_year || item.start_year)),
                          })}
                          className={fieldClass()}
                        />
                      </label>

                      <label className="text-sm text-white/75">
                        Year
                        <input
                          type="text"
                          inputMode="numeric"
                          tabIndex={-1}
                          value={item.end_year}
                          onChange={(event) => updateScheduleItem(index, { end_year: event.target.value })}
                          className={fieldClass()}
                        />
                      </label>

                      <label className="text-sm text-white/75">
                        End time
                        <input
                          type="time"
                          value={item.end_time}
                          onChange={(event) => updateScheduleItem(index, { end_time: event.target.value })}
                          className={fieldClass()}
                        />
                      </label>
                    </div>

                    {item.labor_bonuses.some(bonus => bonus.is_applied && bonus.amount_cents == null) && <p role="alert" className="mt-3 text-amber-200">
                      Historical bonus details are missing for {item.labor_bonuses.filter(bonus => bonus.is_applied && bonus.amount_cents == null).length} selection(s). Totals exclude these amounts. Restore their definitions from a backup and reapply the schema, or verify and reselect the correct bonuses before billing.
                    </p>}

                    {availableBonuses.length > 0 && (
                      <div className="mt-4 rounded-xl border border-white/15 bg-black/25 px-3 py-3">
                        <div className="text-sm font-medium text-white/80">Estimate bonuses</div>
                        <div className="mt-3 grid gap-2 sm:grid-cols-2">
                          {availableBonuses.map((bonus) => (
                            <label key={bonus.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white/75">
                              <span>{bonus.name ?? "Historical bonus details missing"}</span>
                              <span className="ml-auto text-white/55">{bonus.amount_cents == null ? "Amount unknown" : formatCurrencyFromCents(bonus.amount_cents)}</span>
                              <input
                                type="checkbox"
                                checked={bonus.is_applied}
                                onChange={(event) => toggleScheduleItemBonus(index, bonus, event.target.checked)}
                                className="h-4 w-4"
                              />
                            </label>
                          ))}
                        </div>
                      </div>
                    )}

                    <label className="mt-4 block text-sm text-white/75">
                      Notes
                      <textarea
                        value={item.notes}
                        onChange={(event) => updateScheduleItem(index, { notes: event.target.value })}
                        rows={2}
                        className={fieldClass()}
                      />
                    </label>

                    <div className="mt-4 w-fit rounded-xl border border-white/15 bg-black/30 px-3 py-2">
                      <div className="text-xs uppercase tracking-wide text-white/45">Estimated cost</div>
                      <div className="mt-1 text-sm font-medium text-white">{formatCurrencyFromCents(estimatedCostCents)}</div>
                    </div>

                  </div>
                  );
                })}
              </div>
            </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Actual Work"
              summary={actualSummary}
              open={expandedSections.actual}
              onToggle={() => toggleSection("actual")}
            >
            <div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Actual Work</h2>
                  <p className="mt-1 text-sm text-white/55">Clock real work time and edit the actual in and out times after clocking out.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => runLaborClock("clock_in")}
                    disabled={clocking || Boolean(openLaborEntry)}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {clocking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
                    Clock in
                  </button>
                  <button
                    type="button"
                    onClick={() => runLaborClock("clock_out")}
                    disabled={clocking}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {clocking ? <Loader2 className="h-4 w-4 animate-spin" /> : <Clock className="h-4 w-4" />}
                    Clock out
                  </button>
                  <button
                    type="button"
                    onClick={addLaborEntry}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                  >
                    <Plus className="h-4 w-4" />
                    Add actual time
                  </button>
                </div>
              </div>

              <div className="mt-4 space-y-4">
                {form.labor_entries.length === 0 && (
                  <div className="rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                    No actual work logged yet.
                  </div>
                )}

                {form.labor_entries.map((entry, index) => {
                  const actualHours = hoursBetween(entry.clock_in_at, entry.clock_out_at);
                  const actualCostCents = actualLaborCosts.get(entry) ?? 0;
                  const actualLaborRate = laborRates.find((rate) => rate.id === entry.rate_id);
                  const availableBonuses = availableLaborBonuses(actualLaborRate, entry.labor_bonuses);

                  return (
                    <div key={entry.id ?? index} className="rounded-xl border border-white/15 bg-black/20 p-4">
                      <div className="grid gap-4 md:grid-cols-[minmax(12rem,1fr)_minmax(12rem,1fr)_2.5rem] md:items-end">
                        <label className="text-sm text-white/75">
                          Scheduled event
                          <select
                            value={entry.schedule_item_id}
                            onChange={(event) => {
                              const scheduleItem = form.schedule_items.find((item) => item.id === event.target.value);
                              updateLaborEntry(index, {
                                ...actualDefaultsForScheduleItem(scheduleItem),
                                schedule_item_id: event.target.value,
                                rate_id: scheduleItem?.labor_rate_id ?? entry.rate_id,
                              });
                            }}
                            className={`${fieldClass()} h-10`}
                          >
                            <option value="">{form.schedule_items.length === 0 ? "No scheduled events yet" : "Not linked"}</option>
                            {form.schedule_items.map((scheduleItem, scheduleIndex) => (
                              scheduleItem.id && (
                                <option key={scheduleItem.id} value={scheduleItem.id}>
                                  {scheduleItemLabel(scheduleItem, scheduleIndex)}
                                </option>
                              )
                            ))}
                          </select>
                        </label>

                        <label className="text-sm text-white/75">
                          Labor rate
                          <select
                            value={entry.rate_id}
                            onChange={(event) => updateLaborEntry(index, {
                              rate_id: event.target.value,
                              labor_bonuses: [],
                            })}
                            className={`${fieldClass()} h-10`}
                          >
                            <option value="">{laborRates.length === 0 ? "No labor rates available" : "No rate"}</option>
                            {laborRates.map((rate) => (
                              <option key={rate.id} value={rate.id}>
                                {formatLaborRate(rate)}
                              </option>
                            ))}
                          </select>
                        </label>

                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={() => removeLaborEntry(index)}
                            aria-label="Remove actual work entry"
                            title="Remove actual work"
                            className="mt-1 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-300/25 bg-red-500/10 text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      {entry.labor_bonuses.some(bonus => bonus.is_applied && bonus.amount_cents == null) && <p role="alert" className="mt-3 text-amber-200">
                      Historical bonus details are missing for {entry.labor_bonuses.filter(bonus => bonus.is_applied && bonus.amount_cents == null).length} selection(s). Totals exclude these amounts. Restore their definitions from a backup and reapply the schema, or verify and reselect the correct bonuses before billing.
                    </p>}

                    {availableBonuses.length > 0 && (
                        <div className="mt-4">
                          <div className="text-sm font-medium text-white/80">Actual bonuses</div>
                          <div className="mt-2 grid gap-2 md:grid-cols-2">
                            {availableBonuses.map((bonus) => (
                              <label key={bonus.id} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm text-white/75">
                                <span>{bonus.name ?? "Historical bonus details missing"}</span>
                                <span className="ml-auto text-white/55">{bonus.amount_cents == null ? "Amount unknown" : formatCurrencyFromCents(bonus.amount_cents)}</span>
                                <input
                                  type="checkbox"
                                  checked={bonus.is_applied}
                                  onChange={(event) => toggleLaborEntryBonus(index, bonus, event.target.checked)}
                                  className="h-4 w-4 rounded border-white/30 bg-black/30 text-[#f2c94c] focus:ring-[#f2c94c]"
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_8rem_8rem]">
                        <label className="text-sm text-white/75">
                          Actual in
                          <input
                            type="datetime-local"
                            value={entry.clock_in_at}
                            onChange={(event) => updateLaborEntry(index, { clock_in_at: event.target.value })}
                            className={fieldClass()}
                          />
                        </label>

                        <label className="text-sm text-white/75">
                          Actual out
                          <input
                            type="datetime-local"
                            value={entry.clock_out_at}
                            onChange={(event) => updateLaborEntry(index, { clock_out_at: event.target.value })}
                            className={fieldClass()}
                          />
                        </label>

                        <div className="rounded-xl border border-white/15 bg-black/30 px-3 py-2">
                          <div className="text-xs uppercase tracking-wide text-white/45">Hours</div>
                          <div className="mt-1 text-sm font-medium text-white">{actualHours.toFixed(2)}</div>
                        </div>

                        <div className="rounded-xl border border-white/15 bg-black/30 px-3 py-2">
                          <div className="text-xs uppercase tracking-wide text-white/45">Cost</div>
                          <div className="mt-1 text-sm font-medium text-white">{formatCurrencyFromCents(actualCostCents)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Equipment & Packages"
              summary={equipmentSummary}
              open={expandedSections.equipment}
              onToggle={() => toggleSection("equipment")}
            >
            <div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Equipment & Packages</h2>
                  <p className="mt-1 text-sm text-white/55">Package items appear below each package and in the packing list. Intact packages keep their package name and price on paperwork.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => addShowEquipmentItem("equipment")}
                    disabled={inventoryItems.length === 0}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    Add equipment
                  </button>
                  <button
                    type="button"
                    onClick={() => addShowEquipmentItem("package")}
                    disabled={packages.length === 0}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    Add package
                  </button>
                </div>
              </div>

              {equipmentAddError && <p role="alert" className="mt-3 text-sm text-red-200">{equipmentAddError}</p>}
              {equipmentStockError && <p role="alert" className="mt-3 text-sm text-red-200">{equipmentStockError} Reduce quantities before saving.</p>}
              <div className="mt-4 space-y-4">
                {form.show_equipment_items.length === 0 && (
                  <div className="rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                    No equipment or packages added yet.
                  </div>
                )}

                {form.show_equipment_items.map((item, index) => {
                  const options = item.target_type === "package" ? packages : inventoryItems;
                  const defaultPriceCents = showEquipmentDefaultPrice(item);
                  const quantity = Number(item.quantity) || 0;
                  const effectivePriceCents = showEquipmentPrice(item, inventoryItems, packages);
                  const lineTotalCents = effectivePriceCents * quantity;
                  const selectedPackage = item.target_type === "package" ? packages.find((pkg) => pkg.id === item.target_id) : undefined;
                  const packageItems = selectedPackage?.items ?? [];
                  const canCustomizePackageItems = Number.isSafeInteger(quantity) && quantity > 0
                    && packageItems.every((part) => Number.isSafeInteger(part.quantity * quantity) && part.quantity * quantity <= 2147483647);

                  return (
                    <div key={item.id ?? index} className="rounded-xl border border-white/15 bg-black/20 p-4">
                      <div className="grid gap-4 md:grid-cols-[10rem_minmax(14rem,1fr)_7rem_9rem_8rem_2.5rem] md:items-end">
                        <label className="text-sm text-white/75">
                          Type
                          <select
                            value={item.target_type}
                            onChange={(event) => updateShowEquipmentTargetType(index, event.target.value as ShowEquipmentTargetType)}
                            className={`${fieldClass()} h-10`}
                          >
                            <option value="equipment">Equipment</option>
                            <option value="package">Package</option>
                          </select>
                        </label>

                        <label className="text-sm text-white/75">
                          Item
                          <select
                            value={item.target_id}
                            onChange={(event) => updateShowEquipmentItem(index, { target_id: event.target.value })}
                            className={`${fieldClass()} h-10`}
                          >
                            <option value="">
                              {options.length === 0 ? `No ${item.target_type === "package" ? "packages" : "equipment"} available` : "Select item"}
                            </option>
                            {item.target_type === "package"
                              ? packages.map((pkg) => (
                                  <option key={pkg.id} value={pkg.id}>
                                    {pkg.package_name}
                                  </option>
                                ))
                              : inventoryItems.map((equipment) => (
                                  <option key={equipment.id} value={equipment.id}>
                                    {equipment.name}{equipment.is_container ? " (container)" : equipment.is_rentable === false ? " (non-rentable)" : ""}
                                  </option>
                                ))}
                          </select>
                        </label>

                        <label className="text-sm text-white/75">
                          Quantity
                          <input
                            value={item.quantity}
                            onChange={(event) => updateShowEquipmentItem(index, { quantity: event.target.value })}
                            className={`${fieldClass()} h-10`}
                            inputMode="numeric"
                          />
                        </label>

                        <label className="text-sm text-white/75">
                          Price
                          <input
                            disabled={!showEquipmentIsRentable(item)}
                            value={showEquipmentIsRentable(item) ? item.price : "0.00"}
                            onChange={(event) => updateShowEquipmentItem(index, { price: event.target.value })}
                            className={`${fieldClass()} h-10`}
                            inputMode="decimal"
                            placeholder={formatCurrencyFromCents(defaultPriceCents)}
                          />
                        </label>

                        <div className="rounded-xl border border-white/15 bg-black/30 px-3 py-2">
                          <div className="text-xs uppercase tracking-wide text-white/45">Line</div>
                          <div className="mt-1 text-sm font-medium text-white">{formatCurrencyFromCents(lineTotalCents)}</div>
                        </div>

                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={() => removeShowEquipmentItem(index)}
                            aria-label="Remove equipment line"
                            title="Remove line"
                            className="mt-1 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-300/25 bg-red-500/10 text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <p className="mt-2 text-xs text-white/45">
                        {showEquipmentIsRentable(item) ? `Blank price uses default ${formatCurrencyFromCents(defaultPriceCents)}.` : "Non-rentable inventory is included at no charge."}
                      </p>
                      {packageItems.length > 0 && (
                        <section aria-label={`Package contents: ${selectedPackage?.package_name}`} className="mt-4 border-t border-white/10 pt-3">
                          <h3 className="text-sm font-medium text-white/80">Package items</h3>
                          <p className="mt-1 text-xs text-white/55">Use − to bring one fewer, then edit the individual quantities as needed. Reducing or removing an item replaces this package with individual equipment at individual rental prices.</p>
                          <ul className="mt-2 divide-y divide-white/10">
                            {packageItems.map((part) => {
                              const name = inventoryItems.find((equipment) => equipment.id === part.inventory_item_id)?.name ?? "Unknown item";
                              return (
                                <li key={part.inventory_item_id} className="flex items-center justify-between gap-3 py-2 text-sm">
                                  <span>{name} <span className="text-white/55">× {part.quantity * quantity}</span></span>
                                  <div className="flex shrink-0 gap-2">
                                    <button
                                      type="button"
                                      onClick={() => updateShowPackageItemQuantity(index, part.inventory_item_id, part.quantity * quantity - 1)}
                                      disabled={!canCustomizePackageItems}
                                      aria-label={`Decrease ${name} quantity in package`}
                                      title="Bring one fewer"
                                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      <Minus className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => updateShowPackageItemQuantity(index, part.inventory_item_id, 0)}
                                      disabled={!canCustomizePackageItems}
                                      aria-label={`Remove ${name} from package`}
                                      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-300/25 bg-red-500/10 text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </section>
                      )}
                    </div>
                  );
                })}
              </div>
              <section aria-label="Show packing list" className="mt-6 rounded-xl border border-white/15 bg-black/20 p-4">
                <h3 className="font-semibold text-white">Show packing list</h3>
                <p className="mt-1 text-xs text-white/55">Includes package items, linked gear, and container contents using current inventory settings. Quantities scale with each line. Automatically included gear adds no rental charges.</p>
                {packingList.error && <p role="alert" className="mt-3 text-sm text-red-200">{packingList.error}</p>}
                {!packingList.error && packingList.items.length === 0 && <p className="mt-3 text-sm text-white/55">Add equipment or a package to build the packing list.</p>}
                {packingList.items.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="text-white/55"><tr><th className="py-2 pr-4">Item</th><th className="pr-4">Quantity</th><th className="pr-4">Owned</th><th className="pr-4">Type</th><th>Included / packed in</th></tr></thead>
                      <tbody className="divide-y divide-white/10">
                        {packingList.items.map((item) => (
                          <tr key={item.inventory_item_id}>
                            <td className="py-3 pr-4">{item.name}</td>
                            <td className="pr-4">{item.quantity}</td>
                            <td className={`pr-4 ${equipmentStockConflicts.some((conflict) => conflict.inventory_item_id === item.inventory_item_id) ? "text-red-200" : "text-white/65"}`}>{inventoryItems.find((entry) => entry.id === item.inventory_item_id)?.total_quantity ?? 0}</td>
                            <td className="pr-4 text-white/65">{item.is_container ? "Container" : item.is_rentable ? "Rentable" : "Non-rentable"}</td>
                            <td className="text-white/65">{[
                              item.automatic_quantity > 0 ? `${item.automatic_quantity} automatically included` : "",
                              ...item.container_ids.map((id) => inventoryItems.find((entry) => entry.id === id)?.name ?? ""),
                            ].filter(Boolean).join(" · ") || "Added to show"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Expenses"
              summary={expensesSummary}
              open={expandedSections.expenses}
              onToggle={() => toggleSection("expenses")}
            >
            <div>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">Expenses</h2>
                  <p className="mt-1 text-sm text-white/55">Track show expenses and mark client reimbursements for the invoice.</p>
                </div>
                <button
                  type="button"
                  onClick={addShowExpense}
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                >
                  <Plus className="h-4 w-4" />
                  Add expense
                </button>
              </div>

              <div className="mt-4 space-y-4">
                {form.show_expenses.length === 0 && (
                  <div className="rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                    No expenses added yet.
                  </div>
                )}

                {form.show_expenses.map((expense, index) => {
                  const amountCents = centsFromDollars(expense.amount) ?? 0;
                  const imageUploads = mediaUploads.filter(isImage);
                  const selectedReceipt = imageUploads.find((media) => media.id === expense.receipt_media_upload_id);

                  return (
                    <div key={expense.id ?? index} className="rounded-xl border border-white/15 bg-black/20 p-4">
                      <div className="grid gap-4 lg:grid-cols-[minmax(14rem,1fr)_9rem_minmax(14rem,1fr)_9rem_2.5rem] lg:items-end">
                        <label className="text-sm text-white/75">
                          Expense
                          <input
                            value={expense.name}
                            onChange={(event) => updateShowExpense(index, { name: event.target.value })}
                            className={`${fieldClass()} h-10`}
                            placeholder="Parking, fuel, rental, etc."
                          />
                        </label>

                        <label className="text-sm text-white/75">
                          Amount
                          <input
                            value={expense.amount}
                            onChange={(event) => updateShowExpense(index, { amount: event.target.value })}
                            className={`${fieldClass()} h-10`}
                            inputMode="decimal"
                            placeholder="0.00"
                          />
                        </label>

                        <label className="text-sm text-white/75">
                          Receipt photo
                          <select
                            value={expense.receipt_media_upload_id}
                            onChange={(event) => updateShowExpense(index, { receipt_media_upload_id: event.target.value })}
                            className={`${fieldClass()} h-10`}
                          >
                            <option value="">{imageUploads.length === 0 ? "Upload receipt in Media first" : "No receipt selected"}</option>
                            {imageUploads.map((media) => (
                              <option key={media.id} value={media.id}>
                                {media.original_filename}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className="flex min-h-10 items-center gap-3 rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white/75">
                          <input
                            type="checkbox"
                            checked={expense.is_reimbursable}
                            onChange={(event) => updateShowExpense(index, { is_reimbursable: event.target.checked })}
                            className="h-4 w-4"
                          />
                          Reimburse
                        </label>

                        <div className="flex items-end">
                          <button
                            type="button"
                            onClick={() => removeShowExpense(index)}
                            aria-label="Remove expense"
                            title="Remove expense"
                            className="mt-1 inline-flex h-10 w-10 items-center justify-center rounded-xl border border-red-300/25 bg-red-500/10 text-red-100 transition hover:border-red-200/50 hover:bg-red-500/20"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <p className="text-xs text-white/45">
                          {expense.is_reimbursable
                            ? `${formatCurrencyFromCents(amountCents)} will be added to the invoice reimbursement table.`
                            : `${formatCurrencyFromCents(amountCents)} is tracked internally and not billed to the client.`}
                        </p>
                        {selectedReceipt && (
                          <a
                            href={selectedReceipt.view_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 text-xs text-cyan-200 transition hover:text-cyan-100"
                          >
                            <Image className="h-4 w-4" />
                            View receipt
                          </a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Costs"
              summary={costsSummary}
              open={expandedSections.costs}
              onToggle={() => toggleSection("costs")}
            >
            <div>
              <h2 className="text-lg font-semibold">Costs</h2>
              <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1fr_1fr_1.2fr]">
                <div className="rounded-xl border border-white/15 bg-black/20 px-4 py-3">
                  <div className="text-xs uppercase tracking-wide text-white/45">Labor</div>
                  <div className="mt-2 text-2xl font-semibold">{formatCurrencyFromCents(effectiveLaborCostCents)}</div>
                  <p className="mt-1 text-xs text-white/45">
                    {hasActualLabor
                      ? `Actual: ${formatCurrencyFromCents(actualLaborCostCents)}. Estimate: ${formatCurrencyFromCents(laborCostCents)}.`
                      : "Calculated from scheduled event times and selected labor rates."}
                  </p>
                </div>

                <div className="rounded-xl border border-white/15 bg-black/20 px-4 py-3">
                  <div className="text-xs uppercase tracking-wide text-white/45">Equipment</div>
                  <div className="mt-2 text-2xl font-semibold">{formatCurrencyFromCents(equipmentCostCents)}</div>
                  <p className="mt-1 text-xs text-white/45">Calculated from equipment and package line totals.</p>
                </div>

                <div className="rounded-xl border border-white/15 bg-black/20 px-4 py-3">
                  <div className="text-xs uppercase tracking-wide text-white/45">Expenses</div>
                  <div className="mt-2 text-2xl font-semibold">{formatCurrencyFromCents(expenseCostCents)}</div>
                  <p className="mt-1 text-xs text-white/45">
                    Reimbursable: {formatCurrencyFromCents(reimbursableExpenseCostCents)}.
                  </p>
                </div>

                <div className="rounded-xl border border-white/15 bg-black/20 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs uppercase tracking-wide text-white/45">Calculated subtotal</div>
                      <div className="mt-1 text-base font-medium">{formatCurrencyFromCents(calculatedSubtotalCents)}</div>
                    </div>
                    {agreedSubtotalCents != null && (
                      <button
                        type="button"
                        onClick={() => updateField("subtotal_override", "")}
                        className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs text-white/75 transition hover:border-white/40 hover:text-white"
                      >
                        Clear override
                      </button>
                    )}
                  </div>

                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="text-sm text-white/75">
                      Agreed subtotal
                      <input
                        value={form.subtotal_override}
                        onChange={(event) => updateField("subtotal_override", event.target.value)}
                        className={`${fieldClass()} h-10`}
                        inputMode="decimal"
                        placeholder={formatCurrencyFromCents(calculatedSubtotalCents)}
                      />
                    </label>

                    <label className="text-sm text-white/75">
                      Percent off
                      <input
                        value={form.discount_percent}
                        onChange={(event) => updateField("discount_percent", event.target.value)}
                        className={`${fieldClass()} h-10`}
                        inputMode="decimal"
                        min="0"
                        max="100"
                        type="number"
                      />
                    </label>
                  </div>

                  <div className="mt-4 border-t border-white/10 pt-3 text-sm">
                    <div className="flex justify-between gap-3 text-white/65">
                      <span>Discount</span>
                      <span>{formatCurrencyFromCents(discountCents)}</span>
                    </div>
                    {reimbursableExpenseCostCents > 0 && (
                      <div className="mt-2 flex justify-between gap-3 text-white/65">
                        <span>Reimbursements</span>
                        <span>{formatCurrencyFromCents(reimbursableExpenseCostCents)}</span>
                      </div>
                    )}
                    <div className="mt-2 flex justify-between gap-3 text-base font-semibold text-white">
                      <span>Total</span>
                      <span>{formatCurrencyFromCents(totalCents)}</span>
                    </div>
                  </div>

                </div>
              </div>

              <div className="mt-4 rounded-xl border border-white/15 bg-black/20 px-4 py-3">
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(12rem,auto)_minmax(10rem,auto)] md:items-end">
                  <label className="text-sm text-white/75">
                    Amount paid
                    <input
                      value={form.paid_amount}
                      onChange={(event) => updateField("paid_amount", event.target.value)}
                      className={`${fieldClass()} h-10`}
                      inputMode="decimal"
                      placeholder="0.00"
                    />
                  </label>

                  <label className="flex min-h-10 items-center gap-3 rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white/75">
                    <input
                      type="checkbox"
                      checked={form.paid_in_full}
                      onChange={(event) => updateField("paid_in_full", event.target.checked)}
                      className="h-4 w-4"
                    />
                    Paid in full
                  </label>

                  <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                    <div className="text-xs uppercase tracking-wide text-white/45">Balance due</div>
                    <div className="mt-1 text-lg font-semibold text-white">{formatCurrencyFromCents(balanceDueCents)}</div>
                  </div>
                </div>
              </div>
            </div>
            </CollapsibleSection>

            <CollapsibleSection
              title="Show Parameters"
              summary={parametersSummary}
              open={expandedSections.parameters}
              onToggle={() => toggleSection("parameters")}
            >
            <div>
              <h2 className="text-lg font-semibold">Show Parameters</h2>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {parameters.map((parameter) => renderParameter(parameter))}
              </div>
            </div>
            </CollapsibleSection>

            <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => saveShow({ stayOnPage: true })}
                disabled={saving || Boolean(equipmentStockError)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white transition hover:border-white/40 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Apply Changes
              </button>
              <button
                type="submit"
                disabled={saving || Boolean(equipmentStockError)}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save Show
              </button>
            </div>
          </form></fieldset>
        )}
      </main>
    </div>
  );
}
