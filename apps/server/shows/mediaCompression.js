export function imageCompressionArgs(inputPath, outputPath, settings) {
  const args = [inputPath, "-auto-orient", "-strip"];
  if (settings.image_max_dimension > 0) {
    args.push("-resize", `${settings.image_max_dimension}x${settings.image_max_dimension}>`);
  }
  args.push("-colorspace", "sRGB", "-sampling-factor", settings.image_chroma_subsampling, "-quality", String(settings.image_quality));
  if (/\.(jpe?g)$/i.test(outputPath)) args.push("-interlace", "Plane");
  // Honor the selected quality and dimensions without lowering them to hit a size cap.
  args.push(outputPath);
  return args;
}

export function videoCompressionFilter(settings, hdr = false) {
  const filters = hdr ? [
    "zscale=t=linear:npl=100",
    "format=gbrpf32le",
    "zscale=p=bt709",
    "tonemap=hable:desat=0",
    "zscale=t=bt709:m=bt709:r=tv",
  ] : [];
  const maxDimension = settings.video_max_dimension;
  filters.push(maxDimension > 0
    ? `scale=w='min(${maxDimension},iw)':h='min(${maxDimension},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2`
    : "scale=trunc(iw/2)*2:trunc(ih/2)*2");
  filters.push("format=yuv420p");
  return filters.join(",");
}

export function videoCompressionCrf(settings, webm = false) {
  // Higher quality scores produce lower CRFs (less compression) for either codec.
  return Math.round(webm ? 48 - settings.video_quality * 0.28 : 40 - settings.video_quality * 0.24);
}

export function buildVideoCompressionArgs(inputPath, outputPath, settings, { webm = false, hdr = false } = {}) {
  const args = ["-y", "-i", inputPath, "-map", "0:v:0", "-map", "0:a?", "-vf", videoCompressionFilter(settings, hdr)];
  if (settings.video_max_fps > 0) args.push("-fpsmax", String(settings.video_max_fps));
  const effort = settings.video_encoder_effort - 1;
  if (webm) {
    args.push("-c:v", "libvpx-vp9", "-b:v", "0", "-deadline", "good", "-cpu-used", String([4, 2, 1, 0][effort]));
  } else {
    args.push("-c:v", "libx264", "-preset", ["fast", "medium", "slow", "veryslow"][effort]);
  }
  args.push("-crf", String(videoCompressionCrf(settings, webm)), "-c:a", webm ? "libopus" : "aac", "-b:a", `${settings.video_audio_bitrate}k`);
  if (!webm) args.push("-movflags", "+faststart");
  args.push(outputPath);
  return args;
}
