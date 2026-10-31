import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Loader2, Save } from "lucide-react";

export default function BallparkQuoteSettings() {
  const [dayRate, setDayRate] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const res = await fetch("/api/settings", { credentials: "include", signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error("load_failed");
        if (!controller.signal.aborted) {
          const cents = data.ballpark?.day_rate_cents;
          setDayRate(typeof cents === "number" ? (cents / 100).toFixed(2) : "");
        }
      } catch {
        if (!controller.signal.aborted) setError("Could not load the day rate. Reload this page to try again.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    const value = dayRate.trim();
    const cents = Math.round(Number(value) * 100);
    if (!/^\d+(?:\.\d{1,2})?$/.test(value) || !Number.isSafeInteger(cents) || cents > 2147483647) {
      setError("Enter a day rate from $0.00 to $21,474,836.47 with at most two decimal places.");
      return;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ballpark: { day_rate_cents: cents } }),
      });
      if (!res.ok) throw new Error("save_failed");
      setDayRate((cents / 100).toFixed(2));
      setMessage("Ballpark day rate saved.");
    } catch {
      setError("Could not save the day rate. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-4 md:px-6">
        <div>
          <h2 className="text-lg font-semibold">Ballpark Quotes</h2>
          <p className="mt-1 text-sm text-white/60">Set the flat day rate added once to each public ballpark estimate.</p>
        </div>
        <Link to="/ballpark-quote" className="text-sm text-white/75 underline hover:text-white">View calculator</Link>
      </div>
      <form onSubmit={save} className="space-y-4 p-4 md:p-6">
        {error && <p role="alert" className="text-sm text-red-200">{error}</p>}
        {message && <p role="status" className="text-sm text-emerald-200">{message}</p>}
        {loading ? <p className="text-sm text-white/60">Loading day rate…</p> : (
          <>
            <label className="block max-w-sm text-sm text-white/75">
              Ballpark day rate (USD)
              <input type="number" min="0" max="21474836.47" step="0.01" required value={dayRate}
                onChange={(event) => { setDayRate(event.target.value); setMessage(null); }}
                placeholder="Enter a day rate"
                className="mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-white outline-none focus:border-white/45" />
            </label>
            <p className="max-w-2xl text-sm leading-6 text-white/60">
              The calculator uses each rentable inventory item’s rental price × quantity, plus this day rate.
              The displayed range is 90%–110% of that total. Save a rate to enable estimates; $0.00 is allowed.
            </p>
            <button type="submit" disabled={saving || !dayRate.trim()}
              className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-50">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Save ballpark settings
            </button>
          </>
        )}
      </form>
    </section>
  );
}
