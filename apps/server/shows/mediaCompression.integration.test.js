import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pool } from "../db/pool.js";
import { DEFAULT_COMPRESSION_SETTINGS } from "../settings/compressionSettings.js";

const exec = promisify(execFile);
const response = () => ({ statusCode: 200, status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });

test("real image recompression uses the original, honors each job's settings, and accepts a larger improved copy", async (t) => {
  try { await exec("convert", ["-version"]); }
  catch (err) { if (err.code === "ENOENT") return t.skip("ImageMagick is not installed"); throw err; }
  const directory = await mkdtemp(path.join(os.tmpdir(), "wsl-compression-image-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [key, value] of Object.entries({ MEDIA_UPLOAD_DIR: directory, MEDIA_AUTO_MATCH_FOLDER: path.join(directory, "inbox") })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  t.mock.method(console, "error", () => {});
  t.mock.method(console, "info", () => {});
  const { compressSingleShowMedia, getShowMediaCompressionJob } = await import("./media.controller.js");
  const showId = "11111111-1111-4111-8111-111111111111";
  const sourceId = "22222222-2222-4222-8222-222222222222";
  const variantId = "33333333-3333-4333-8333-333333333333";
  const input = path.join(directory, "original.jpg");
  await exec("convert", ["-size", "1400x1000", "plasma:fractal", "-quality", "100", input]);
  const originalBytes = await readFile(input);
  const source = { id: sourceId, show_id: showId, filename: "original.jpg", original_filename: "original.jpg", storage_path: input, mime_type: "image/jpeg", byte_size: originalBytes.length, is_public_approved: true, is_social_approved: true };
  let variant;
  const low = { ...DEFAULT_COMPRESSION_SETTINGS, image_quality: 50, image_max_dimension: 1280, image_chroma_subsampling: "4:2:0" };
  const high = { ...DEFAULT_COMPRESSION_SETTINGS, image_quality: 98, image_max_dimension: 0 };
  let settings = low;
  t.mock.method(pool, "query", async (sql, values = []) => {
    if (sql.includes("create table")) return { rows: [] };
    if (sql.includes("select value from app_settings")) return { rows: [{ value: structuredClone(settings) }] };
    if (sql.includes("from media_uploads mu")) return { rows: [values[1] === variantId ? variant : source] };
    if (sql.includes("where compressed_from_media_upload_id = $1")) return { rows: variant ? [variant] : [] };
    if (sql.includes("from media_uploads") && sql.includes("where id = $1")) return { rows: [values[0] === sourceId ? source : variant] };
    if (sql.includes("insert into media_uploads")) {
      variant = { id: variantId, show_id: showId, filename: values[3], original_filename: values[4], storage_path: values[5], mime_type: values[6], byte_size: values[7], compressed_from_media_upload_id: values[9], is_public_approved: values[10], is_social_approved: values[11] };
      return { rows: [variant] };
    }
    if (sql.includes("set byte_size = $1")) {
      assert.equal(values[2], variantId);
      variant = { ...variant, byte_size: values[0], mime_type: values[1], original_filename: values[3] };
      return { rows: [variant] };
    }
    if (sql.includes("set compressed_at = now()")) { source.compressed_at = new Date().toISOString(); return { rows: [] }; }
    throw new Error(`Unexpected query: ${sql}`);
  });
  async function waitForJob(jobId) {
    for (let attempt = 0; attempt < 500; attempt++) {
      const polled = response();
      await getShowMediaCompressionJob({ params: { jobId } }, polled);
      const job = polled.body.compression_job;
      if (job.status === "failed" || job.status === "completed") return job;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail("Compression job did not finish");
  }
  const first = response();
  await compressSingleShowMedia({ params: { id: showId, mediaId: sourceId } }, first);
  assert.equal(first.statusCode, 202);
  assert.deepEqual(first.body.compression_job.settings, low);
  settings = high; // Changing saved settings must not change an already queued job.
  const lowJob = await waitForJob(first.body.compression_job.id);
  assert.equal(lowJob.status, "completed", JSON.stringify(lowJob.results));
  assert.equal(lowJob.results[0].status, "compressed");
  const lowSize = variant.byte_size;
  const lowDimensions = await exec("identify", ["-format", "%w %h", variant.storage_path]);
  assert.equal(lowDimensions.stdout, "1280 914");

  const second = response();
  await compressSingleShowMedia({ params: { id: showId, mediaId: variantId } }, second);
  assert.equal(second.body.compression_job.total, 1); // A finished file can be explicitly recompressed.
  const highJob = await waitForJob(second.body.compression_job.id);
  assert.equal(highJob.status, "completed", JSON.stringify(highJob.results));
  assert.equal(highJob.results[0].status, "compressed");
  assert.ok(variant.byte_size > lowSize);
  assert.equal((await stat(variant.storage_path)).size, variant.byte_size);
  const highDimensions = await exec("identify", ["-format", "%w %h", variant.storage_path]);
  assert.equal(highDimensions.stdout, "1400 1000");
  assert.deepEqual(await readFile(input), originalBytes);
  assert.equal(variant.id, variantId);
  assert.equal(variant.is_public_approved, true);
  assert.equal(variant.is_social_approved, true);
});
