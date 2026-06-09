import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";
import {
  cleanText,
  normalizeVenue,
} from "../quote/quotes.controller.js";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function listVenues(req, res) {
  try {
    const result = await pool.query(
      `
        select
          id,
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes,
          created_at,
          updated_at
        from venues
        order by lower(name), name
      `
    );

    return res.json({ venues: result.rows });
  } catch (err) {
    logRequestError(req, err, "Listing venues failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createVenue(req, res) {
  const normalized = normalizeVenue(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const venue = normalized.venue;

  try {
    const result = await pool.query(
      `
        insert into venues (
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        returning
          id,
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes,
          created_at,
          updated_at
      `,
      [
        venue.name,
        venue.addressLine1,
        venue.addressLine2,
        venue.city,
        venue.state,
        venue.postalCode,
        venue.contactName,
        venue.contactEmail,
        venue.contactPhone,
        venue.loadInNotes,
        venue.parkingNotes,
        venue.powerNotes,
      ]
    );

    return res.status(201).json({ venue: result.rows[0] });
  } catch (err) {
    logRequestError(req, err, "Creating venue failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function updateVenue(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_venue_id" });

  const normalized = normalizeVenue(req.body ?? {});
  if (normalized.error) return res.status(400).json({ error: normalized.error });

  const venue = normalized.venue;

  try {
    const result = await pool.query(
      `
        update venues
        set
          name = $2,
          address_line1 = $3,
          address_line2 = $4,
          city = $5,
          state = $6,
          postal_code = $7,
          contact_name = $8,
          contact_email = $9,
          contact_phone = $10,
          load_in_notes = $11,
          parking_notes = $12,
          power_notes = $13,
          updated_at = now()
        where id = $1
        returning
          id,
          name,
          address_line1,
          address_line2,
          city,
          state,
          postal_code,
          contact_name,
          contact_email,
          contact_phone,
          load_in_notes,
          parking_notes,
          power_notes,
          created_at,
          updated_at
      `,
      [
        id,
        venue.name,
        venue.addressLine1,
        venue.addressLine2,
        venue.city,
        venue.state,
        venue.postalCode,
        venue.contactName,
        venue.contactEmail,
        venue.contactPhone,
        venue.loadInNotes,
        venue.parkingNotes,
        venue.powerNotes,
      ]
    );

    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ venue: result.rows[0] });
  } catch (err) {
    logRequestError(req, err, "Updating venue failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteVenue(req, res) {
  const id = cleanText(req.params.id);
  if (!uuidPattern.test(id)) return res.status(400).json({ error: "invalid_venue_id" });

  try {
    const result = await pool.query(`delete from venues where id = $1`, [id]);
    if (result.rowCount === 0) return res.status(404).json({ error: "not_found" });
    return res.json({ ok: true });
  } catch (err) {
    logRequestError(req, err, "Deleting venue failed");
    return res.status(500).json({ error: "server_error" });
  }
}
