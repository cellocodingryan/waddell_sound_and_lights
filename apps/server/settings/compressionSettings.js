import { pool } from "../db/pool.js";

export const DEFAULT_COMPRESSION_SETTINGS = Object.freeze({
  image_quality: 92,
  image_max_dimension: 3840,
  image_chroma_subsampling: "4:4:4",
  video_quality: 90,
  video_max_dimension: 3840,
  video_encoder_effort: 2,
  video_audio_bitrate: 192,
  video_max_fps: 0,
});

const dimensions = [0, 1280, 1920, 2560, 3840, 5120, 7680];

function validSetting(key, value) {
  if (key === "image_chroma_subsampling") return value === "4:4:4" || value === "4:2:0";
  if (!Number.isInteger(value)) return false;
  if (key.endsWith("max_dimension")) return dimensions.includes(value);
  if (key === "video_encoder_effort") return value >= 1 && value <= 4;
  if (key === "video_audio_bitrate") return value >= 96 && value <= 320 && value % 32 === 0;
  if (key === "video_max_fps") return [0, 24, 30, 60].includes(value);
  return value >= (key === "image_quality" ? 50 : 1) && value <= 100;
}

export function validateCompressionSettings(values) {
  const next = {};
  for (const key of Object.keys(DEFAULT_COMPRESSION_SETTINGS)) {
    if (!validSetting(key, values?.[key])) {
      const descriptions = {
        image_quality: "a whole number from 50 to 100",
        video_quality: "a whole number from 1 to 100",
        image_chroma_subsampling: "4:4:4 (full color detail) or 4:2:0 (smaller files)",
        video_encoder_effort: "a whole number from 1 to 4",
        video_audio_bitrate: "96–320 kbps in steps of 32",
        video_max_fps: "0 (original frame rate), 24, 30, or 60",
      };
      const message = `${key} must be ${descriptions[key] || "0 (original size), 1280, 1920, 2560, 3840, 5120, or 7680"}.`;
      throw Object.assign(new Error(message), { status: 400 });
    }
    next[key] = values[key];
  }
  return next;
}

async function ensureTable() {
  await pool.query(`create table if not exists app_settings (
    key text primary key,
    value jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`);
}

export async function getCompressionSettings() {
  await ensureTable();
  const { rows } = await pool.query("select value from app_settings where key = 'media_compression' limit 1");
  const stored = rows[0]?.value;
  return Object.fromEntries(Object.entries(DEFAULT_COMPRESSION_SETTINGS).map(([key, fallback]) => [
    key, validSetting(key, stored?.[key]) ? stored[key] : fallback,
  ]));
}

export async function updateCompressionSettings(values) {
  const next = validateCompressionSettings(values);
  await ensureTable();
  await pool.query(`insert into app_settings (key, value, updated_at)
    values ('media_compression', $1::jsonb, now())
    on conflict (key) do update set value = excluded.value, updated_at = now()`, [JSON.stringify(next)]);
  return next;
}
