import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, Loader2, Plus } from "lucide-react";
import { useAuth } from "../AuthContext";

type ShowStatus = "QUOTE" | "CONFIRMED" | "CANCELLED";

function fieldClass() {
  return "mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45";
}

function getReturnTo(state: unknown) {
  const returnTo = (state as { returnTo?: unknown } | null)?.returnTo;
  return typeof returnTo === "string" && returnTo.startsWith("/") ? returnTo : "/quotes";
}

export default function AddQuotePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, loading: authLoading } = useAuth();
  const [title, setTitle] = useState("");
  const [locationText, setLocationText] = useState("");
  const [status, setStatus] = useState<ShowStatus>("QUOTE");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const returnTo = getReturnTo(location.state);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    setSaving(true);
    setError(null);

    try {
      const res = await fetch("/api/quotes/shows", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title,
          status,
          location_text: locationText,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data.show?.id) {
        setError("Could not create quote.");
        return;
      }

      navigate(`/shows/${data.show.id}`, { state: { returnTo } });
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-4 pb-12 pt-28 text-white md:px-6">
      <main className="mx-auto max-w-3xl">
        <div className="mb-6">
          <Link to={returnTo} className="mb-4 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Shows
          </Link>
          <h1 className="text-3xl font-semibold md:text-4xl">Add Quote</h1>
          <p className="mt-2 text-sm text-white/60">
            Start a blank show quote, then add schedule, labor, equipment, packages, and pricing.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="rounded-2xl border border-white/15 bg-white/10 p-4 md:p-6">
          {error && (
            <div className="mb-4 rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
              {error}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <label className="text-sm text-white/75">
              Title
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                className={fieldClass()}
                placeholder="Smith wedding reception"
              />
            </label>

            <label className="text-sm text-white/75">
              Status
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as ShowStatus)}
                className={fieldClass()}
              >
                <option value="QUOTE">QUOTE</option>
                <option value="CONFIRMED">CONFIRMED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
            </label>

            <label className="text-sm text-white/75 md:col-span-2">
              Location
              <input
                value={locationText}
                onChange={(event) => setLocationText(event.target.value)}
                className={fieldClass()}
                placeholder="Venue or address"
              />
            </label>
          </div>

          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link
              to={returnTo}
              className="inline-flex items-center justify-center rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white transition hover:border-white/40 hover:bg-white/15"
            >
              Cancel
            </Link>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
              Create Quote
            </button>
          </div>
        </form>
      </main>
    </div>
  );
}
