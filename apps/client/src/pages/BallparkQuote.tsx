import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Calculator, Loader2, Minus, Plus, Search, Trash2 } from "lucide-react";
import SEO from "../components/SEO";

type RentalItem = { id: string; name: string; unit_price_cents: number; max_quantity: number };
type Ballpark = {
  items: Array<{ inventory_item_id: string; name: string; quantity: number; unit_price_cents: number; total_cents: number }>;
  equipment_total_cents: number;
  day_rate_cents: number;
  total_cents: number;
  low_cents: number;
  high_cents: number;
};
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);

export default function BallparkQuotePage() {
  const [catalog, setCatalog] = useState<RentalItem[]>([]);
  const [dayRate, setDayRate] = useState<number | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [calculating, setCalculating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quote, setQuote] = useState<Ballpark | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError(false);
    async function load() {
      try {
        const res = await fetch("/api/ballpark-quote", { signal: controller.signal });
        const data = await res.json();
        if (!res.ok) throw new Error("load_failed");
        if (!controller.signal.aborted) {
          setCatalog(data.items ?? []);
          setDayRate(data.day_rate_cents ?? null);
        }
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [retry]);

  const selected = catalog.filter((item) => quantities[item.id] !== undefined);
  const invalidQuantity = selected.some((item) => !/^\d+$/.test(quantities[item.id])
    || Number(quantities[item.id]) < 1 || Number(quantities[item.id]) > item.max_quantity);
  const equipmentTotal = selected.reduce((total, item) => total + item.unit_price_cents * (Number(quantities[item.id]) || 0), 0);
  const filtered = catalog.filter((item) => item.name.toLowerCase().includes(search.trim().toLowerCase()));

  function updateQuantity(id: string, value: string | null) {
    setQuantities((current) => {
      const next = { ...current };
      if (value === null) delete next[id];
      else next[id] = value;
      return next;
    });
    setQuote(null);
    setError(null);
  }

  async function calculate() {
    if (!selected.length || invalidQuantity || dayRate === null) return;
    setCalculating(true);
    setError(null);
    setQuote(null);
    try {
      const res = await fetch("/api/ballpark-quote", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: selected.map((item) => ({ inventory_item_id: item.id, quantity: Number(quantities[item.id]) })) }),
      });
      const data = await res.json();
      if (!res.ok || !data.quote) {
        setError(data.error === "ballpark_not_configured"
          ? "Ballpark estimates are currently unavailable. Please request a quote."
          : "Could not calculate this selection. Gear or quantities may have changed. Reload the page or try again.");
        return;
      }
      const result = data.quote as Ballpark;
      setQuote(result);
      setDayRate(result.day_rate_cents);
      setCatalog((current) => current.map((item) => {
        const line = result.items.find((entry) => entry.inventory_item_id === item.id);
        return line ? { ...item, unit_price_cents: line.unit_price_cents } : item;
      }));
    } catch {
      setError("Unable to reach the calculator. Please try again.");
    } finally {
      setCalculating(false);
    }
  }

  return (
    <div className="min-h-screen bg-black px-4 py-8 text-white md:px-6">
      <SEO title="Ballpark Quote | Waddell Sound & Lights"
        description="Build a one-day sound and lighting gear estimate. Choose rentable equipment and see a ballpark range including a day rate."
        path="/ballpark-quote" />
      <div className="mx-auto max-w-7xl">
        <header className="mb-8 max-w-3xl">
          <p className="text-sm uppercase tracking-[0.2em] text-amber-200/80">Plan your budget</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-5xl">Get a ballpark quote.</h1>
          <p className="mt-4 text-base leading-7 text-white/70">
            Pick the gear you need for one day to see the price range for your event.
          </p>
        </header>

        {loading ? <p role="status" className="flex items-center gap-2 text-white/65"><Loader2 className="h-4 w-4 animate-spin" />Loading rental gear…</p>
          : loadError ? <div role="alert" className="rounded-2xl border border-white/15 bg-white/5 p-6">
            <p>Could not load the rental catalog.</p>
            <button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-3 rounded-xl bg-white px-4 py-2 text-sm text-black">Try again</button>
          </div> : (
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_23rem]">
              <section className="rounded-2xl border border-white/15 bg-white/5 p-4 sm:p-6" aria-label="Rental catalog">
                <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold">Choose your gear</h2>
                  <span className="text-xs text-white/55">Rental prices for one day</span>
                </div>
                <label className="relative mb-5 block">
                  <span className="sr-only">Search rental gear</span>
                  <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-white/50" />
                  <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search speakers, microphones, lighting…"
                    className="w-full rounded-xl border border-white/15 bg-black/35 py-2.5 pl-10 pr-3 text-sm outline-none focus:border-white/45" />
                </label>
                {catalog.length === 0 ? <p className="py-6 text-white/60">No rental gear is listed yet. <Link to="/request-quote" className="underline">Request a custom quote.</Link></p>
                  : filtered.length === 0 ? <p className="py-6 text-white/60">No gear matches your search.</p>
                    : <div className="grid gap-3 sm:grid-cols-2">
                      {filtered.map((item) => {
                        const quantity = quantities[item.id];
                        return <article key={item.id} className={`flex flex-col justify-between rounded-xl border p-4 ${quantity !== undefined ? "border-amber-200/35 bg-amber-200/5" : "border-white/10 bg-black/25"}`}>
                          <div>
                            <h3 className="font-medium">{item.name}</h3>
                            <p className="mt-2 text-lg font-semibold">{money(item.unit_price_cents)} <span className="text-xs font-normal text-white/50">each / day</span></p>
                            <p className="mt-1 text-xs text-white/45">Up to {item.max_quantity} per estimate</p>
                          </div>
                          {quantity === undefined ? <button type="button" onClick={() => updateQuantity(item.id, "1")} disabled={calculating}
                            className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-sm hover:bg-white/20 disabled:opacity-50"
                            aria-label={`Add ${item.name}`}><Plus className="h-4 w-4" />Add gear</button>
                            : <div className="mt-4">
                              <div className="flex items-center gap-2">
                                <button type="button" disabled={calculating || Number(quantity) <= 1} onClick={() => updateQuantity(item.id, String(Math.max(1, Number(quantity) - 1)))}
                                  aria-label={`Decrease ${item.name} quantity`} className="rounded-lg border border-white/15 p-2 disabled:opacity-30"><Minus className="h-4 w-4" /></button>
                                <input type="number" min="1" max={item.max_quantity} step="1" value={quantity} disabled={calculating}
                                  aria-label={`Quantity for ${item.name}`} onChange={(event) => updateQuantity(item.id, event.target.value)}
                                  className="min-w-0 flex-1 rounded-lg border border-white/20 bg-black/35 px-2 py-1.5 text-center outline-none focus:border-white/50" />
                                <button type="button" disabled={calculating || Number(quantity) >= item.max_quantity} onClick={() => updateQuantity(item.id, String(Math.min(item.max_quantity, (Number(quantity) || 0) + 1)))}
                                  aria-label={`Increase ${item.name} quantity`} className="rounded-lg border border-white/15 p-2 disabled:opacity-30"><Plus className="h-4 w-4" /></button>
                                <button type="button" disabled={calculating} onClick={() => updateQuantity(item.id, null)} aria-label={`Remove ${item.name}`}
                                  className="rounded-lg p-2 text-white/55 hover:text-white"><Trash2 className="h-4 w-4" /></button>
                              </div>
                            </div>}
                        </article>;
                      })}
                    </div>}
              </section>

              <aside className="rounded-2xl border border-white/20 bg-white/10 p-5 sm:p-6 lg:sticky lg:top-[calc(var(--site-nav-height,4rem)+1rem)]" aria-label="Your estimate">
                <h2 className="flex items-center gap-2 text-xl font-semibold"><Calculator className="h-5 w-5 text-amber-200" />Your estimate</h2>
                {dayRate === null && <p role="status" className="mt-4 text-sm leading-6 text-amber-100">The calculator is being set up. Please request a quote for current pricing.</p>}
                {selected.length === 0 ? <p className="my-6 text-sm text-white/55">Add gear to build your estimate.</p> : (
                  <ul className="my-5 space-y-3 text-sm">
                    {selected.map((item) => <li key={item.id} className="flex justify-between gap-3">
                      <span className="text-white/75">{quantities[item.id] || "—"} × {item.name}</span>
                      <span className="shrink-0">{money(item.unit_price_cents * (Number(quantities[item.id]) || 0))}</span>
                    </li>)}
                  </ul>
                )}
                <dl className="space-y-3 border-t border-white/15 py-4 text-sm">
                  <div className="flex justify-between"><dt className="text-white/60">Gear total</dt><dd>{money(equipmentTotal)}</dd></div>
                  <div className="flex justify-between"><dt className="text-white/60">Day rate × 1</dt><dd>{dayRate === null ? "Not set" : money(dayRate)}</dd></div>
                </dl>
                {invalidQuantity && <p role="alert" className="mb-3 text-sm text-red-200">Use whole quantities within the limits shown for each item.</p>}
                {error && <p role="alert" className="mb-3 text-sm text-red-200">{error}</p>}
                <button type="button" onClick={() => void calculate()} disabled={calculating || !selected.length || invalidQuantity || dayRate === null}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-200 px-4 py-3 text-sm font-semibold text-black transition hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40">
                  {calculating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
                  {calculating ? "Calculating…" : "Get ballpark quote"}
                </button>
                {quote && <section role="status" className="mt-5 rounded-xl border border-amber-200/30 bg-amber-200/10 p-4" aria-label="Ballpark result">
                  <h3 className="text-sm text-amber-100">Your ballpark range</h3>
                  <p className="mt-2 text-2xl font-semibold tracking-tight">{money(quote.low_cents)} – {money(quote.high_cents)}</p>
                  <p className="mt-2 text-xs leading-5 text-white/65">Your quote for the selected gear and one day of service will be within this range.</p>
                </section>}
                <p className="mt-4 text-xs leading-5 text-white/50">An estimate for planning. Final pricing and availability depend on your event, travel, and any additional services. No gear is reserved.</p>
                <Link to="/request-quote" className="mt-4 inline-flex items-center gap-2 text-sm text-white/80 underline hover:text-white">Request a confirmed quote <ArrowRight className="h-4 w-4" /></Link>
              </aside>
            </div>
          )}
      </div>
    </div>
  );
}
