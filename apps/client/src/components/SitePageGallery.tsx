import { useEffect, useState } from "react";
import type { SiteMedia } from "./ManagedSitePage";
export default function SitePageGallery({ path }: { path: string }) {
  const [media, setMedia] = useState<SiteMedia[]>([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/site-content/public?path=${encodeURIComponent(path)}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (response.ok) setMedia((await response.json()).page?.media || []);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [path]);
  if (!media.length) return null;
  return (
    <section className="mx-auto max-w-7xl px-4 py-8">
      <h2 className="mb-5 text-2xl">Previous productions</h2>
      <div className="grid gap-5 md:grid-cols-3">
        {media.map((image) => (
          <figure key={image.id}>
            <img
              className="aspect-[4/3] w-full rounded-xl object-cover"
              src={image.url}
              alt={image.alt}
              loading="lazy"
            />
            <figcaption>{image.caption}</figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
