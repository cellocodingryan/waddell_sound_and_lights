import { readFile } from "node:fs/promises";
import path from "node:path";
import { pool } from "../db/pool.js";
import { render } from "../seo/publicHtml.js";
import { loadPage } from "./siteContent.js";
export const escapeHtml = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
export function pageHtml(page) {
  const e = escapeHtml;
  return `<main><h1>${e(page.title)}</h1><p>${e(page.intro)}</p>${page.media.map((image) => `<figure><img src="${e(image.url)}" alt="${e(image.alt)}"><figcaption>${e(image.caption)}</figcaption></figure>`).join("")}${page.sections.map((section) => `<section><h2>${e(section.heading)}</h2><p>${e(section.body)}</p></section>`).join("")}${page.faqs.map((faq) => `<section><h2>${e(faq.question)}</h2><p>${e(faq.answer)}</p></section>`).join("")}${page.testimonials.map((item) => `<blockquote>${e(item.quote)}<cite>${e(item.attribution)}</cite></blockquote>`).join("")}${page.featured_events.map((event) => `<a href="/events/${e(event.slug)}">${e(event.title)}</a>`).join("")}${page.related_paths.map((link) => `<a href="${e(link)}">${e(link.split("/").at(-1).replaceAll("-", " "))}</a>`).join("")}<a href="/packages">Production packages</a><a href="/request-quote">Request a quote</a></main>`;
}
export function createSiteContentHtmlMiddleware({ dist, siteUrl, db = pool }) {
  let template;
  const origin = new URL(siteUrl).origin;
  return async (req, res, next) => {
    if (
      !["GET", "HEAD"].includes(req.method) ||
      !/^\/(?:learn|about|services\/[^/]+|event-types\/[^/]+|learn\/[^/]+)\/?$/i.test(
        req.path,
      )
    )
      return next();
    try {
      const pathname = req.path.toLowerCase().replace(/\/$/, "");
      const legacy = {
        "/learn/concert-sound-clarity-fullness":
          "/learn/pa-system-size-for-events",
        "/learn/corporate-event-audio-clarity":
          "/learn/professional-event-production",
      };
      if (legacy[pathname]) return res.redirect(301, legacy[pathname]);
      if (pathname === "/learn") {
        const { rows } = await db.query(
          "select path,title,description from site_pages where kind='article' and is_published order by title",
        );
        template ||= await readFile(path.join(dist, "index.html"), "utf8");
        res.set({
          "Cache-Control": "no-cache",
          Link: `<${origin}/learn>; rel="canonical"`,
        });
        return res
          .type("html")
          .send(
            render(template, {
              title:
                "Event Production Resource Center | Waddell Sound & Lights",
              description:
                "Planning guides for people hiring event sound, lighting and audiovisual production.",
              canonical: origin + "/learn",
              content: `<main><h1>Event production resource center</h1>${rows.map((article) => `<article><h2><a href="${escapeHtml(article.path)}">${escapeHtml(article.title)}</a></h2><p>${escapeHtml(article.description)}</p></article>`).join("")}<a href="/request-quote">Request a quote</a></main>`,
            }),
          );
      }
      const page = await loadPage(db, "path=$1", [pathname]);
      if (!page) {
        if (pathname === "/services/sound-company-frederick-md") return next();
        template ||= await readFile(path.join(dist, "index.html"), "utf8");
        res.set("X-Robots-Tag", "noindex, nofollow");
        return res
          .status(404)
          .type("html")
          .send(
            render(template, {
              title: "Page not found",
              description: "This page is unavailable.",
              content: "<main><h1>Page not found</h1></main>",
              noindex: true,
            }),
          );
      }
      template ||= await readFile(path.join(dist, "index.html"), "utf8");
      res.set("Cache-Control", "no-cache");
      if (!page.is_published) {
        res.set("X-Robots-Tag", "noindex, nofollow");
        return res
          .status(404)
          .type("html")
          .send(
            render(template, {
              title: "Page not found",
              description: "This page is unavailable.",
              content: "<main><h1>Page not found</h1></main>",
              noindex: true,
            }),
          );
      }
      if (req.path !== page.path) return res.redirect(301, page.path);
      const canonical = origin + page.path;
      res.set("Link", `<${canonical}>; rel="canonical"`);
      return res
        .type("html")
        .send(
          render(template, {
            title: `${page.title} | Waddell Sound & Lights`,
            description: page.description,
            canonical,
            content: pageHtml(page),
          }),
        );
    } catch (error) {
      res.set({ "X-Robots-Tag": "noindex, nofollow", "Retry-After": "60" });
      next(error);
    }
  };
}
