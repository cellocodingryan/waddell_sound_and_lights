import { useEffect, useState } from "react";
import { Loader2, RotateCcw, Save } from "lucide-react";

type Compression = {
  image_quality: number;
  image_max_dimension: number;
  image_chroma_subsampling: "4:4:4" | "4:2:0";
  video_quality: number;
  video_max_dimension: number;
  video_encoder_effort: number;
  video_audio_bitrate: number;
  video_max_fps: number;
};
type Draft = Record<keyof Compression, string>;
const dimensions = [0, 1280, 1920, 2560, 3840, 5120, 7680];
const effortLabels = ["Fast", "Medium", "Slow", "Very slow"];
const fieldClass = "mt-2 rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none focus:border-white/45";

function draftFromSettings(settings: Compression): Draft {
  return Object.fromEntries(Object.entries(settings).map(([key, value]) => [key, String(value)])) as Draft;
}

function validDraft(draft: Draft) {
  return Object.entries(draft).length === 8 && Object.entries(draft).every(([key, value]) => {
    if (key === "image_chroma_subsampling") return value === "4:4:4" || value === "4:2:0";
    if (!/^\d+$/.test(value)) return false;
    const number = Number(value);
    if (key.endsWith("max_dimension")) return dimensions.includes(number);
    if (key === "video_encoder_effort") return number >= 1 && number <= 4;
    if (key === "video_audio_bitrate") return number >= 96 && number <= 320 && number % 32 === 0;
    if (key === "video_max_fps") return [0, 24, 30, 60].includes(number);
    return number >= (key === "image_quality" ? 50 : 1) && number <= 100;
  });
}

async function readCompressionResponse(response: Response, action: "load" | "save") {
  if (response.status === 401) throw new Error("Your session has expired. Sign in again to manage compression settings.");
  if (response.status === 404) throw new Error("Compression settings are unavailable on this server. Restart or redeploy the app server, then try again.");
  if (response.status === 502 || response.status === 503 || response.status === 504) {
    throw new Error("The app server is temporarily unavailable. Please try again.");
  }
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(response.ok
      ? "The server did not return compression settings. Restart or redeploy the app server, then try again."
      : `Could not ${action} compression settings (HTTP ${response.status}). Please try again.`);
  }
  if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : `Could not ${action} compression settings. Please try again.`);
  return data;
}

export default function CompressionSettings() {
  const [saved, setSaved] = useState<Compression | null>(null);
  const [defaults, setDefaults] = useState<Compression | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/settings/compression", { credentials: "include", signal: controller.signal });
        const data = await readCompressionResponse(res, "load");
        if (!data.compression || !data.defaults) throw new Error("The server returned incomplete compression settings. Restart or redeploy the app server, then try again.");
        if (controller.signal.aborted) return;
        setSaved(data.compression);
        setDefaults(data.defaults);
        setDraft(draftFromSettings(data.compression));
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load compression settings.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [attempt]);

  const valid = Boolean(draft && validDraft(draft));
  const dirty = Boolean(draft && saved && Object.entries(saved).some(([key, value]) => draft[key as keyof Compression] !== String(value)));

  function update(key: keyof Compression, value: string) {
    setDraft((current) => current ? { ...current, [key]: value } : current);
    setMessage(null);
    setError(null);
  }

  async function save() {
    if (!draft || !valid) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const compression = Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, key === "image_chroma_subsampling" ? value : Number(value)]));
      const res = await fetch("/api/settings/compression", {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ compression }),
      });
      const data = await readCompressionResponse(res, "save");
      if (!data.compression) throw new Error("Could not confirm that compression settings were saved. Please try again.");
      setSaved(data.compression);
      setDraft(draftFromSettings(data.compression));
      setMessage("Compression settings saved. New compression jobs will use these values.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save compression settings. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
      <div className="border-b border-white/10 px-4 py-4 md:px-6">
        <h2 className="text-lg font-semibold">Media compression</h2>
        <p className="mt-1 text-sm text-white/60">Tune the balance between detail and file size for images and videos.</p>
      </div>
      <div className="space-y-5 p-4 md:p-6">
        {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
        {message && <p role="status" className="text-sm text-emerald-200">{message}</p>}
        {loading ? <p className="flex items-center gap-2 text-sm text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Loading compression settings…</p> : !draft ? (
          <button type="button" onClick={() => setAttempt((current) => current + 1)} className="rounded-xl border border-white/15 px-3 py-2 text-sm">Try again</button>
        ) : (
          <>
            <fieldset disabled={saving} className="grid min-w-0 gap-5 md:grid-cols-2 disabled:opacity-60">
              {(["image", "video"] as const).map((type) => {
                const qualityKey = `${type}_quality` as const;
                const dimensionKey = `${type}_max_dimension` as const;
                const title = type === "image" ? "Image" : "Video";
                const minimum = type === "image" ? 50 : 1;
                return <div key={type} className="min-w-0 space-y-4 rounded-xl border border-white/10 bg-black/20 p-4">
                  <h3 className="font-semibold">{type === "image" ? "Images" : "Videos"}</h3>
                  <div>
                    <label htmlFor={`${type}-quality`} className="text-sm text-white/80">{title} quality</label>
                    <div className="mt-2 flex items-center gap-3">
                      <input id={`${type}-quality`} type="range" min={minimum} max={100} step={1} value={draft[qualityKey] || minimum}
                        onChange={(event) => update(qualityKey, event.target.value)} className="min-w-0 flex-1 accent-white" />
                      <input aria-label={`${title} quality value`} type="number" min={minimum} max={100} step={1} value={draft[qualityKey]}
                        onChange={(event) => update(qualityKey, event.target.value)} className={`${fieldClass} !mt-0 w-20`} />
                      <span className="text-xs text-white/50">/ 100</span>
                    </div>
                    <div className="mt-2 flex justify-between gap-3 text-xs text-white/50"><span>Smaller files</span><span>More detail</span></div>
                    <p className="mt-3 text-xs leading-5 text-white/55">{type === "image" ? "Higher values retain more detail in JPEG and WebP images. PNG detail is controlled by dimensions." : "Higher values retain more video detail and create larger files, independently of resolution."}</p>
                  </div>
                  <label className="block text-sm text-white/80">{title} maximum dimension
                    <select value={draft[dimensionKey]} onChange={(event) => update(dimensionKey, event.target.value)} className={`${fieldClass} w-full`}>
                      {dimensions.map((size) => <option key={size} value={size}>{size === 0 ? "Keep original dimensions" : `${size.toLocaleString()} px on the longest edge`}</option>)}
                    </select>
                  </label>
                  <p className="text-xs leading-5 text-white/55">Smaller dimensions reduce fine detail. Files are never enlarged.</p>
                  {type === "image" ? (
                    <div>
                      <label className="block text-sm text-white/80">JPEG color detail
                        <select value={draft.image_chroma_subsampling} onChange={(event) => update("image_chroma_subsampling", event.target.value)} className={`${fieldClass} w-full`}>
                          <option value="4:4:4">Full color detail (4:4:4)</option>
                          <option value="4:2:0">Reduced color detail, smaller files (4:2:0)</option>
                        </select>
                      </label>
                      <p className="mt-2 text-xs leading-5 text-white/55">Full color detail keeps colored edges, lighting, and text sharper. This setting affects JPEG images.</p>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label htmlFor="video-encoder-effort" className="text-sm text-white/80">Video encoding effort</label>
                        <div className="mt-2 flex items-center gap-3">
                          <input id="video-encoder-effort" type="range" min={1} max={4} step={1} value={draft.video_encoder_effort}
                            aria-valuetext={effortLabels[Number(draft.video_encoder_effort) - 1]}
                            onChange={(event) => update("video_encoder_effort", event.target.value)} className="min-w-0 flex-1 accent-white" />
                          <span className="w-20 text-right text-sm text-white/75">{effortLabels[Number(draft.video_encoder_effort) - 1]}</span>
                        </div>
                        <p className="mt-2 text-xs leading-5 text-white/55">Slower encoding spends more time finding efficient compression at your chosen quality. It can reduce size without lowering resolution or frame rate.</p>
                      </div>
                      <div>
                        <label htmlFor="video-audio-bitrate" className="text-sm text-white/80">Video audio bitrate</label>
                        <div className="mt-2 flex items-center gap-3">
                          <input id="video-audio-bitrate" type="range" min={96} max={320} step={32} value={draft.video_audio_bitrate}
                            onChange={(event) => update("video_audio_bitrate", event.target.value)} className="min-w-0 flex-1 accent-white" />
                          <span className="w-20 text-right text-sm text-white/75">{draft.video_audio_bitrate} kbps</span>
                        </div>
                        <p className="mt-2 text-xs leading-5 text-white/55">Higher bitrates preserve more audio detail. Lower bitrates reduce the audio portion of the file; they do not change picture quality.</p>
                      </div>
                      <label className="block text-sm text-white/80">Video frame rate limit
                        <select value={draft.video_max_fps} onChange={(event) => update("video_max_fps", event.target.value)} className={`${fieldClass} w-full`}>
                          <option value="0">Keep original frame rate</option>
                          {[24, 30, 60].map((fps) => <option key={fps} value={fps}>Cap at {fps} fps</option>)}
                        </select>
                        <span className="mt-2 block text-xs leading-5 text-white/55">A lower cap can save space but makes motion less smooth. Lower-rate sources are not increased.</span>
                      </label>
                    </>
                  )}
                </div>;
              })}
            </fieldset>
            {!valid && <p role="alert" className="text-sm text-red-200">Use whole-number quality values: 50–100 for images and 1–100 for videos.</p>}
            <p className="max-w-3xl text-sm leading-6 text-white/60">Higher quality means less compression and larger files. Quality scores are not a percentage of the original file size. Images keep your chosen quality and dimensions without being reduced further to meet a file-size cap.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={saving || !valid || !dirty} onClick={() => void save()}
                className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-50">
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save compression settings
              </button>
              <button type="button" disabled={saving || !defaults} onClick={() => { if (defaults) { setDraft(draftFromSettings(defaults)); setError(null); setMessage("Default values restored. Save to apply them."); } }}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 disabled:opacity-50">
                <RotateCcw className="h-4 w-4" />Restore defaults
              </button>
            </div>
            <p className="max-w-3xl text-xs leading-5 text-white/55">Saved settings apply to newly queued jobs. Existing copies stay as they are until you choose Recompress on a file in the Media tab. Recompression uses the original when it is still available; detail from a deleted original cannot be recovered.</p>
          </>
        )}
      </div>
    </section>
  );
}
