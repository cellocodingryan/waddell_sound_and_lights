import test from "node:test";
import assert from "node:assert/strict";
import { pool } from "../db/pool.js";
import { DEFAULT_COMPRESSION_SETTINGS, getCompressionSettings, updateCompressionSettings } from "./compressionSettings.js";
import { getMediaCompressionSettings, saveMediaCompressionSettings } from "./compressionSettings.controller.js";

const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test("compression settings return gentler defaults, persist every control, and restore defaults", async (t) => {
  let stored;
  const writes = [];
  t.mock.method(pool, "query", async (sql, values = []) => {
    if (sql.includes("create table")) return { rows: [] };
    if (sql.includes("select value")) return { rows: stored ? [{ value: stored }] : [] };
    assert.match(sql, /values \('media_compression', \$1::jsonb/);
    stored = JSON.parse(values[0]);
    writes.push(stored);
    return { rows: [] };
  });
  const initial = response();
  await getMediaCompressionSettings({}, initial);
  assert.deepEqual(initial.body, { compression: DEFAULT_COMPRESSION_SETTINGS, defaults: DEFAULT_COMPRESSION_SETTINGS });
  const custom = { image_quality: 98, image_max_dimension: 0, image_chroma_subsampling: "4:2:0", video_quality: 96, video_max_dimension: 2560, video_encoder_effort: 4, video_audio_bitrate: 320, video_max_fps: 30 };
  const saved = response();
  await saveMediaCompressionSettings({ body: { compression: custom } }, saved);
  assert.equal(saved.statusCode, 200);
  assert.deepEqual(await getCompressionSettings(), custom);
  assert.deepEqual(saved.body.compression, custom);
  await updateCompressionSettings(DEFAULT_COMPRESSION_SETTINGS);
  assert.deepEqual(await getCompressionSettings(), DEFAULT_COMPRESSION_SETTINGS);
  assert.equal(writes.length, 2);
});

test("invalid compression values are rejected before any database writes", async (t) => {
  t.mock.method(pool, "query", async () => { throw new Error("should not query"); });
  for (const [key, values] of Object.entries({
    image_quality: ["92", null, true, 49, 101, 92.5],
    image_max_dimension: [-1, 100000, "0", 1080],
    image_chroma_subsampling: ["4:2:2", null, 444],
    video_quality: [0, 101, "90"],
    video_max_dimension: [-1, 1920.5, "3840"],
    video_encoder_effort: [0, 5, 2.5, "2"],
    video_audio_bitrate: [64, 321, 193, "192"],
    video_max_fps: [-1, 25, 120, "30"],
  })) {
    for (const value of values) {
      await assert.rejects(updateCompressionSettings({ ...DEFAULT_COMPRESSION_SETTINGS, [key]: value }), { status: 400 });
    }
  }
  for (const value of [null, {}, { image_quality: 92 }]) await assert.rejects(updateCompressionSettings(value), { status: 400 });
  const invalid = response();
  await saveMediaCompressionSettings({ body: { compression: { ...DEFAULT_COMPRESSION_SETTINGS, image_quality: 500 } } }, invalid);
  assert.equal(invalid.statusCode, 400);
  assert.match(invalid.body.error, /image_quality/);
  assert.equal(pool.query.mock.callCount(), 0);
});

test("older saved settings receive defaults for new controls without changing valid saved values", async (t) => {
  t.mock.method(pool, "query", async () => ({ rows: [{ value: { image_quality: 95, video_quality: "invalid", image_max_dimension: 0 } }] }));
  assert.deepEqual(await getCompressionSettings(), { ...DEFAULT_COMPRESSION_SETTINGS, image_quality: 95, image_max_dimension: 0 });
});

test("storage errors do not report successful saves or expose database details", async (t) => {
  t.mock.method(pool, "query", async () => { throw new Error("database connection details"); });
  t.mock.method(console, "error", () => {});
  const failed = response();
  await saveMediaCompressionSettings({ body: { compression: DEFAULT_COMPRESSION_SETTINGS } }, failed);
  assert.equal(failed.statusCode, 500);
  assert.equal(failed.body.error, "Could not save compression settings. Please try again.");
});
