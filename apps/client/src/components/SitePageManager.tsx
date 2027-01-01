import { useEffect, useState } from "react";
import { useAuth } from "../AuthContext";
import type { SitePage, SiteMedia } from "./ManagedSitePage";
type PageSummary = {
  id: string;
  path: string;
  title: string;
  kind: string;
  is_published: boolean;
};
type LibraryImage = {
  id: string;
  show_id: string;
  show_title: string;
  original_filename: string;
};
const field =
  "block w-full rounded-lg border border-white/20 bg-black/60 p-2 text-white";
export function emptySitePage(kind: string): SitePage {
  return {
    path:
      kind === "home"
        ? "/"
        : kind === "about"
          ? "/about"
          : kind === "article"
            ? "/learn/your-article"
            : "/services/your-service",
    kind,
    title: "",
    description: "",
    intro: "",
    sections: [],
    faqs: [],
    testimonials: [],
    media: [],
    featured_event_ids: [],
    related_paths: [],
    is_published: false,
  };
}
export default function SitePageManager({
  kinds = ["about"],
  allowCreate = false,
}: {
  kinds?: string[];
  allowCreate?: boolean;
}) {
  const { user } = useAuth();
  const [pages, setPages] = useState<PageSummary[]>([]);
  const [draft, setDraft] = useState<SitePage | null>(null);
  const [library, setLibrary] = useState<LibraryImage[]>([]);
  const [search, setSearch] = useState("");
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [events, setEvents] = useState<{ id: string; title: string }[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function request(url: string, options?: RequestInit) {
    const response = await fetch(url, {
      ...options,
      credentials: "include",
      headers: { "Content-Type": "application/json", ...options?.headers },
    });
    const data = await response.json();
    if (!response.ok) throw Error(data.error || "Request failed");
    return data;
  }
  async function loadPages() {
    const data = await request("/api/site-content/admin/pages");
    setPages(Array.isArray(data.pages) ? data.pages : []);
  }
  useEffect(() => {
    if (user?.is_master) {
      void loadPages().catch((error) => setMessage(error.message));
      void request("/api/event-pages")
        .then((data) => setEvents(data.event_pages || []))
        .catch(() => {});
    }
  }, [user?.is_master]);
  if (!user?.is_master) return null;
  async function open(id: string) {
    try {
      setMessage("");
      setDraft(
        (await request(`/api/site-content/admin/pages/${id}`)).page || null,
      );
    } catch (error) {
      setMessage(String(error));
    }
  }
  async function images(offset = 0) {
    try {
      const data = await request(
        `/api/site-content/admin/media?search=${encodeURIComponent(search)}&offset=${offset}`,
      );
      setLibrary((current) =>
        offset ? [...current, ...(data.media || [])] : data.media || [],
      );
      setNextOffset(data.next_offset);
    } catch (error) {
      setMessage(String(error));
    }
  }
  async function save() {
    if (!draft) return;
    setBusy(true);
    try {
      const data = await request(
        `/api/site-content/admin/pages${draft.id ? `/${draft.id}` : ""}`,
        { method: draft.id ? "PUT" : "POST", body: JSON.stringify(draft) },
      );
      await loadPages();
      await open(data.id);
      setMessage("Page saved. Published changes are available immediately.");
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  const update = (change: Partial<SitePage>) =>
    setDraft((current) => (current ? { ...current, ...change } : current));
  function changeImage(index: number, change: Partial<SiteMedia>) {
    if (!draft) return;
    update({
      media: draft.media.map((item, i) =>
        i === index
          ? { ...item, ...change }
          : change.role === "hero"
            ? { ...item, role: "gallery" }
            : item,
      ),
    });
  }
  function moveImage(index: number, delta: number) {
    if (!draft) return;
    const media = [...draft.media];
    [media[index], media[index + delta]] = [media[index + delta], media[index]];
    update({ media });
  }
  return (
    <section className="my-8 rounded-2xl border border-white/20 p-5">
      <h2 className="text-2xl">Website content</h2>
      <p>
        Edit copy and choose existing event photographs. Selecting and
        publishing a photo makes it public on this page.
      </p>
      <div className="my-4 flex flex-wrap gap-3">
        {pages
          .filter((page) => kinds.includes(page.kind))
          .map((page) => (
            <button
              className="rounded-lg border border-white/30 p-2"
              key={page.id}
              onClick={() => void open(page.id)}
            >
              {page.title} · {page.is_published ? "Published" : "Draft"}
            </button>
          ))}
        {allowCreate && (
          <button
            onClick={() => {
              setDraft(emptySitePage(kinds[0]));
              setMessage("");
            }}
          >
            New page
          </button>
        )}
      </div>
      {message && (
        <p role="status" className="my-3">
          {message}
        </p>
      )}
      {draft && (
        <div className="space-y-4">
          <label>
            Page title
            <input
              className={field}
              value={draft.title}
              onChange={(event) => update({ title: event.target.value })}
            />
          </label>
          <label>
            Public path
            <input
              className={field}
              value={draft.path}
              onChange={(event) => update({ path: event.target.value })}
            />
          </label>
          <label>
            Page type
            <select
              className={field}
              value={draft.kind}
              onChange={(event) => update({ kind: event.target.value })}
            >
              {kinds.map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
            </select>
          </label>
          <label>
            SEO description
            <textarea
              className={field}
              value={draft.description}
              onChange={(event) => update({ description: event.target.value })}
            />
          </label>
          <label>
            Introduction
            <textarea
              className={field}
              rows={4}
              value={draft.intro}
              onChange={(event) => update({ intro: event.target.value })}
            />
          </label>
          {draft.ai_status && (
            <section className="rounded-xl border border-white/20 p-4">
              <h3>Article generation: {draft.ai_status}</h3>
              {draft.ai_prompt && (
                <p className="whitespace-pre-wrap">{draft.ai_prompt}</p>
              )}
              {draft.ai_error && <p role="alert">{draft.ai_error}</p>}
              {draft.ai_status === "queued" || draft.ai_status === "running" ? (
                <button onClick={() => draft.id && void open(draft.id)}>
                  Refresh generation status
                </button>
              ) : null}
              {draft.ai_result && (
                <>
                  <pre className="overflow-auto whitespace-pre-wrap">
                    {JSON.stringify(draft.ai_result, null, 2)}
                  </pre>
                  <button
                    onClick={() =>
                      update({ ...draft.ai_result, is_published: false })
                    }
                  >
                    Use generated text for review
                  </button>
                </>
              )}
            </section>
          )}
          <h3>Content sections</h3>
          {draft.sections.map((section, index) => (
            <div className="space-y-2 border border-white/20 p-3" key={index}>
              <label>
                Heading
                <input
                  className={field}
                  value={section.heading}
                  onChange={(event) =>
                    update({
                      sections: draft.sections.map((item, i) =>
                        i === index
                          ? { ...item, heading: event.target.value }
                          : item,
                      ),
                    })
                  }
                />
              </label>
              <label>
                Body
                <textarea
                  className={field}
                  rows={5}
                  value={section.body}
                  onChange={(event) =>
                    update({
                      sections: draft.sections.map((item, i) =>
                        i === index
                          ? { ...item, body: event.target.value }
                          : item,
                      ),
                    })
                  }
                />
              </label>
              <button
                onClick={() =>
                  update({
                    sections: draft.sections.filter((_, i) => i !== index),
                  })
                }
              >
                Remove section
              </button>
            </div>
          ))}
          <button
            onClick={() =>
              update({
                sections: [...draft.sections, { heading: "", body: "" }],
              })
            }
          >
            Add section
          </button>
          <h3>Frequently asked questions</h3>
          {draft.faqs.map((faq, index) => (
            <div key={index}>
              <input
                aria-label="Question"
                className={field}
                value={faq.question}
                onChange={(event) =>
                  update({
                    faqs: draft.faqs.map((item, i) =>
                      i === index
                        ? { ...item, question: event.target.value }
                        : item,
                    ),
                  })
                }
              />
              <textarea
                aria-label="Answer"
                className={field}
                value={faq.answer}
                onChange={(event) =>
                  update({
                    faqs: draft.faqs.map((item, i) =>
                      i === index
                        ? { ...item, answer: event.target.value }
                        : item,
                    ),
                  })
                }
              />
              <button
                onClick={() =>
                  update({ faqs: draft.faqs.filter((_, i) => i !== index) })
                }
              >
                Remove question
              </button>
            </div>
          ))}
          <button
            onClick={() =>
              update({ faqs: [...draft.faqs, { question: "", answer: "" }] })
            }
          >
            Add question
          </button>
          <h3>Testimonials supplied by clients</h3>
          {draft.testimonials.map((item, index) => (
            <div key={index}>
              <textarea
                aria-label="Client quote"
                className={field}
                value={item.quote}
                onChange={(event) =>
                  update({
                    testimonials: draft.testimonials.map((value, i) =>
                      i === index
                        ? { ...value, quote: event.target.value }
                        : value,
                    ),
                  })
                }
              />
              <input
                aria-label="Attribution"
                className={field}
                value={item.attribution}
                onChange={(event) =>
                  update({
                    testimonials: draft.testimonials.map((value, i) =>
                      i === index
                        ? { ...value, attribution: event.target.value }
                        : value,
                    ),
                  })
                }
              />
              <button
                onClick={() =>
                  update({
                    testimonials: draft.testimonials.filter(
                      (_, i) => i !== index,
                    ),
                  })
                }
              >
                Remove testimonial
              </button>
            </div>
          ))}
          <button
            onClick={() =>
              update({
                testimonials: [
                  ...draft.testimonials,
                  { quote: "", attribution: "" },
                ],
              })
            }
          >
            Add testimonial
          </button>
          <h3>Featured events</h3>
          {events.map((event) => (
            <label className="block" key={event.id}>
              <input
                type="checkbox"
                checked={draft.featured_event_ids.includes(event.id)}
                onChange={(e) =>
                  update({
                    featured_event_ids: e.target.checked
                      ? [...draft.featured_event_ids, event.id]
                      : draft.featured_event_ids.filter(
                          (id) => id !== event.id,
                        ),
                  })
                }
              />{" "}
              {event.title}
            </label>
          ))}
          <label>
            Related website links (one path per line)
            <textarea
              className={field}
              value={draft.related_paths.join("\n")}
              onChange={(event) =>
                update({
                  related_paths: event.target.value.split("\n").filter(Boolean),
                })
              }
            />
          </label>
          <h3>Page photographs</h3>
          {draft.media.map((image, index) => (
            <div
              className="rounded-xl border border-white/20 p-3"
              key={image.id}
            >
              <img
                className="h-24 w-36 object-cover"
                alt={image.alt}
                src={
                  image.url ||
                  `/api/shows/${library.find((item) => item.id === image.id)?.show_id}/media/${image.id}/content`
                }
              />
              <label>
                Placement
                <select
                  className={field}
                  value={image.role}
                  onChange={(event) =>
                    changeImage(index, {
                      role: event.target.value as "hero" | "gallery",
                    })
                  }
                >
                  <option value="hero">Hero image</option>
                  <option value="gallery">Gallery</option>
                </select>
              </label>
              <label>
                Alternative text
                <input
                  className={field}
                  value={image.alt}
                  onChange={(event) =>
                    changeImage(index, { alt: event.target.value })
                  }
                />
              </label>
              <label>
                Caption
                <input
                  className={field}
                  value={image.caption}
                  onChange={(event) =>
                    changeImage(index, { caption: event.target.value })
                  }
                />
              </label>
              <div className="flex gap-4">
                <button
                  disabled={index === 0}
                  onClick={() => moveImage(index, -1)}
                >
                  Move up
                </button>
                <button
                  disabled={index === draft.media.length - 1}
                  onClick={() => moveImage(index, 1)}
                >
                  Move down
                </button>
                <button
                  onClick={() =>
                    update({
                      media: draft.media.filter((item) => item.id !== image.id),
                    })
                  }
                >
                  Remove photograph
                </button>
              </div>
            </div>
          ))}
          <div className="flex gap-3">
            <label>
              Search event photographs
              <input
                className={field}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <button onClick={() => void images()}>Browse photographs</button>
          </div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {library.map((image) => (
              <button
                disabled={draft.media.some((item) => item.id === image.id)}
                key={image.id}
                onClick={() =>
                  update({
                    media: [
                      ...draft.media,
                      {
                        id: image.id,
                        role: draft.media.length ? "gallery" : "hero",
                        alt: image.show_title || image.original_filename,
                        caption: "",
                        url: `/api/shows/${image.show_id}/media/${image.id}/content`,
                      },
                    ],
                  })
                }
              >
                <img
                  className="h-24 w-full object-cover"
                  alt={image.original_filename}
                  src={`/api/shows/${image.show_id}/media/${image.id}/content`}
                />
                {image.show_title}: {image.original_filename}
              </button>
            ))}
          </div>
          {nextOffset !== null && (
            <button onClick={() => void images(nextOffset)}>
              More photographs
            </button>
          )}
          <label className="block">
            <input
              type="checkbox"
              checked={draft.is_published}
              onChange={(event) =>
                update({ is_published: event.target.checked })
              }
            />{" "}
            Publish this page
          </label>
          <button
            className="rounded-xl bg-white px-4 py-2 text-black"
            disabled={busy}
            onClick={() => void save()}
          >
            {busy ? "Saving…" : "Save page"}
          </button>
        </div>
      )}
    </section>
  );
}
