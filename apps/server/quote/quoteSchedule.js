const itemTypes = new Set(["load in", "load out", "show", "travel day", "prep"]);

function timestamp(value) {
  if (typeof value !== "string" || !/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// Show edits already have date context. Keep the model's resolved dates instead
// of requiring a matching numeric date/time in the user's natural-language text.
export function normalizeShowUpdateSchedule(value, scheduleItems = []) {
  const action = value.schedule_action ?? "none";
  if (!["add", "update", "none"].includes(action)) return null;
  let index = value.target_schedule_index == null ? null : Number(value.target_schedule_index);
  if (action === "update" && index == null && scheduleItems.length === 1) index = 1;
  if (action === "update" && (!Number.isInteger(index) || index < 1 || index > scheduleItems.length)) return null;
  if (action !== "update") index = null;

  const itemType = typeof value.item_type === "string" ? value.item_type.trim().toLowerCase() : "";
  if (itemType && !itemTypes.has(itemType)) return null;
  let startsAt = timestamp(value.starts_at);
  let endsAt = timestamp(value.ends_at);
  if ((value.starts_at != null && !startsAt) || (value.ends_at != null && !endsAt)) return null;
  const duration = value.duration_minutes;
  if (duration != null && (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0)) return null;

  const existing = index ? scheduleItems[index - 1] : null;
  const effectiveStart = startsAt || timestamp(existing?.starts_at);
  if (action !== "none" && effectiveStart && !endsAt && (startsAt || duration)) {
    const existingDuration = existing?.starts_at && existing?.ends_at
      ? (new Date(existing.ends_at) - new Date(existing.starts_at)) / 60_000 : 0;
    const minutes = duration ?? (existingDuration > 0 ? existingDuration : 600);
    const end = new Date(new Date(effectiveStart).getTime() + minutes * 60_000);
    if (Number.isNaN(end.getTime())) return null;
    endsAt = end.toISOString();
  }
  if (action !== "none" && effectiveStart && endsAt && new Date(endsAt) <= new Date(effectiveStart)) return null;
  if (action === "none") { startsAt = null; endsAt = null; }

  return {
    schedule_action: action,
    target_schedule_index: index,
    item_type: itemType,
    starts_at: startsAt,
    ends_at: endsAt,
  };
}

// Quote creation can include several activities with their own labor rates.
export function normalizeQuoteSchedule(value, laborRates = []) {
  if (!Array.isArray(value)) return [];

  return value.flatMap((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
    const itemType = typeof raw.item_type === "string" ? raw.item_type.trim().toLowerCase() : "show";
    if (!itemTypes.has(itemType)) return [];

    const startsAt = timestamp(raw.starts_at);
    const laborRate = laborRates.find((rate) => rate.id === raw.labor_rate_id);
    const minimums = (laborRate?.possible_minimum_hours ?? []).map(Number).filter((hours) => Number.isFinite(hours) && hours > 0);
    const defaultHours = minimums.length ? Math.max(...minimums) : 10;
    let endsAt = timestamp(raw.ends_at);
    let endTimeSource = endsAt ? "explicit" : null;
    let duration = typeof raw.duration_minutes === "number" && Number.isFinite(raw.duration_minutes) && raw.duration_minutes > 0
      ? raw.duration_minutes
      : null;

    if (startsAt && endsAt && new Date(endsAt) <= new Date(startsAt)) {
      endsAt = null;
      endTimeSource = null;
    }
    if (startsAt && !endsAt) {
      endTimeSource = duration ? "duration" : minimums.length ? "labor_minimum" : "default";
      const end = new Date(new Date(startsAt).getTime() + (duration ?? defaultHours * 60) * 60_000);
      if (!Number.isNaN(end.getTime())) endsAt = end.toISOString();
    }
    if (startsAt && endsAt) duration = (new Date(endsAt) - new Date(startsAt)) / 60_000;

    return [{
      item_type: itemType,
      starts_at: startsAt,
      ends_at: endsAt,
      duration_minutes: duration,
      labor_rate_id: laborRate?.id ?? null,
      end_time_source: endTimeSource,
      notes: typeof raw.notes === "string" ? raw.notes.trim() : "",
    }];
  });
}
