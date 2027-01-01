import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { BarcodeFormat, BrowserMultiFormatReader, type IScannerControls } from "@zxing/browser";
import { DecodeHintType } from "@zxing/library";
import Quagga from "@ericblade/quagga2";
import {
  AlertCircle,
  ArrowLeft,
  Barcode,
  Boxes,
  CalendarCheck,
  Camera,
  CheckCircle2,
  DollarSign,
  EyeOff,
  GripVertical,
  Loader2,
  MapPin,
  Package,
  Plus,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Settings as SettingsIcon,
  Trash2,
  Unlink,
  UserRound,
  X,
} from "lucide-react";
import { useAuth } from "../AuthContext";
import InventoryRelationsEditor, { type InventoryRelationForm } from "../components/InventoryRelationsEditor";
import InventoryVerificationModal from "../components/InventoryVerificationModal";
import BallparkQuoteSettings from "../components/BallparkQuoteSettings";
import AiPromptSettings from "../components/AiPromptSettings";
import CompressionSettings from "../components/CompressionSettings";
import EmailSignatureSettings from '../components/EmailSignatureSettings';
import ReplyDraftControls from "../components/messages/ReplyDraftControls";
import InstagramIntegration from "../components/InstagramIntegration";
import SocialScheduleSettings from '../components/SocialScheduleSettings';
import { createInventoryVerification, type InventoryVerification } from "../components/inventoryVerification";
import { findContainerStockConflict, findInventoryStockConflicts, resolveShowInventory, type ContainerStockConflict, type InventoryRelation, type InventoryStockConflict } from "../utils/inventory";

type CalendarStatus = {
  configured: boolean;
  connected: boolean;
  calendar_id?: string;
  calendar_summary?: string;
};

type LlmWorkflowSetting = {
  key: "event_pages" | "quote_creation" | "event_editing";
  label: string;
  model: string;
};

type SettingsTab = "email" | "integrations" | "llm" | "prompts" | "compression" | "ballpark" | "show-parameters" | "labor-rates" | "inventory" | "containers" | "packages" | "venues" | "clients";

type LaborRate = {
  id: string;
  name: string;
  rate_cents: number;
  pays_before_scheduled_time: boolean;
  charges_by_hour: boolean;
  flat_minimum_hours: boolean;
  hourly_rounding_threshold_minutes: number;
  possible_minimum_hours: Array<string | number> | null;
  effective_rate_changes: EffectiveRateChange[];
  overtime_days: string[] | null;
  overtime_time_ranges: OvertimeTimeRange[] | null;
  overtime_after_hours: string | number | null;
  double_time_after_hours: string | number | null;
  two_point_five_time_after_hours: string | number | null;
  triple_time_after_hours: string | number | null;
  bonuses: LaborRateBonus[];
};

type OvertimeTimeRange = {
  start: string;
  end: string;
};

type LaborRateBonus = {
  id?: string;
  name: string;
  amount_cents: number;
};

type LaborRateForm = {
  id: string | null;
  name: string;
  rate: string;
  pays_before_scheduled_time: boolean;
  charges_by_hour: boolean;
  flat_minimum_hours: boolean;
  hourly_rounding_threshold_minutes: string;
  possible_minimum_hours: string;
  effective_rate_changes: EffectiveRateChangeForm[];
  overtime_days: string[];
  overtime_time_ranges: OvertimeTimeRangeForm[];
  overtime_after_hours: string;
  double_time_after_hours: string;
  two_point_five_time_after_hours: string;
  triple_time_after_hours: string;
  bonuses: LaborRateBonusForm[];
};

type EffectiveRateChange = {
  effective_date: string;
  rate_cents?: number | null;
  possible_minimum_hours?: Array<string | number> | null;
  flat_minimum_hours?: boolean | null;
  charges_by_hour?: boolean | null;
  hourly_rounding_threshold_minutes?: number | null;
};

type EffectiveRateChangeForm = {
  effective_date: string;
  rate: string;
  possible_minimum_hours: string;
  flat_minimum_hours: boolean;
  override_flat_minimum_hours: boolean;
  charges_by_hour: boolean;
  override_charges_by_hour: boolean;
  hourly_rounding_threshold_minutes: string;
};

type OvertimeTimeRangeForm = {
  start: string;
  end: string;
};

type LaborRateBonusForm = {
  name: string;
  amount: string;
};

type InventoryItem = {
  id: string;
  name: string;
  barcodes: string[];
  total_quantity: number;
  cost_cents: number;
  default_rental_price_cents: number;
  is_rentable: boolean;
  is_container: boolean;
  linked_items: InventoryRelation[];
  contents: InventoryRelation[];
};

type InventoryItemForm = {
  id: string | null;
  name: string;
  barcode_text: string;
  total_quantity: string;
  cost: string;
  default_rental_price: string;
  is_rentable: boolean;
  is_container: boolean;
  linked_items: InventoryRelationForm[];
  contents: InventoryRelationForm[];
};

type FocusableMediaTrackConstraints = MediaTrackConstraints & {
  focusMode?: "continuous" | "single-shot" | "manual";
  exposureMode?: "continuous" | "manual";
  whiteBalanceMode?: "continuous" | "manual";
  pointsOfInterest?: Array<{ x: number; y: number }>;
  advanced?: Array<MediaTrackConstraintSet & {
    focusMode?: "continuous" | "single-shot" | "manual";
    exposureMode?: "continuous" | "manual";
    whiteBalanceMode?: "continuous" | "manual";
    pointsOfInterest?: Array<{ x: number; y: number }>;
  }>;
};

type PackageItem = {
  inventory_item_id: string;
  quantity: number;
  name: string;
  default_rental_price_cents: number;
};

type PackageRecord = {
  id: string;
  package_name: string;
  default_rental_price_cents: number;
  items: PackageItem[];
};

type PackageItemForm = {
  inventory_item_id: string;
  quantity: string;
};

type PackageForm = {
  id: string | null;
  package_name: string;
  default_rental_price: string;
  items: PackageItemForm[];
};

type Venue = {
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
  load_in_notes: string | null;
  parking_notes: string | null;
  power_notes: string | null;
};

type VenueForm = {
  id: string | null;
  name: string;
  address_line1: string;
  address_line2: string;
  city: string;
  state: string;
  postal_code: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  load_in_notes: string;
  parking_notes: string;
  power_notes: string;
};

type Client = {
  id: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  phone: string | null;
  is_created: boolean;
  created_at: string | null;
};

type ClientForm = {
  id: string | null;
  email: string;
  first_name: string;
  last_name: string;
  company_name: string;
  phone: string;
  is_created: boolean;
};

type ShowParameterOption = {
  id: number | string;
  key: string;
  label: string;
  is_active: boolean;
  sort_order: number;
  usage_count: number;
};

type ShowParameter = {
  id: number | string;
  key: string;
  label: string;
  description: string | null;
  data_type: string;
  is_active: boolean;
  is_required: boolean;
  sort_order: number;
  usage_count: number;
  options: ShowParameterOption[];
};

type ShowParameterOptionForm = {
  id: string | null;
  key: string;
  label: string;
  is_active: boolean;
  sort_order: string;
  usage_count: number;
};

type ShowParameterForm = {
  id: string | null;
  key: string;
  label: string;
  description: string;
  data_type: string;
  is_active: boolean;
  is_required: boolean;
  sort_order: string;
  usage_count: number;
  options: ShowParameterOptionForm[];
};

const emptyLaborRateForm: LaborRateForm = {
  id: null,
  name: "",
  rate: "",
  pays_before_scheduled_time: false,
  charges_by_hour: false,
  flat_minimum_hours: false,
  hourly_rounding_threshold_minutes: "1",
  possible_minimum_hours: "",
  effective_rate_changes: [],
  overtime_days: [],
  overtime_time_ranges: [],
  overtime_after_hours: "",
  double_time_after_hours: "",
  two_point_five_time_after_hours: "",
  triple_time_after_hours: "",
  bonuses: [],
};

const emptyInventoryItemForm: InventoryItemForm = {
  id: null,
  name: "",
  barcode_text: "",
  total_quantity: "0",
  cost: "",
  default_rental_price: "",
  is_rentable: true,
  is_container: false,
  linked_items: [],
  contents: [],
};

const emptyPackageForm: PackageForm = {
  id: null,
  package_name: "",
  default_rental_price: "",
  items: [],
};

const emptyVenueForm: VenueForm = {
  id: null,
  name: "",
  address_line1: "",
  address_line2: "",
  city: "",
  state: "",
  postal_code: "",
  contact_name: "",
  contact_email: "",
  contact_phone: "",
  load_in_notes: "",
  parking_notes: "",
  power_notes: "",
};

const emptyClientForm: ClientForm = {
  id: null,
  email: "",
  first_name: "",
  last_name: "",
  company_name: "",
  phone: "",
  is_created: false,
};

const emptyShowParameterForm: ShowParameterForm = {
  id: null,
  key: "",
  label: "",
  description: "",
  data_type: "text",
  is_active: true,
  is_required: false,
  sort_order: "0",
  usage_count: 0,
  options: [],
};

const emptyShowParameterOptionForm: ShowParameterOptionForm = {
  id: null,
  key: "",
  label: "",
  is_active: true,
  sort_order: "0",
  usage_count: 0,
};

function joinValues(values: Array<string | number> | null | undefined) {
  return (values ?? []).join(", ");
}

function laborRateToForm(rate: LaborRate): LaborRateForm {
  return {
    id: rate.id,
    name: rate.name,
    rate: String((rate.rate_cents / 100).toFixed(2)),
    pays_before_scheduled_time: rate.pays_before_scheduled_time ?? false,
    charges_by_hour: rate.charges_by_hour ?? false,
    flat_minimum_hours: rate.flat_minimum_hours ?? false,
    hourly_rounding_threshold_minutes: String(rate.hourly_rounding_threshold_minutes ?? 1),
    possible_minimum_hours: joinValues(rate.possible_minimum_hours),
    effective_rate_changes: (rate.effective_rate_changes ?? []).map((change) => ({
      effective_date: change.effective_date ?? "",
      rate: change.rate_cents == null ? "" : String((change.rate_cents / 100).toFixed(2)),
      possible_minimum_hours: joinValues(change.possible_minimum_hours),
      flat_minimum_hours: change.flat_minimum_hours ?? false,
      override_flat_minimum_hours: change.flat_minimum_hours != null,
      charges_by_hour: change.charges_by_hour ?? false,
      override_charges_by_hour: change.charges_by_hour != null,
      hourly_rounding_threshold_minutes: change.hourly_rounding_threshold_minutes == null ? "" : String(change.hourly_rounding_threshold_minutes),
    })),
    overtime_days: rate.overtime_days ?? [],
    overtime_time_ranges: (rate.overtime_time_ranges ?? []).map((range) => ({
      start: range.start,
      end: range.end,
    })),
    overtime_after_hours: rate.overtime_after_hours == null ? "" : String(rate.overtime_after_hours),
    double_time_after_hours: rate.double_time_after_hours == null ? "" : String(rate.double_time_after_hours),
    two_point_five_time_after_hours: rate.two_point_five_time_after_hours == null ? "" : String(rate.two_point_five_time_after_hours),
    triple_time_after_hours: rate.triple_time_after_hours == null ? "" : String(rate.triple_time_after_hours),
    bonuses: (rate.bonuses ?? []).map((bonus) => ({
      name: bonus.name,
      amount: String((bonus.amount_cents / 100).toFixed(2)),
    })),
  };
}

function inventoryItemToForm(item: InventoryItem): InventoryItemForm {
  return {
    id: item.id,
    name: item.name,
    barcode_text: (item.barcodes ?? []).join("\n"),
    total_quantity: String(item.total_quantity),
    cost: String((item.cost_cents / 100).toFixed(2)),
    default_rental_price: String((item.default_rental_price_cents / 100).toFixed(2)),
    is_rentable: item.is_rentable !== false && !item.is_container,
    is_container: item.is_container === true,
    linked_items: (item.linked_items ?? []).map((relation) => ({ ...relation, quantity: String(relation.quantity) })),
    contents: (item.contents ?? []).map((relation) => ({ ...relation, quantity: String(relation.quantity) })),
  };
}

function packageToForm(packageRecord: PackageRecord): PackageForm {
  return {
    id: packageRecord.id,
    package_name: packageRecord.package_name,
    default_rental_price: String((packageRecord.default_rental_price_cents / 100).toFixed(2)),
    items: packageRecord.items.map((item) => ({
      inventory_item_id: item.inventory_item_id,
      quantity: String(item.quantity),
    })),
  };
}

function venueToForm(venue: Venue): VenueForm {
  return {
    id: venue.id,
    name: venue.name,
    address_line1: venue.address_line1 ?? "",
    address_line2: venue.address_line2 ?? "",
    city: venue.city ?? "",
    state: venue.state ?? "",
    postal_code: venue.postal_code ?? "",
    contact_name: venue.contact_name ?? "",
    contact_email: venue.contact_email ?? "",
    contact_phone: venue.contact_phone ?? "",
    load_in_notes: venue.load_in_notes ?? "",
    parking_notes: venue.parking_notes ?? "",
    power_notes: venue.power_notes ?? "",
  };
}

function clientToForm(client: Client): ClientForm {
  return {
    id: client.id,
    email: client.email ?? "",
    first_name: client.first_name ?? "",
    last_name: client.last_name ?? "",
    company_name: client.company_name ?? "",
    phone: client.phone ?? "",
    is_created: client.is_created,
  };
}

function showParameterToForm(parameter: ShowParameter): ShowParameterForm {
  return {
    id: String(parameter.id),
    key: parameter.key ?? "",
    label: parameter.label ?? "",
    description: parameter.description ?? "",
    data_type: parameter.data_type ?? "text",
    is_active: parameter.is_active ?? true,
    is_required: parameter.is_required ?? false,
    sort_order: String(parameter.sort_order ?? 0),
    usage_count: parameter.usage_count ?? 0,
    options: (parameter.options ?? []).map((option) => ({
      id: String(option.id),
      key: option.key ?? "",
      label: option.label ?? "",
      is_active: option.is_active ?? true,
      sort_order: String(option.sort_order ?? 0),
      usage_count: option.usage_count ?? 0,
    })),
  };
}

function parseNumberList(value: string) {
  return value.split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map(Number);
}

function nullableNumber(value: string) {
  const text = value.trim();
  return text ? Number(text) : null;
}

function laborRatePayload(form: LaborRateForm) {
  return {
    name: form.name.trim(),
    rate_cents: Math.round(Number(form.rate) * 100),
    pays_before_scheduled_time: form.pays_before_scheduled_time,
    charges_by_hour: form.charges_by_hour,
    flat_minimum_hours: form.flat_minimum_hours,
    hourly_rounding_threshold_minutes: Number(form.hourly_rounding_threshold_minutes || 1),
    possible_minimum_hours: parseNumberList(form.possible_minimum_hours),
    effective_rate_changes: form.effective_rate_changes
      .filter((change) => change.effective_date)
      .map((change) => ({
        effective_date: change.effective_date,
        rate_cents: change.rate.trim() ? toCents(change.rate) : null,
        possible_minimum_hours: change.possible_minimum_hours.trim() ? parseNumberList(change.possible_minimum_hours) : null,
        flat_minimum_hours: change.override_flat_minimum_hours ? change.flat_minimum_hours : null,
        charges_by_hour: change.override_charges_by_hour ? change.charges_by_hour : null,
        hourly_rounding_threshold_minutes: change.hourly_rounding_threshold_minutes.trim()
          ? Number(change.hourly_rounding_threshold_minutes)
          : null,
      })),
    overtime_days: form.overtime_days.filter(Boolean),
    overtime_time_ranges: form.overtime_time_ranges.filter((range) => range.start && range.end),
    overtime_after_hours: nullableNumber(form.overtime_after_hours),
    double_time_after_hours: nullableNumber(form.double_time_after_hours),
    two_point_five_time_after_hours: nullableNumber(form.two_point_five_time_after_hours),
    triple_time_after_hours: nullableNumber(form.triple_time_after_hours),
    bonuses: form.bonuses
      .filter((bonus) => bonus.name.trim())
      .map((bonus) => ({
        name: bonus.name.trim(),
        amount_cents: toCents(bonus.amount),
      })),
  };
}

function toCents(value: string) {
  return Math.round(Number(value) * 100);
}

function inventoryItemPayload(form: InventoryItemForm) {
  return {
    name: form.name.trim(),
    barcodes: inventoryItemBarcodes(form),
    total_quantity: Number(form.total_quantity),
    cost_cents: toCents(form.cost),
    default_rental_price_cents: form.is_rentable ? toCents(form.default_rental_price) : 0,
    is_rentable: form.is_rentable,
    is_container: form.is_container,
    linked_items: form.linked_items.map((relation) => ({ ...relation, quantity: Number(relation.quantity) })),
    contents: form.contents.map((relation) => ({ ...relation, quantity: Number(relation.quantity) })),
  };
}

function inventorySaveError(error: string | undefined, stockConflict?: ContainerStockConflict, stockConflicts?: InventoryStockConflict[], packageName?: string) {
  if (error === "package_quantity_exceeds_stock" && stockConflicts?.length) {
    const details = stockConflicts.map((item) => `${item.name}: ${item.requested_quantity} required, but only ${item.total_quantity} owned.`).join(" ");
    return packageName ? `Package “${packageName}”: ${details}` : details;
  }
  if (error === "container_quantity_exceeds_stock" && stockConflict) {
    return `${stockConflict.name}: ${stockConflict.allocated_quantity} assigned across containers, but only ${stockConflict.total_quantity} owned. Reduce container contents or increase the owned quantity.`;
  }
  const messages: Record<string, string> = {
    inventory_link_cycle: "These links form a circle. Remove a link or container content that leads back to this item.",
    inventory_item_in_package: "Remove this item from its packages before making it non-rentable or a container.",
    inventory_item_in_use: "This item is used by a show, package, link, or container. Remove those references first.",
    invalid_inventory_item_id: "Choose a saved item for every link and container content.",
    invalid_quantity: "Each linked item and container content needs a positive whole-number quantity.",
    duplicate_inventory_relation: "Each linked item or container content can appear only once in its list.",
    container_requires_single_barcode: "A container can have only one identifying barcode. Replace its barcode or remove the extras before saving.",
    package_requires_rentable_items: "Packages can contain only saved rentable items.",
    container_quantity_exceeds_stock: "The total assigned across all containers cannot exceed the quantity owned.",
  };
  return error ? messages[error] ?? `Could not save: ${error}` : "Could not save inventory.";
}

function packagePayload(form: PackageForm) {
  const rentalPrice = form.default_rental_price.trim();

  return {
    package_name: form.package_name.trim(),
    default_rental_price_cents: rentalPrice ? toCents(rentalPrice) : null,
    items: form.items
      .filter((item) => item.inventory_item_id)
      .map((item) => ({
        inventory_item_id: item.inventory_item_id,
        quantity: Number(item.quantity),
      })),
  };
}

function venuePayload(form: VenueForm) {
  return {
    name: form.name.trim(),
    address_line1: form.address_line1.trim(),
    address_line2: form.address_line2.trim(),
    city: form.city.trim(),
    state: form.state.trim(),
    postal_code: form.postal_code.trim(),
    contact_name: form.contact_name.trim(),
    contact_email: form.contact_email.trim(),
    contact_phone: form.contact_phone.trim(),
    load_in_notes: form.load_in_notes.trim(),
    parking_notes: form.parking_notes.trim(),
    power_notes: form.power_notes.trim(),
  };
}

function clientPayload(form: ClientForm) {
  return {
    first_name: form.first_name.trim(),
    last_name: form.last_name.trim(),
    company_name: form.company_name.trim(),
    email: form.email.trim(),
    phone: form.phone.trim(),
  };
}

function showParameterPayload(form: ShowParameterForm) {
  return {
    key: form.key.trim(),
    label: form.label.trim(),
    description: form.description.trim(),
    data_type: form.data_type,
    is_active: form.is_active,
    is_required: form.is_required,
    sort_order: Number(form.sort_order || 0),
  };
}

function showParameterOptionPayload(form: ShowParameterOptionForm) {
  return {
    key: form.key.trim(),
    label: form.label.trim(),
    is_active: form.is_active,
    sort_order: Number(form.sort_order || 0),
  };
}

function laborRateFormKey(rate: LaborRateForm, index: number) {
  return rate.id ?? `new-${index}`;
}

function showParameterFormKey(parameter: ShowParameterForm, index: number) {
  return parameter.id ?? `new-${index}`;
}

function showParameterOptionFormKey(option: ShowParameterOptionForm, index: number) {
  return option.id ?? `new-option-${index}`;
}

function reorderedList<T>(items: T[], fromIndex: number, toIndex: number) {
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

function inventoryItemFormKey(item: InventoryItemForm, index: number) {
  return item.id ?? `new-${index}`;
}

function packageFormKey(packageForm: PackageForm, index: number) {
  return packageForm.id ?? `new-${index}`;
}

function venueFormKey(venue: VenueForm, index: number) {
  return venue.id ?? `new-${index}`;
}

function clientFormKey(client: ClientForm, index: number) {
  return client.id ?? `new-${index}`;
}

function formatClientLabel(client: ClientForm) {
  const name = [client.first_name, client.last_name].filter(Boolean).join(" ").trim();
  if (name && client.email) return `${name} (${client.email})`;
  return name || client.company_name || client.email || "New client";
}

function formatBaseRate(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "$0.00";

  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

function formatCurrency(value: string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return "$0.00";

  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format(amount);
}

function calculatePackagePartsTotal(packageForm: PackageForm, inventoryItems: InventoryItemForm[]) {
  const priceById = new Map(
    inventoryItems
      .filter((item): item is InventoryItemForm & { id: string } => Boolean(item.id))
      .map((item) => [item.id, Number(item.default_rental_price) || 0])
  );

  return packageForm.items.reduce((total, item) => {
    const quantity = Number(item.quantity);
    if (!item.inventory_item_id || !Number.isFinite(quantity)) return total;
    return total + (priceById.get(item.inventory_item_id) ?? 0) * quantity;
  }, 0);
}

function packageStockError(form: PackageForm, inventory: InventoryItemForm[]) {
  if (form.items.some((item) => !item.inventory_item_id || !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity) <= 0)) {
    return "Choose an item and a positive whole-number quantity for each package line.";
  }
  if (new Set(form.items.map((item) => item.inventory_item_id)).size !== form.items.length) {
    return "Each inventory item can appear only once in a package.";
  }
  const catalog = inventory.filter((item) => item.id).map((item) => ({
    ...item, id: item.id!, total_quantity: Number(item.total_quantity) || 0,
    linked_items: item.linked_items.map((part) => ({ ...part, quantity: Number(part.quantity) })),
    contents: item.contents.map((part) => ({ ...part, quantity: Number(part.quantity) })),
  }));
  try {
    const requirements = resolveShowInventory(form.items.map((part) => ({ equipment_id: part.inventory_item_id, quantity: Number(part.quantity) })), catalog, []);
    return findInventoryStockConflicts(requirements, catalog)
      .map((item) => `${item.name}: ${item.requested_quantity} required, but only ${item.total_quantity} owned.`).join(" ") || null;
  } catch {
    return "Unable to check package stock. Check inventory links and quantities.";
  }
}

function barcodeVideoConstraints(): FocusableMediaTrackConstraints {
  return {
    facingMode: { ideal: "environment" },
    width: { ideal: 1920 },
    height: { ideal: 1080 },
  };
}

function nextAnimationFrame() {
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, milliseconds);
  });
}

function barcodeReaderHints() {
  const hints = new Map<DecodeHintType, unknown>();
  hints.set(DecodeHintType.TRY_HARDER, true);
  hints.set(DecodeHintType.POSSIBLE_FORMATS, [
    BarcodeFormat.CODE_128,
  ]);
  return hints;
}

function normalizeBarcodeNumber(value: string) {
  return value.replace(/\s+/g, "");
}

function normalizeScannedBarcodeNumber(value: string) {
  return value.replace(/\D+/g, "");
}

function splitBarcodeText(value: string) {
  return value
    .split(/[\n,]+/)
    .map((barcode) => normalizeBarcodeNumber(barcode))
    .filter(Boolean);
}

function inventoryItemBarcodes(item: InventoryItemForm) {
  return splitBarcodeText(item.barcode_text);
}

function appendInventoryItemBarcode(item: InventoryItemForm, barcode: string) {
  return [...new Set([...inventoryItemBarcodes(item), barcode])].join("\n");
}

function removeInventoryItemBarcode(item: InventoryItemForm, barcode: string) {
  return inventoryItemBarcodes(item).filter((itemBarcode) => itemBarcode !== barcode).join("\n");
}

export default function SettingsPage() {
  const { user, loading } = useAuth();
  if (loading) return <p>Loading settings...</p>;
  if (!user) return <p>Please log in to view your settings.</p>;
  if (!user.is_master) return <main className="mx-auto max-w-3xl p-6"><h1>Personal settings</h1><EmailSignatureSettings /></main>;
  return <BusinessSettingsPage />;
}

function BusinessSettingsPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const [calendarStatus, setCalendarStatus] = useState<CalendarStatus | null>(null);
  const [calendarLoading, setCalendarLoading] = useState(true);
  const [calendarMessage, setCalendarMessage] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [syncingShows, setSyncingShows] = useState(false);
  const [activeTab, setActiveTab] = useState<SettingsTab>(() => searchParams.get("tab") === "email" ? "email" : searchParams.get("tab") === "compression" ? "compression" : searchParams.get("tab") === "prompts" ? "prompts" : searchParams.get("tab") === "ballpark" ? "ballpark" : "integrations");
  const [promptEditorOpened, setPromptEditorOpened] = useState(activeTab === "prompts");
  const [llmWorkflows, setLlmWorkflows] = useState<LlmWorkflowSetting[]>([]);
  const [llmAvailableModels, setLlmAvailableModels] = useState<string[]>([]);
  const [llmModelsBaseUrl, setLlmModelsBaseUrl] = useState("");
  const [llmLoading, setLlmLoading] = useState(false);
  const [llmSaving, setLlmSaving] = useState(false);
  const [llmMessage, setLlmMessage] = useState<string | null>(null);
  const [showParameters, setShowParameters] = useState<ShowParameterForm[]>([]);
  const [showParametersLoading, setShowParametersLoading] = useState(false);
  const [showParametersSavingId, setShowParametersSavingId] = useState<string | null>(null);
  const [showParametersMessage, setShowParametersMessage] = useState<string | null>(null);
  const [expandedShowParameterId, setExpandedShowParameterId] = useState<string | null>(null);
  const [draggingShowParameterId, setDraggingShowParameterId] = useState<string | null>(null);
  const draggingShowParameterIdRef = useRef<string | null>(null);
  const showParametersRef = useRef<ShowParameterForm[]>([]);
  const [laborRates, setLaborRates] = useState<LaborRateForm[]>([]);
  const [laborRatesLoading, setLaborRatesLoading] = useState(false);
  const [laborRatesSavingId, setLaborRatesSavingId] = useState<string | null>(null);
  const [laborRatesMessage, setLaborRatesMessage] = useState<string | null>(null);
  const [expandedLaborRateId, setExpandedLaborRateId] = useState<string | null>(null);
  const [inventoryItems, setInventoryItems] = useState<InventoryItemForm[]>([]);
  const inventoryItemsRef = useRef(inventoryItems);
  const [verification, setVerification] = useState<InventoryVerification | null>(null);
  const verificationRef = useRef<InventoryVerification | null>(null);
  const showingContainers = activeTab === "containers";
  const visibleInventoryItems = inventoryItems
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => item.is_container === showingContainers);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [inventoryLoadError, setInventoryLoadError] = useState<string | null>(null);
  const [inventoryLoadAttempt, setInventoryLoadAttempt] = useState(0);
  const [inventorySavingId, setInventorySavingId] = useState<string | null>(null);
  const [inventoryMessage, setInventoryMessage] = useState<string | null>(null);
  const [expandedInventoryItemId, setExpandedInventoryItemId] = useState<string | null>(null);
  const [barcodeFocusKey, setBarcodeFocusKey] = useState<string | null>(null);
  const [barcodeScanMode, setBarcodeScanMode] = useState<"identity" | "contents">("identity");
  const scannedContentsRef = useRef(new Set<string>());
  const focusedBarcodeItem = inventoryItems.find((item, index) => inventoryItemFormKey(item, index) === barcodeFocusKey);
  const manualBarcodeRef = useRef<HTMLInputElement | null>(null);
  const barcodeHandlerRef = useRef<(value: string) => Promise<void>>(async () => {});
  const barcodeHandlingRef = useRef(false);
  const barcodeVideoRef = useRef<HTMLVideoElement | null>(null);
  const barcodeStreamRef = useRef<MediaStream | null>(null);
  const barcodeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const quaggaScanIntervalRef = useRef<number | null>(null);
  const quaggaDecodeBusyRef = useRef(false);
  const barcodeScanStopRef = useRef(false);
  const barcodeScanSessionRef = useRef(0);
  const barcodeScannerControlsRef = useRef<IScannerControls | null>(null);
  const barcodeScanMessageRef = useRef<string | null>(null);
  const [barcodeScanning, setBarcodeScanning] = useState(false);
  const [barcodeScanMessage, setBarcodeScanMessage] = useState<string | null>(null);
  const [manualBarcode, setManualBarcode] = useState("");
  const [scannedBarcode, setScannedBarcode] = useState("");
  const [barcodeExistingItemIndex, setBarcodeExistingItemIndex] = useState("");
  const selectedBarcodeItem = barcodeExistingItemIndex === "" ? undefined : inventoryItems[Number(barcodeExistingItemIndex)];
  const barcodeTargetMatchesTab = selectedBarcodeItem?.is_container === showingContainers;
  const [lastBarcodeInventoryItemId, setLastBarcodeInventoryItemId] = useState<string | null>(null);
  const [packages, setPackages] = useState<PackageForm[]>([]);
  const [packagesLoading, setPackagesLoading] = useState(false);
  const [packagesSavingId, setPackagesSavingId] = useState<string | null>(null);
  const [packagesMessage, setPackagesMessage] = useState<string | null>(null);
  const [expandedPackageId, setExpandedPackageId] = useState<string | null>(null);
  const [venues, setVenues] = useState<VenueForm[]>([]);
  const [venuesLoading, setVenuesLoading] = useState(false);
  const [venuesSavingId, setVenuesSavingId] = useState<string | null>(null);
  const [venuesMessage, setVenuesMessage] = useState<string | null>(null);
  const [expandedVenueId, setExpandedVenueId] = useState<string | null>(null);
  const [clients, setClients] = useState<ClientForm[]>([]);
  const [clientsLoading, setClientsLoading] = useState(false);
  const [clientsSavingId, setClientsSavingId] = useState<string | null>(null);
  const [clientsMessage, setClientsMessage] = useState<string | null>(null);
  const [expandedClientId, setExpandedClientId] = useState<string | null>(null);
  const [mergeTargetClientId, setMergeTargetClientId] = useState("");
  const [mergeSourceClientIds, setMergeSourceClientIds] = useState<string[]>([]);
  const [mergingClients, setMergingClients] = useState(false);
  const calendarConfigured = Boolean(calendarStatus?.configured);
  const calendarConnected = Boolean(calendarStatus?.connected);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadSettings() {
      setLlmLoading(true);
      setLlmMessage(null);

      try {
        const [settingsRes, modelsRes] = await Promise.all([
          fetch("/api/settings", { credentials: "include" }),
          fetch("/api/settings/llm/models", { credentials: "include" }),
        ]);
        const settingsData = await settingsRes.json().catch(() => ({}));
        const modelsData = await modelsRes.json().catch(() => ({}));

        if (!cancelled && settingsRes.ok) {
          setLlmWorkflows(settingsData.llm?.workflows ?? []);
        } else if (!cancelled) {
          setLlmMessage(settingsData.error ? `Could not load LLM settings: ${settingsData.error}` : "Could not load LLM settings.");
        }

        if (!cancelled && modelsRes.ok) {
          setLlmAvailableModels(modelsData.llm_models?.models ?? []);
          setLlmModelsBaseUrl(modelsData.llm_models?.base_url ?? "");
        } else if (!cancelled) {
          setLlmAvailableModels([]);
          setLlmModelsBaseUrl("");
          setLlmMessage(modelsData.detail ? `Could not query local LLM models: ${modelsData.detail}` : "Could not query local LLM models.");
        }
      } catch {
        if (!cancelled) setLlmMessage("Unable to reach the server.");
      } finally {
        if (!cancelled) setLlmLoading(false);
      }
    }

    void loadSettings();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  useEffect(() => {
    return () => {
      stopBarcodeScan(false);
    };
  }, []);

  useEffect(() => {
    barcodeScanMessageRef.current = barcodeScanMessage;
  }, [barcodeScanMessage]);

  useEffect(() => {
    barcodeHandlerRef.current = handleScannedBarcode;
    inventoryItemsRef.current = inventoryItems;
  });

  useEffect(() => {
    if (barcodeFocusKey || verification) manualBarcodeRef.current?.focus({ preventScroll: true });
  }, [barcodeFocusKey, barcodeScanMode, verification?.title]);

  useEffect(() => {
    if (activeTab !== "inventory" && activeTab !== "containers") {
      finishFocusedBarcodeScan();
    }
  }, [activeTab]);

  useEffect(() => {
    const calendarResult = searchParams.get("calendar");
    if (calendarResult === "connected") {
      setCalendarMessage("Google Calendar connected.");
    } else if (calendarResult === "failed") {
      setCalendarMessage("Google Calendar connection failed. Try again.");
    } else if (calendarResult === "not_configured") {
      setCalendarMessage("Google Calendar is not configured on the server.");
    }
  }, [searchParams]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadCalendarStatus() {
      setCalendarLoading(true);

      try {
        const res = await fetch("/api/google-calendar/status", {
          credentials: "include",
        });
        const data = await res.json();
        if (!cancelled) setCalendarStatus(data);
      } catch {
        if (!cancelled) {
          setCalendarStatus({ configured: false, connected: false });
          setCalendarMessage("Unable to check Google Calendar status.");
        }
      } finally {
        if (!cancelled) setCalendarLoading(false);
      }
    }

    loadCalendarStatus();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  useEffect(() => {
    showParametersRef.current = showParameters;
  }, [showParameters]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadShowParameters() {
      setShowParametersLoading(true);

      try {
        const res = await fetch("/api/show-parameters", {
          credentials: "include",
        });
        const data = await res.json();

        if (!cancelled) {
          setShowParameters((data.parameters ?? []).map(showParameterToForm));
        }
      } catch {
        if (!cancelled) setShowParametersMessage("Unable to load show parameters.");
      } finally {
        if (!cancelled) setShowParametersLoading(false);
      }
    }

    loadShowParameters();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadClients() {
      setClientsLoading(true);

      try {
        const res = await fetch("/api/clients", {
          credentials: "include",
        });
        const data = await res.json();

        if (!cancelled) {
          setClients((data.clients ?? []).map(clientToForm));
        }
      } catch {
        if (!cancelled) setClientsMessage("Unable to load clients.");
      } finally {
        if (!cancelled) setClientsLoading(false);
      }
    }

    loadClients();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadVenues() {
      setVenuesLoading(true);

      try {
        const res = await fetch("/api/venues", {
          credentials: "include",
        });
        const data = await res.json();

        if (!cancelled) {
          setVenues((data.venues ?? []).map(venueToForm));
        }
      } catch {
        if (!cancelled) setVenuesMessage("Unable to load venues.");
      } finally {
        if (!cancelled) setVenuesLoading(false);
      }
    }

    loadVenues();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadPackages() {
      setPackagesLoading(true);

      try {
        const res = await fetch("/api/packages", {
          credentials: "include",
        });
        const data = await res.json();

        if (!cancelled) {
          setPackages((data.packages ?? []).map(packageToForm));
        }
      } catch {
        if (!cancelled) setPackagesMessage("Unable to load packages.");
      } finally {
        if (!cancelled) setPackagesLoading(false);
      }
    }

    loadPackages();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadInventoryItems() {
      setInventoryLoading(true);
      setInventoryLoadError(null);

      try {
        const res = await fetch("/api/inventory-items", {
          credentials: "include",
        });
        const data = await res.json();

        if (!cancelled) {
          if (!res.ok) {
            setInventoryLoadError("Unable to load inventory. Retry to load items for packages.");
            return;
          }
          setInventoryItems((data.inventory_items ?? []).map(inventoryItemToForm));
        }
      } catch {
        if (!cancelled) setInventoryLoadError("Unable to load inventory. Retry to load items for packages.");
      } finally {
        if (!cancelled) setInventoryLoading(false);
      }
    }

    loadInventoryItems();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading, inventoryLoadAttempt]);

  useEffect(() => {
    if (!user || authLoading) return;

    let cancelled = false;

    async function loadLaborRates() {
      setLaborRatesLoading(true);

      try {
        const res = await fetch("/api/labor-rates", {
          credentials: "include",
        });
        const data = await res.json();

        if (!cancelled) {
          setLaborRates((data.labor_rates ?? []).map(laborRateToForm));
        }
      } catch {
        if (!cancelled) setLaborRatesMessage("Unable to load labor rates.");
      } finally {
        if (!cancelled) setLaborRatesLoading(false);
      }
    }

    loadLaborRates();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading]);

  function updateLlmWorkflowModel(key: LlmWorkflowSetting["key"], model: string) {
    setLlmMessage(null);
    setLlmWorkflows((current) => current.map((workflow) => (
      workflow.key === key ? { ...workflow, model } : workflow
    )));
  }

  async function saveLlmSettings() {
    setLlmSaving(true);
    setLlmMessage(null);

    try {
      const models = Object.fromEntries(llmWorkflows.map((workflow) => [workflow.key, workflow.model.trim()]));
      const res = await fetch("/api/settings", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ llm: { models } }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setLlmMessage(data.error ? `Could not save LLM settings: ${data.error}` : "Could not save LLM settings.");
        return;
      }

      setLlmWorkflows(data.llm?.workflows ?? llmWorkflows);
      setLlmMessage("LLM model settings saved.");
    } catch {
      setLlmMessage("Unable to reach the server.");
    } finally {
      setLlmSaving(false);
    }
  }

  async function refreshLlmModels() {
    setLlmLoading(true);
    setLlmMessage(null);

    try {
      const res = await fetch("/api/settings/llm/models", { credentials: "include" });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setLlmAvailableModels([]);
        setLlmMessage(data.detail ? `Could not query local LLM models: ${data.detail}` : "Could not query local LLM models.");
        return;
      }

      setLlmAvailableModels(data.llm_models?.models ?? []);
      setLlmModelsBaseUrl(data.llm_models?.base_url ?? "");
      setLlmMessage("Local LLM model list refreshed.");
    } catch {
      setLlmMessage("Unable to reach the server.");
    } finally {
      setLlmLoading(false);
    }
  }

  function connectCalendar() {
    window.location.assign("/api/google-calendar/connect?return_to=/settings");
  }

  async function disconnectCalendar() {
    setDisconnecting(true);
    setCalendarMessage(null);

    try {
      const res = await fetch("/api/google-calendar/disconnect", {
        method: "POST",
        credentials: "include",
      });

      if (!res.ok) {
        setCalendarMessage("Could not disconnect Google Calendar.");
        return;
      }

      setCalendarStatus((current) => ({
        configured: current?.configured ?? true,
        connected: false,
        calendar_id: current?.calendar_id,
      }));
      setCalendarMessage("Google Calendar disconnected.");
    } catch {
      setCalendarMessage("Unable to reach the server.");
    } finally {
      setDisconnecting(false);
    }
  }

  async function syncAllShows() {
    setSyncingShows(true);
    setCalendarMessage(null);

    try {
      const res = await fetch("/api/google-calendar/shows/sync-all", {
        method: "POST",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 400 && data.error === "no_schedulable_events") {
        setCalendarMessage("No unsynced scheduled show events were found.");
        return;
      }

      if (res.status === 409) {
        setCalendarStatus((current) => ({
          configured: current?.configured ?? true,
          connected: false,
          calendar_id: current?.calendar_id,
          calendar_summary: current?.calendar_summary,
        }));
        setCalendarMessage("Reconnect Google Calendar before syncing shows.");
        return;
      }

      if (!res.ok) {
        setCalendarMessage("Could not sync shows to Google Calendar.");
        return;
      }

      const count = data.synced?.length ?? 0;
      setCalendarMessage(`Synced ${count} show event${count === 1 ? "" : "s"} to Google Calendar.`);
    } catch {
      setCalendarMessage("Unable to reach the server.");
    } finally {
      setSyncingShows(false);
    }
  }

  function updateShowParameterForm(index: number, patch: Partial<ShowParameterForm>) {
    setShowParameters((current) => current.map((parameter, parameterIndex) => (
      parameterIndex === index ? { ...parameter, ...patch } : parameter
    )));
  }

  function addShowParameter() {
    setActiveTab("show-parameters");
    setExpandedShowParameterId("new-0");
    setShowParameters((current) => [{ ...emptyShowParameterForm, options: [] }, ...current]);
  }

  async function persistShowParameterOrder(nextParameters: ShowParameterForm[]) {
    const persistedParameters = nextParameters.filter((parameter) => parameter.id);
    if (persistedParameters.length === 0) return;

    setShowParametersSavingId("order");
    setShowParametersMessage(null);

    try {
      const res = await fetch("/api/show-parameters/order", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: persistedParameters.map((parameter, index) => ({
            id: parameter.id,
            sort_order: (index + 1) * 10,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setShowParametersMessage("Could not save parameter order.");
        await refreshShowParameters();
        return;
      }

      setShowParameters((data.parameters ?? []).map(showParameterToForm));
      setShowParametersMessage("Show parameter order saved.");
    } catch {
      setShowParametersMessage("Unable to save parameter order.");
      await refreshShowParameters();
    } finally {
      setShowParametersSavingId(null);
      setDraggingShowParameterId(null);
    }
  }

  function moveShowParameter(draggedKey: string, targetKey: string) {
    if (draggedKey === targetKey) return;

    setShowParameters((current) => {
      const fromIndex = current.findIndex((parameter, index) => showParameterFormKey(parameter, index) === draggedKey);
      const toIndex = current.findIndex((parameter, index) => showParameterFormKey(parameter, index) === targetKey);
      if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return current;
      const next = reorderedList(current, fromIndex, toIndex);
      showParametersRef.current = next;
      return next;
    });
  }

  function finishShowParameterDrag() {
    if (!draggingShowParameterIdRef.current) return;
    draggingShowParameterIdRef.current = null;
    setDraggingShowParameterId(null);
    void persistShowParameterOrder(showParametersRef.current);
  }

  function addShowParameterOption(index: number) {
    setShowParameters((current) => current.map((parameter, parameterIndex) => (
      parameterIndex === index
        ? { ...parameter, options: [...parameter.options, { ...emptyShowParameterOptionForm }] }
        : parameter
    )));
  }

  function updateShowParameterOptionForm(index: number, optionIndex: number, patch: Partial<ShowParameterOptionForm>) {
    setShowParameters((current) => current.map((parameter, parameterIndex) => (
      parameterIndex === index
        ? {
            ...parameter,
            options: parameter.options.map((option, currentOptionIndex) => (
              currentOptionIndex === optionIndex ? { ...option, ...patch } : option
            )),
          }
        : parameter
    )));
  }

  async function refreshShowParameters(expandedId?: string | null) {
    const res = await fetch("/api/show-parameters", { credentials: "include" });
    const data = await res.json();
    setShowParameters((data.parameters ?? []).map(showParameterToForm));
    if (expandedId !== undefined) setExpandedShowParameterId(expandedId);
  }

  async function saveShowParameter(index: number) {
    const form = showParameters[index];
    if (!form) return;

    const parameterKey = showParameterFormKey(form, index);
    setShowParametersSavingId(parameterKey);
    setShowParametersMessage(null);

    try {
      const res = await fetch(form.id ? `/api/show-parameters/${form.id}` : "/api/show-parameters", {
        method: form.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(showParameterPayload(form)),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setShowParametersMessage(data.error ? `Could not save parameter: ${data.error}` : "Could not save parameter.");
        return;
      }

      await refreshShowParameters(data.parameter?.id ? String(data.parameter.id) : null);
      setShowParametersMessage("Show parameter saved.");
    } catch {
      setShowParametersMessage("Unable to reach the server.");
    } finally {
      setShowParametersSavingId(null);
    }
  }

  async function deleteShowParameter(index: number) {
    const form = showParameters[index];
    if (!form) return;

    if (!form.id) {
      setShowParameters((current) => current.filter((_, parameterIndex) => parameterIndex !== index));
      setExpandedShowParameterId(null);
      return;
    }

    setShowParametersSavingId(form.id);
    setShowParametersMessage(null);

    try {
      const res = await fetch(`/api/show-parameters/${form.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setShowParametersMessage("Could not remove parameter.");
        return;
      }

      await refreshShowParameters(null);
      setShowParametersMessage(data.hidden ? "Parameter is in use, so it was hidden for future shows." : "Show parameter removed.");
    } catch {
      setShowParametersMessage("Unable to reach the server.");
    } finally {
      setShowParametersSavingId(null);
    }
  }

  async function saveShowParameterOption(index: number, optionIndex: number) {
    const form = showParameters[index];
    const option = form?.options[optionIndex];
    if (!form || !option || !form.id) return;

    const savingId = `${form.id}:option:${showParameterOptionFormKey(option, optionIndex)}`;
    setShowParametersSavingId(savingId);
    setShowParametersMessage(null);

    try {
      const res = await fetch(
        option.id
          ? `/api/show-parameters/${form.id}/options/${option.id}`
          : `/api/show-parameters/${form.id}/options`,
        {
          method: option.id ? "PATCH" : "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(showParameterOptionPayload(option)),
        }
      );
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setShowParametersMessage(data.error ? `Could not save option: ${data.error}` : "Could not save option.");
        return;
      }

      await refreshShowParameters(String(form.id));
      setShowParametersMessage("Option saved.");
    } catch {
      setShowParametersMessage("Unable to reach the server.");
    } finally {
      setShowParametersSavingId(null);
    }
  }

  async function deleteShowParameterOption(index: number, optionIndex: number) {
    const form = showParameters[index];
    const option = form?.options[optionIndex];
    if (!form || !option) return;

    if (!option.id || !form.id) {
      updateShowParameterForm(index, {
        options: form.options.filter((_, currentOptionIndex) => currentOptionIndex !== optionIndex),
      });
      return;
    }

    const savingId = `${form.id}:option:${option.id}`;
    setShowParametersSavingId(savingId);
    setShowParametersMessage(null);

    try {
      const res = await fetch(`/api/show-parameters/${form.id}/options/${option.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setShowParametersMessage("Could not remove option.");
        return;
      }

      await refreshShowParameters(String(form.id));
      setShowParametersMessage(data.hidden ? "Option is in use, so it was hidden for future shows." : "Option removed.");
    } catch {
      setShowParametersMessage("Unable to reach the server.");
    } finally {
      setShowParametersSavingId(null);
    }
  }

  function updateLaborRateForm(index: number, patch: Partial<LaborRateForm>) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index ? { ...rate, ...patch } : rate
    )));
  }

  function addLaborRate() {
    setActiveTab("labor-rates");
    setExpandedLaborRateId("new-0");
    setLaborRates((current) => [{
      ...emptyLaborRateForm,
      overtime_days: [],
      overtime_time_ranges: [],
      effective_rate_changes: [],
      bonuses: [],
    }, ...current]);
  }

  function addLaborRateEffectiveChange(index: number) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? {
            ...rate,
            effective_rate_changes: [
              ...rate.effective_rate_changes,
              {
                effective_date: "",
                rate: "",
                possible_minimum_hours: "",
                flat_minimum_hours: false,
                override_flat_minimum_hours: false,
                charges_by_hour: false,
                override_charges_by_hour: false,
                hourly_rounding_threshold_minutes: "",
              },
            ],
          }
        : rate
    )));
  }

  function updateLaborRateEffectiveChange(index: number, changeIndex: number, patch: Partial<EffectiveRateChangeForm>) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? {
            ...rate,
            effective_rate_changes: rate.effective_rate_changes.map((change, currentChangeIndex) => (
              currentChangeIndex === changeIndex ? { ...change, ...patch } : change
            )),
          }
        : rate
    )));
  }

  function deleteLaborRateEffectiveChange(index: number, changeIndex: number) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? {
            ...rate,
            effective_rate_changes: rate.effective_rate_changes.filter((_, currentChangeIndex) => currentChangeIndex !== changeIndex),
          }
        : rate
    )));
  }

  function addLaborRateOvertimeDay(index: number) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? { ...rate, overtime_days: [...rate.overtime_days, ""] }
        : rate
    )));
  }

  function updateLaborRateOvertimeDay(index: number, dayIndex: number, value: string) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? {
            ...rate,
            overtime_days: rate.overtime_days.map((day, currentDayIndex) => (
              currentDayIndex === dayIndex ? value : day
            )),
          }
        : rate
    )));
  }

  function deleteLaborRateOvertimeDay(index: number, dayIndex: number) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? { ...rate, overtime_days: rate.overtime_days.filter((_, currentDayIndex) => currentDayIndex !== dayIndex) }
        : rate
    )));
  }

  function addLaborRateOvertimeWindow(index: number) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? { ...rate, overtime_time_ranges: [...rate.overtime_time_ranges, { start: "", end: "" }] }
        : rate
    )));
  }

  function updateLaborRateOvertimeWindow(index: number, rangeIndex: number, patch: Partial<OvertimeTimeRangeForm>) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? {
            ...rate,
            overtime_time_ranges: rate.overtime_time_ranges.map((range, currentRangeIndex) => (
              currentRangeIndex === rangeIndex ? { ...range, ...patch } : range
            )),
          }
        : rate
    )));
  }

  function deleteLaborRateOvertimeWindow(index: number, rangeIndex: number) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? { ...rate, overtime_time_ranges: rate.overtime_time_ranges.filter((_, currentRangeIndex) => currentRangeIndex !== rangeIndex) }
        : rate
    )));
  }

  function addLaborRateBonus(index: number) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? {
            ...rate,
            bonuses: [
              ...rate.bonuses,
              { name: "", amount: "" },
            ],
          }
        : rate
    )));
  }

  function updateLaborRateBonus(index: number, bonusIndex: number, patch: Partial<LaborRateBonusForm>) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? {
            ...rate,
            bonuses: rate.bonuses.map((bonus, currentBonusIndex) => (
              currentBonusIndex === bonusIndex ? { ...bonus, ...patch } : bonus
            )),
          }
        : rate
    )));
  }

  function deleteLaborRateBonus(index: number, bonusIndex: number) {
    setLaborRates((current) => current.map((rate, rateIndex) => (
      rateIndex === index
        ? {
            ...rate,
            bonuses: rate.bonuses.filter((_, currentBonusIndex) => currentBonusIndex !== bonusIndex),
          }
        : rate
    )));
  }

  async function saveLaborRate(index: number) {
    const form = laborRates[index];
    if (!form) return;

    setLaborRatesSavingId(form.id ?? `new-${index}`);
    setLaborRatesMessage(null);

    try {
      const res = await fetch(form.id ? `/api/labor-rates/${form.id}` : "/api/labor-rates", {
        method: form.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(laborRatePayload(form)),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setLaborRatesMessage(data.error ? `Could not save labor rate: ${data.error}` : "Could not save labor rate.");
        return;
      }

      setLaborRates((current) => current.map((rate, rateIndex) => (
        rateIndex === index ? laborRateToForm(data.labor_rate) : rate
      )));
      setExpandedLaborRateId(null);
      setLaborRatesMessage("Labor rate saved.");
    } catch {
      setLaborRatesMessage("Unable to reach the server.");
    } finally {
      setLaborRatesSavingId(null);
    }
  }

  async function deleteLaborRate(index: number) {
    const form = laborRates[index];
    if (!form) return;

    if (!form.id) {
      setLaborRates((current) => current.filter((_, rateIndex) => rateIndex !== index));
      setExpandedLaborRateId(null);
      return;
    }

    setLaborRatesSavingId(form.id);
    setLaborRatesMessage(null);

    try {
      const res = await fetch(`/api/labor-rates/${form.id}`, {
        method: "DELETE",
        credentials: "include",
      });

      if (!res.ok) {
        setLaborRatesMessage("Could not delete labor rate.");
        return;
      }

      setLaborRates((current) => current.filter((_, rateIndex) => rateIndex !== index));
      setExpandedLaborRateId(null);
      setLaborRatesMessage("Labor rate deleted.");
    } catch {
      setLaborRatesMessage("Unable to reach the server.");
    } finally {
      setLaborRatesSavingId(null);
    }
  }

  function updateInventoryItemForm(index: number, patch: Partial<InventoryItemForm>) {
    setInventoryMessage(null);
    setInventoryItems((current) => current.map((item, itemIndex) => (
      itemIndex === index ? { ...item, ...patch } : item
    )));
  }

  function addInventoryItem() {
    finishFocusedBarcodeScan();
    setExpandedInventoryItemId("new-0");
    setInventoryItems((current) => [{ ...emptyInventoryItemForm, is_container: showingContainers, is_rentable: !showingContainers,
      total_quantity: showingContainers ? "1" : emptyInventoryItemForm.total_quantity }, ...current]);
  }

  async function persistInventoryItem(form: InventoryItemForm, index: number, successMessage = "Inventory item saved.") {
    const quantity = form.total_quantity.trim();
    if (!/^\d+$/.test(quantity) || !Number.isSafeInteger(Number(quantity)) || Number(quantity) > 2147483647) {
      setInventoryMessage("Owned quantity must be a whole number from 0 to 2,147,483,647. Enter 0 explicitly if none are owned.");
      return false;
    }
    setInventorySavingId(form.id ?? `new-${index}`);
    setInventoryMessage(null);

    try {
      const res = await fetch(form.id ? `/api/inventory-items/${form.id}` : "/api/inventory-items", {
        method: form.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(inventoryItemPayload(form)),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setInventoryMessage(inventorySaveError(data.error, data.stock_conflict, data.stock_conflicts, data.package_name));
        return false;
      }

      setInventoryItems((current) => current.map((item, itemIndex) => (
        itemIndex === index ? inventoryItemToForm(data.inventory_item) : item
      )));
      setExpandedInventoryItemId(data.inventory_item.id);
      if (inventoryItemBarcodes(form).length > 0) {
        setLastBarcodeInventoryItemId(data.inventory_item.id);
      }
      setInventoryMessage(successMessage);
      return true;
    } catch {
      setInventoryMessage("Unable to reach the server.");
      return false;
    } finally {
      setInventorySavingId(null);
    }
  }

  async function saveInventoryItem(index: number) {
    const form = inventoryItems[index];
    if (!form) return;

    finishFocusedBarcodeScan();
    await persistInventoryItem(form, index);
  }

  async function deleteInventoryItem(index: number) {
    const form = inventoryItems[index];
    if (!form) return;

    finishFocusedBarcodeScan();
    if (!form.id) {
      setInventoryItems((current) => current.filter((_, itemIndex) => itemIndex !== index));
      setExpandedInventoryItemId(null);
      return;
    }

    setInventorySavingId(form.id);
    setInventoryMessage(null);

    try {
      const res = await fetch(`/api/inventory-items/${form.id}`, {
        method: "DELETE",
        credentials: "include",
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setInventoryMessage(inventorySaveError(data.error));
        return;
      }

      setInventoryItems((current) => current.filter((_, itemIndex) => itemIndex !== index));
      setExpandedInventoryItemId(null);
      setInventoryMessage("Inventory item deleted.");
    } catch {
      setInventoryMessage("Unable to reach the server.");
    } finally {
      setInventorySavingId(null);
    }
  }

  function releaseBarcodeScannerResources() {
    if (quaggaScanIntervalRef.current != null) {
      window.clearInterval(quaggaScanIntervalRef.current);
      quaggaScanIntervalRef.current = null;
    }
    quaggaDecodeBusyRef.current = false;
    barcodeScannerControlsRef.current?.stop();
    barcodeScannerControlsRef.current = null;
    barcodeStreamRef.current?.getTracks().forEach((track) => track.stop());
    barcodeStreamRef.current = null;
    if (barcodeVideoRef.current) {
      barcodeVideoRef.current.pause();
      barcodeVideoRef.current.srcObject = null;
    }
  }

  function stopBarcodeScan(updateState = true) {
    barcodeScanStopRef.current = true;
    barcodeScanSessionRef.current += 1;
    releaseBarcodeScannerResources();
    if (updateState) setBarcodeScanning(false);
  }

  async function finishBarcodeScan(code: string) {
    if (barcodeScanStopRef.current || barcodeHandlingRef.current) return;

    barcodeHandlingRef.current = true;
    try {
      await barcodeHandlerRef.current(code);
    } finally {
      barcodeHandlingRef.current = false;
    }
  }

  function handleDecodedBarcodeCandidate(value: string, source: "ZXing" | "Quagga") {
    const rawCode = normalizeBarcodeNumber(value);
    const code = normalizeScannedBarcodeNumber(rawCode);

    if (!rawCode) return;

    if (!code) {
      barcodeScanMessageRef.current = `${source} saw ${rawCode}. Waiting for a numbers-only barcode.`;
      setBarcodeScanMessage(`${source} saw ${rawCode}. Waiting for a numbers-only barcode.`);
      return;
    }

    if (!/^\d+$/.test(rawCode)) {
      barcodeScanMessageRef.current = `${source} saw ${rawCode}. Using numeric barcode ${code}.`;
      setBarcodeScanMessage(`${source} saw ${rawCode}. Using numeric barcode ${code}.`);
    } else {
      barcodeScanMessageRef.current = null;
      setBarcodeScanMessage(null);
    }

    finishBarcodeScan(code);
  }

  function startQuaggaFrameScanner(video: HTMLVideoElement, session: number) {
    if (quaggaScanIntervalRef.current != null) return;

    const canvas = barcodeCanvasRef.current ?? document.createElement("canvas");
    barcodeCanvasRef.current = canvas;

    quaggaScanIntervalRef.current = window.setInterval(() => {
      if (session !== barcodeScanSessionRef.current || quaggaDecodeBusyRef.current) return;
      if (!video.videoWidth || !video.videoHeight) return;

      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return;

      const width = Math.min(video.videoWidth, 1280);
      const sourceHeight = Math.round(video.videoHeight * 0.42);
      const sourceY = Math.round((video.videoHeight - sourceHeight) / 2);
      const height = Math.round((width / video.videoWidth) * sourceHeight);
      canvas.width = width;
      canvas.height = height;
      context.drawImage(video, 0, sourceY, video.videoWidth, sourceHeight, 0, 0, width, height);

      quaggaDecodeBusyRef.current = true;
      void Quagga.decodeSingle({
        src: canvas.toDataURL("image/png"),
        numOfWorkers: 0,
        locate: true,
        inputStream: {
          size: width,
          singleChannel: false,
        },
        locator: {
          halfSample: false,
          patchSize: "small",
        },
        decoder: {
          readers: [
            "code_128_reader",
          ],
        },
      }, (result) => {
        if (session !== barcodeScanSessionRef.current) return;
        quaggaDecodeBusyRef.current = false;
        handleDecodedBarcodeCandidate(result?.codeResult?.code ?? "", "Quagga");
      }).catch(() => {
        if (session === barcodeScanSessionRef.current) quaggaDecodeBusyRef.current = false;
      });
    }, 150);
  }

  async function openBarcodeCameraStream(session: number) {
    try {
      return await navigator.mediaDevices.getUserMedia({
        video: barcodeVideoConstraints(),
        audio: false,
      });
    } catch (preferredError) {
      if (session !== barcodeScanSessionRef.current) throw preferredError;
      if (preferredError instanceof Error && ["NotAllowedError", "SecurityError"].includes(preferredError.name)) {
        throw preferredError;
      }

      try {
        return await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      } catch (fallbackError) {
        if (session !== barcodeScanSessionRef.current) throw fallbackError;
        const error = fallbackError instanceof Error ? fallbackError : preferredError;
        if (error instanceof Error && ["AbortError", "NotReadableError", "OverconstrainedError"].includes(error.name)) {
          releaseBarcodeScannerResources();
          await wait(300);
          if (session !== barcodeScanSessionRef.current) throw error;
          return navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        throw error;
      }
    }
  }

  function cameraErrorMessage(error: unknown) {
    if (error instanceof Error) {
      if (error.name === "NotAllowedError" || error.name === "SecurityError") {
        return "Camera permission is blocked for this site. Allow camera access in the browser site settings, then try again.";
      }

      if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
        return "No camera was found on this device.";
      }

      if (["AbortError", "NotReadableError"].includes(error.name)) {
        return "The camera could not start. It may still be busy from the previous scan; wait a moment and try Scan barcode again.";
      }

      if (error.name === "OverconstrainedError") {
        return "The preferred camera settings were not available. Try Scan barcode again.";
      }
    }

    return "The camera could not start. Try Scan barcode again.";
  }

  async function startBarcodeScan() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setBarcodeScanMessage(window.isSecureContext
        ? "Camera access is not available in this browser. Enter the barcode number instead."
        : "Camera access requires HTTPS or localhost. Open this site over HTTPS, then try Scan barcode again.");
      setBarcodeScanning(false);
      return;
    }

    barcodeScanStopRef.current = false;
    const session = ++barcodeScanSessionRef.current;
    setBarcodeScanMessage("Requesting camera access. Allow access in your browser to scan barcodes.");
    setBarcodeScanning(true);

    try {
      releaseBarcodeScannerResources();
      const stream = await openBarcodeCameraStream(session);
      if (session !== barcodeScanSessionRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      barcodeStreamRef.current = stream;
      setBarcodeScanMessage(null);
      await nextAnimationFrame();
      if (session !== barcodeScanSessionRef.current) return;
      const video = barcodeVideoRef.current;
      if (!video) {
        setBarcodeScanMessage("Camera preview was not ready. Try Scan barcode again.");
        stopBarcodeScan();
        return;
      }

      video.srcObject = stream;
      await video.play();
      if (session !== barcodeScanSessionRef.current) return;
      startQuaggaFrameScanner(video, session);

      const reader = new BrowserMultiFormatReader(barcodeReaderHints(), {
        delayBetweenScanAttempts: 75,
        delayBetweenScanSuccess: 300,
      });
      const controls = await reader.decodeFromVideoElement(video, (result, error) => {
        if (session !== barcodeScanSessionRef.current) return;

        const code = result?.getText() ?? "";
        if (code) {
          handleDecodedBarcodeCandidate(code, "ZXing");
          return;
        }

        if (error && error.name !== "NotFoundException" && !barcodeScanMessageRef.current) {
          setBarcodeScanMessage("Could not read a barcode from the camera. Try again or enter it manually.");
        }
      });

      if (session !== barcodeScanSessionRef.current) controls.stop();
      else barcodeScannerControlsRef.current = controls;
    } catch (err) {
      if (session !== barcodeScanSessionRef.current) return;
      setBarcodeScanMessage(cameraErrorMessage(err));
      stopBarcodeScan(false);
      setBarcodeScanning(false);
    }
  }

  async function handleScannedBarcode(value: string) {
    const inventoryItems = inventoryItemsRef.current;
    const focusedBarcodeItem = inventoryItems.find((item, index) => inventoryItemFormKey(item, index) === barcodeFocusKey);
    const barcode = normalizeBarcodeNumber(value);
    if (!barcode) return;
    if (!/^\d+$/.test(barcode)) {
      setBarcodeScanMessage("Barcode must be numbers only.");
      return;
    }

    const currentVerification = verificationRef.current;
    if (currentVerification) {
      if (currentVerification.scans.some((scan) => scan.barcode === barcode)) {
        setBarcodeScanMessage(`Barcode ${barcode} has already been counted. Scan the next unit.`);
        return;
      }
      const owner = currentVerification.catalog.find((item) => item.barcodes.includes(barcode));
      updateVerification({ ...currentVerification, scans: [...currentVerification.scans, {
        barcode, itemId: owner?.id ?? null, name: owner?.name ?? `Unknown barcode ${barcode}`,
      }] });
      setBarcodeScanMessage(!owner
        ? `Unknown barcode ${barcode}. Recorded as an extra; register it to an inventory item to identify it.`
        : currentVerification.expected.some((item) => item.id === owner.id)
          ? `Counted one ${owner.name}. Scan the next unit.`
          : `${owner.name} is not expected here. Recorded as an extra.`);
      return;
    }

    if (focusedBarcodeItem && barcodeFocusKey) {
      const owner = inventoryItems.find((item) => inventoryItemBarcodes(item).includes(barcode));
      if (barcodeScanMode === "contents" && focusedBarcodeItem.is_container) {
        if (!owner?.id) {
          setBarcodeScanMessage(`Barcode ${barcode} is not registered. Add it to an inventory item first, then scan it here.`);
          return;
        }
        if (owner.is_container) {
          setBarcodeScanMessage(`Barcode ${barcode} identifies a container. Scan an item's barcode to add its contents.`);
          return;
        }
        if (scannedContentsRef.current.has(barcode)) {
          setBarcodeScanMessage(`Barcode ${barcode} was already scanned in this session. Scan the next item.`);
          return;
        }
        if (!(Number(focusedBarcodeItem.total_quantity) > 0)) {
          setBarcodeScanMessage("Set the container quantity to at least 1 before scanning items inside.");
          return;
        }
        const nextItems = inventoryItems.map((item, index) => {
          if (inventoryItemFormKey(item, index) !== barcodeFocusKey) return item;
          const existing = item.contents.find((content) => content.inventory_item_id === owner.id);
          return { ...item, contents: existing
            ? item.contents.map((content) => content === existing ? { ...content, quantity: String((Number(content.quantity) || 0) + 1) } : content)
            : [...item.contents, { inventory_item_id: owner.id!, quantity: "1" }] };
        });
        const catalog = nextItems.map((item, index) => ({
          ...inventoryItemPayload(item), id: item.id ?? inventoryItemFormKey(item, index),
        }));
        const conflict = findContainerStockConflict(catalog);
        if (conflict) {
          setBarcodeScanMessage(inventorySaveError("container_quantity_exceeds_stock", conflict));
          return;
        }
        try {
          resolveShowInventory([{ equipment_id: focusedBarcodeItem.id ?? barcodeFocusKey, quantity: 1 }], catalog, []);
        } catch {
          setBarcodeScanMessage("This item links back to the container and cannot be added to its contents.");
          return;
        }
        scannedContentsRef.current.add(barcode);
        inventoryItemsRef.current = nextItems;
        setInventoryItems(nextItems);
        setBarcodeScanMessage(`Added one ${owner.name} to ${focusedBarcodeItem.name || "this container"}. Scan the next item, then save your changes.`);
        return;
      }
      if (owner) {
        setBarcodeScanMessage(inventoryItemBarcodes(focusedBarcodeItem).includes(barcode)
          ? `Barcode ${barcode} is already associated with ${focusedBarcodeItem.name || "this record"}. Scan the next barcode.`
          : `Barcode ${barcode} belongs to ${owner.name || "another record"} and was not added. Scan the next barcode.`);
        return;
      }
      if (focusedBarcodeItem.is_container) {
        setInventoryItems((current) => current.map((item, index) => inventoryItemFormKey(item, index) === barcodeFocusKey
          ? { ...item, barcode_text: barcode } : item));
        stopBarcodeScan();
        setBarcodeScanMessage(`Container barcode set to ${barcode}. Save your changes.`);
        return;
      }
      setInventoryItems((current) => {
        if (current.some((item) => inventoryItemBarcodes(item).includes(barcode))) return current;
        return current.map((item, index) => inventoryItemFormKey(item, index) === barcodeFocusKey ? {
          ...item,
          barcode_text: appendInventoryItemBarcode(item, barcode),
          total_quantity: String((Number(item.total_quantity) || 0) + 1),
        } : item);
      });
      setBarcodeScanMessage(`Added barcode ${barcode}. Scan the next barcode, then save your changes.`);
      return;
    }

    stopBarcodeScan();
    setScannedBarcode("");
    setBarcodeExistingItemIndex("");

    const existingIndex = inventoryItems.findIndex((item) => inventoryItemBarcodes(item).includes(barcode));
    if (existingIndex >= 0) {
      const item = inventoryItems[existingIndex];
      const matchesTab = item.is_container === showingContainers;
      if (matchesTab && item.id) setLastBarcodeInventoryItemId(item.id);
      setScannedBarcode(barcode);
      setBarcodeExistingItemIndex(matchesTab ? String(existingIndex) : "");
      setBarcodeScanMessage(`Barcode ${barcode} is already assigned to ${item.name || "this inventory item"}. Choose ${showingContainers ? "a container" : "an item"} to move it.`);
      return;
    }

    const lastItemIndex = lastBarcodeInventoryItemId
      ? inventoryItems.findIndex((item) => item.id === lastBarcodeInventoryItemId && item.is_container === showingContainers)
      : -1;

    setScannedBarcode(barcode);
    setBarcodeExistingItemIndex(lastItemIndex >= 0 ? String(lastItemIndex) : "");
    setBarcodeScanMessage(showingContainers
      ? "Barcode scanned. Set it as a container's identifying barcode, or create a new container."
      : "Barcode scanned. Choose an existing item to increase its quantity, or create a new equipment item.");
  }

  async function submitManualBarcode() {
    const barcode = normalizeScannedBarcodeNumber(manualBarcode);
    if (!barcode) {
      setBarcodeScanMessage("Enter a barcode number first.");
      return;
    }

    setManualBarcode("");
    await handleScannedBarcode(barcode);
    if (barcodeFocusKey || verificationRef.current) manualBarcodeRef.current?.focus({ preventScroll: true });
  }

  function updateVerification(value: InventoryVerification | null) {
    verificationRef.current = value;
    setVerification(value);
  }

  function beginVerification(itemKey?: string) {
    finishFocusedBarcodeScan();
    setManualBarcode("");
    const catalog = inventoryItems.map((item, index) => ({
      ...inventoryItemPayload(item), id: item.id ?? inventoryItemFormKey(item, index),
    }));
    updateVerification(createInventoryVerification(catalog, itemKey));
  }

  function closeVerification() {
    stopBarcodeScan();
    updateVerification(null);
    cancelScannedBarcode();
    setManualBarcode("");
  }

  function resetVerification() {
    stopBarcodeScan();
    const current = verificationRef.current;
    if (current) updateVerification({ ...current, scans: [] });
    cancelScannedBarcode();
    setManualBarcode("");
    manualBarcodeRef.current?.focus({ preventScroll: true });
  }

  function removeVerificationScan(barcode: string) {
    const current = verificationRef.current;
    if (current) updateVerification({ ...current, scans: current.scans.filter((scan) => scan.barcode !== barcode) });
    setBarcodeScanMessage(`Removed barcode ${barcode} from this count.`);
  }

  async function applyBarcodeToExistingItem() {
    const index = Number(barcodeExistingItemIndex);
    const item = inventoryItems[index];
    if (!item || !scannedBarcode || !barcodeTargetMatchesTab) return;

    const currentOwnerIndex = inventoryItems.findIndex((inventoryItem) => inventoryItemBarcodes(inventoryItem).includes(scannedBarcode));
    const currentOwner = currentOwnerIndex >= 0 ? inventoryItems[currentOwnerIndex] : null;

    if (currentOwner) {
      setBarcodeScanMessage(`Barcode ${scannedBarcode} is already assigned to ${currentOwner.name || "another inventory item"}. Use Override assignment to move it.`);
      return;
    }

    const saved = await persistInventoryItem({
      ...item,
      barcode_text: item.is_container ? scannedBarcode : appendInventoryItemBarcode(item, scannedBarcode),
      total_quantity: item.is_container ? item.total_quantity : String((Number(item.total_quantity) || 0) + 1),
    }, index, item.is_container ? "Container barcode saved." : "Unit barcode saved to the existing item and quantity was increased.");
    if (saved) {
      if (item.id) setLastBarcodeInventoryItemId(item.id);
      setScannedBarcode("");
      setBarcodeExistingItemIndex(item.id ? String(index) : "");
    }
  }

  async function overrideBarcodeAssignment() {
    const index = Number(barcodeExistingItemIndex);
    const item = inventoryItems[index];
    if (!item || !scannedBarcode || !barcodeTargetMatchesTab) return;

    const currentOwnerIndex = inventoryItems.findIndex((inventoryItem) => inventoryItemBarcodes(inventoryItem).includes(scannedBarcode));
    const currentOwner = currentOwnerIndex >= 0 ? inventoryItems[currentOwnerIndex] : null;

    if (!currentOwner) {
      await applyBarcodeToExistingItem();
      return;
    }

    if (currentOwnerIndex === index) {
      setBarcodeScanMessage(`Barcode ${scannedBarcode} is already assigned to ${item.name || "this inventory item"}.`);
      return;
    }

    if (currentOwner) {
      const oldOwnerSaved = await persistInventoryItem({
        ...currentOwner,
        barcode_text: removeInventoryItemBarcode(currentOwner, scannedBarcode),
        total_quantity: currentOwner.is_container ? currentOwner.total_quantity : String(Math.max(0, (Number(currentOwner.total_quantity) || 0) - 1)),
      }, currentOwnerIndex, "Unit barcode moved from its previous item.");

      if (!oldOwnerSaved) return;
    }

    const saved = await persistInventoryItem({
      ...item,
      barcode_text: item.is_container ? scannedBarcode : appendInventoryItemBarcode(item, scannedBarcode),
      total_quantity: item.is_container ? item.total_quantity : String((Number(item.total_quantity) || 0) + 1),
    }, index, "Unit barcode reassigned to the selected item.");
    if (saved) {
      if (item.id) setLastBarcodeInventoryItemId(item.id);
      setScannedBarcode("");
      setBarcodeExistingItemIndex(item.id ? String(index) : "");
    }
  }

  function createInventoryItemFromBarcode() {
    if (!scannedBarcode) return;

    setExpandedInventoryItemId("new-0");
    setInventoryItems((current) => [{
      ...emptyInventoryItemForm,
      is_container: showingContainers,
      is_rentable: !showingContainers,
      barcode_text: scannedBarcode,
      total_quantity: "1",
    }, ...current]);
    setInventoryMessage(showingContainers
      ? "Barcode added to a new container. Add its details, then save."
      : "Barcode added to a new inventory item. Add its equipment details, then save.");
    setScannedBarcode("");
    setBarcodeExistingItemIndex("");
  }

  function cancelScannedBarcode() {
    setScannedBarcode("");
    setBarcodeExistingItemIndex("");
    setBarcodeScanMessage(null);
  }

  function selectInventoryTab(tab: "inventory" | "containers") {
    finishFocusedBarcodeScan();
    cancelScannedBarcode();
    setManualBarcode("");
    setActiveTab(tab);
  }

  function finishFocusedBarcodeScan() {
    stopBarcodeScan();
    setBarcodeFocusKey(null);
    scannedContentsRef.current.clear();
    cancelScannedBarcode();
  }

  function focusBarcodeScan(itemKey: string, mode: "identity" | "contents" = "identity") {
    stopBarcodeScan();
    cancelScannedBarcode();
    setManualBarcode("");
    setBarcodeFocusKey(itemKey);
    setBarcodeScanMode(mode);
    scannedContentsRef.current.clear();
    setExpandedInventoryItemId(itemKey);
  }

  function updatePackageForm(index: number, patch: Partial<PackageForm>) {
    setPackages((current) => current.map((packageForm, packageIndex) => (
      packageIndex === index ? { ...packageForm, ...patch } : packageForm
    )));
  }

  function updatePackageItem(packageIndex: number, itemIndex: number, patch: Partial<PackageItemForm>) {
    setPackages((current) => current.map((packageForm, currentPackageIndex) => {
      if (currentPackageIndex !== packageIndex) return packageForm;

      return {
        ...packageForm,
        items: packageForm.items.map((item, currentItemIndex) => (
          currentItemIndex === itemIndex ? { ...item, ...patch } : item
        )),
      };
    }));
  }

  function addPackage() {
    setActiveTab("packages");
    setExpandedPackageId("new-0");
    setPackages((current) => [{ ...emptyPackageForm }, ...current]);
  }

  function addPackageItem(packageIndex: number) {
    setPackages((current) => current.map((packageForm, currentPackageIndex) => {
      if (currentPackageIndex !== packageIndex) return packageForm;
      const firstItem = inventoryItems.find((item) => item.id && item.is_rentable && !item.is_container
        && Number(item.total_quantity) > 0 && !packageForm.items.some((part) => part.inventory_item_id === item.id));
      if (!firstItem?.id) return packageForm;
      return { ...packageForm, items: [...packageForm.items, { inventory_item_id: firstItem.id, quantity: "1" }] };
    }));
  }

  function deletePackageItem(packageIndex: number, itemIndex: number) {
    setPackages((current) => current.map((packageForm, currentPackageIndex) => (
      currentPackageIndex === packageIndex
        ? {
            ...packageForm,
            items: packageForm.items.filter((_, currentItemIndex) => currentItemIndex !== itemIndex),
          }
        : packageForm
    )));
  }

  async function savePackage(index: number) {
    const form = packages[index];
    if (!form) return;
    const stockError = packageStockError(form, inventoryItems);
    if (stockError) {
      setPackagesMessage(stockError);
      return;
    }

    setPackagesSavingId(form.id ?? `new-${index}`);
    setPackagesMessage(null);

    try {
      const res = await fetch(form.id ? `/api/packages/${form.id}` : "/api/packages", {
        method: form.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(packagePayload(form)),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setPackagesMessage(inventorySaveError(data.error, undefined, data.stock_conflicts));
        return;
      }

      setPackages((current) => current.map((packageForm, packageIndex) => (
        packageIndex === index ? packageToForm(data.package) : packageForm
      )));
      setExpandedPackageId(null);
      setPackagesMessage("Package saved.");
    } catch {
      setPackagesMessage("Unable to reach the server.");
    } finally {
      setPackagesSavingId(null);
    }
  }

  async function deletePackage(index: number) {
    const form = packages[index];
    if (!form) return;

    if (!form.id) {
      setPackages((current) => current.filter((_, packageIndex) => packageIndex !== index));
      setExpandedPackageId(null);
      return;
    }

    setPackagesSavingId(form.id);
    setPackagesMessage(null);

    try {
      const res = await fetch(`/api/packages/${form.id}`, {
        method: "DELETE",
        credentials: "include",
      });

      if (!res.ok) {
        setPackagesMessage("Could not delete package.");
        return;
      }

      setPackages((current) => current.filter((_, packageIndex) => packageIndex !== index));
      setExpandedPackageId(null);
      setPackagesMessage("Package deleted.");
    } catch {
      setPackagesMessage("Unable to reach the server.");
    } finally {
      setPackagesSavingId(null);
    }
  }

  function updateVenueForm(index: number, patch: Partial<VenueForm>) {
    setVenues((current) => current.map((venue, venueIndex) => (
      venueIndex === index ? { ...venue, ...patch } : venue
    )));
  }

  function addVenue() {
    setActiveTab("venues");
    setExpandedVenueId("new-0");
    setVenues((current) => [{ ...emptyVenueForm }, ...current]);
  }

  async function saveVenue(index: number) {
    const form = venues[index];
    if (!form) return;

    setVenuesSavingId(form.id ?? `new-${index}`);
    setVenuesMessage(null);

    try {
      const res = await fetch(form.id ? `/api/venues/${form.id}` : "/api/venues", {
        method: form.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(venuePayload(form)),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setVenuesMessage(data.error ? `Could not save venue: ${data.error}` : "Could not save venue.");
        return;
      }

      setVenues((current) => current.map((venue, venueIndex) => (
        venueIndex === index ? venueToForm(data.venue) : venue
      )));
      setExpandedVenueId(data.venue.id);
      setVenuesMessage("Venue saved.");
    } catch {
      setVenuesMessage("Unable to reach the server.");
    } finally {
      setVenuesSavingId(null);
    }
  }

  async function deleteVenue(index: number) {
    const form = venues[index];
    if (!form) return;

    if (!form.id) {
      setVenues((current) => current.filter((_, venueIndex) => venueIndex !== index));
      setExpandedVenueId(null);
      return;
    }

    setVenuesSavingId(form.id);
    setVenuesMessage(null);

    try {
      const res = await fetch(`/api/venues/${form.id}`, {
        method: "DELETE",
        credentials: "include",
      });

      if (!res.ok) {
        setVenuesMessage("Could not delete venue. It may still be attached to a show.");
        return;
      }

      setVenues((current) => current.filter((_, venueIndex) => venueIndex !== index));
      setExpandedVenueId(null);
      setVenuesMessage("Venue deleted.");
    } catch {
      setVenuesMessage("Unable to reach the server.");
    } finally {
      setVenuesSavingId(null);
    }
  }

  function updateClientForm(index: number, patch: Partial<ClientForm>) {
    setClients((current) => current.map((client, clientIndex) => (
      clientIndex === index ? { ...client, ...patch } : client
    )));
  }

  function toggleMergeSourceClient(clientId: string) {
    setMergeSourceClientIds((current) => (
      current.includes(clientId)
        ? current.filter((id) => id !== clientId)
        : [...current, clientId]
    ));
  }

  async function mergeClients() {
    if (!mergeTargetClientId || mergeSourceClientIds.length === 0) return;

    const target = clients.find((client) => client.id === mergeTargetClientId);
    const sourceLabels = clients
      .filter((client) => client.id && mergeSourceClientIds.includes(client.id))
      .map(formatClientLabel);
    const confirmed = window.confirm(
      `Move all shows from ${sourceLabels.join(", ")} to ${target ? formatClientLabel(target) : "the selected client"} and delete the merged clients?`
    );
    if (!confirmed) return;

    setMergingClients(true);
    setClientsMessage(null);

    try {
      const res = await fetch("/api/clients/merge", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          survivor_client_id: mergeTargetClientId,
          source_client_ids: mergeSourceClientIds,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setClientsMessage(data.error ? `Could not merge clients: ${data.error}` : "Could not merge clients.");
        return;
      }

      setClients((data.clients ?? []).map(clientToForm));
      setMergeTargetClientId("");
      setMergeSourceClientIds([]);
      setExpandedClientId(null);
      setClientsMessage("Clients merged.");
    } catch {
      setClientsMessage("Unable to reach the server.");
    } finally {
      setMergingClients(false);
    }
  }

  function addClient() {
    setActiveTab("clients");
    setExpandedClientId("new-0");
    setClients((current) => [{ ...emptyClientForm }, ...current]);
  }

  async function saveClient(index: number) {
    const form = clients[index];
    if (!form) return;

    setClientsSavingId(form.id ?? `new-${index}`);
    setClientsMessage(null);

    try {
      const res = await fetch(form.id ? `/api/clients/${form.id}` : "/api/clients", {
        method: form.id ? "PATCH" : "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(clientPayload(form)),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setClientsMessage(data.error ? `Could not save client: ${data.error}` : "Could not save client.");
        return;
      }

      setClients((current) => current.map((client, clientIndex) => (
        clientIndex === index ? clientToForm(data.client) : client
      )));
      setExpandedClientId(data.client.id);
      setClientsMessage("Client saved.");
    } catch {
      setClientsMessage("Unable to reach the server.");
    } finally {
      setClientsSavingId(null);
    }
  }

  async function deleteClient(index: number) {
    const form = clients[index];
    if (!form) return;

    if (!form.id) {
      setClients((current) => current.filter((_, clientIndex) => clientIndex !== index));
      setExpandedClientId(null);
      return;
    }

    setClientsSavingId(form.id);
    setClientsMessage(null);

    try {
      const res = await fetch(`/api/clients/${form.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setClientsMessage(data.error ? `Could not delete client: ${data.error}` : "Could not delete client.");
        return;
      }

      setClients((current) => current.filter((_, clientIndex) => clientIndex !== index));
      setExpandedClientId(null);
      setClientsMessage("Client deleted.");
    } catch {
      setClientsMessage("Unable to reach the server.");
    } finally {
      setClientsSavingId(null);
    }
  }

  const barcodeScannerPanel = (
    <div className="space-y-5 rounded-xl border border-white/15 bg-black/25 p-4 sm:p-5"
      role={focusedBarcodeItem ? "region" : undefined}
      aria-label={focusedBarcodeItem ? "Focused barcode scanning" : undefined}>
      {focusedBarcodeItem && (
        <div className="space-y-3">
          <div className="space-y-2">
            <div className="text-sm font-semibold leading-6">{barcodeScanMode === "contents" ? "Scanning items inside" : focusedBarcodeItem.is_container ? "Setting container barcode for" : "Scanning barcodes for"} {focusedBarcodeItem.name.trim() || (showingContainers ? "New container" : "New inventory item")}</div>
            <p className="text-sm leading-6 text-white/60">{barcodeScanMode === "contents"
              ? "Scan registered item barcodes to add one of each item to this container's contents. Repeated barcodes count once per scanning session. Save your changes when finished."
              : focusedBarcodeItem.is_container
                ? "Scan one identifying barcode for this container. A new barcode replaces its previous barcode. Save your changes when finished."
                : "Each new barcode adds one unit. Use the camera or enter barcodes below, then save your changes."}</p>
            <div className="rounded-lg bg-white/5 px-3 py-2 text-xs leading-5 text-white/75">{barcodeScanMode === "contents"
              ? `${focusedBarcodeItem.contents.reduce((sum, content) => sum + (Number(content.quantity) || 0), 0)} items inside per container`
              : focusedBarcodeItem.is_container
                ? `Container barcode: ${inventoryItemBarcodes(focusedBarcodeItem).join(", ") || "Not set"}`
                : `${inventoryItemBarcodes(focusedBarcodeItem).length} barcodes associated · Quantity ${focusedBarcodeItem.total_quantity || "0"}`}</div>
          </div>
          <button type="button" onClick={finishFocusedBarcodeScan}
            className="inline-flex h-10 items-center justify-center rounded-xl border border-white/15 bg-white/10 px-4 text-sm text-white/75">
            Finish scanning
          </button>
        </div>
      )}
      <div className="space-y-4">
        <label className="grid min-w-0 gap-2 text-sm leading-5 text-white/75">
          Barcode number
          <input
            ref={manualBarcodeRef}
            value={manualBarcode}
            onChange={(event) => setManualBarcode(normalizeScannedBarcodeNumber(event.target.value))}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void submitManualBarcode();
              }
            }}
            className="h-10 min-w-0 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
            inputMode="numeric"
            placeholder="Enter barcode number"
          />
        </label>

        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-3">
          <button
            type="button"
            onClick={submitManualBarcode}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
          >
            <Barcode className="h-4 w-4" />
            Use barcode
          </button>
          <button
            type="button"
            onClick={barcodeScanning ? () => stopBarcodeScan() : () => { void startBarcodeScan(); }}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm font-medium text-white transition hover:border-white/35 hover:bg-white/15"
          >
            {barcodeScanning ? <X className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
            {barcodeScanning ? "Stop scan" : "Scan barcode"}
          </button>
        </div>
      </div>

      <div className={`${barcodeScanning ? "block" : "hidden"} relative aspect-video w-full max-w-xl overflow-hidden rounded-xl border border-white/15 bg-black`}>
        <video
          ref={barcodeVideoRef}
          className="h-full w-full object-cover"
          autoPlay
          muted
          playsInline
        />
        <div className="pointer-events-none absolute left-[8%] right-[8%] top-1/2 h-24 -translate-y-1/2 rounded-lg border border-white/70 shadow-[0_0_0_999px_rgba(0,0,0,0.28)]" />
        <div className="pointer-events-none absolute left-[10%] right-[10%] top-1/2 h-px -translate-y-1/2 bg-red-300/90" />
      </div>

      {barcodeScanMessage && (
        <p className="text-sm leading-6 text-white/60">{barcodeScanMessage}</p>
      )}

      {!focusedBarcodeItem && scannedBarcode && (
        <div className="space-y-4 rounded-xl border border-white/15 bg-white/10 p-4">
          <div className="text-sm font-medium text-white">Scanned {scannedBarcode}</div>
          {(() => {
            const scannedBarcodeOwnerIndex = inventoryItems.findIndex((item) => inventoryItemBarcodes(item).includes(scannedBarcode));
            const movingBarcode = scannedBarcodeOwnerIndex >= 0 && barcodeTargetMatchesTab && Number(barcodeExistingItemIndex) !== scannedBarcodeOwnerIndex;
            const sameAssignedItem = scannedBarcodeOwnerIndex >= 0 && barcodeTargetMatchesTab && Number(barcodeExistingItemIndex) === scannedBarcodeOwnerIndex;

            return (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid min-w-0 gap-2 text-sm leading-5 text-white/75 sm:col-span-2">
              {showingContainers ? "Assign to container" : "This is another of"}
              <select
                value={barcodeTargetMatchesTab ? barcodeExistingItemIndex : ""}
                onChange={(event) => setBarcodeExistingItemIndex(event.target.value)}
                className="h-10 min-w-0 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition focus:border-white/45"
              >
                <option value="">{showingContainers ? "Select existing container" : "Select existing item"}</option>
                {visibleInventoryItems.map(({ item, index }) => (
                  <option key={inventoryItemFormKey(item, index)} value={index}>
                    {item.name.trim() || `${showingContainers ? "Container" : "Inventory item"} ${index + 1}`}
                  </option>
                ))}
              </select>
            </label>

            <button
              type="button"
              onClick={applyBarcodeToExistingItem}
              disabled={!barcodeTargetMatchesTab || scannedBarcodeOwnerIndex >= 0}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              {sameAssignedItem ? "Already assigned" : showingContainers ? "Set container barcode" : "Add to existing"}
            </button>

            {movingBarcode && (
              <button
                type="button"
                onClick={overrideBarcodeAssignment}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-300/40 bg-red-500/15 px-3 py-2 text-sm font-medium text-red-100 transition hover:border-red-200/70 hover:bg-red-500/25"
              >
                Override assignment
              </button>
            )}

            <button
              type="button"
              onClick={createInventoryItemFromBarcode}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
            >
              <Plus className="h-4 w-4" />
              {showingContainers ? "New container" : "New item"}
            </button>

            <button
              type="button"
              onClick={cancelScannedBarcode}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-white/35 hover:text-white"
            >
              <X className="h-4 w-4" />
              Cancel
            </button>
          </div>
            );
          })()}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-black px-4 pb-12 pt-8 text-white md:px-6">
      <main className="mx-auto max-w-5xl">
        <div className="mb-6">
          <Link to="/upcoming-shows" className="mb-4 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Shows
          </Link>
          <div className="flex items-center gap-3">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10">
              <SettingsIcon className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-3xl font-semibold md:text-4xl">Settings</h1>
              <p className="mt-1 text-sm text-white/60">{user?.email}</p>
            </div>
          </div>
        </div>

        <div className="mb-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => setActiveTab('email')}
            className={`rounded-xl border px-3 py-2 text-sm ${activeTab === 'email' ? 'border-white/30 bg-white text-black' : 'border-white/15 bg-white/10 text-white/75'}`}>Email signature</button>
          <button type="button" onClick={() => setActiveTab("ballpark")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${activeTab === "ballpark"
              ? "border-white/30 bg-white text-black" : "border-white/15 bg-white/10 text-white/75 hover:text-white"}`}>
            <DollarSign className="h-4 w-4" />
            Ballpark Quotes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("integrations")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "integrations"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <CalendarCheck className="h-4 w-4" />
            Integrations
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("show-parameters")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "show-parameters"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Show Parameters
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("llm")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "llm"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <SettingsIcon className="h-4 w-4" />
            LLM Models
          </button>
          <button
            type="button"
            onClick={() => { setPromptEditorOpened(true); setActiveTab("prompts"); }}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "prompts"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            AI prompts
          </button>
          <button type="button" onClick={() => setActiveTab("compression")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${activeTab === "compression" ? "border-white/30 bg-white text-black" : "border-white/15 bg-white/10 text-white/75 hover:text-white"}`}>
            <SlidersHorizontal className="h-4 w-4" />
            Media compression
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("labor-rates")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "labor-rates"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <DollarSign className="h-4 w-4" />
            Labor Rates
          </button>
          <button
            type="button"
            onClick={() => selectInventoryTab("inventory")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "inventory"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <Package className="h-4 w-4" />
            Inventory
          </button>
          <button
            type="button"
            onClick={() => selectInventoryTab("containers")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "containers"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <Boxes className="h-4 w-4" />
            Containers
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("packages")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "packages"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <Boxes className="h-4 w-4" />
            Packages
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("venues")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "venues"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <MapPin className="h-4 w-4" />
            Venues
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("clients")}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-sm transition ${
              activeTab === "clients"
                ? "border-white/30 bg-white text-black"
                : "border-white/15 bg-white/10 text-white/75 hover:text-white"
            }`}
          >
            <UserRound className="h-4 w-4" />
            Clients
          </button>
        </div>

        {activeTab === 'email' && <EmailSignatureSettings />}
        {activeTab === "ballpark" && <BallparkQuoteSettings />}

        {activeTab === "integrations" && (
        <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
          <div className="border-b border-white/10 px-4 py-4 md:px-6">
            <h2 className="text-lg font-semibold">Integrations</h2>
          </div>

          <InstagramIntegration />
          <SocialScheduleSettings />
          <ReplyDraftControls />

          <div className="grid gap-0 md:grid-cols-[minmax(0,1fr)_16rem]">
            <div className="p-4 md:p-6">
              <div className="flex flex-wrap items-center gap-3">
                <div className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-black/30">
                  <CalendarCheck className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-xl font-semibold">Google Calendar</h3>
                  <p className="mt-1 text-sm text-white/60">
                    Create a Waddell Sound & Lights calendar and sync scheduled show events.
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-3">
                  <div className="text-xs uppercase tracking-wide text-white/45">Status</div>
                  <div className="mt-2 flex items-center gap-2 text-sm font-medium">
                    {calendarLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin text-white/60" />
                        Checking
                      </>
                    ) : calendarConnected ? (
                      <>
                        <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                        Connected
                      </>
                    ) : calendarConfigured ? (
                      <>
                        <AlertCircle className="h-4 w-4 text-amber-300" />
                        Not connected
                      </>
                    ) : (
                      <>
                        <AlertCircle className="h-4 w-4 text-red-300" />
                        Setup needed
                      </>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-3">
                  <div className="text-xs uppercase tracking-wide text-white/45">Calendar</div>
                  <div className="mt-2 text-sm font-medium text-white">
                    {calendarConnected ? calendarStatus?.calendar_summary ?? "Waddell Sound & Lights" : "Not created"}
                  </div>
                </div>
              </div>

              {calendarMessage && (
                <p className="mt-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {calendarMessage}
                </p>
              )}

              {!calendarLoading && !calendarConfigured && (
                <p className="mt-4 rounded-xl border border-amber-300/25 bg-amber-500/10 px-3 py-2 text-sm text-amber-100">
                  Google OAuth is not configured on the server yet.
                </p>
              )}

              {!calendarLoading && calendarConfigured && !calendarConnected && (
                <div className="mt-4 rounded-xl border border-white/15 bg-black/25 p-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-white">
                    <ShieldCheck className="h-4 w-4" />
                    Google will ask for consent
                  </div>
                  <div className="mt-3 grid gap-2 text-sm text-white/65">
                    <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                      Create a dedicated calendar named Waddell Sound & Lights.
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                      Add and update events that this app syncs.
                    </div>
                    <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                      Keep access until you disconnect Google Calendar.
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="border-t border-white/10 p-4 md:border-l md:border-t-0 md:p-6">
              <div className="text-xs uppercase tracking-wide text-white/45">Action</div>
              <div className="mt-3">
                {calendarLoading && (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading
                  </div>
                )}

                {!calendarLoading && calendarConfigured && !calendarConnected && (
                <button
                  type="button"
                  onClick={connectCalendar}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
                >
                  <ShieldCheck className="h-4 w-4" />
                  Review Google Consent
                </button>
                )}

                {!calendarLoading && calendarConfigured && calendarConnected && (
                  <div className="grid gap-2">
                    <button
                      type="button"
                      onClick={syncAllShows}
                      disabled={syncingShows}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {syncingShows ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarCheck className="h-4 w-4" />}
                      Sync all shows
                    </button>
                    <button
                      type="button"
                      onClick={disconnectCalendar}
                      disabled={disconnecting}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/75 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {disconnecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Unlink className="h-4 w-4" />}
                      Disconnect Calendar
                    </button>
                  </div>
                )}

                {!calendarLoading && !calendarConfigured && (
                  <button
                    type="button"
                    disabled
                    className="inline-flex w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/40"
                  >
                    <AlertCircle className="h-4 w-4" />
                    Unavailable
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
        )}

        {promptEditorOpened && <div hidden={activeTab !== "prompts"}><AiPromptSettings /></div>}
        {activeTab === "compression" && <CompressionSettings />}

        {activeTab === "llm" && (
          <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
            <div className="border-b border-white/10 px-4 py-4 md:px-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-lg font-semibold">LLM Models</h2>
                  <p className="mt-1 text-sm text-white/55">Choose which local model each AI workflow should use.</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void refreshLlmModels()}
                    disabled={llmLoading}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {llmLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <SlidersHorizontal className="h-4 w-4" />}
                    Refresh list
                  </button>
                  <button
                    type="button"
                    onClick={() => void saveLlmSettings()}
                    disabled={llmSaving || llmLoading || llmWorkflows.length === 0}
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {llmSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Save models
                  </button>
                </div>
              </div>
            </div>

            <div className="p-4 md:p-6">
              {llmMessage && (
                <div className="mb-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {llmMessage}
                </div>
              )}

              {llmLoading ? (
                <div className="flex items-center gap-2 text-sm text-white/60">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading model settings
                </div>
              ) : (
                <div className="grid gap-4">
                  <div className="rounded-xl border border-white/15 bg-black/25 px-3 py-3 text-sm text-white/65">
                    {llmAvailableModels.length > 0
                      ? `${llmAvailableModels.length} model${llmAvailableModels.length === 1 ? "" : "s"} available${llmModelsBaseUrl ? ` from ${llmModelsBaseUrl}` : ""}.`
                      : "No models returned by the local LLM server. Refresh the list after the server has loaded models."}
                  </div>
                  {llmWorkflows.map((workflow) => (
                    <label key={workflow.key} className="text-sm text-white/75">
                      {workflow.label}
                      <select
                        value={workflow.model}
                        onChange={(event) => updateLlmWorkflowModel(workflow.key, event.target.value)}
                        className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                        disabled={llmAvailableModels.length === 0}
                      >
                        {workflow.model && !llmAvailableModels.includes(workflow.model) && (
                          <option value={workflow.model}>{workflow.model}</option>
                        )}
                        {llmAvailableModels.map((model) => (
                          <option key={model} value={model}>{model}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "show-parameters" && (
          <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 md:px-6">
              <div>
                <h2 className="text-lg font-semibold">Show Parameters</h2>
                <p className="mt-1 text-sm text-white/60">
                  Add, edit, remove, or hide custom fields used on show records.
                </p>
              </div>
              <button
                type="button"
                onClick={addShowParameter}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                Add parameter
              </button>
            </div>

            <div className="p-4 md:p-6">
              {showParametersMessage && (
                <p className="mb-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {showParametersMessage}
                </p>
              )}

              {showParametersLoading ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading show parameters
                </div>
              ) : showParameters.length === 0 ? (
                <div className="rounded-xl border border-white/15 bg-black/25 px-4 py-6 text-sm text-white/60">
                  No show parameters yet.
                </div>
              ) : (
                <div className="grid gap-4">
                  {showParametersSavingId === "order" && (
                    <div className="inline-flex w-fit items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving order
                    </div>
                  )}
                  {showParameters.map((parameter, index) => {
                    const parameterKey = showParameterFormKey(parameter, index);
                    const saving = showParametersSavingId === parameterKey;
                    const expanded = expandedShowParameterId === parameterKey;
                    const supportsOptions = parameter.data_type === "select" || parameter.data_type === "multi_select";
                    const canDrag = Boolean(parameter.id) && showParametersSavingId !== "order";

                    return (
                      <div
                        key={parameterKey}
                        draggable={canDrag}
                        onDragStart={(event) => {
                          if (!canDrag) return;
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", parameterKey);
                          draggingShowParameterIdRef.current = parameterKey;
                          setDraggingShowParameterId(parameterKey);
                        }}
                        onDragOver={(event) => {
                          const draggedKey = draggingShowParameterId || event.dataTransfer.getData("text/plain");
                          if (!draggedKey || draggedKey === parameterKey) return;
                          event.preventDefault();
                          event.dataTransfer.dropEffect = "move";
                          moveShowParameter(draggedKey, parameterKey);
                        }}
                        onDrop={(event) => {
                          event.preventDefault();
                          finishShowParameterDrag();
                        }}
                        onDragEnd={finishShowParameterDrag}
                        className={`rounded-xl border border-white/15 bg-black/25 p-4 transition ${
                          draggingShowParameterId === parameterKey ? "opacity-55 ring-1 ring-white/35" : ""
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex min-w-0 items-start gap-3">
                            <button
                              type="button"
                              draggable={canDrag}
                              disabled={!canDrag}
                              title={canDrag ? "Drag to reorder" : "Save before reordering"}
                              aria-label="Drag to reorder show parameter"
                              className="mt-0.5 inline-flex h-9 w-9 shrink-0 cursor-grab items-center justify-center rounded-xl border border-white/15 bg-black/30 text-white/60 transition hover:border-white/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                            >
                              <GripVertical className="h-4 w-4" />
                            </button>
                            <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-white">
                              <span>{parameter.label.trim() || "New parameter"}</span>
                              {!parameter.is_active && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/30 bg-amber-500/10 px-2 py-0.5 text-xs font-normal text-amber-100">
                                  <EyeOff className="h-3 w-3" />
                                  Hidden
                                </span>
                              )}
                            </div>
                            <div className="mt-1 text-sm text-white/60">
                              {parameter.key || "no-key"} · {parameter.data_type} · used by {parameter.usage_count} show{parameter.usage_count === 1 ? "" : "s"}
                            </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setExpandedShowParameterId(expanded ? null : parameterKey)}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                          >
                            {expanded ? "Done" : "Edit"}
                          </button>
                        </div>

                        {expanded && (
                          <>
                            <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem]">
                              <label className="text-sm text-white/75">
                                Label
                                <input
                                  value={parameter.label}
                                  onChange={(event) => updateShowParameterForm(index, { label: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  placeholder="Dress code"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Key
                                <input
                                  value={parameter.key}
                                  onChange={(event) => updateShowParameterForm(index, { key: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  placeholder="dress_code"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Sort
                                <input
                                  type="number"
                                  value={parameter.sort_order}
                                  onChange={(event) => updateShowParameterForm(index, { sort_order: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>
                            </div>

                            <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem]">
                              <label className="text-sm text-white/75">
                                Description
                                <input
                                  value={parameter.description}
                                  onChange={(event) => updateShowParameterForm(index, { description: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  placeholder="Shown below the field"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Type
                                <select
                                  value={parameter.data_type}
                                  onChange={(event) => updateShowParameterForm(index, { data_type: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition focus:border-white/45"
                                >
                                  <option value="text">Text</option>
                                  <option value="date">Date</option>
                                  <option value="int">Number</option>
                                  <option value="bool">Checkbox</option>
                                  <option value="json">JSON / long text</option>
                                  <option value="select">Select</option>
                                  <option value="multi_select">Multi-select</option>
                                </select>
                              </label>
                            </div>

                            <div className="mt-4 grid gap-3 md:grid-cols-2">
                              <label className="flex items-center justify-between gap-4 rounded-xl border border-white/15 bg-black/20 px-3 py-3 text-sm text-white/75">
                                <span>
                                  <span className="block font-medium text-white">Visible for future shows</span>
                                  <span className="mt-1 block text-xs text-white/45">Hidden parameters stay on shows already using them.</span>
                                </span>
                                <input
                                  type="checkbox"
                                  checked={parameter.is_active}
                                  onChange={(event) => updateShowParameterForm(index, { is_active: event.target.checked })}
                                  className="h-4 w-4 shrink-0 accent-white"
                                />
                              </label>

                              <label className="flex items-center justify-between gap-4 rounded-xl border border-white/15 bg-black/20 px-3 py-3 text-sm text-white/75">
                                <span>
                                  <span className="block font-medium text-white">Required</span>
                                  <span className="mt-1 block text-xs text-white/45">Marks the field required in show details.</span>
                                </span>
                                <input
                                  type="checkbox"
                                  checked={parameter.is_required}
                                  onChange={(event) => updateShowParameterForm(index, { is_required: event.target.checked })}
                                  className="h-4 w-4 shrink-0 accent-white"
                                />
                              </label>
                            </div>

                            {supportsOptions && (
                              <div className="mt-4 rounded-xl border border-white/15 bg-black/20">
                                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-3 py-3">
                                  <div>
                                    <div className="text-sm font-medium text-white">Options</div>
                                    <div className="mt-1 text-xs text-white/45">Options can be hidden when already used.</div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => addShowParameterOption(index)}
                                    disabled={!parameter.id}
                                    className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    <Plus className="h-4 w-4" />
                                    Add option
                                  </button>
                                </div>

                                {parameter.options.length === 0 ? (
                                  <div className="px-3 py-4 text-sm text-white/55">
                                    Save the parameter, then add options.
                                  </div>
                                ) : (
                                  <div className="divide-y divide-white/10">
                                    {parameter.options.map((option, optionIndex) => {
                                      const optionSavingId = `${parameter.id}:option:${showParameterOptionFormKey(option, optionIndex)}`;
                                      const optionSaving = showParametersSavingId === optionSavingId;

                                      return (
                                        <div key={showParameterOptionFormKey(option, optionIndex)} className="grid gap-3 px-3 py-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_auto_auto] lg:items-end">
                                          <label className="text-sm text-white/75">
                                            Label
                                            <input
                                              value={option.label}
                                              onChange={(event) => updateShowParameterOptionForm(index, optionIndex, { label: event.target.value })}
                                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                              placeholder="Formal"
                                            />
                                          </label>

                                          <label className="text-sm text-white/75">
                                            Key
                                            <input
                                              value={option.key}
                                              onChange={(event) => updateShowParameterOptionForm(index, optionIndex, { key: event.target.value })}
                                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                              placeholder={`${parameter.key}:formal`}
                                            />
                                          </label>

                                          <label className="text-sm text-white/75">
                                            Sort
                                            <input
                                              type="number"
                                              value={option.sort_order}
                                              onChange={(event) => updateShowParameterOptionForm(index, optionIndex, { sort_order: event.target.value })}
                                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                            />
                                          </label>

                                          <label className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/75">
                                            <input
                                              type="checkbox"
                                              checked={option.is_active}
                                              onChange={(event) => updateShowParameterOptionForm(index, optionIndex, { is_active: event.target.checked })}
                                              className="h-4 w-4 accent-white"
                                            />
                                            Visible
                                          </label>

                                          <div className="flex flex-wrap gap-2">
                                            <button
                                              type="button"
                                              onClick={() => saveShowParameterOption(index, optionIndex)}
                                              disabled={optionSaving || !parameter.id}
                                              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                                            >
                                              {optionSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                              Save
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => deleteShowParameterOption(index, optionIndex)}
                                              disabled={optionSaving}
                                              title={option.usage_count > 0 ? "Hide option" : "Remove option"}
                                              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-black/30 text-white/70 transition hover:border-red-300/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                                            >
                                              {option.usage_count > 0 ? <EyeOff className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="mt-4 flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => deleteShowParameter(index)}
                                disabled={saving}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {parameter.usage_count > 0 ? <EyeOff className="h-4 w-4" /> : <Trash2 className="h-4 w-4" />}
                                {parameter.usage_count > 0 ? "Hide" : "Delete"}
                              </button>
                              <button
                                type="button"
                                onClick={() => saveShowParameter(index)}
                                disabled={saving}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                Save
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "labor-rates" && (
          <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 md:px-6">
              <div>
                <h2 className="text-lg font-semibold">Labor Rates</h2>
                <p className="mt-1 text-sm text-white/60">
                  Manage base rates, minimum-hour options, overtime days, time windows, and multiplier thresholds.
                </p>
              </div>
              <button
                type="button"
                onClick={addLaborRate}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                Add rate
              </button>
            </div>

            <div className="p-4 md:p-6">
              {laborRatesMessage && (
                <p className="mb-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {laborRatesMessage}
                </p>
              )}

              {laborRatesLoading ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading labor rates
                </div>
              ) : laborRates.length === 0 ? (
                <div className="rounded-xl border border-white/15 bg-black/25 px-4 py-6 text-sm text-white/60">
                  No labor rates yet.
                </div>
              ) : (
                <div className="grid gap-4">
                  {laborRates.map((rate, index) => {
                    const rateKey = laborRateFormKey(rate, index);
                    const saving = laborRatesSavingId === rateKey;
                    const expanded = expandedLaborRateId === rateKey;

                    return (
                      <div key={rateKey} className="rounded-xl border border-white/15 bg-black/25 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {rate.name.trim() || "New labor rate"}
                            </div>
                            <div className="mt-1 text-sm text-white/60">
                              {formatBaseRate(rate.rate)}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setExpandedLaborRateId(expanded ? null : rateKey)}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                          >
                            {expanded ? "Done" : "Edit"}
                          </button>
                        </div>

                        {expanded && (
                        <>
                        <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1.2fr)_10rem]">
                          <label className="text-sm text-white/75">
                            Name
                            <input
                              value={rate.name}
                              onChange={(event) => updateLaborRateForm(index, { name: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              placeholder="Stagehand"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            Base rate
                            <input
                              value={rate.rate}
                              onChange={(event) => updateLaborRateForm(index, { rate: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                              placeholder="50.00"
                            />
                          </label>
                        </div>

                        <div className="mt-4">
                          <label className="text-sm text-white/75">
                            Minimum-hour options
                            <input
                              value={rate.possible_minimum_hours}
                              onChange={(event) => updateLaborRateForm(index, { possible_minimum_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              placeholder="4, 6, 8"
                            />
                          </label>
                        </div>

                        <label className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-white/15 bg-black/20 px-3 py-3 text-sm text-white/75">
                          <span>
                            <span className="block font-medium text-white">Flat minimum only</span>
                            <span className="mt-1 block text-xs text-white/45">Use the greater of scheduled or actual hours, round up to a minimum-hour option, and cap at the highest option.</span>
                          </span>
                          <input
                            type="checkbox"
                            checked={rate.flat_minimum_hours}
                            onChange={(event) => updateLaborRateForm(index, { flat_minimum_hours: event.target.checked })}
                            className="h-4 w-4 shrink-0 accent-white"
                          />
                        </label>

                        <label className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-white/15 bg-black/20 px-3 py-3 text-sm text-white/75">
                          <span>
                            <span className="block font-medium text-white">Pay time before scheduled start</span>
                            <span className="mt-1 block text-xs text-white/45">Include early clock-in time in actual labor billing.</span>
                          </span>
                          <input
                            type="checkbox"
                            checked={rate.pays_before_scheduled_time}
                            onChange={(event) => updateLaborRateForm(index, { pays_before_scheduled_time: event.target.checked })}
                            className="h-4 w-4 shrink-0 accent-white"
                          />
                        </label>

                        <div className="mt-4 grid gap-4 rounded-xl border border-white/15 bg-black/20 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-end">
                          <label className="flex items-center justify-between gap-4 text-sm text-white/75">
                            <span>
                              <span className="block font-medium text-white">Charge by full hour</span>
                              <span className="mt-1 block text-xs text-white/45">Off bills exact minutes worked.</span>
                            </span>
                            <input
                              type="checkbox"
                              checked={rate.charges_by_hour}
                              onChange={(event) => updateLaborRateForm(index, { charges_by_hour: event.target.checked })}
                              className="h-4 w-4 shrink-0 accent-white"
                            />
                          </label>
                          <label className="text-sm text-white/75">
                            Minutes to round up
                            <input
                              type="number"
                              min="0"
                              max="59"
                              step="1"
                              disabled={!rate.charges_by_hour}
                              value={rate.hourly_rounding_threshold_minutes}
                              onChange={(event) => updateLaborRateForm(index, { hourly_rounding_threshold_minutes: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 disabled:opacity-45 focus:border-white/45"
                            />
                          </label>
                        </div>

                        <div className="mt-4 rounded-xl border border-white/15 bg-black/20">
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-3 py-3">
                            <div>
                              <div className="text-sm font-medium text-white">Effective Rate Changes</div>
                              <div className="mt-1 text-xs text-white/45">Applies to labor starting on or after the date.</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => addLaborRateEffectiveChange(index)}
                              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                            >
                              <Plus className="h-4 w-4" />
                              Add change
                            </button>
                          </div>
                          <div className="grid gap-3 p-3">
                            {rate.effective_rate_changes.length === 0 ? (
                              <div className="text-sm text-white/45">No scheduled rate changes.</div>
                            ) : rate.effective_rate_changes.map((change, changeIndex) => (
                              <div key={`${rateKey}-change-${changeIndex}`} className="grid gap-3 rounded-xl border border-white/10 bg-black/20 p-3 lg:grid-cols-[9rem_9rem_minmax(0,1fr)_auto]">
                                <label className="text-sm text-white/75">
                                  Effective date
                                  <input
                                    type="date"
                                    value={change.effective_date}
                                    onChange={(event) => updateLaborRateEffectiveChange(index, changeIndex, { effective_date: event.target.value })}
                                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition focus:border-white/45"
                                  />
                                </label>
                                <label className="text-sm text-white/75">
                                  New rate
                                  <input
                                    value={change.rate}
                                    onChange={(event) => updateLaborRateEffectiveChange(index, changeIndex, { rate: event.target.value })}
                                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                    inputMode="decimal"
                                    placeholder="Optional"
                                  />
                                </label>
                                <label className="text-sm text-white/75">
                                  New minimums
                                  <input
                                    value={change.possible_minimum_hours}
                                    onChange={(event) => updateLaborRateEffectiveChange(index, changeIndex, { possible_minimum_hours: event.target.value })}
                                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                    placeholder="Optional"
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() => deleteLaborRateEffectiveChange(index, changeIndex)}
                                  className="self-end rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                                >
                                  Remove
                                </button>
                                <label className="flex items-center justify-between gap-3 text-sm text-white/75">
                                  <span>Override flat minimum</span>
                                  <input
                                    type="checkbox"
                                    checked={change.override_flat_minimum_hours}
                                    onChange={(event) => updateLaborRateEffectiveChange(index, changeIndex, { override_flat_minimum_hours: event.target.checked })}
                                    className="h-4 w-4 shrink-0 accent-white"
                                  />
                                </label>
                                <label className="flex items-center justify-between gap-3 text-sm text-white/75">
                                  <span>Flat minimum</span>
                                  <input
                                    type="checkbox"
                                    disabled={!change.override_flat_minimum_hours}
                                    checked={change.flat_minimum_hours}
                                    onChange={(event) => updateLaborRateEffectiveChange(index, changeIndex, { flat_minimum_hours: event.target.checked })}
                                    className="h-4 w-4 shrink-0 accent-white disabled:opacity-45"
                                  />
                                </label>
                                <label className="flex items-center justify-between gap-3 text-sm text-white/75">
                                  <span>Override full-hour billing</span>
                                  <input
                                    type="checkbox"
                                    checked={change.override_charges_by_hour}
                                    onChange={(event) => updateLaborRateEffectiveChange(index, changeIndex, { override_charges_by_hour: event.target.checked })}
                                    className="h-4 w-4 shrink-0 accent-white"
                                  />
                                </label>
                                <div className="grid gap-3 sm:grid-cols-2">
                                  <label className="flex items-center justify-between gap-3 text-sm text-white/75">
                                    <span>Full-hour billing</span>
                                    <input
                                      type="checkbox"
                                      disabled={!change.override_charges_by_hour}
                                      checked={change.charges_by_hour}
                                      onChange={(event) => updateLaborRateEffectiveChange(index, changeIndex, { charges_by_hour: event.target.checked })}
                                      className="h-4 w-4 shrink-0 accent-white disabled:opacity-45"
                                    />
                                  </label>
                                  <label className="text-sm text-white/75">
                                    Round-up minutes
                                    <input
                                      type="number"
                                      min="0"
                                      max="59"
                                      step="1"
                                      value={change.hourly_rounding_threshold_minutes}
                                      onChange={(event) => updateLaborRateEffectiveChange(index, changeIndex, { hourly_rounding_threshold_minutes: event.target.value })}
                                      className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                      placeholder="Optional"
                                    />
                                  </label>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="mt-4 grid gap-4 lg:grid-cols-2">
                          <div className="rounded-xl border border-white/15 bg-black/20">
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-3 py-3">
                              <div className="text-sm font-medium text-white">Holiday OT Dates</div>
                              <button
                                type="button"
                                onClick={() => addLaborRateOvertimeDay(index)}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                              >
                                <Plus className="h-4 w-4" />
                                Add date
                              </button>
                            </div>

                            {rate.overtime_days.length === 0 ? (
                              <div className="px-3 py-4 text-sm text-white/55">No holiday OT dates.</div>
                            ) : (
                              <div className="divide-y divide-white/10">
                                {rate.overtime_days.map((day, dayIndex) => (
                                  <div key={dayIndex} className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                                    <label className="text-sm text-white/75">
                                      Date
                                      <input
                                        type="date"
                                        value={day}
                                        onChange={(event) => updateLaborRateOvertimeDay(index, dayIndex, event.target.value)}
                                        className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                      />
                                    </label>
                                    <button
                                      type="button"
                                      onClick={() => deleteLaborRateOvertimeDay(index, dayIndex)}
                                      aria-label="Remove holiday OT date"
                                      title="Remove date"
                                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-black/30 text-white/70 transition hover:border-red-300/50 hover:text-red-100"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>

                          <div className="rounded-xl border border-white/15 bg-black/20">
                            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-3 py-3">
                              <div className="text-sm font-medium text-white">OT Time Windows</div>
                              <button
                                type="button"
                                onClick={() => addLaborRateOvertimeWindow(index)}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                              >
                                <Plus className="h-4 w-4" />
                                Add window
                              </button>
                            </div>

                            {rate.overtime_time_ranges.length === 0 ? (
                              <div className="px-3 py-4 text-sm text-white/55">No OT time windows.</div>
                            ) : (
                              <div className="divide-y divide-white/10">
                                {rate.overtime_time_ranges.map((range, rangeIndex) => (
                                  <div key={rangeIndex} className="grid gap-3 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
                                    <label className="text-sm text-white/75">
                                      Start
                                      <input
                                        type="time"
                                        value={range.start}
                                        onChange={(event) => updateLaborRateOvertimeWindow(index, rangeIndex, { start: event.target.value })}
                                        className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                      />
                                    </label>
                                    <label className="text-sm text-white/75">
                                      End
                                      <input
                                        type="time"
                                        value={range.end}
                                        onChange={(event) => updateLaborRateOvertimeWindow(index, rangeIndex, { end: event.target.value })}
                                        className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                      />
                                    </label>
                                    <button
                                      type="button"
                                      onClick={() => deleteLaborRateOvertimeWindow(index, rangeIndex)}
                                      aria-label="Remove OT time window"
                                      title="Remove window"
                                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-black/30 text-white/70 transition hover:border-red-300/50 hover:text-red-100"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="mt-4 grid gap-4 md:grid-cols-4">
                          <label className="text-sm text-white/75">
                            OT after hours
                            <input
                              value={rate.overtime_after_hours}
                              onChange={(event) => updateLaborRateForm(index, { overtime_after_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                              placeholder="Default minimum"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            2x after hours
                            <input
                              value={rate.double_time_after_hours}
                              onChange={(event) => updateLaborRateForm(index, { double_time_after_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            2.5x after hours
                            <input
                              value={rate.two_point_five_time_after_hours}
                              onChange={(event) => updateLaborRateForm(index, { two_point_five_time_after_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                            />
                          </label>

                          <label className="text-sm text-white/75">
                            3x after hours
                            <input
                              value={rate.triple_time_after_hours}
                              onChange={(event) => updateLaborRateForm(index, { triple_time_after_hours: event.target.value })}
                              className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                              inputMode="decimal"
                            />
                          </label>
                        </div>

                        <div className="mt-4 rounded-xl border border-white/15 bg-black/20">
                          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-3 py-3">
                            <div>
                              <div className="text-sm font-medium text-white">Bonuses</div>
                              <div className="mt-1 text-xs text-white/45">Flat additions for this labor rate.</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => addLaborRateBonus(index)}
                              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                            >
                              <Plus className="h-4 w-4" />
                              Add bonus
                            </button>
                          </div>

                          {rate.bonuses.length === 0 ? (
                            <div className="px-3 py-4 text-sm text-white/55">
                              No bonuses yet.
                            </div>
                          ) : (
                            <div className="divide-y divide-white/10">
                              {rate.bonuses.map((bonus, bonusIndex) => (
                                <div key={bonusIndex} className="grid gap-3 px-3 py-3 md:grid-cols-[minmax(0,1fr)_10rem_auto] md:items-end">
                                  <label className="text-sm text-white/75">
                                    Bonus name
                                    <input
                                      value={bonus.name}
                                      onChange={(event) => updateLaborRateBonus(index, bonusIndex, { name: event.target.value })}
                                      className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                      placeholder="On time bonus"
                                    />
                                  </label>

                                  <label className="text-sm text-white/75">
                                    Amount
                                    <input
                                      value={bonus.amount}
                                      onChange={(event) => updateLaborRateBonus(index, bonusIndex, { amount: event.target.value })}
                                      className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                      inputMode="decimal"
                                      placeholder="25.00"
                                    />
                                  </label>

                                  <button
                                    type="button"
                                    onClick={() => deleteLaborRateBonus(index, bonusIndex)}
                                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                    Remove
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                        </>
                        )}

                        {expanded && (
                        <div className="mt-4 flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => deleteLaborRate(index)}
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            <Trash2 className="h-4 w-4" />
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => saveLaborRate(index)}
                            disabled={saving}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                          >
                            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            Save
                          </button>
                        </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {(activeTab === "inventory" || activeTab === "containers") && (
          <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 md:px-6">
              <div>
                <h2 className="text-lg font-semibold">{showingContainers ? "Containers" : "Inventory"}</h2>
                <p className="mt-1 text-sm text-white/60">
                  {showingContainers
                    ? "Manage containers and the gear packed inside them."
                    : "Manage rentable items, support items, and the gear automatically included on shows."}
                </p>
              </div>
              <div className="flex flex-wrap gap-3">
              {!showingContainers && <button type="button" onClick={() => beginVerification()}
                disabled={inventoryLoading || visibleInventoryItems.length === 0}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 disabled:opacity-50">
                <CheckCircle2 className="h-4 w-4" /> Verify inventory
              </button>}
              <button
                type="button"
                onClick={addInventoryItem}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                {showingContainers ? "Add container" : "Add item"}
              </button>
              </div>
            </div>

            <div className="p-4 md:p-6">
              {!focusedBarcodeItem && !verification && <div className="mb-6">{barcodeScannerPanel}</div>}

              {inventoryMessage && (
                <p className="mb-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {inventoryMessage}
                </p>
              )}
              {inventoryLoadError && (
                <div role="alert" className="mb-4 text-sm text-red-200">
                  {inventoryLoadError}
                  <button type="button" onClick={() => setInventoryLoadAttempt((attempt) => attempt + 1)} className="ml-3 underline">Retry inventory</button>
                </div>
              )}

              {inventoryLoading ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading inventory
                </div>
              ) : visibleInventoryItems.length === 0 ? (
                <div className="rounded-xl border border-white/15 bg-black/25 px-4 py-6 text-sm text-white/60">
                  {showingContainers ? "No containers yet." : "No inventory items yet."}
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-white/15 bg-black/25">
                  <div className="hidden grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_11rem] gap-4 border-b border-white/10 px-4 py-4 text-xs uppercase tracking-wide text-white/45 md:grid md:px-5">
                    <div>Name</div>
                    <div>Barcodes</div>
                    <div>Quantity</div>
                    <div>MSRP cost</div>
                    <div>Rental price</div>
                    <div></div>
                  </div>

                  <div className="divide-y divide-white/10">
                    {visibleInventoryItems.map(({ item, index }) => {
                      const itemKey = inventoryItemFormKey(item, index);
                      const saving = inventorySavingId === itemKey;
                      const expanded = expandedInventoryItemId === itemKey;
                      const itemBarcodes = inventoryItemBarcodes(item);

                      return (
                        <div key={itemKey} className="px-4 py-5 md:p-5" role="region"
                          aria-label={`${item.is_container ? "Container" : "Inventory item"}: ${item.name.trim() || "New"}`}>
                          <div className="grid gap-4 md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))_11rem] md:items-center">
                            <div className="min-w-0">
                              <div className="break-words text-sm font-semibold leading-5 text-white">
                                {item.name.trim() || (showingContainers ? "New container" : "New inventory item")}
                              </div>
                              <div className="mt-1 text-xs text-white/55">{item.is_container ? "Container" : item.is_rentable ? "Rentable" : "Non-rentable"}</div>
                              <div className="mt-1 text-xs text-white/45 md:hidden">
                                {itemBarcodes.length} barcode{itemBarcodes.length === 1 ? "" : "s"} / Qty {item.total_quantity || "0"} / MSRP {formatCurrency(item.cost)} / Rental {formatCurrency(item.default_rental_price)}
                              </div>
                            </div>
                            <div className="hidden text-sm text-white/70 md:block">{itemBarcodes.length || "-"}</div>
                            <div className="hidden text-sm text-white/70 md:block">{item.total_quantity || "0"}</div>
                            <div className="hidden text-sm text-white/70 md:block">{formatCurrency(item.cost)}</div>
                            <div className="hidden text-sm text-white/70 md:block">{formatCurrency(item.default_rental_price)}</div>
                            <div className="flex flex-wrap gap-2">
                            <button type="button" onClick={() => beginVerification(itemKey)} disabled={saving}
                              aria-label={`Verify ${item.is_container ? "contents of " : ""}${item.name.trim() || (item.is_container ? "New container" : "New inventory item")}`}
                              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/75 disabled:opacity-50">
                              <CheckCircle2 className="h-4 w-4" /> Verify
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                finishFocusedBarcodeScan();
                                setExpandedInventoryItemId(expanded ? null : itemKey);
                              }}
                              className="inline-flex h-10 w-fit items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                            >
                              {expanded ? "Done" : "Edit"}
                            </button>
                            </div>
                          </div>

                          {expanded && (
                            <div className="mt-6 grid items-start gap-6 border-t border-white/10 pt-6 md:grid-cols-2">
                              <div className="min-w-0 space-y-6">
                                <section aria-label={item.is_container ? "Container barcode" : "Unit barcodes"} className="space-y-4 rounded-xl border border-white/15 bg-black/20 p-4 sm:p-5">
                                  <div className="flex min-h-10 items-center justify-between gap-4">
                                    <h3 className="text-sm font-medium text-white">{item.is_container ? "Container barcode" : "Unit barcodes"}</h3>
                                    <button type="button" onClick={() => focusBarcodeScan(itemKey)} disabled={saving}
                                      aria-label={`${item.is_container ? "Set container barcode for" : "Scan barcodes for"} ${item.name.trim() || (showingContainers ? "New container" : "New inventory item")}`}
                                      className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/75 disabled:opacity-60">
                                      <Barcode className="h-4 w-4" /> {item.is_container ? itemBarcodes.length ? "Replace barcode" : "Set barcode" : "Scan barcodes"}
                                    </button>
                                  </div>
                                  <div className="min-h-20 rounded-xl border border-white/10 bg-black/20 p-3 text-sm leading-6 text-white/70">
                                    {itemBarcodes.length === 0 ? (
                                      <span className="text-white/35">{item.is_container ? "No container barcode set." : "No unit barcodes scanned."}</span>
                                    ) : (
                                      <div className="flex flex-wrap gap-2">
                                        {itemBarcodes.map((barcode) => (
                                          <span key={barcode} className="break-all rounded-lg border border-white/15 bg-white/10 px-2.5 py-1.5 font-mono text-xs text-white/75">
                                            {barcode}
                                            {item.is_container && <button type="button" aria-label={`Remove container barcode ${barcode}`}
                                              onClick={() => updateInventoryItemForm(index, { barcode_text: removeInventoryItemBarcode(item, barcode) })}
                                              className="ml-2 inline-flex align-middle text-white/55 hover:text-white"><X className="h-3 w-3" /></button>}
                                          </span>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </section>

                                {barcodeFocusKey === itemKey && barcodeScanMode === "identity" && barcodeScannerPanel}

                                <InventoryRelationsEditor title="Linked items" description="Included automatically for each unit on a show. Set the quantity per unit."
                                  itemId={item.id} inventory={inventoryItems} value={item.linked_items}
                                  onChange={(linked_items) => updateInventoryItemForm(index, { linked_items })} />
                              </div>
                              <div className="min-w-0 space-y-6">
                                <section aria-label="Details" className="space-y-4 rounded-xl border border-white/15 bg-black/20 p-4 sm:p-5">
                                  <h3 className="flex min-h-10 items-center text-sm font-medium text-white">Details</h3>
                                  <div className="grid grid-cols-2 gap-x-4 gap-y-5">
                                    <label className="col-span-2 grid min-w-0 gap-2 text-sm leading-5 text-white/75">
                                      Name
                                      <input
                                        value={item.name}
                                        onChange={(event) => updateInventoryItemForm(index, { name: event.target.value })}
                                        className="h-10 min-w-0 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                        placeholder="QSC K12.2"
                                      />
                                    </label>

                                    <label className="grid min-w-0 gap-2 text-sm leading-5 text-white/75">
                                      Quantity
                                      <input
                                        value={item.total_quantity}
                                        onChange={(event) => updateInventoryItemForm(index, { total_quantity: event.target.value })}
                                        className="h-10 min-w-0 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                        inputMode="numeric"
                                        placeholder="2"
                                      />
                                    </label>

                                    <label className="grid min-w-0 gap-2 text-sm leading-5 text-white/75">
                                      MSRP cost
                                      <input
                                        value={item.cost}
                                        onChange={(event) => updateInventoryItemForm(index, { cost: event.target.value })}
                                        className="h-10 min-w-0 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                        inputMode="decimal"
                                        placeholder="999.00"
                                      />
                                    </label>

                                    <div className="col-span-2 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-4">
                                      <label className="grid min-w-0 gap-2 text-sm leading-5 text-white/75">
                                        Rental price
                                        <input
                                          disabled={!item.is_rentable}
                                          value={item.default_rental_price}
                                          onChange={(event) => updateInventoryItemForm(index, { default_rental_price: event.target.value })}
                                          className="h-10 min-w-0 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                          inputMode="decimal"
                                          placeholder="125.00"
                                        />
                                      </label>
                                      <label className="inline-flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-white/75">
                                        <input type="checkbox" role="switch" checked={item.is_rentable} disabled={item.is_container}
                                          onChange={(event) => updateInventoryItemForm(index, {
                                            is_rentable: event.target.checked,
                                            default_rental_price: event.target.checked ? item.default_rental_price : "0.00",
                                          })} />
                                        Rentable
                                      </label>
                                    </div>
                                    {item.is_container && <p className="col-span-2 text-xs leading-5 text-white/55">Containers are never rentable.</p>}
                                  </div>
                                </section>

                                {item.is_container && (
                                  <InventoryRelationsEditor title="Container contents" description="Quantities are per container. Total contents across all owned containers cannot exceed stock. Contents are included on shows."
                                    itemId={item.id} inventory={inventoryItems} value={item.contents}
                                    containerQuantity={Number(item.total_quantity) || 0}
                                    onScanBarcodes={() => focusBarcodeScan(itemKey, "contents")}
                                    scanner={barcodeFocusKey === itemKey && barcodeScanMode === "contents" ? barcodeScannerPanel : undefined}
                                    onChange={(contents) => updateInventoryItemForm(index, { contents })} />
                                )}

                                <div className="flex flex-wrap justify-end gap-3 border-t border-white/10 pt-5">
                                  <button
                                    type="button"
                                    onClick={() => deleteInventoryItem(index)}
                                    disabled={saving}
                                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/30 px-4 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => saveInventoryItem(index)}
                                    disabled={saving}
                                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                                  >
                                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                    Save
                                  </button>
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "packages" && (
          <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 md:px-6">
              <div>
                <h2 className="text-lg font-semibold">Packages</h2>
                <p className="mt-1 text-sm text-white/60">
                  Build packages from rentable items with quantities and package pricing. Their linked gear is included automatically on shows.
                </p>
              </div>
              <button
                type="button"
                onClick={addPackage}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                Add package
              </button>
            </div>

            <div className="p-4 md:p-6">
              {packagesMessage && (
                <p className="mb-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {packagesMessage}
                </p>
              )}
              {inventoryLoadError && (
                <div role="alert" className="mb-4 text-sm text-red-200">
                  {inventoryLoadError}
                  <button type="button" onClick={() => setInventoryLoadAttempt((attempt) => attempt + 1)} className="ml-3 underline">Retry inventory</button>
                </div>
              )}

              {packagesLoading ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading packages
                </div>
              ) : packages.length === 0 ? (
                <div className="rounded-xl border border-white/15 bg-black/25 px-4 py-6 text-sm text-white/60">
                  No packages yet.
                </div>
              ) : (
                <div className="grid gap-4">
                  {packages.map((packageForm, packageIndex) => {
                    const packageKey = packageFormKey(packageForm, packageIndex);
                    const saving = packagesSavingId === packageKey;
                    const expanded = expandedPackageId === packageKey;
                    const partsTotal = calculatePackagePartsTotal(packageForm, inventoryItems);
                    const itemCount = packageForm.items.reduce((total, item) => total + (Number(item.quantity) || 0), 0);
                    const stockError = inventoryLoading || inventoryLoadError ? null : packageStockError(packageForm, inventoryItems);
                    const availableItems = inventoryItems.filter((item) => item.id && item.is_rentable && !item.is_container && Number(item.total_quantity) > 0);
                    const canAddItem = availableItems.some((item) => !packageForm.items.some((part) => part.inventory_item_id === item.id));

                    return (
                      <div key={packageKey} className="rounded-xl border border-white/15 bg-black/25 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {packageForm.package_name.trim() || "New package"}
                            </div>
                            <div className="mt-1 text-sm text-white/60">
                              {itemCount} item{itemCount === 1 ? "" : "s"} / Price {formatCurrency(packageForm.default_rental_price || String(partsTotal.toFixed(2)))}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setExpandedPackageId(expanded ? null : packageKey)}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                          >
                            {expanded ? "Done" : "Edit"}
                          </button>
                        </div>

                        {expanded && (
                          <>
                            <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_12rem_12rem]">
                              <label className="text-sm text-white/75">
                                Package name
                                <input
                                  value={packageForm.package_name}
                                  onChange={(event) => updatePackageForm(packageIndex, { package_name: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  placeholder="Ceremony sound"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Package rental price
                                <input
                                  value={packageForm.default_rental_price}
                                  onChange={(event) => updatePackageForm(packageIndex, { default_rental_price: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  inputMode="decimal"
                                  placeholder={partsTotal.toFixed(2)}
                                />
                              </label>

                              <div className="rounded-xl border border-white/15 bg-black/30 px-3 py-2">
                                <div className="text-xs uppercase tracking-wide text-white/45">Parts total</div>
                                <div className="mt-1 text-sm font-medium text-white">{formatCurrency(String(partsTotal.toFixed(2)))}</div>
                              </div>
                            </div>

                            <div className="mt-4 rounded-xl border border-white/15 bg-black/20">
                              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-3 py-3">
                                <div className="text-sm font-medium text-white">Inventory items</div>
                                <button
                                  type="button"
                                  onClick={() => addPackageItem(packageIndex)}
                                  disabled={inventoryLoading || Boolean(inventoryLoadError) || !canAddItem}
                                  className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <Plus className="h-4 w-4" />
                                  Add item
                                </button>
                              </div>
                              {inventoryLoading && <p className="px-3 py-3 text-sm text-white/55">Loading inventory…</p>}
                              {!inventoryLoading && !inventoryLoadError && !canAddItem && (
                                <p className="px-3 py-3 text-sm text-white/55">
                                  {availableItems.length === 0 ? "Save a rentable inventory item with an owned quantity above zero before adding package items." : "All available items are already in this package. Edit their quantities below."}
                                  {availableItems.length === 0 && <button type="button" onClick={() => selectInventoryTab("inventory")} className="ml-2 underline">Manage inventory</button>}
                                </p>
                              )}

                              {packageForm.items.length === 0 ? (
                                <div className="px-3 py-4 text-sm text-white/55">
                                  No inventory items added.
                                </div>
                              ) : (
                                <div className="divide-y divide-white/10">
                                  {packageForm.items.map((packageItem, itemIndex) => {
                                    const selectedInventoryItem = inventoryItems.find((item) => item.id === packageItem.inventory_item_id);
                                    const lineTotal = (Number(selectedInventoryItem?.default_rental_price) || 0) * (Number(packageItem.quantity) || 0);

                                    return (
                                      <div key={`${packageKey}-${itemIndex}`} className="grid gap-3 px-3 py-3 md:grid-cols-[minmax(0,1fr)_8rem_8rem_auto] md:items-end">
                                        <label className="text-sm text-white/75">
                                          Item
                                          <select
                                            value={packageItem.inventory_item_id}
                                            onChange={(event) => updatePackageItem(packageIndex, itemIndex, { inventory_item_id: event.target.value })}
                                            className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition focus:border-white/45"
                                          >
                                            <option value="">Choose an item</option>
                                            {inventoryItems.filter((item) => item.id && item.is_rentable && !item.is_container
                                              && !packageForm.items.some((part, index) => index !== itemIndex && part.inventory_item_id === item.id)).map((item) => (
                                              <option key={item.id} value={item.id ?? ""} disabled={Number(item.total_quantity) <= 0}>
                                                {item.name || "Unnamed item"}
                                              </option>
                                            ))}
                                          </select>
                                        </label>

                                        <label className="text-sm text-white/75">
                                          Quantity
                                          <input
                                            value={packageItem.quantity}
                                            onChange={(event) => updatePackageItem(packageIndex, itemIndex, { quantity: event.target.value })}
                                            className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                            inputMode="numeric"
                                            type="number"
                                            min="1"
                                            max={selectedInventoryItem ? Number(selectedInventoryItem.total_quantity) : undefined}
                                            step="1"
                                            aria-invalid={selectedInventoryItem && Number(packageItem.quantity) > Number(selectedInventoryItem.total_quantity) || undefined}
                                            placeholder="1"
                                          />
                                        </label>

                                        <div className="rounded-xl border border-white/15 bg-black/30 px-3 py-2">
                                          <div className="text-xs uppercase tracking-wide text-white/45">Line total</div>
                                          <div className="mt-1 text-sm font-medium text-white">{formatCurrency(String(lineTotal.toFixed(2)))}</div>
                                        </div>

                                        <button
                                          type="button"
                                          onClick={() => deletePackageItem(packageIndex, itemIndex)}
                                          className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100"
                                        >
                                          <Trash2 className="h-4 w-4" />
                                          Remove
                                        </button>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {stockError && <p role="alert" className="mt-3 text-sm text-red-200">{stockError}</p>}
                            <div className="mt-4 flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => deletePackage(packageIndex)}
                                disabled={saving}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                <Trash2 className="h-4 w-4" />
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => savePackage(packageIndex)}
                                disabled={saving || inventoryLoading || Boolean(inventoryLoadError) || Boolean(stockError)}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                Save
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "venues" && (
          <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 md:px-6">
              <div>
                <h2 className="text-lg font-semibold">Venues</h2>
                <p className="mt-1 text-sm text-white/60">
                  Manage venue addresses, contacts, load-in notes, parking, and power details.
                </p>
              </div>
              <button
                type="button"
                onClick={addVenue}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                Add venue
              </button>
            </div>

            <div className="p-4 md:p-6">
              {venuesMessage && (
                <p className="mb-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {venuesMessage}
                </p>
              )}

              {venuesLoading ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading venues
                </div>
              ) : venues.length === 0 ? (
                <div className="rounded-xl border border-white/15 bg-black/25 px-4 py-6 text-sm text-white/60">
                  No venues yet.
                </div>
              ) : (
                <div className="grid gap-4">
                  {venues.map((venue, index) => {
                    const venueKey = venueFormKey(venue, index);
                    const saving = venuesSavingId === venueKey;
                    const expanded = expandedVenueId === venueKey;
                    const location = [venue.city, venue.state].filter(Boolean).join(", ");

                    return (
                      <div key={venueKey} className="rounded-xl border border-white/15 bg-black/25 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="text-sm font-semibold text-white">
                              {venue.name.trim() || "New venue"}
                            </div>
                            <div className="mt-1 text-sm text-white/60">
                              {location || venue.address_line1 || "No address set"}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setExpandedVenueId(expanded ? null : venueKey)}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                          >
                            {expanded ? "Done" : "Edit"}
                          </button>
                        </div>

                        {expanded && (
                          <>
                            <div className="mt-4 grid gap-4 md:grid-cols-2">
                              <label className="text-sm text-white/75">
                                Venue name
                                <input
                                  value={venue.name}
                                  onChange={(event) => updateVenueForm(index, { name: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  placeholder="Venue name"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Address line 1
                                <input
                                  value={venue.address_line1}
                                  onChange={(event) => updateVenueForm(index, { address_line1: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Address line 2
                                <input
                                  value={venue.address_line2}
                                  onChange={(event) => updateVenueForm(index, { address_line2: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>

                              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_5rem_7rem]">
                                <label className="text-sm text-white/75">
                                  City
                                  <input
                                    value={venue.city}
                                    onChange={(event) => updateVenueForm(index, { city: event.target.value })}
                                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  />
                                </label>

                                <label className="text-sm text-white/75">
                                  State
                                  <input
                                    value={venue.state}
                                    onChange={(event) => updateVenueForm(index, { state: event.target.value })}
                                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  />
                                </label>

                                <label className="text-sm text-white/75">
                                  ZIP
                                  <input
                                    value={venue.postal_code}
                                    onChange={(event) => updateVenueForm(index, { postal_code: event.target.value })}
                                    className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  />
                                </label>
                              </div>

                              <label className="text-sm text-white/75">
                                Contact name
                                <input
                                  value={venue.contact_name}
                                  onChange={(event) => updateVenueForm(index, { contact_name: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Contact email
                                <input
                                  value={venue.contact_email}
                                  onChange={(event) => updateVenueForm(index, { contact_email: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  inputMode="email"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Contact phone
                                <input
                                  value={venue.contact_phone}
                                  onChange={(event) => updateVenueForm(index, { contact_phone: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>
                            </div>

                            <div className="mt-4 grid gap-4 md:grid-cols-3">
                              <label className="text-sm text-white/75">
                                Load-in notes
                                <textarea
                                  value={venue.load_in_notes}
                                  onChange={(event) => updateVenueForm(index, { load_in_notes: event.target.value })}
                                  rows={3}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Parking notes
                                <textarea
                                  value={venue.parking_notes}
                                  onChange={(event) => updateVenueForm(index, { parking_notes: event.target.value })}
                                  rows={3}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Power notes
                                <textarea
                                  value={venue.power_notes}
                                  onChange={(event) => updateVenueForm(index, { power_notes: event.target.value })}
                                  rows={3}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>
                            </div>

                            <div className="mt-4 flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => deleteVenue(index)}
                                disabled={saving}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                <Trash2 className="h-4 w-4" />
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => saveVenue(index)}
                                disabled={saving}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                Save
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}

        {activeTab === "clients" && (
          <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 md:px-6">
              <div>
                <h2 className="text-lg font-semibold">Clients</h2>
                <p className="mt-1 text-sm text-white/60">
                  Manage users and possible clients that can be attached to shows.
                </p>
              </div>
              <button
                type="button"
                onClick={addClient}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90"
              >
                <Plus className="h-4 w-4" />
                Add client
              </button>
            </div>

            <div className="p-4 md:p-6">
              {clientsMessage && (
                <p className="mb-4 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/75">
                  {clientsMessage}
                </p>
              )}

              {clients.length > 1 && (
                <div className="mb-4 rounded-xl border border-white/15 bg-black/25 p-4">
                  <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
                    <label className="text-sm text-white/75">
                      Client that keeps the shows
                      <select
                        value={mergeTargetClientId}
                        onChange={(event) => {
                          setMergeTargetClientId(event.target.value);
                          setMergeSourceClientIds((current) => current.filter((id) => id !== event.target.value));
                        }}
                        className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition focus:border-white/45"
                      >
                        <option value="">Choose surviving client</option>
                        {clients.filter((client) => client.id).map((client) => (
                          <option key={client.id} value={client.id ?? ""}>
                            {formatClientLabel(client)}
                          </option>
                        ))}
                      </select>
                    </label>

                    <button
                      type="button"
                      onClick={mergeClients}
                      disabled={mergingClients || !mergeTargetClientId || mergeSourceClientIds.length === 0}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {mergingClients ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserRound className="h-4 w-4" />}
                      Merge selected
                    </button>
                  </div>
                  <p className="mt-3 text-xs text-white/50">
                    Check duplicate clients below. Their shows move to the selected client, then the duplicates disappear.
                  </p>
                </div>
              )}

              {clientsLoading ? (
                <div className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/25 px-3 py-2 text-sm text-white/65">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading clients
                </div>
              ) : clients.length === 0 ? (
                <div className="rounded-xl border border-white/15 bg-black/25 px-4 py-6 text-sm text-white/60">
                  No clients yet.
                </div>
              ) : (
                <div className="grid gap-4">
                  {clients.map((client, index) => {
                    const clientKey = clientFormKey(client, index);
                    const saving = clientsSavingId === clientKey;
                    const expanded = expandedClientId === clientKey;

                    return (
                      <div key={clientKey} className="rounded-xl border border-white/15 bg-black/25 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <div className="flex flex-wrap items-center gap-3">
                              {client.id && (
                                <label className={`inline-flex items-center gap-2 text-xs ${client.id === mergeTargetClientId || client.id === user?.id ? "text-white/35" : "text-white/65"}`}>
                                  <input
                                    type="checkbox"
                                    checked={mergeSourceClientIds.includes(client.id)}
                                    disabled={client.id === mergeTargetClientId || client.id === user?.id}
                                    onChange={() => toggleMergeSourceClient(client.id ?? "")}
                                    className="h-4 w-4 accent-white disabled:opacity-40"
                                  />
                                  Merge away
                                </label>
                              )}
                              <div className="text-sm font-semibold text-white">
                                {formatClientLabel(client)}
                              </div>
                            </div>
                            <div className="mt-1 text-sm text-white/60">
                              {client.is_created ? "Registered user" : "Possible client"}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => setExpandedClientId(expanded ? null : clientKey)}
                            className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75 transition hover:border-white/35 hover:text-white"
                          >
                            {expanded ? "Done" : "Edit"}
                          </button>
                        </div>

                        {expanded && (
                          <>
                            <div className="mt-4 grid gap-4 md:grid-cols-2">
                              <label className="text-sm text-white/75">
                                First name
                                <input
                                  value={client.first_name}
                                  onChange={(event) => updateClientForm(index, { first_name: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Last name
                                <input
                                  value={client.last_name}
                                  onChange={(event) => updateClientForm(index, { last_name: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Company name
                                <input
                                  value={client.company_name}
                                  onChange={(event) => updateClientForm(index, { company_name: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Email
                                <input
                                  value={client.email}
                                  onChange={(event) => updateClientForm(index, { email: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  inputMode="email"
                                />
                              </label>

                              <label className="text-sm text-white/75">
                                Phone
                                <input
                                  value={client.phone}
                                  onChange={(event) => updateClientForm(index, { phone: event.target.value })}
                                  className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45"
                                  inputMode="tel"
                                />
                              </label>
                            </div>

                            <div className="mt-4 flex flex-wrap justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => deleteClient(index)}
                                disabled={saving || client.is_created}
                                title={client.is_created ? "Registered users cannot be deleted here" : "Delete client"}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white/70 transition hover:border-red-300/50 hover:text-red-100 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                <Trash2 className="h-4 w-4" />
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => saveClient(index)}
                                disabled={saving || (!client.first_name.trim() && !client.company_name.trim())}
                                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                              >
                                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                                Save
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        )}
      </main>
      {verification && <InventoryVerificationModal verification={verification} scanner={barcodeScannerPanel}
        onClose={closeVerification} onReset={resetVerification} onRemoveScan={removeVerificationScan} />}
    </div>
  );
}
