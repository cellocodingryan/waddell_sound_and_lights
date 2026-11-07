import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DEFAULT_COMPRESSION_SETTINGS as defaults } from "../settings/compressionSettings.js";
import { imageCompressionArgs, videoCompressionCrf, videoCompressionFilter, buildVideoCompressionArgs } from "./mediaCompression.js";

const exec = promisify(execFile);
const option = (args, name) => args[args.indexOf(name) + 1];

test("image quality, color sampling, and dimensions work independently without a hidden size cap", () => {
  const args = imageCompressionArgs("original.jpg", "display.jpg", { ...defaults, image_quality: 97, image_max_dimension: 0, image_chroma_subsampling: "4:2:0" });
  assert.equal(option(args, "-quality"), "97");
  assert.equal(option(args, "-sampling-factor"), "4:2:0");
  assert.ok(!args.includes("-resize"));
  assert.doesNotMatch(args.join(" "), /jpeg:extent/);
  assert.ok(args.includes("-auto-orient"));
  const resized = imageCompressionArgs("original.jpg", "display.jpg", { ...defaults, image_quality: 75, image_max_dimension: 2560 });
  assert.equal(option(resized, "-resize"), "2560x2560>");
  assert.equal(option(resized, "-quality"), "75");
  assert.equal(option(resized, "-sampling-factor"), "4:4:4");
});

test("video quality, encoding effort, audio bitrate, and frame rate produce codec-appropriate arguments", () => {
  const custom = { ...defaults, video_quality: 98, video_encoder_effort: 4, video_audio_bitrate: 256, video_max_fps: 30 };
  for (const webm of [false, true]) {
    assert.ok(videoCompressionCrf(custom, webm) < videoCompressionCrf({ ...custom, video_quality: 50 }, webm));
    const args = buildVideoCompressionArgs("original", "display", custom, { webm, hdr: true });
    assert.equal(option(args, "-crf"), String(videoCompressionCrf(custom, webm)));
    assert.equal(option(args, "-b:a"), "256k");
    assert.equal(option(args, "-fpsmax"), "30");
    assert.match(option(args, "-vf"), /tonemap=hable/);
    assert.equal(option(args, webm ? "-cpu-used" : "-preset"), webm ? "0" : "veryslow");
    assert.equal(option(args, "-c:v"), webm ? "libvpx-vp9" : "libx264");
  }
  assert.ok(!buildVideoCompressionArgs("original", "display", defaults).includes("-fpsmax"));
});

test("real FFmpeg keeps source dimensions/frame rate or applies the requested limits without upscaling", async (t) => {
  try { await exec("ffmpeg", ["-version"]); }
  catch (err) { if (err.code === "ENOENT") return t.skip("FFmpeg is not installed"); throw err; }
  const directory = await mkdtemp(path.join(os.tmpdir(), "wsl-compression-video-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  for (const [index, scenario] of [
    { size: "320x180", fps: 24, cap: 30, dimension: 1280, expectedSize: [320, 180], expectedFps: 24 },
    { size: "180x320", fps: 60, cap: 30, dimension: 0, expectedSize: [180, 320], expectedFps: 30 },
    { size: "1600x2000", fps: 24, cap: 0, dimension: 1280, expectedSize: [1024, 1280], expectedFps: 24 },
  ].entries()) {
    const input = path.join(directory, `input-${index}.mp4`);
    const output = path.join(directory, `output-${index}.mp4`);
    await exec("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `color=c=blue:s=${scenario.size}:r=${scenario.fps}`, "-t", "0.2", "-c:v", "libx264", "-threads", "1", input]);
    const settings = { ...defaults, video_max_dimension: scenario.dimension, video_max_fps: scenario.cap, video_encoder_effort: 1 };
    const args = buildVideoCompressionArgs(input, output, settings);
    args.splice(args.length - 1, 0, "-threads", "1");
    await exec("ffmpeg", ["-v", "error", ...args]);
    const { stdout } = await exec("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,avg_frame_rate", "-of", "json", output]);
    const stream = JSON.parse(stdout).streams[0];
    assert.deepEqual([stream.width, stream.height], scenario.expectedSize);
    const [numerator, denominator] = stream.avg_frame_rate.split("/").map(Number);
    assert.equal(numerator / denominator, scenario.expectedFps);
  }
  assert.match(videoCompressionFilter(defaults, true), /tonemap=hable/);
});
