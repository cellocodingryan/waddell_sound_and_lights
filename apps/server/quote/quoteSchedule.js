const itemTypes = new Set(["load in", "load out", "show", "travel day", "prep"]);

function timestamp(value) {
  if (typeof value !== "string" || !/T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// Keep schedule validation separate from the legacy single-event/show-update parser.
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
