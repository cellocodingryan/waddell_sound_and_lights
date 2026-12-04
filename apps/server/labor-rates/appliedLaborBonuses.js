// Column names and expressions here are supplied only by server code.
function legacyBonusIds(ownerColumn, ownerId) {
  if (ownerColumn === "schedule_item_id") {
    return `(select legacy_owner.selected_labor_bonus_ids from show_schedule_items legacy_owner where legacy_owner.id = ${ownerId})`;
  }
  return `(select coalesce(legacy_owner.selected_labor_bonus_ids,
    case when exists(select 1 from applied_labor_bonuses inherited where inherited.schedule_item_id = legacy_owner.schedule_item_id)
      then array(select inherited.bonus_id from applied_labor_bonuses inherited where inherited.schedule_item_id = legacy_owner.schedule_item_id and inherited.is_applied)
      else (select scheduled.selected_labor_bonus_ids from show_schedule_items scheduled where scheduled.id = legacy_owner.schedule_item_id) end)
    from show_labor_entries legacy_owner where legacy_owner.id = ${ownerId})`;
}

export function appliedBonusSelect(ownerColumn, ownerId) {
  const hasSnapshots = `exists(select 1 from applied_labor_bonuses stored where stored.${ownerColumn} = ${ownerId})`;
  const legacyIds = legacyBonusIds(ownerColumn, ownerId);
  return `
    case when ${hasSnapshots} then array(select ab.bonus_id from applied_labor_bonuses ab
      where ab.${ownerColumn} = ${ownerId} and ab.is_applied
      order by ab.created_at, ab.id) else coalesce(${legacyIds}, '{}'::uuid[]) end as selected_labor_bonus_ids,
    case when ${hasSnapshots} then coalesce((select json_agg(json_build_object(
      'id', ab.bonus_id, 'name', ab.name, 'amount_cents', ab.amount_cents,
      'is_applied', ab.is_applied) order by lower(ab.name), ab.id)
      from applied_labor_bonuses ab where ab.${ownerColumn} = ${ownerId}), '[]'::json)
    else coalesce((select json_agg(json_build_object('id', definition.id, 'name', definition.name,
      'amount_cents', definition.amount_cents, 'is_applied', true) order by definition.name)
      from labor_rate_bonuses definition where definition.id = any(coalesce(${legacyIds}, '{}'::uuid[]))), '[]'::json)
    end as labor_bonuses
  `;
}

export function rateWithAppliedBonuses(rate, item) {
  return rate && item.labor_bonuses != null ? { ...rate, bonuses: item.labor_bonuses } : rate;
}

export class InvalidLaborBonusError extends Error {
  constructor() {
    super("invalid_labor_bonus_ids");
  }
}

// Called only during an explicit user edit/clock action. Reads legacy selections
// in place and appends their original terms before changing that selection.
// Deployment never invokes this or rewrites/copies existing ledger records.
async function retainLegacyBonuses(client, ownerColumn, ownerId) {
  const stored = await client.query(`select 1 from applied_labor_bonuses where ${ownerColumn} = $1 limit 1`, [ownerId]);
  if (stored.rowCount) return;
  const ids = legacyBonusIds(ownerColumn, "$1");
  const missing = await client.query(`select selected.id from unnest(coalesce(${ids}, '{}'::uuid[])) selected(id)
    left join labor_rate_bonuses definition on definition.id = selected.id where definition.id is null`, [ownerId]);
  if (missing.rowCount) throw new InvalidLaborBonusError();
  await client.query(`insert into applied_labor_bonuses (${ownerColumn}, bonus_id, name, amount_cents)
    select $1, id, name, amount_cents from labor_rate_bonuses where id = any(coalesce(${ids}, '{}'::uuid[]))
    on conflict (${ownerColumn}, bonus_id) where ${ownerColumn} is not null do nothing`, [ownerId]);
}

// Missing selections preserve the stored state. An explicit [] disables bonuses,
// retaining their snapshots so they can be enabled again after catalog changes.
export async function saveAppliedBonuses(client, { scheduleItemId = null, laborEntryId = null, rateId, selectedIds = null }) {
  const ownerColumn = laborEntryId ? "labor_entry_id" : "schedule_item_id";
  const ownerId = laborEntryId || scheduleItemId;
  if (selectedIds == null) return;
  await retainLegacyBonuses(client, ownerColumn, ownerId);

  const valid = await client.query(`
    select bonus_id as id from applied_labor_bonuses where ${ownerColumn} = $1
    union select id from labor_rate_bonuses where labor_rate_id = $2
  `, [ownerId, rateId]);
  const validIds = new Set(valid.rows.map((row) => row.id));
  if (selectedIds.some((id) => !validIds.has(id))) throw new InvalidLaborBonusError();

  await client.query(`
    update applied_labor_bonuses
    set is_applied = bonus_id = any($2::uuid[]), updated_at = now()
    where ${ownerColumn} = $1
  `, [ownerId, selectedIds]);
  await client.query(`
    insert into applied_labor_bonuses (${ownerColumn}, bonus_id, name, amount_cents)
    select $1, id, name, amount_cents from labor_rate_bonuses
    where labor_rate_id = $2 and id = any($3::uuid[])
    on conflict (${ownerColumn}, bonus_id) where ${ownerColumn} is not null do nothing
  `, [ownerId, rateId, selectedIds]);
}

// Run only when an actual entry is first created or linked. Existing actual
// decisions, including explicit false values, take precedence over the schedule.
export async function inheritScheduledBonuses(client, laborEntryId, scheduleItemId) {
  if (!scheduleItemId) return;
  await retainLegacyBonuses(client, "schedule_item_id", scheduleItemId);
  await client.query(`
    insert into applied_labor_bonuses (labor_entry_id, bonus_id, name, amount_cents, is_applied)
    select $1, bonus_id, name, amount_cents, is_applied
    from applied_labor_bonuses where schedule_item_id = $2
    on conflict (labor_entry_id, bonus_id) where labor_entry_id is not null do nothing
  `, [laborEntryId, scheduleItemId]);
}

// Preserve definition IDs, including for older clients that send only a name.
export async function saveLaborRateBonuses(client, laborRateId, bonuses) {
  // Freeze selections before this user-requested catalog edit can rename, reprice,
  // or remove definitions. No original legacy array or saved snapshot is changed.
  const schedules = await client.query("select id from show_schedule_items where labor_rate_id = $1", [laborRateId]);
  for (const row of schedules.rows) await retainLegacyBonuses(client, "schedule_item_id", row.id);
  const actuals = await client.query("select id from show_labor_entries where rate_id = $1", [laborRateId]);
  for (const row of actuals.rows) await retainLegacyBonuses(client, "labor_entry_id", row.id);
  const existing = await client.query("select id, name from labor_rate_bonuses where labor_rate_id = $1", [laborRateId]);
  const retainedIds = [];
  for (const bonus of bonuses) {
    const previous = bonus.id
      ? existing.rows.find((row) => row.id === bonus.id)
      : existing.rows.find((row) => row.name === bonus.name && !retainedIds.includes(row.id));
    if (bonus.id && !previous) throw new InvalidLaborBonusError();
    if (previous && retainedIds.includes(previous.id)) throw new InvalidLaborBonusError();
    const result = previous
      ? await client.query(`update labor_rate_bonuses set name = $2, amount_cents = $3, updated_at = now() where id = $1 returning id`, [previous.id, bonus.name, bonus.amountCents])
      : await client.query(`insert into labor_rate_bonuses (labor_rate_id, name, amount_cents) values ($1, $2, $3) returning id`, [laborRateId, bonus.name, bonus.amountCents]);
    retainedIds.push(result.rows[0].id);
  }
  await client.query("delete from labor_rate_bonuses where labor_rate_id = $1 and id <> all($2::uuid[])", [laborRateId, retainedIds]);
}
