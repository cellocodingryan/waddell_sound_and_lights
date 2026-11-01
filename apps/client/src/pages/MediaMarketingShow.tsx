import { useCallback, useEffect, useState, type ChangeEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Archive, ArrowLeft, Check, ChevronLeft, ChevronRight, Download, ExternalLink, Eye, EyeOff, FileText, Image, ImageUp, Loader2, Megaphone, Plus, Save, Sparkles, Trash2, Upload, Video, X } from "lucide-react";
import { useAuth } from "../AuthContext";
import { useCompressionJobs, type CompressionJob } from "../CompressionJobsContext";
import { SavedToast } from "../components/SavedToast";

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
  is_public_approved: boolean;
  is_social_approved: boolean;
  view_url: string;
  download_url: string;
};

type ShowResponse = {
  id: string;
  title: string | null;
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
  llm_instructions?: string;
  services_provided: string[];
  equipment_used: string | null;
  summary: string | null;
  quote_cta: string;
  media_upload_ids: string[];
  social_posts: SocialPost[];
  is_published: boolean;
};

type MarketingForm = {
  llm_instructions: string;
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

type LlmJob = {
  id: string;
  status: "queued" | "running" | "completed" | "failed";
  error?: string | null;
  result?: { event_page?: EventPage } | null;
};

const marketingServiceOptions = ["A1", "A2", "L1", "L2", "Systems Tech", "Full Production"] as const;

function marketingServiceSelectValue(value: string) {
  return marketingServiceOptions.some((option) => option === value) ? value : "other";
}

const socialPlatformOptions = [
  { platform: "Instagram", postTypes: ["Feed caption", "Carousel", "Reel", "Story"] },
  { platform: "Facebook", postTypes: ["Page post", "Photo album", "Reel", "Story", "Event"] },
  { platform: "Nextdoor", postTypes: ["Local update"] },
  { platform: "LinkedIn", postTypes: ["Company update", "Article", "Video post"] },
  { platform: "Google Business Profile", postTypes: ["Update", "Offer", "Event"] },
  { platform: "Threads", postTypes: ["Short post", "Thread"] },
];

function postTypesForPlatform(platform: string) {
  return socialPlatformOptions.find((option) => option.platform === platform)?.postTypes ?? [];
}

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

function orderedApprovedMedia(media: MediaUpload[], approval: "is_public_approved" | "is_social_approved", order: string[]) {
  const approved = media.filter((item) => item[approval] && (isImage(item) || isVideo(item)));
  const compressedBySource = new Map(approved
    .filter((item) => item.compressed_from_media_upload_id)
    .map((item) => [item.compressed_from_media_upload_id, item]));
  const byId = new Map(approved.map((item) => [item.id, item]));
  const ordered = new Map<string, MediaUpload>();
  for (const id of [...order, ...approved.map((item) => item.id)]) {
    const item = compressedBySource.get(id) ?? byId.get(id);
    if (item) ordered.set(item.id, item);
  }
  return Array.from(ordered.values());
}

function MediaOrderEditor({ title, media, disabled, onChange, website = false }: {
  title: string;
  media: MediaUpload[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
  website?: boolean;
}) {
  function move(index: number, offset: number) {
    const ids = media.map((item) => item.id);
    const target = index + offset;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target], ids[index]];
    onChange(ids);
  }

  return (
    <section className="rounded-xl border border-white/15 bg-white/10 p-4 md:rounded-2xl md:p-5">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-1 text-sm text-white/55">
        {website ? "The first image or video is the event cover in Past Work and on the event page. " : "This order applies to the media attached to each social post. "}
        Move items earlier or later, then Save or Publish. Up to 10 items are included.
      </p>
      {media.length === 0 ? (
        <p className="mt-4 text-sm text-white/55">Approve images or videos in the Media tab to arrange them here.</p>
      ) : (
        <ol aria-label={title} className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {media.map((item, index) => (
            <li key={item.id} className={`min-w-0 overflow-hidden rounded-xl border border-white/15 bg-black/20 ${index >= 10 ? "opacity-60" : ""}`}>
              {isImage(item) ? (
                <img src={item.view_url} alt={item.original_filename} className="aspect-video w-full object-cover" />
              ) : (
                <video src={item.view_url} controls preload="metadata" className="aspect-video w-full object-contain" />
              )}
              <div className="p-2">
                <p className="text-xs font-medium text-white/70">{index + 1}{website && index === 0 ? " · Cover" : index >= 10 ? " · Not included" : ""}</p>
                <p className="mt-1 truncate text-xs" title={item.original_filename}>{item.original_filename}</p>
                <div className="mt-2 flex gap-2">
                  <button type="button" aria-label={`Move ${item.original_filename} earlier in ${title}`} disabled={disabled || index === 0} onClick={() => move(index, -1)} className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-30">
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button type="button" aria-label={`Move ${item.original_filename} later in ${title}`} disabled={disabled || index === media.length - 1} onClick={() => move(index, 1)} className="inline-flex min-h-10 flex-1 items-center justify-center rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-30">
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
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
    llm_instructions: page?.llm_instructions ?? "",
    slug: page?.slug ?? cleanSlug(fallbackTitle),
    title: page?.title ?? fallbackTitle,
    event_type: page?.event_type ?? "",
    services_provided: (page?.services_provided ?? []).join(", "),
    equipment_used: page?.equipment_used ?? "",
    summary: page?.summary ?? "",
    quote_cta: page?.quote_cta ?? "Request a quote for your event",
    media_upload_ids: page?.media_upload_ids ?? [],
    social_posts: page?.social_posts ?? defaultSocialPosts,
    is_published: Boolean(page?.is_published),
  };
}

function fieldClass() {
  return "mt-1 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45";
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

  return posts;
}

export default function MediaMarketingShow() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const { jobs: compressionJobs, startTracking } = useCompressionJobs();
  const [activeTab, setActiveTab] = useState<Tab>("marketing");
  const [show, setShow] = useState<ShowResponse | null>(null);
  const [eventPage, setEventPage] = useState<EventPage | null>(null);
  const [form, setForm] = useState<MarketingForm | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [startingAi, setStartingAi] = useState(false);
  const [aiJob, setAiJob] = useState<LlmJob | null>(null);
  const [checkingAi, setCheckingAi] = useState(true);
  const refiningWithAi = startingAi || checkingAi || aiJob?.status === "queued" || aiJob?.status === "running";
  const [uploading, setUploading] = useState(false);
  const [updatingPublicMediaId, setUpdatingPublicMediaId] = useState<string | null>(null);
  const [updatingSocialMediaId, setUpdatingSocialMediaId] = useState<string | null>(null);
  const [deletingMediaId, setDeletingMediaId] = useState<string | null>(null);
  const [compressingMediaId, setCompressingMediaId] = useState<string | null>(null);
  const [compressingShowMedia, setCompressingShowMedia] = useState(false);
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
    if (!id || authLoading || !user) return;
    let cancelled = false;
    let timer: number;
    setCheckingAi(true);
    setAiJob(null);
    async function discover() {
      try {
        const res = await fetch(`/api/shows/${id}/event-page/llm-jobs/latest?type=event_page_finalize`, { credentials: "include" });
        if (!res.ok) throw new Error("status_unavailable");
        const data = await res.json();
        if (!cancelled) {
          if (data.llm_job?.status === "completed") await loadData();
          if (cancelled) return;
          setAiJob(data.llm_job ?? null);
          setCheckingAi(false);
        }
      } catch {
        if (!cancelled) timer = window.setTimeout(() => void discover(), 5000);
      }
    }
    void discover();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [id, authLoading, user, loadData]);

  useEffect(() => {
    if (!id || !aiJob || (aiJob.status !== "queued" && aiJob.status !== "running")) return;
    let cancelled = false;
    let timer: number;
    const jobId = aiJob.id;
    async function poll() {
      try {
        const res = await fetch(`/api/shows/${id}/event-page/llm-jobs/${jobId}`, { credentials: "include" });
        if (!res.ok) throw new Error("status_unavailable");
        const data = await res.json();
        if (cancelled) return;
        const job = data.llm_job as LlmJob;
        if (job.status === "completed" || job.status === "failed") {
          setAiJob(job);
          await loadData();
          return;
        }
      } catch {
        // The server keeps working while offline. Retry until the user returns.
      }
      if (!cancelled) timer = window.setTimeout(() => void poll(), 3000);
    }
    void poll();
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [id, aiJob, loadData]);

  useEffect(() => {
    if (!savedMessage) return;
    const timer = window.setTimeout(() => setSavedMessage(null), 3500);
    return () => window.clearTimeout(timer);
  }, [savedMessage]);

  const mediaUploads = show?.media_uploads ?? [];
  const websiteMedia = orderedApprovedMedia(mediaUploads, "is_public_approved", form?.media_upload_ids ?? []);
  const socialMedia = orderedApprovedMedia(mediaUploads, "is_social_approved", form?.social_posts[0]?.photo_ids ?? []);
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

  async function togglePublicApproval(media: MediaUpload) {
    if (!id || updatingPublicMediaId) return;
    setUpdatingPublicMediaId(media.id);
    setError(null);
    try {
      const res = await fetch(`/api/shows/${id}/media/${media.id}/public`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_public_approved: !media.is_public_approved }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.media)) {
        setError(data.error ? `Could not update media: ${data.error}` : "Could not update media visibility.");
        return;
      }
      setShow((current) => current ? { ...current, media_uploads: data.media } : current);
      if (media.is_public_approved) {
        const affectedIds = new Set(data.media.filter((item: MediaUpload) => !item.is_public_approved).map((item: MediaUpload) => item.id));
        setForm((current) => current ? {
          ...current,
          media_upload_ids: current.media_upload_ids.filter((mediaId) => !affectedIds.has(mediaId)),
        } : current);
      }
    } catch {
      setError("Unable to update media visibility.");
    } finally {
      setUpdatingPublicMediaId(null);
    }
  }

  async function toggleSocialApproval(media: MediaUpload) {
    if (!id || updatingSocialMediaId) return;
    setUpdatingSocialMediaId(media.id);
    setError(null);
    try {
      const res = await fetch(`/api/shows/${id}/media/${media.id}/social`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_social_approved: !media.is_social_approved }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.media)) {
        setError(data.error ? `Could not update media: ${data.error}` : "Could not update social-media approval.");
        return;
      }
      setShow((current) => current ? { ...current, media_uploads: data.media } : current);
    } catch {
      setError("Unable to update social-media approval.");
    } finally {
      setUpdatingSocialMediaId(null);
    }
  }

  async function deleteMedia(media: MediaUpload) {
    if (!id || deletingMediaId) return;
    const confirmed = window.confirm(`Permanently delete "${media.original_filename}"? This cannot be undone.`);
    if (!confirmed) return;

    setDeletingMediaId(media.id);
    setError(null);
    try {
      const res = await fetch(`/api/shows/${id}/media/${media.id}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "DELETE MEDIA" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ? `Could not delete media: ${data.error}` : "Could not delete media.");
        return;
      }
      setSavedMessage("Media deleted.");
      await loadData();
    } catch {
      setError("Unable to delete media.");
    } finally {
      setDeletingMediaId(null);
    }
  }

  async function startMediaCompression(media?: MediaUpload) {
    if (!id || compressingMediaId || compressingShowMedia) return;
    if (media) setCompressingMediaId(media.id);
    else setCompressingShowMedia(true);
    setError(null);
    try {
      const url = media
        ? `/api/shows/${id}/media/${media.id}/compress`
        : `/api/shows/${id}/media/compress`;
      const res = await fetch(url, { method: "POST", credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(typeof data.message === "string" ? data.message : `Could not compress media${data.error ? `: ${data.error}` : "."}`);
        return;
      }
      const job = data.compression_job as CompressionJob | undefined;
      if (job?.id) {
        startTracking(job);
        setSavedMessage(`Compression queued for ${job.total} file${job.total === 1 ? "" : "s"}.`);
      } else {
        setSavedMessage("Media compression completed.");
        await loadData();
      }
    } catch {
      setError("Unable to start media compression.");
    } finally {
      setCompressingMediaId(null);
      setCompressingShowMedia(false);
    }
  }

  useEffect(() => {
    if (!id) return;
    const finishedForShow = compressionJobs.some((job) => (
      (job.status === "completed" || job.status === "failed")
      && (job.media ?? []).some((media) => media.show_id === id)
    ));
    if (finishedForShow) void loadData();
  }, [compressionJobs, id, loadData]);

  function exportMarketingJson() {
    if (!form || !show) return;

    const payload: MarketingJson = {
      version: 1,
      exported_at: new Date().toISOString(),
      show_id: show.id,
      show_title: titleForShow(show),
      llm_instructions: form.llm_instructions,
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
          llm_instructions: typeof parsed.llm_instructions === "string" ? parsed.llm_instructions : current.llm_instructions,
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
    if (!id || !form || refiningWithAi || unpublishing) return;
    if (!form.title.trim()) {
      setError("Marketing headline is required.");
      return;
    }

    setSaving(true);
    setError(null);
    setSavedMessage(null);

    try {
      const publicMediaIds = websiteMedia.map((media) => media.id).slice(0, 10);
      const socialMediaIds = socialMedia.map((media) => media.id).slice(0, 10);
      const eventPageRes = await fetch(`/api/shows/${id}/event-page`, {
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
          llm_instructions: form.llm_instructions,
          quote_cta: form.quote_cta,
          media_upload_ids: publicMediaIds,
          social_posts: form.social_posts.map((post) => ({
            ...post,
            photo_ids: socialMediaIds,
          })),
          is_published: publish || form.is_published,
        }),
      });

      const pageData = await eventPageRes.json().catch(() => ({}));
      if (!eventPageRes.ok || !pageData.event_page) {
        setError(pageData.error ? `Could not save marketing: ${pageData.error}` : "Could not save marketing.");
        return;
      }

      const nextPage = pageData.event_page as EventPage;
      setEventPage(nextPage);
      const selectedMediaIds = new Set(nextPage.media_upload_ids);
      setShow((current) => current ? {
        ...current,
        media_uploads: (current.media_uploads ?? []).map((media) => (
          selectedMediaIds.has(media.id) ? { ...media, is_public_approved: true } : media
        )),
      } : current);
      setForm((current) => current ? formFromData(show as ShowResponse, nextPage) : current);
      setSavedMessage(publish ? "Marketing saved and published." : "Marketing saved.");
    } catch {
      setError("Unable to save marketing.");
    } finally {
      setSaving(false);
    }
  }

  async function unpublishMarketing() {
    if (!id || !eventPage?.is_published || saving || refiningWithAi || unpublishing) return;
    setUnpublishing(true);
    setError(null);
    setSavedMessage(null);
    try {
      const res = await fetch(`/api/shows/${id}/event-page/unpublish`, {
        method: "POST",
        credentials: "include",
      });
      if (!res.ok) {
        setError("Could not unpublish the event page. Please try again.");
        return;
      }
      setEventPage((current) => current ? { ...current, is_published: false } : current);
      setForm((current) => current ? { ...current, is_published: false } : current);
      setSavedMessage("Event page unpublished. Your draft is saved.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setUnpublishing(false);
    }
  }

  async function refineMarketingWithAi() {
    if (!id || !form || !show || refiningWithAi || unpublishing) return;
    if (!form.title.trim()) {
      setError("Add a marketing headline before refining with AI.");
      return;
    }

    setStartingAi(true);
    setError(null);
    setSavedMessage(null);

    try {
      const publicMediaIds = websiteMedia.map((media) => media.id).slice(0, 10);
      const socialMediaIds = socialMedia.map((media) => media.id).slice(0, 10);
      const res = await fetch(`/api/shows/${id}/event-page/finalize`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          services_provided: parseCommaList(form.services_provided),
          media_upload_ids: publicMediaIds,
          social_posts: form.social_posts.map((post) => ({ ...post, photo_ids: socialMediaIds })),
          llm_instructions: form.llm_instructions,
          is_published: false,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status !== 202 || !data.llm_job) {
        setError(data.error ? `Could not start AI refinement: ${data.error}` : "Could not start AI refinement.");
        return;
      }

      setAiJob(data.llm_job as LlmJob);
      setSavedMessage("AI refinement started. You can leave and return later.");
    } catch {
      setError("Could not confirm AI refinement started. Return to this page to check its status.");
    } finally {
      setStartingAi(false);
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
                  <>
                    <Link
                      to={`/events/${eventPage.slug}`}
                      target="_blank"
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 transition hover:border-white/40 hover:text-white"
                    >
                      <ExternalLink className="h-4 w-4" />
                      View public page
                    </Link>
                    <button
                      type="button"
                      onClick={() => void unpublishMarketing()}
                      disabled={saving || refiningWithAi || unpublishing}
                      className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {unpublishing ? <Loader2 className="h-4 w-4 animate-spin" /> : <EyeOff className="h-4 w-4" />}
                      Unpublish
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void saveMarketing(false)}
                  disabled={saving || refiningWithAi || unpublishing}
                  className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => void saveMarketing(true)}
                  disabled={saving || refiningWithAi || unpublishing}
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
                    <h2 className="text-lg font-semibold">Services & Page Copy</h2>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void refineMarketingWithAi()}
                        disabled={saving || refiningWithAi || unpublishing}
                        className="inline-flex items-center justify-center gap-2 rounded-xl border border-violet-300/30 bg-violet-500/15 px-3 py-2 text-sm font-medium text-violet-100 transition hover:border-violet-200/60 hover:bg-violet-500/25 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {refiningWithAi ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                        {refiningWithAi ? "Refining with AI..." : "Refine with AI"}
                      </button>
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
                  {refiningWithAi && (
                    <p role="status" className="mt-3 text-sm text-violet-100">AI refinement can take a long time. You can leave this page and return later; the draft is saved automatically when finished.</p>
                  )}
                  {aiJob?.status === "failed" && <p role="alert" className="mt-3 text-sm text-red-100">AI refinement failed{aiJob.error ? `: ${aiJob.error}` : "."} Your saved draft is available to retry.</p>}
                  {aiJob?.status === "completed" && <p role="status" className="mt-3 text-sm text-green-100">AI refinement complete. Review the saved draft before publishing.</p>}
                  <fieldset disabled={refiningWithAi || saving} className="mt-4 grid min-w-0 gap-4 md:grid-cols-2">
                    <label className="text-sm text-white/75 md:col-span-2">
                      AI instructions (private)
                      <textarea aria-label="AI instructions (private)" value={form.llm_instructions} onChange={(event) => updateForm("llm_instructions", event.target.value)} rows={4} maxLength={4000} className={fieldClass()} placeholder="Tell the AI what to emphasize, avoid, or change." />
                      <span className="mt-1 block text-xs text-white/55">Saved for the AI. These instructions are not displayed on the public page.</span>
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
                      <select
                        value={marketingServiceSelectValue(form.services_provided)}
                        onChange={(event) => updateForm("services_provided", event.target.value === "other" ? "" : event.target.value)}
                        className={fieldClass()}
                      >
                        {marketingServiceOptions.map((option) => (
                          <option key={option} value={option}>{option}</option>
                        ))}
                        <option value="other">Other</option>
                      </select>
                      {marketingServiceSelectValue(form.services_provided) === "other" && (
                        <input
                          value={form.services_provided}
                          onChange={(event) => updateForm("services_provided", event.target.value)}
                          className={fieldClass()}
                          placeholder="Enter another service"
                        />
                      )}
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
                  </fieldset>
                </div>

                <MediaOrderEditor
                  title="Website media order"
                  media={websiteMedia}
                  website
                  disabled={saving || refiningWithAi || unpublishing}
                  onChange={(ids) => updateForm("media_upload_ids", ids)}
                />
                {form.social_posts.length > 0 && (
                  <MediaOrderEditor
                    title="Social media order"
                    media={socialMedia}
                    disabled={saving || refiningWithAi || unpublishing}
                    onChange={(ids) => setForm((current) => current ? {
                      ...current,
                      social_posts: current.social_posts.map((post) => ({ ...post, photo_ids: ids })),
                    } : current)}
                  />
                )}

                <div className="rounded-xl border border-white/15 bg-white/10 p-4 md:rounded-2xl md:p-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold">Social Media Copy</h2>
                      <p className="mt-1 text-sm text-white/55">Each post includes approved social media in the order above, up to 10 distinct images or videos.</p>
                    </div>
                    <button type="button" onClick={addSocialPost} className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 hover:border-white/40 hover:text-white">
                      <Plus className="h-4 w-4" />
                      Add post
                    </button>
                  </div>
                  <div className="mt-4 space-y-4">
                    {form.social_posts.map((post, index) => (
                      <article key={index} className="rounded-xl border border-white/15 bg-black/20 p-3">
                        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
                          <label className="text-sm text-white/75">
                            Platform
                            <select value={post.platform} onChange={(event) => {
                              const platform = event.target.value;
                              updateSocialPost(index, { platform, post_type: postTypesForPlatform(platform)[0] ?? "" });
                            }} className={fieldClass()}>
                              <option value="" disabled>Select platform</option>
                              {post.platform && !postTypesForPlatform(post.platform).length && (
                                <option value={post.platform} disabled>{post.platform} (saved platform)</option>
                              )}
                              {socialPlatformOptions.map(({ platform }) => (
                                <option key={platform} value={platform}>{platform}</option>
                              ))}
                            </select>
                          </label>
                          <label className="text-sm text-white/75">
                            Post type
                            <select value={post.post_type} onChange={(event) => updateSocialPost(index, { post_type: event.target.value })} disabled={!postTypesForPlatform(post.platform).length} className={fieldClass()}>
                              <option value="" disabled>{post.platform ? "Select post type" : "Select a platform first"}</option>
                              {post.post_type && !postTypesForPlatform(post.platform).includes(post.post_type) && (
                                <option value={post.post_type} disabled>{post.post_type} (saved post type)</option>
                              )}
                              {postTypesForPlatform(post.platform).map((postType) => (
                                <option key={postType} value={postType}>{postType}</option>
                              ))}
                            </select>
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
                    <p className="mt-1 text-sm text-white/55">Choose website and social-media approval independently for each image or video.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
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
                    <button
                      type="button"
                      onClick={() => void startMediaCompression()}
                      disabled={compressingShowMedia || mediaUploads.length === 0}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 transition hover:border-white/40 hover:text-white disabled:opacity-50"
                    >
                      {compressingShowMedia ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
                      Compress all
                    </button>
                  </div>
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
                          <button
                            type="button"
                            onClick={() => void startMediaCompression(media)}
                            disabled={Boolean(compressingMediaId) || compressingShowMedia || !(isImage(media) || isVideo(media))}
                            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white/70 transition hover:border-white/35 disabled:opacity-50"
                          >
                            {compressingMediaId === media.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
                            Compress media
                          </button>
                          <button
                            type="button"
                            onClick={() => void togglePublicApproval(media)}
                            disabled={Boolean(updatingPublicMediaId)}
                            className={`mt-3 inline-flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition disabled:opacity-50 ${media.is_public_approved ? "border-emerald-300/30 bg-emerald-500/15 text-emerald-100" : "border-white/15 bg-white/5 text-white/65 hover:border-white/35"}`}
                          >
                            {updatingPublicMediaId === media.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : media.is_public_approved ? (
                              <Eye className="h-4 w-4" />
                            ) : (
                              <EyeOff className="h-4 w-4" />
                            )}
                            {media.is_public_approved ? "Approved for public viewing" : "Not approved for public viewing"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleSocialApproval(media)}
                            disabled={Boolean(updatingSocialMediaId)}
                            className={`mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition disabled:opacity-50 ${media.is_social_approved ? "border-sky-300/30 bg-sky-500/15 text-sky-100" : "border-white/15 bg-white/5 text-white/65 hover:border-white/35"}`}
                          >
                            {updatingSocialMediaId === media.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" />
                            ) : media.is_social_approved ? (
                              <Megaphone className="h-4 w-4" />
                            ) : (
                              <EyeOff className="h-4 w-4" />
                            )}
                            {media.is_social_approved ? "Approved for social media" : "Not approved for social media"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteMedia(media)}
                            disabled={Boolean(deletingMediaId)}
                            className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg border border-red-300/25 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-100 transition hover:border-red-300/50 hover:bg-red-500/20 disabled:opacity-50"
                          >
                            {deletingMediaId === media.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                            Delete media
                          </button>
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
