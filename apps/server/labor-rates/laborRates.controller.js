import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import { InvalidLaborBonusError } from "./appliedLaborBonuses.js";
import {
  cleanText,
  laborRateSelect,
  normalizeLaborRate,
  replaceLaborRateBonuses,
  selectLaborRateById,
} from "../quote/quotes.controller.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listLaborRates(req, res) {
  try {
    const result = await pool.query(`
      ${laborRateSelect}
      group by lr.id
      order by lower(lr.name), lr.name, lr.rate_cents
    `);
    return res.json({ labor_rates: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing labor rates failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createLaborRate(req, res) {
  const normalized = normalizeLaborRate(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const rate = normalized.laborRate;

  const client = await pool.connect();

  try {
    await client.query("begin");

    const result = await client.query(
      `
        insert into labor_rates (
          name,
          rate_cents,
          pays_before_scheduled_time,
          charges_by_hour,
          flat_minimum_hours,
          hourly_rounding_threshold_minutes,
          possible_minimum_hours,
          effective_rate_changes,
          overtime_days,
          overtime_time_ranges,
          overtime_after_hours,
          double_time_after_hours,
          two_point_five_time_after_hours,
          triple_time_after_hours
        )
        values ($1, $2, $3, $4, $5, $6, $7::numeric(6,2)[], $8::jsonb, $9::text[], $10::jsonb, $11, $12, $13, $14)
        returning *
      `,
      [
        rate.name,
        rate.rateCents,
        rate.paysBeforeScheduledTime,
        rate.chargesByHour,
        rate.flatMinimumHours,
        rate.hourlyRoundingThresholdMinutes,
        rate.possibleMinimumHours,
        JSON.stringify(rate.effectiveRateChanges),
        rate.overtimeDays,
        JSON.stringify(rate.overtimeTimeRanges),
        rate.overtimeAfterHours,
        rate.doubleTimeAfterHours,
        rate.twoPointFiveTimeAfterHours,
        rate.tripleTimeAfterHours,
      ]
    );

    const laborRateId = result.rows[0].id;
    await replaceLaborRateBonuses(client, laborRateId, rate.bonuses);

    const laborRate = await selectLaborRateById(client, laborRateId);
    await client.query("commit");

    return res.status(201).json({ labor_rate: laborRate });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    if (err instanceof InvalidLaborBonusError) return res.status(400).json({ error: err.message });
    logRequestError(req, err, "Creating labor rate failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function updateLaborRate(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_labor_rate_id" });

  const normalized = normalizeLaborRate(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const rate = normalized.laborRate;

  const client = await pool.connect();

  try {
    await client.query("begin");

    const result = await client.query(
      `
        update labor_rates
        set
          name = $2,
          rate_cents = $3,
          pays_before_scheduled_time = $4,
          charges_by_hour = $5,
          flat_minimum_hours = $6,
          hourly_rounding_threshold_minutes = $7,
          possible_minimum_hours = $8::numeric(6,2)[],
          effective_rate_changes = $9::jsonb,
          overtime_days = $10::text[],
          overtime_time_ranges = $11::jsonb,
          overtime_after_hours = $12,
          double_time_after_hours = $13,
          two_point_five_time_after_hours = $14,
          triple_time_after_hours = $15,
          updated_at = now()
        where id = $1
        returning *
      `,
      [
        id,
        rate.name,
        rate.rateCents,
        rate.paysBeforeScheduledTime,
        rate.chargesByHour,
        rate.flatMinimumHours,
        rate.hourlyRoundingThresholdMinutes,
        rate.possibleMinimumHours,
        JSON.stringify(rate.effectiveRateChanges),
        rate.overtimeDays,
        JSON.stringify(rate.overtimeTimeRanges),
        rate.overtimeAfterHours,
        rate.doubleTimeAfterHours,
        rate.twoPointFiveTimeAfterHours,
        rate.tripleTimeAfterHours,
      ]
    );

    if (result.rowCount === 0) {
      await client.query("rollback");
      return res.status(404).json({ error: "not_found" });
    }

    await replaceLaborRateBonuses(client, id, rate.bonuses);

    const laborRate = await selectLaborRateById(client, id);
    await client.query("commit");

    return res.json({ labor_rate: laborRate });
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {}
    if (err instanceof InvalidLaborBonusError) return res.status(400).json({ error: err.message });
    logRequestError(req, err, "Updating labor rate failed");
    return res.status(500).json({ error: "server_error" });
  } finally {
    client.release();
  }
}

export async function deleteLaborRate(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_labor_rate_id" });

  try {
    const result = await pool.query(`delete from labor_rates where id = $1`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting labor rate failed");
    return res.status(500).json({ error: "server_error" });
  }
}
