export function instagramConfig() {
  const version = String(process.env.INSTAGRAM_API_VERSION || "v27.0").trim();
  const loginMethod = String(process.env.INSTAGRAM_LOGIN_METHOD || "unified").trim();
  let publicOrigin;
  try {
    const url = new URL(process.env.PUBLIC_SITE_URL);
    if (url.protocol === "https:" && !url.username && !url.password) publicOrigin = url.origin;
  } catch { /* Publishing needs an explicit public HTTPS URL. */ }
  return {
    version, loginMethod, publicOrigin,
    host: "graph.facebook.com", configured: false,
  };
}

export function validateInstagramPost(post, media) {
  if (String(post.platform).trim().toLowerCase() !== "instagram") throw new Error("Choose an Instagram post.");
  if (!["Feed caption", "Carousel", "Reel"].includes(post.post_type)) {
    throw new Error("Choose Post, Carousel, or Reel for Instagram publishing.");
  }
  if (!media.length || media.length > 10) throw new Error("Select between 1 and 10 approved media files.");
  if (Array.from(post.body || "").length > 2200) throw new Error("Instagram captions must be 2,200 characters or fewer.");
  if (post.post_type === "Carousel" && media.length < 2) throw new Error("A carousel needs at least two media files.");
  if (post.post_type === "Reel" && (media.length !== 1 || !media[0].mime_type?.startsWith("video/"))) {
    throw new Error("A Reel needs exactly one video. Adjust the approved social media selection first.");
  }
  for (const item of media) {
    if (item.mime_type !== "image/jpeg" && !["video/mp4", "video/quicktime"].includes(item.mime_type)) {
      throw new Error("Instagram requires JPEG photos or MP4/MOV videos. Use a compatible compressed version.");
    }
    if (item.mime_type === "image/jpeg" && Number(item.byte_size) > 8 * 1024 * 1024) {
      throw new Error("Instagram photos must be 8 MB or smaller. Compress the selected photo first.");
    }
  }
}

export function createInstagramApi(config, fetchImpl = fetch) {
  return async (endpoint, body, options = {}) => {
    const method = options.method || (body ? "POST" : "GET");
    const url = new URL(`https://${config.host}/${config.version}/${endpoint}`);
    if (method === "GET" && options.fields !== null) url.searchParams.set("fields", options.fields || "status_code");
    for (const [key, value] of Object.entries(options.query || {})) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    let response;
    let data;
    try {
      response = await fetchImpl(url, {
        method,
        headers: { Authorization: `Bearer ${config.accessToken}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(30_000),
      });
      data = await response.json();
      if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("invalid_response");
    } catch {
      // Do not expose fetch errors, URLs, or Meta's raw response; they can contain credentials.
      throw new Error("Could not reach Instagram. Check the connection and try again.");
    }
    if (!response.ok || data.error) {
      const code = Number(data.error?.code);
      const subcode = Number(data.error?.error_subcode);
      const error = new Error(code === 190
        ? "Instagram access expired or is invalid. Reconnect Instagram in Settings."
        : `Instagram rejected the request${Number.isFinite(code) ? ` (code ${code}${Number.isFinite(subcode) ? `/${subcode}` : ""})` : ""}. Check account permissions and media requirements.`);
      error.metaRejected = response.status < 500 && !data.error?.is_transient;
      error.metaCode = code;
      error.metaSubcode = subcode;
      throw error;
    }
    return data;
  };
}

export async function createInstagramContainer({ post, media, mediaUrl, api, accountId, waitUntilReady }) {
  const carousel = media.length > 1;
  const children = [];
  for (const item of media) {
    const video = item.mime_type.startsWith("video/");
    const body = {
      [video ? "video_url" : "image_url"]: mediaUrl(item.id),
      ...(video ? { media_type: carousel ? "VIDEO" : "REELS" } : {}),
      ...(carousel ? { is_carousel_item: true } : { caption: post.body || "" }),
      ...(!carousel && video ? { share_to_feed: true } : {}),
    };
    const container = await api(`${accountId}/media`, body);
    if (!/^\d+$/.test(container.id)) throw new Error("Instagram did not return a media container ID.");
    if (!carousel) return container.id;
    children.push(container.id);
  }
  // Video children must finish processing before Meta accepts a carousel container.
  for (const child of children) await waitUntilReady(child);
  const result = await api(`${accountId}/media`, { media_type: "CAROUSEL", children: children.join(","), caption: post.body || "" });
  if (!/^\d+$/.test(result.id)) throw new Error("Instagram did not return a carousel container ID.");
  return result.id;
}

export async function waitForInstagramContainer(id, api, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (attempt) await sleep(60_000);
    const { status_code: status } = await api(id);
    if (status === "FINISHED") return;
    if (status === "ERROR" || status === "EXPIRED") throw new Error("Instagram could not process the media. Check its format, dimensions, and duration.");
    if (status !== "IN_PROGRESS") throw new Error("Instagram returned an unexpected media status.");
  }
  throw new Error("Instagram took too long to process the media. Check the media and try again.");
}
