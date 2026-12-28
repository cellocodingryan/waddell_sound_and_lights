import { useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import type { Message } from "./messageTypes";
import { decodeEmailBody, emailLinks, isHtmlEmail } from "./emailDisplay";

function emailDocument(html: string, remoteImages: boolean) {
  const clean = DOMPurify.sanitize(html, {
    WHOLE_DOCUMENT: true,
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["form", "input", "button", "textarea", "select", "iframe", "object", "embed", "base", "meta", "link", "video", "audio"],
    FORBID_ATTR: ["srcset", "background", "autofocus"],
  });
  const doc = new DOMParser().parseFromString(clean, "text/html");
  for (const image of doc.querySelectorAll("img")) {
    const src = image.getAttribute("src") || "";
    const embeddedImage = /^data:image\/(?:png|jpeg|gif|webp|avif);base64,[a-z\d+/=\s]+$/i.test(src);
    if (!embeddedImage && !(remoteImages && /^https?:\/\//i.test(src))) {
      image.removeAttribute("src");
      if (!image.alt) image.alt = /^cid:/i.test(src) ? "Inline image unavailable" : "Image blocked";
    }
    image.setAttribute("loading", "lazy");
    image.setAttribute("referrerpolicy", "no-referrer");
  }
  for (const anchor of doc.querySelectorAll("a")) {
    if (!/^(https?:|mailto:|tel:)/i.test(anchor.getAttribute("href") || "")) anchor.removeAttribute("href");
    anchor.setAttribute("target", "_blank");
    anchor.setAttribute("rel", "noopener noreferrer");
  }
  const policy = doc.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = `default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data: ${remoteImages ? "https: http:" : ""}; form-action 'none'; base-uri 'none'`;
  doc.head.prepend(policy);
  const style = doc.createElement("style");
  style.textContent = `html{color-scheme:light;background:#fff;overflow-x:auto}body{margin:0;padding:16px;box-sizing:border-box;font:14px/1.6 Arial,sans-serif;color:#202124;overflow-wrap:anywhere;min-width:0}img{max-width:100%!important;height:auto!important}table{max-width:100%!important}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#1558b0}@media(max-width:600px){body{padding:12px}table,td,div{max-width:100%!important}table{width:100%!important}}`;
  doc.head.append(style);
  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

function PlainText({ body }: { body: string }) {
  return (
    <div className="whitespace-pre-wrap text-sm text-white/85 [overflow-wrap:anywhere]">
      {body.split(/(https?:\/\/[^\s<>"']+)/gi).map((part, index) => {
        if (!/^https?:\/\//i.test(part)) return part;
        const url = part.replace(/[.,;!?)\]]+$/, "");
        return <span key={index}><a href={url} target="_blank" rel="noopener noreferrer" className="text-sky-300 underline">{url}</a>{part.slice(url.length)}</span>;
      })}
    </div>
  );
}

function LinkedMedia({ body }: { body: string }) {
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const media = useMemo(() => emailLinks(body).flatMap((url) => {
    try {
      const path = new URL(url).pathname;
      const type = /\.pdf$/i.test(path) ? "pdf" : /\.(?:png|jpe?g|gif|webp|avif)$/i.test(path) ? "image"
        : /\.(?:mp4|webm|ogv|mov)$/i.test(path) ? "video" : null;
      if (!type) return [];
      return [{ url, type, filename: decodeURIComponent(path.split("/").pop() || "Media") }];
    } catch { return []; }
  }).slice(0, 12), [body]);
  if (!media.length) return null;
  return (
    <section aria-label="Linked media" className="mt-4 space-y-3 border-t border-white/10 pt-4">
      {media.map(({ url, type, filename }) => (
        <details key={url} onToggle={(event) => {
          const isOpen = event.currentTarget.open;
          setOpened((current) => ({ ...current, [url]: isOpen }));
        }} className="min-w-0 rounded-xl border border-white/15 px-3">
          <summary className="min-h-11 cursor-pointer py-3 [overflow-wrap:anywhere]">Preview {filename}</summary>
          <a href={url} target="_blank" rel="noopener noreferrer" className="inline-block py-3 text-sky-300 underline [overflow-wrap:anywhere]">Open {filename}</a>
          {opened[url] && (
            <div className="pb-3">
              {type === "image" && <img src={url} alt={filename} loading="lazy" referrerPolicy="no-referrer" className="max-h-96 max-w-full rounded-lg object-contain" />}
              {type === "video" && <video src={url} controls playsInline preload="metadata" aria-label={filename} className="max-h-96 w-full rounded-lg">Use the link above if your browser cannot preview this video.</video>}
              {type === "pdf" && <iframe title={`PDF: ${filename}`} src={url} sandbox="" referrerPolicy="no-referrer" className="h-[60dvh] min-h-72 w-full rounded-lg border-0 bg-white" />}
            </div>
          )}
        </details>
      ))}
    </section>
  );
}

export default function EmailBody({ message }: { message: Message }) {
  const [remoteImages, setRemoteImages] = useState(false);
  const [plainText, setPlainText] = useState(false);
  const [frameHeight, setFrameHeight] = useState(160);
  const frameObserver = useRef<ResizeObserver | null>(null);
  useEffect(() => () => frameObserver.current?.disconnect(), []);
  function sizeEmailFrame(frame: HTMLIFrameElement) {
    frameObserver.current?.disconnect();
    const content = frame.contentDocument?.body;
    if (!content) return;
    const resize = () => setFrameHeight(Math.max(112, Math.min(content.scrollHeight + 2, Math.max(320, window.innerHeight * 0.7))));
    resize();
    frameObserver.current = new ResizeObserver(resize);
    frameObserver.current.observe(content);
  }
  const body = useMemo(() => decodeEmailBody(message.body), [message.body]);
  const html = isHtmlEmail(body);
  const formatted = useMemo(() => html ? emailDocument(body, remoteImages) : "", [body, html, remoteImages]);
  const text = useMemo(() => html
    ? new DOMParser().parseFromString(DOMPurify.sanitize(body, { FORBID_TAGS: ["style"] }), "text/html").body.textContent || ""
    : body, [body, html]);

  return (
    <div className="min-w-0">
      {html && (
        <div className="mb-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => setPlainText((value) => !value)} className="min-h-11 rounded-xl border border-white/20 px-3 text-xs">
            {plainText ? "Show formatted email" : "Show plain text"}
          </button>
          {!plainText && (
            <button type="button" onClick={() => setRemoteImages((value) => !value)} className="min-h-11 rounded-xl border border-white/20 px-3 text-xs">
              {remoteImages ? "Hide remote images" : "Load remote images"}
            </button>
          )}
        </div>
      )}
      {/* Scripts stay disabled by both sandbox and CSP; parent access only measures content height. */}
      {formatted && !plainText ? (
        <iframe title="Email content" sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" srcDoc={formatted}
          onLoad={event => sizeEmailFrame(event.currentTarget)} style={{ height: frameHeight }} className="w-full min-w-0 rounded-xl border-0 bg-white" />
      ) : <PlainText body={text} />}
      <LinkedMedia body={body} />
    </div>
  );
}
