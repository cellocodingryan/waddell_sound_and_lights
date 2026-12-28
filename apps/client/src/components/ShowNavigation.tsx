import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";

const views: Record<string, string> = {
  "/quotes": "quotes",
  "/upcoming-shows": "upcoming",
  "/past-shows": "past",
  "/cancelled-shows": "cancelled",
  "/deleted-shows": "deleted",
};

export function ShowNavigation({ id, returnTo, disabled, hasUnsavedChanges }: {
  id: string;
  returnTo: string;
  disabled: boolean;
  hasUnsavedChanges: boolean;
}) {
  const [ids, setIds] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);
  const view = views[returnTo.split("?")[0]] ?? "upcoming";

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch(`/api/shows?view=${view}`, { credentials: "include", signal: controller.signal });
        if (!res.ok) throw new Error("shows_unavailable");
        const data = await res.json();
        if (!controller.signal.aborted) setIds((data.shows ?? []).map((show: { id: string }) => show.id));
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [view]);

  const index = ids.indexOf(id);
  const peers = [
    { label: "Previous show", id: index > 0 ? ids[index - 1] : undefined, icon: ChevronLeft },
    { label: "Next show", id: index >= 0 ? ids[index + 1] : undefined, icon: ChevronRight },
  ];
  const className = "inline-flex items-center gap-2 rounded-xl border border-white/15 px-3 py-2 text-sm text-white/80 hover:border-white/40 hover:text-white disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <nav aria-label="Show navigation" className="mb-4 flex flex-wrap items-center gap-2">
      {peers.map(({ label, id: peerId, icon: Icon }) => peerId && !disabled ? (
        <Link key={label} to={`/shows/${peerId}`} state={{ returnTo }} className={className}
          onClick={(event) => {
            if (hasUnsavedChanges && !window.confirm("Discard unsaved changes and open another show?")) event.preventDefault();
          }}>
          <Icon className="h-4 w-4" />{label}
        </Link>
      ) : (
        <button key={label} type="button" disabled className={className}>
          <Icon className="h-4 w-4" />{label}
        </button>
      ))}
      {index >= 0 && <span className="text-xs text-white/55">{index + 1} of {ids.length}</span>}
      {failed && <span role="status" className="text-xs text-white/55">Show navigation is unavailable. Return to Shows to try again.</span>}
    </nav>
  );
}
