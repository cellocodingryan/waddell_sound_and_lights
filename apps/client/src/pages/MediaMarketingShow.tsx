import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Check, Download, ExternalLink, FileText, Image, ImageUp, Loader2, Megaphone, Plus, Save, Upload, Video, X } from "lucide-react";
import { useAuth } from "../AuthContext";
import { SavedToast } from "../components/SavedToast";

type ShowImportance = "setup_support" | "a2" | "v1" | "l1" | "l2" | "a1" | "monitor_tech_a2" | "unimportant_stagehand" | "support_role" | "standard_support" | "featured_production" | "full_waddell_production";
type Tab = "media" | "marketing";

type MediaUpload = {
  id: string;
  filename: string;
  original_filename: string;
  mime_type: string;
  byte_size: number | null;
  taken_at: string | null;
  uploaded_at: string;
  compressed_at?: string | null;
  compressed_from_media_upload_id?: string | null;
  view_url: string;
  download_url: string;
};

type ShowResponse = {
  id: string;
  title: string | null;
  show_importance: ShowImportance | null;
  venue_name: string | null;
  location_text: string | null;
  location: string | null;
  event_date: string | null;
  media_uploads: MediaUpload[];
};

type SocialPost = {
  id?: string;
  platform: string;
  post_type: string;
  text: string;
  photo_ids: string[];
  notes: string;
};

type EventPage = {
  id: string;
  slug: string;
  title: string;
  event_type: string | null;
  city: string;
  state: string | null;
  venue_name: string | null;
  services_provided: string[];
  equipment_used: string | null;
  summary: string | null;
  quote_cta: string;
  media_upload_ids: string[];
  social_posts: SocialPost[];
  is_published: boolean;
};

type MarketingForm = {
  show_importance: ShowImportance;
  slug: string;
  title: string;
  event_type: string;
  services_provided: string;
  equipment_used: string;
  summary: string;
  quote_cta: string;
  media_upload_ids: string[];
  social_posts: SocialPost[];
  is_published: boolean;
};

type MarketingJson = Partial<MarketingForm> & {
  version?: number;
  exported_at?: string;
  show_id?: string;
  show_title?: string;
};

const showImportanceOptions: Array<{ value: ShowImportance; label: string }> = [
  { value: "setup_support", label: "Setup support" },
  { value: "a2", label: "A2" },
  { value: "v1", label: "V1" },
  { value: "l1", label: "L1" },
  { value: "l2", label: "L2" },
  { value: "a1", label: "A1" },
  { value: "monitor_tech_a2", label: "Monitor Tech/A2" },
];

const defaultSocialPosts: SocialPost[] = [
  { platform: "Instagram", post_type: "Feed caption", text: "", photo_ids: [], notes: "" },
  { platform: "Facebook", post_type: "Page post", text: "", photo_ids: [], notes: "" },
  { platform: "LinkedIn", post_type: "Company update", text: "", photo_ids: [], notes: "" },
  { platform: "Google Business Profile", post_type: "Update", text: "", photo_ids: [], notes: "" },
];

function cleanSlug(value: string) {
  return value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

function parseCommaList(value: string) {
  return value.split(",").map((item) => item.trim()).filter(Boolean);
}

function isImage(media: MediaUpload) {
  return media.mime_type.startsWith("image/");
}

function isVideo(media: MediaUpload) {
  return media.mime_type.startsWith("video/");
}

function isCompressedDisplayMedia(media: MediaUpload, originalIdsWithCompressedCopies: Set<string>) {
  return Boolean(media.compressed_from_media_upload_id)
    || (Boolean(media.compressed_at) && !originalIdsWithCompressedCopies.has(media.id));
}

function formatDate(value: string | null | undefined) {
  if (!value) return "Date TBD";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Date TBD";
  return parsed.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function formatFileSize(value: number | null | undefined) {
  if (!value || value < 1) return "";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  if (value < 1024 * 1024 * 1024) return `${(value / 1024 / 1024).toFixed(1)} MB`;
  return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

function titleForShow(show: ShowResponse | null) {
  return show?.title || show?.venue_name || show?.location_text || "Untitled show";
}

function formFromData(show: ShowResponse, page: EventPage | null): MarketingForm {
  const fallbackTitle = titleForShow(show);
  return {
    show_importance: show.show_importance ?? "setup_support",
    slug: page?.slug ?? cleanSlug(fallbackTitle),
    title: page?.title ?? fallbackTitle,
    event_type: page?.event_type ?? "",
    services_provided: (page?.services_provided ?? []).join(", "),
    equipment_used: page?.equipment_used ?? "",
    summary: page?.summary ?? "",
    quote_cta: page?.quote_cta ?? "Request a quote for your event",
    media_upload_ids: page?.media_upload_ids ?? [],
    social_posts: page?.social_posts?.length ? page.social_posts : defaultSocialPosts,
    is_published: Boolean(page?.is_published),
  };
}

function fieldClass() {
  return "mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45";
}

function isShowImportance(value: unknown): value is ShowImportance {
  return typeof value === "string" && showImportanceOptions.some((option) => option.value === value);
}

function cleanString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function cleanStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function cleanSocialPosts(value: unknown): SocialPost[] {
  if (!Array.isArray(value)) return defaultSocialPosts;

  const posts = value.map((post) => {
    const record = post && typeof post === "object" ? post as Record<string, unknown> : {};
    return {
      id: typeof record.id === "string" ? record.id : undefined,
      platform: cleanString(record.platform),
      post_type: cleanString(record.post_type),
      text: cleanString(record.text),
      photo_ids: cleanStringArray(record.photo_ids),
      notes: cleanString(record.notes),
    } satisfies SocialPost;
  }).filter((post) => post.platform || post.post_type || post.text || post.notes);

  return posts.length ? posts : defaultSocialPosts;
}

export default function MediaMarketingShow() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<Tab>("marketing");
  const [show, setShow] = useState<ShowResponse | null>(null);
  const [eventPage, setEventPage] = useState<EventPage | null>(null);
  const [form, setForm] = useState<MarketingForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (location.hash === "#media") setActiveTab("media");
    if (location.hash === "#marketing") setActiveTab("marketing");
  }, [location.hash]);

  useEffect(() => {
    if (!authLoading && !user) navigate("/login", { replace: true });
  }, [authLoading, navigate, user]);

  const loadData = useCallback(async () => {
    if (!id || !user || authLoading) return;
    setLoading(true);
    setError(null);

    try {
      const [showRes, pageRes] = await Promise.all([
        fetch(`/api/shows/${id}`, { credentials: "include" }),
        fetch(`/api/shows/${id}/event-page`, { credentials: "include" }),
      ]);

      if (!showRes.ok) {
        setError("Failed to load show.");
        return;
      }

      const showData = await showRes.json();
      const pageData = pageRes.ok ? await pageRes.json() : { event_page: null };
      const nextShow = showData.show as ShowResponse;
      const nextPage = (pageData.event_page ?? null) as EventPage | null;
      setShow(nextShow);
      setEventPage(nextPage);
      setForm(formFromData(nextShow, nextPage));
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setLoading(false);
    }
  }, [authLoading, id, user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!savedMessage) return;
    const timer = window.setTimeout(() => setSavedMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [savedMessage]);

  const mediaUploads = show?.media_uploads ?? [];
  const originalIdsWithCompressedCopies = useMemo(() => new Set(
    mediaUploads
      .map((media) => media.compressed_from_media_upload_id)
      .filter((mediaId): mediaId is string => Boolean(mediaId))
  ), [mediaUploads]);
  const eventPageImages = useMemo(() => mediaUploads.filter((media) => (
    isImage(media) && isCompressedDisplayMedia(media, originalIdsWithCompressedCopies)
  )), [mediaUploads, originalIdsWithCompressedCopies]);

  function updateForm<K extends keyof MarketingForm>(key: K, value: MarketingForm[K]) {
    setForm((current) => current ? { ...current, [key]: value } : current);
  }

  function updateSocialPost(index: number, patch: Partial<SocialPost>) {
    setForm((current) => {
      if (!current) return current;
      return {
        ...current,
        social_posts: current.social_posts.map((post, postIndex) => (
          postIndex === index ? { ...post, ...patch } : post
        )),
      };
    });
  }

  function addSocialPost() {
    setForm((current) => current ? {
      ...current,
      social_posts: [...current.social_posts, { platform: "", post_type: "", text: "", photo_ids: [], notes: "" }],
    } : current);
  }

  function removeSocialPost(index: number) {
    setForm((current) => current ? {
      ...current,
      social_posts: current.social_posts.filter((_, postIndex) => postIndex !== index),
    } : current);
  }

  function toggleEventPhoto(mediaId: string) {
    setForm((current) => {
      if (!current) return current;
      const selected = current.media_upload_ids.includes(mediaId);
      return {
        ...current,
        media_upload_ids: selected
          ? current.media_upload_ids.filter((idValue) => idValue !== mediaId)
          : [...current.media_upload_ids, mediaId].slice(0, 10),
      };
    });
  }

  function exportMarketingJson() {
    if (!form || !show) return;

    const payload: MarketingJson = {
      version: 1,
      exported_at: new Date().toISOString(),
      show_id: show.id,
      show_title: titleForShow(show),
      show_importance: form.show_importance,
      slug: form.slug,
      title: form.title,
      event_type: form.event_type,
      services_provided: form.services_provided,
      equipment_used: form.equipment_used,
      summary: form.summary,
      quote_cta: form.quote_cta,
      media_upload_ids: form.media_upload_ids,
      social_posts: form.social_posts,
      is_published: form.is_published,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${cleanSlug(form.slug || form.title || titleForShow(show)) || "marketing"}-copy.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function importMarketingJson(file: File | null) {
    if (!file) return;
    setError(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as MarketingJson;
      setForm((current) => {
        if (!current) return current;
        return {
          ...current,
          show_importance: isShowImportance(parsed.show_importance) ? parsed.show_importance : current.show_importance,
          slug: cleanString(parsed.slug) || current.slug,
          title: cleanString(parsed.title) || current.title,
          event_type: cleanString(parsed.event_type),
          services_provided: cleanString(parsed.services_provided),
          equipment_used: cleanString(parsed.equipment_used),
          summary: cleanString(parsed.summary),
          quote_cta: cleanString(parsed.quote_cta) || current.quote_cta,
          media_upload_ids: cleanStringArray(parsed.media_upload_ids),
          social_posts: cleanSocialPosts(parsed.social_posts),
          is_published: typeof parsed.is_published === "boolean" ? parsed.is_published : current.is_published,
        };
      });
      setSavedMessage("Marketing JSON imported.");
    } catch {
      setError("Could not import marketing JSON.");
    }
  }

  async function uploadMediaFiles(files: FileList | null) {
    if (!id || !files?.length) return;
    setUploading(true);
    setError(null);

    try {
      const body = new FormData();
      Array.from(files).forEach((file) => body.append("media", file));
      const res = await fetch(`/api/shows/${id}/media`, {
        method: "POST",
        credentials: "include",
        body,
      });

      if (!res.ok) {
        setError("Could not upload media.");
        return;
      }

      setSavedMessage("Media uploaded.");
      await loadData();
    } catch {
      setError("Unable to upload media.");
    } finally {
      setUploading(false);
    }
  }

  async function saveMarketing(publish = false) {
    if (!id || !form) return;
    if (!form.title.trim()) {
      setError("Marketing headline is required.");
      return;
    }

    setSaving(true);
    setError(null);
    setSavedMessage(null);

    try {
      const [importanceRes, eventPageRes] = await Promise.all([
        fetch(`/api/shows/${id}/marketing`, {
          method: "PATCH",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ show_importance: form.show_importance }),
        }),
        fetch(`/api/shows/${id}/event-page`, {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: form.title,
            slug: form.slug || cleanSlug(form.title),
            event_type: form.event_type,
            services_provided: parseCommaList(form.services_provided),
            equipment_used: form.equipment_used,
            summary: form.summary,
            quote_cta: form.quote_cta,
            media_upload_ids: form.media_upload_ids,
            social_posts: form.social_posts.map((post) => ({
              ...post,
              photo_ids: form.media_upload_ids,
            })),
            is_published: publish || form.is_published,
          }),
        }),
      ]);

      if (!importanceRes.ok) {
        setError("Could not save show importance.");
        return;
      }

      const pageData = await eventPageRes.json().catch(() => ({}));
      if (!eventPageRes.ok || !pageData.event_page) {
        setError(pageData.error ? `Could not save marketing: ${pageData.error}` : "Could not save marketing.");
        return;
      }

      const nextPage = pageData.event_page as EventPage;
      setEventPage(nextPage);
      setShow((current) => current ? { ...current, show_importance: form.show_importance } : current);
      setForm((current) => current ? formFromData({ ...(show as ShowResponse), show_importance: form.show_importance }, nextPage) : current);
      setSavedMessage(publish ? "Marketing saved and published." : "Marketing saved.");
    } catch {
      setError("Unable to save marketing.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-3 pb-10 pt-8 text-white sm:px-4 md:px-6 md:pb-12">
      <main className="mx-auto max-w-7xl">
        <SavedToast message={savedMessage} />

        <div className="mb-4">
          <Link to="/media-marketing" className="inline-flex items-center gap-2 text-sm text-white/60 transition hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Media & Marketing
          </Link>
        </div>

        {loading && (
          <div className="flex items-center justify-center rounded-2xl border border-white/15 bg-white/10 py-16">
            <div className="inline-flex items-center gap-2 text-sm text-white/75">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading marketing workspace...
            </div>
          </div>
        )}

        {!loading && show && form && (
          <>
            <div className="mb-5 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
              <div>
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/15 bg-white/10">
                  <Megaphone className="h-5 w-5" />
                </div>
                <h1 className="mt-3 text-2xl font-semibold md:text-4xl">{titleForShow(show)}</h1>
                <p className="mt-2 text-sm text-white/60">
                  {[formatDate(show.event_date), show.venue_name || show.location_text || show.location].filter(Boolean).join(" · ")}
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {eventPage?.is_published && (
                  <Link
                    to={`/events/${eventPage.slug}`}
                    target="_blank"
                    className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                  >
                    <ExternalLink className="h-4 w-4" />
                    View public page
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => void saveMarketing(false)}
                  disabled={saving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => void saveMarketing(true)}
                  disabled={saving}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  Publish
                </button>
              </div>
            </div>

            {error && (
              <div className="mb-4 rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
                {error}
              </div>
            )}

            <nav className="mb-4 grid grid-cols-2 gap-2 sm:w-fit">
              {([
                { value: "marketing", label: "Marketing" },
                { value: "media", label: "Media" },
              ] satisfies Array<{ value: Tab; label: string }>).map((tab) => (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setActiveTab(tab.value)}
                  className={`rounded-lg border px-4 py-2 text-sm transition ${
                    activeTab === tab.value
                      ? "border-white/50 bg-white/20 text-white"
                      : "border-white/15 bg-white/5 text-white/70 hover:border-white/35 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </nav>

            {activeTab === "marketing" ? (
              <section className="space-y-4">
                <div className="rounded-xl border border-white/15 bg-white/10 p-4 md:rounded-2xl md:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <h2 className="text-lg font-semibold">Show Role & Page Copy</h2>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={exportMarketingJson}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                      >
                        <Download className="h-4 w-4" />
                        Export JSON
                      </button>
                      <label className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white">
                        <Upload className="h-4 w-4" />
                        Import JSON
                        <input
                          type="file"
                          accept="application/json,.json"
                          className="sr-only"
                          onChange={(event: ChangeEvent<HTMLInputElement>) => {
                            void importMarketingJson(event.target.files?.[0] ?? null);
                            event.target.value = "";
                          }}
                        />
                      </label>
                    </div>
                  </div>
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <label className="text-sm text-white/75">
                      Importance
                      <select value={form.show_importance} onChange={(event) => updateForm("show_importance", event.target.value as ShowImportance)} className={fieldClass()}>
                        {showImportanceOptions.map((option) => (
                          <option key={option.value} value={option.value}>{option.label}</option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm text-white/75">
                      Event type
                      <input value={form.event_type} onChange={(event) => updateForm("event_type", event.target.value)} className={fieldClass()} placeholder="Concert, wedding, corporate event" />
                    </label>
                    <label className="text-sm text-white/75">
                      Marketing headline
                      <input value={form.title} onChange={(event) => updateForm("title", event.target.value)} className={fieldClass()} />
                    </label>
                    <label className="text-sm text-white/75">
                      URL slug
                      <input value={form.slug} onChange={(event) => updateForm("slug", cleanSlug(event.target.value))} className={fieldClass()} />
                    </label>
                    <label className="text-sm text-white/75 md:col-span-2">
                      Services provided
                      <input value={form.services_provided} onChange={(event) => updateForm("services_provided", event.target.value)} className={fieldClass()} placeholder="Sound, Lighting, Production management" />
                    </label>
                    <label className="text-sm text-white/75 md:col-span-2">
                      Short summary
                      <textarea value={form.summary} onChange={(event) => updateForm("summary", event.target.value)} rows={3} className={fieldClass()} />
                    </label>
                    <label className="text-sm text-white/75 md:col-span-2">
                      Production details
                      <textarea value={form.equipment_used} onChange={(event) => updateForm("equipment_used", event.target.value)} rows={5} className={fieldClass()} />
                    </label>
                    <label className="text-sm text-white/75">
                      Quote button text
                      <input value={form.quote_cta} onChange={(event) => updateForm("quote_cta", event.target.value)} className={fieldClass()} />
                    </label>
                    <label className="flex items-end gap-2 text-sm text-white/75">
                      <input type="checkbox" checked={form.is_published} onChange={(event) => updateForm("is_published", event.target.checked)} className="mb-2 h-4 w-4 rounded border-white/20 bg-black" />
                      Published
                    </label>
                  </div>
                </div>

                <div className="rounded-xl border border-white/15 bg-white/10 p-4 md:rounded-2xl md:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold">Marketing Photos</h2>
                      <p className="mt-1 text-sm text-white/55">Select up to 10 compressed images for the public page and social posts.</p>
                    </div>
                    <span className="rounded-full border border-white/15 bg-black/30 px-3 py-1 text-xs text-white/75">{form.media_upload_ids.length}/10</span>
                  </div>
                  {eventPageImages.length === 0 ? (
                    <div className="mt-4 rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                      Upload and compress images before selecting marketing photos.
                    </div>
                  ) : (
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                      {eventPageImages.map((media) => {
                        const selected = form.media_upload_ids.includes(media.id);
                        return (
                          <button
                            key={media.id}
                            type="button"
                            onClick={() => toggleEventPhoto(media.id)}
                            className={`overflow-hidden rounded-xl border text-left transition ${selected ? "border-white bg-white/15" : "border-white/15 bg-black/20 hover:border-white/35"}`}
                          >
                            <div className="relative aspect-video bg-black/35">
                              <img src={media.view_url} alt={media.original_filename} className="h-full w-full object-cover" />
                              <div className={`absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full border ${selected ? "border-white bg-white text-black" : "border-white/40 bg-black/65 text-white"}`}>
                                {selected ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
                              </div>
                            </div>
                            <div className="truncate px-3 py-2 text-xs text-white/70">{media.original_filename}</div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-white/15 bg-white/10 p-4 md:rounded-2xl md:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="text-lg font-semibold">Social Media Copy</h2>
                    <button type="button" onClick={addSocialPost} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 hover:border-white/40 hover:text-white">
                      <Plus className="h-4 w-4" />
                      Add post
                    </button>
                  </div>
                  <div className="mt-4 space-y-4">
                    {form.social_posts.map((post, index) => (
                      <article key={`${post.platform}-${index}`} className="rounded-xl border border-white/15 bg-black/20 p-3">
                        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
                          <label className="text-sm text-white/75">
                            Platform
                            <input value={post.platform} onChange={(event) => updateSocialPost(index, { platform: event.target.value })} className={fieldClass()} />
                          </label>
                          <label className="text-sm text-white/75">
                            Post type
                            <input value={post.post_type} onChange={(event) => updateSocialPost(index, { post_type: event.target.value })} className={fieldClass()} />
                          </label>
                          <button type="button" onClick={() => removeSocialPost(index)} className="mt-6 inline-flex h-10 items-center justify-center rounded-xl border border-red-300/25 bg-red-500/10 px-3 text-red-100 hover:bg-red-500/20" aria-label="Remove social post">
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                        <label className="mt-3 block text-sm text-white/75">
                          Post copy
                          <textarea value={post.text} onChange={(event) => updateSocialPost(index, { text: event.target.value })} rows={5} className={fieldClass()} />
                        </label>
                        <label className="mt-3 block text-sm text-white/75">
                          Notes
                          <input value={post.notes} onChange={(event) => updateSocialPost(index, { notes: event.target.value })} className={fieldClass()} />
                        </label>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            ) : (
              <section className="rounded-xl border border-white/15 bg-white/10 p-4 md:rounded-2xl md:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="text-lg font-semibold">Media</h2>
                    <p className="mt-1 text-sm text-white/55">Upload and review files attached to this show.</p>
                  </div>
                  <label className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 ${uploading ? "cursor-not-allowed opacity-60" : ""}`}>
                    {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                    Upload media
                    <input
                      type="file"
                      multiple
                      className="sr-only"
                      disabled={uploading}
                      onChange={(event: ChangeEvent<HTMLInputElement>) => {
                        void uploadMediaFiles(event.target.files);
                        event.target.value = "";
                      }}
                    />
                  </label>
                </div>

                {mediaUploads.length === 0 ? (
                  <div className="mt-4 rounded-xl border border-dashed border-white/20 bg-black/20 px-4 py-6 text-center text-sm text-white/55">
                    No media attached yet.
                  </div>
                ) : (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                    {mediaUploads.map((media) => (
                      <article key={media.id} className="overflow-hidden rounded-xl border border-white/15 bg-black/20">
                        <div className="flex aspect-video items-center justify-center bg-black/35">
                          {isImage(media) ? (
                            <img src={media.view_url} alt={media.original_filename} className="h-full w-full object-cover" />
                          ) : isVideo(media) ? (
                            <video src={media.view_url} controls className="h-full w-full object-contain" />
                          ) : (
                            <FileText className="h-8 w-8 text-white/55" />
                          )}
                        </div>
                        <div className="p-3">
                          <div className="flex items-start gap-2">
                            {isImage(media) ? <Image className="mt-0.5 h-4 w-4 text-white/55" /> : isVideo(media) ? <Video className="mt-0.5 h-4 w-4 text-white/55" /> : <FileText className="mt-0.5 h-4 w-4 text-white/55" />}
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">{media.original_filename}</div>
                              <div className="mt-1 text-xs text-white/45">{[formatDate(media.taken_at || media.uploaded_at), formatFileSize(media.byte_size)].filter(Boolean).join(" · ")}</div>
                            </div>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                )}
                <div className="mt-4">
                  <Link to="/media-marketing/auto-match" className="inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
                    <ImageUp className="h-4 w-4" />
                    Auto-match larger batches
                  </Link>
                </div>
              </section>
            )}
          </>
        )}
      </main>
    </div>
  );
}
