// Column names and expressions are supplied only by server code.
export function appliedBonusSelect(ownerColumn, ownerId) {
  return `
    coalesce((select json_agg(json_build_object(
      'id', ab.bonus_id, 'name', ab.name, 'amount_cents', ab.amount_cents,
      'is_applied', ab.is_applied) order by lower(ab.name), ab.id)
      from applied_labor_bonuses ab where ab.${ownerColumn} = ${ownerId}), '[]'::json) as labor_bonuses,
    array(select legacy_id from unnest(${ownerId.replace(/\.id$/, '')}.legacy_labor_bonus_ids) legacy_id
      where not exists (select 1 from applied_labor_bonuses saved
        where saved.${ownerColumn} = ${ownerId} and saved.bonus_id = legacy_id)) as unresolved_labor_bonus_ids
  `;
}

export function rateWithAppliedBonuses(rate, item) {
  return rate ? { ...rate, bonuses: (item.labor_bonuses ?? []).filter((bonus) => bonus.is_applied) } : rate;
}

export class InvalidLaborBonusError extends Error {
  constructor() {
    super("invalid_labor_bonus_ids");
  }
}

// Omitted bonuses preserve existing state; [] disables saved bonuses.
// Names and prices always come from server-side definitions or saved snapshots.
export async function saveAppliedBonuses(client, { scheduleItemId = null, laborEntryId = null, rateId, bonuses = null }) {
  if (bonuses == null) return;
  const ownerColumn = laborEntryId ? "labor_entry_id" : "schedule_item_id";
  const ownerId = laborEntryId || scheduleItemId;
  const ids = bonuses.map((bonus) => bonus.id);
  const enabledIds = bonuses.filter((bonus) => bonus.is_applied).map((bonus) => bonus.id);
  const valid = await client.query(`
    select bonus_id as id from applied_labor_bonuses where ${ownerColumn} = $1
    union select id from labor_rate_bonuses where labor_rate_id = $2
  `, [ownerId, rateId]);
  const validIds = new Set(valid.rows.map((row) => row.id));
  if (ids.some((id) => !validIds.has(id))) throw new InvalidLaborBonusError();
  await client.query(`
    update applied_labor_bonuses
    set is_applied = bonus_id = any($2::uuid[]), updated_at = now()
    where ${ownerColumn} = $1
  `, [ownerId, enabledIds]);
  await client.query(`
    insert into applied_labor_bonuses (${ownerColumn}, bonus_id, name, amount_cents, is_applied)
    select $1, id, name, amount_cents, id = any($4::uuid[]) from labor_rate_bonuses
    where labor_rate_id = $2 and id = any($3::uuid[])
    on conflict (${ownerColumn}, bonus_id) where ${ownerColumn} is not null do nothing
  `, [ownerId, rateId, ids, enabledIds]);
}

export function normalizeLaborBonuses(value) {
  if (value == null) return null;
  if (!Array.isArray(value)) return undefined;
  const seen = new Set();
  const bonuses = [];
  for (const bonus of value) {
    const id = typeof bonus?.id === "string" ? bonus.id.trim().toLowerCase() : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id)
      || typeof bonus.is_applied !== "boolean" || seen.has(id)) return undefined;
    seen.add(id);
    bonuses.push({ id, is_applied: bonus.is_applied });
  }
  return bonuses;
}

// Run only when an actual entry is first created or linked. Existing actual
// decisions, including explicit false values, take precedence over the schedule.
export async function inheritScheduledBonuses(client, laborEntryId, scheduleItemId) {
  if (!scheduleItemId) return;
  const existing = await client.query("select 1 from applied_labor_bonuses where labor_entry_id = $1 limit 1", [laborEntryId]);
  if (existing.rowCount) return;
  await client.query(`
    insert into applied_labor_bonuses (labor_entry_id, bonus_id, name, amount_cents, is_applied)
    select $1, bonus_id, name, amount_cents, is_applied
    from applied_labor_bonuses where schedule_item_id = $2
    on conflict (labor_entry_id, bonus_id) where labor_entry_id is not null do nothing
  `, [laborEntryId, scheduleItemId]);
}
