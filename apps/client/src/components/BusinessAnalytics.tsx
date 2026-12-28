import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, DollarSign, Plus, Trash2 } from "lucide-react";

type Client = {
  id: string; name: string; show_count: number; revenue_cents: number; collected_cents: number;
  outstanding_cents: number; expense_cents: number; remaining_cents: number; upcoming_cents: number; quote_cents: number;
};
type Expense = { name: string; amount_cents: number; is_reimbursable: boolean };
type Overhead = { category_name?: string; id: string; name: string; category: string; amount_cents: number; incurred_on: string };
type Show = {
  id: string; title: string; date: string; stage: "performed" | "upcoming" | "quote"; client_id: string; client_name: string;
  revenue_cents: number; reimbursement_cents: number; billed_cents: number; collected_cents: number;
  outstanding_cents: number; expense_cents: number; remaining_cents: number; expenses: Expense[];
};
type Summary = {
  year: string; years: number[]; today: string;
  totals: {
    revenue_cents: number; show_count: number; collected_cents: number; outstanding_cents: number;
    reimbursement_cents: number; expense_cents: number; overhead_cents: number; remaining_cents: number;
    upcoming_cents: number; quote_cents: number; average_show_cents: number; repeat_client_count: number;
    top_client_share: number; unassigned_show_count: number; shows_without_expenses: number; undated_show_count: number;
  };
  clients: Client[]; shows: Show[]; monthly: { month: string; revenue_cents: number }[]; overhead: Overhead[];
};
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
const displayDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
const panel = "rounded-xl border border-white/10 bg-white/[0.035] p-5";
const input = "w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-300 focus:outline-none";
const th = "whitespace-nowrap py-3 pr-5 text-xs font-medium uppercase tracking-wide text-white/45";
const td = "py-4 pr-5 align-top";
const defaultCategories = ["insurance", "storage", "software", "vehicle", "marketing", "utilities", "other"];

export default function BusinessAnalytics() {
  const [categories, setCategories] = useState(defaultCategories.map(id => ({ id, name: id })));
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [clientId, setClientId] = useState("all");
  const [stage, setStage] = useState("performed");
  const [saving, setSaving] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [notice, setNotice] = useState("");
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", category: "other", amount: "", incurred_on: "" });

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetch(`/api/analytics/business?year=${year}`, { credentials: "include", signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error("Unable to load business analytics. Please try again.");
        return res.json() as Promise<Summary>;
      })
      .then((data) => { if (!controller.signal.aborted) setSummary(data); })
      .catch((err: Error) => { if (!controller.signal.aborted) setError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [year, revision]);

  useEffect(() => {
    const controller = new AbortController();
    void fetch('/api/expenses/categories', { credentials: 'include', signal: controller.signal }).then(res => res.ok ? res.json() : null).then(data => {
      if (!controller.signal.aborted && Array.isArray(data?.categories)) {
        const groups = data.categories as { id: string; name: string }[];
        setCategories(groups);
        setForm(current => ({ ...current, category: groups.some(row => row.id === current.category) ? current.category : groups[0]?.id || '' }));
      }
    }).catch(() => {});
    return () => controller.abort();
  }, []);

  async function addOverhead(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setMutationError(""); setNotice("");
    try {
      const res = await fetch("/api/analytics/overhead", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.name, category: form.category, amount_cents: Math.round(Number(form.amount) * 100), incurred_on: form.incurred_on || summary?.today }),
      });
      if (!res.ok) throw new Error("Unable to save overhead. Check the amount and date, then try again.");
      setNotice("Overhead expense saved.");
      setForm({ name: "", category: form.category, amount: "", incurred_on: "" });
      setRevision((value) => value + 1);
    } catch (err) { setMutationError(err instanceof Error ? err.message : "Unable to save overhead."); }
    finally { setSaving(false); }
  }

  async function removeOverhead(id: string) {
    setSaving(true); setMutationError(""); setNotice("");
    try {
      const res = await fetch(`/api/analytics/overhead/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error("Unable to remove overhead. Please try again.");
      setRemoveId(null); setNotice("Overhead expense removed."); setRevision((value) => value + 1);
    } catch (err) { setMutationError(err instanceof Error ? err.message : "Unable to remove overhead."); }
    finally { setSaving(false); }
  }

  const totals = summary?.totals;
  const years = [...new Set([Number(year === "all" ? new Date().getFullYear() : year), ...(summary?.years || [])])].sort((a, b) => b - a);
  const filteredShows = summary?.shows.filter((show) => (clientId === "all" || show.client_id === clientId) && (stage === "all" || show.stage === stage)) || [];
  const maxMonth = Math.max(1, ...(summary?.monthly.map((month) => month.revenue_cents) || []));

  return (
    <div className="px-4 py-8 md:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-cyan-300">Business analytics</p>
            <h1 className="mt-2 text-3xl font-semibold md:text-4xl">Revenue & growth</h1>
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-white/55">See who drives revenue, what each show costs, and what remains to grow the business.</p>
          </div>
          <label className="text-sm text-white/60">Reporting period
            <select aria-label="Reporting period" value={year} onChange={(event) => { setYear(event.target.value); setClientId("all"); }} className={`${input} mt-2 min-w-40`}>
              {years.map((value) => <option key={value} value={value}>{value}</option>)}
              <option value="all">All time</option>
            </select>
          </label>
        </div>

        {error && <div role="alert" className="rounded-lg border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-100">{error} <button type="button" onClick={() => setRevision((value) => value + 1)} className="ml-2 underline">Retry</button></div>}
        {loading && <p role="status" className="py-10 text-white/60">Loading business analytics...</p>}

        {!loading && !error && summary && totals && <>
          <div className="rounded-xl border border-cyan-300/15 bg-cyan-300/5 px-5 py-4 text-sm leading-relaxed text-white/65">
            Revenue covers confirmed shows dated through {displayDate(summary.today)} in this period. Upcoming bookings and quotes are separate. Payments are amounts recorded against these shows, including reimbursements, rather than cash received during this period.
          </div>

          <section aria-label="Business totals" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              ["Show revenue", totals.revenue_cents, `${totals.show_count} performed shows · excludes reimbursements`],
              ["Collected", totals.collected_cents, "Recorded payments, including paid-in-full shows"],
              ["Outstanding", totals.outstanding_cents, "Unpaid balances on performed shows"],
              ["Show expenses", totals.expense_cents, `${money(totals.reimbursement_cents)} billable back to clients`],
              ["Overhead expenses", totals.overhead_cents, "Business costs incurred during this period through today"],
              ["Remaining after recorded costs", totals.remaining_cents, "Revenue + reimbursements − show expenses − overhead"],
            ].map(([label, value, detail]) => <div key={label} className={panel}>
              <div className="flex items-center justify-between text-sm text-white/60"><span>{label}</span><DollarSign aria-hidden className="h-4 w-4" /></div>
              <p className={`mt-3 text-3xl font-semibold tabular-nums ${Number(value) < 0 ? "text-rose-300" : "text-white"}`}>{money(Number(value))}</p>
              <p className="mt-2 text-xs leading-relaxed text-white/45">{detail}</p>
            </div>)}
          </section>

          <section className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
            <div className={panel}>
              <h2 className="text-lg font-semibold">Revenue by month</h2>
              <p className="mt-1 text-xs text-white/45">Performed shows · service revenue before expenses</p>
              <div className="mt-5 max-h-80 space-y-3 overflow-y-auto pr-2">
                {summary.monthly.map((month) => <div key={month.month} className="grid grid-cols-[5rem_1fr_6rem] items-center gap-3 text-xs sm:text-sm">
                  <span className="text-white/55">{new Date(`${month.month}-15T12:00:00`).toLocaleDateString(undefined, { month: "short", year: "2-digit" })}</span>
                  <div className="h-4 overflow-hidden rounded bg-white/5"><div className="h-full rounded bg-cyan-300/80" style={{ width: `${month.revenue_cents / maxMonth * 100}%` }} /></div>
                  <span className="text-right tabular-nums">{money(month.revenue_cents)}</span>
                </div>)}
                {summary.monthly.length === 0 && <p className="py-8 text-sm text-white/50">No performed shows or overhead recorded for this period.</p>}
              </div>
            </div>
            <div className={panel}>
              <h2 className="text-lg font-semibold">Growth signals</h2>
              <dl className="mt-4 divide-y divide-white/10 text-sm">
                {[
                  ["Upcoming booked revenue", money(totals.upcoming_cents)], ["Quoted opportunity", money(totals.quote_cents)],
                  ["Average revenue per show", money(totals.average_show_cents)], ["Repeat clients this period", totals.repeat_client_count],
                  ["Largest assigned client's revenue share", `${totals.top_client_share}%`],
                ].map(([label, value]) => <div key={label} className="flex justify-between gap-4 py-3"><dt className="text-white/55">{label}</dt><dd className="whitespace-nowrap font-medium tabular-nums">{value}</dd></div>)}
              </dl>
            </div>
          </section>

          <section className={panel}>
            <h2 className="text-lg font-semibold">Revenue by client</h2>
            <p className="mt-1 text-xs leading-relaxed text-white/45">Each show is credited once to its primary client, or earliest linked client. Select a client to see their shows below. Different contacts at the same company remain separate clients.</p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr>{["Client", "Shows", "Revenue", "Share", "Avg / show", "Show expenses", "Outstanding", "Upcoming", "Quotes"].map((label) => <th key={label} scope="col" className={th}>{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-white/10">
                  {summary.clients.map((client) => <tr key={client.id} className={clientId === client.id ? "bg-cyan-300/5" : ""}>
                    <td className={`${td} min-w-44`}><button type="button" onClick={() => { setClientId(client.id); setStage("all"); document.getElementById("show-breakdown")?.scrollIntoView({ behavior: "smooth", block: "start" }); }} className="text-left text-cyan-200 hover:underline">{client.name} <ArrowUpRight className="inline h-3 w-3" aria-hidden /></button></td>
                    {[client.show_count, money(client.revenue_cents), totals.revenue_cents ? `${Math.round(client.revenue_cents / totals.revenue_cents * 100)}%` : "—", client.show_count ? money(Math.round(client.revenue_cents / client.show_count)) : "—", money(client.expense_cents), money(client.outstanding_cents), money(client.upcoming_cents), money(client.quote_cents)].map((value, index) => <td key={index} className={`${td} whitespace-nowrap tabular-nums text-white/75`}>{value}</td>)}
                  </tr>)}
                </tbody>
              </table>
              {summary.clients.length === 0 && <p className="py-8 text-sm text-white/55">No dated shows in this period. <Link className="text-cyan-200 underline" to="/upcoming-shows">View shows</Link></p>}
            </div>
          </section>

          <section id="show-breakdown" className={`${panel} scroll-mt-40`}>
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div><h2 className="text-lg font-semibold">Show breakdown</h2><p className="mt-1 text-xs text-white/45">Expand costs to see individual expenses. Edit expenses from the show.</p></div>
              <div className="flex flex-wrap gap-3">
                <label className="text-xs text-white/55">Client<select className={`${input} mt-1`} value={clientId} onChange={(event) => setClientId(event.target.value)}><option value="all">All clients</option>{summary.clients.map((client) => <option key={client.id} value={client.id}>{client.name}</option>)}</select></label>
                <label className="text-xs text-white/55">Show status<select className={`${input} mt-1`} value={stage} onChange={(event) => setStage(event.target.value)}><option value="performed">Performed</option><option value="upcoming">Upcoming</option><option value="quote">Quotes</option><option value="all">All statuses</option></select></label>
              </div>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr>{["Show / client", "Date / status", "Revenue", "Reimbursements", "Recorded costs", "Remaining before overhead"].map((label) => <th key={label} scope="col" className={th}>{label}</th>)}</tr></thead>
                <tbody className="divide-y divide-white/10">
                  {filteredShows.map((show) => <tr key={show.id}>
                    <td className={`${td} min-w-44`}><Link className="text-cyan-200 hover:underline" to={`/shows/${show.id}`}>{show.title}</Link><p className="mt-1 text-xs text-white/45">{show.client_name}</p></td>
                    <td className={`${td} whitespace-nowrap text-white/70`}>{displayDate(show.date)}<p className="mt-1 text-xs capitalize text-white/45">{show.stage}</p></td>
                    <td className={`${td} tabular-nums`}>{money(show.revenue_cents)}</td><td className={`${td} tabular-nums`}>{money(show.reimbursement_cents)}</td>
                    <td className={`${td} min-w-48`}><details><summary className="cursor-pointer tabular-nums text-white/75">{money(show.expense_cents)} · {show.expenses.length} costs</summary><ul className="mt-2 space-y-2 text-xs text-white/55">{show.expenses.map((expense, index) => <li key={index}>{expense.name}: {money(expense.amount_cents)}{expense.is_reimbursable ? " (reimbursable)" : ""}</li>)}</ul>{!show.expenses.length && <p className="mt-2 text-xs text-amber-200">No costs recorded yet.</p>}</details></td>
                    <td className={`${td} tabular-nums ${show.remaining_cents < 0 ? "text-rose-300" : "text-white/75"}`}>{money(show.remaining_cents)}{show.stage !== "performed" && <p className="mt-1 text-xs text-white/40">Projected</p>}</td>
                  </tr>)}
                </tbody>
              </table>
              {!filteredShows.length && <p className="py-8 text-sm text-white/55">No shows match these filters.</p>}
            </div>
          </section>

          <section className={panel}>
            <h2 className="text-lg font-semibold">Business overhead</h2>
            <p className="mt-1 text-sm text-white/50">Record actual costs such as insurance, storage, software, and marketing. Enter each charge once on the date incurred. Overhead is deducted at the business level.</p>
            <form onSubmit={addOverhead} className="mt-5 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto]">
              <label className="text-xs text-white/60">Expense name<input className={`${input} mt-1`} required maxLength={200} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="e.g. Monthly storage" /></label>
              <label className="text-xs text-white/60">Category<select className={`${input} mt-1 capitalize`} value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
              <label className="text-xs text-white/60">Amount ($)<input className={`${input} mt-1`} type="number" required min="0.01" max="21474836.47" step="0.01" value={form.amount} onChange={(event) => setForm({ ...form, amount: event.target.value })} placeholder="0.00" /></label>
              <label className="text-xs text-white/60">Date incurred<input className={`${input} mt-1 [color-scheme:dark]`} type="date" required max={summary.today} value={form.incurred_on || summary.today} onChange={(event) => setForm({ ...form, incurred_on: event.target.value })} /></label>
              <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-1 rounded-lg bg-cyan-300 px-4 py-2 text-sm font-semibold text-slate-950 disabled:opacity-50"><Plus className="h-4 w-4" aria-hidden />{saving ? "Saving..." : "Add expense"}</button>
            </form>
            {mutationError && <p role="alert" className="mt-3 text-sm text-rose-200">{mutationError}</p>}
            {notice && <p role="status" className="mt-3 text-sm text-emerald-200">{notice}</p>}
            <div className="mt-5 divide-y divide-white/10">
              {summary.overhead.map((expense) => <div key={expense.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div><p>{expense.name}</p><p className="mt-1 text-xs capitalize text-white/45">{expense.category_name || expense.category} · {displayDate(expense.incurred_on)}</p></div>
                <div className="flex items-center gap-4"><span className="tabular-nums">{money(expense.amount_cents)}</span>{removeId === expense.id ? <><button type="button" disabled={saving} className="text-rose-200 disabled:opacity-50" onClick={() => removeOverhead(expense.id)}>Confirm removal</button><button type="button" disabled={saving} className="text-white/55" onClick={() => setRemoveId(null)}>Cancel</button></> : <button type="button" aria-label={`Remove ${expense.name}`} disabled={saving} className="rounded p-2 text-white/45 hover:text-rose-300 disabled:opacity-50" onClick={() => setRemoveId(expense.id)}><Trash2 aria-hidden className="h-4 w-4" /></button>}</div>
              </div>)}
              {!summary.overhead.length && <p className="py-4 text-sm text-white/45">No overhead expenses recorded for this period.</p>}
            </div>
          </section>

          <aside className="rounded-xl border border-amber-300/20 bg-amber-300/5 p-5 text-sm leading-relaxed text-white/60">
            <h2 className="font-medium text-amber-100">Complete the picture</h2>
            <p className="mt-2">{totals.shows_without_expenses} performed {totals.shows_without_expenses === 1 ? "show has" : "shows have"} no recorded expenses. Add payroll, subcontractors, travel, rentals, and other costs to each show. Labor billing rates and equipment rental prices are revenue; they are not treated as expenses. Remaining balances reflect entered costs and are not a final profit figure.</p>
            {totals.unassigned_show_count > 0 && <p className="mt-2">{totals.unassigned_show_count} performed {totals.unassigned_show_count === 1 ? "show has" : "shows have"} no assigned client.</p>}
            {totals.undated_show_count > 0 && <p className="mt-2">{totals.undated_show_count} undated {totals.undated_show_count === 1 ? "show is" : "shows are"} excluded across all periods; add dates to include them.</p>}
          </aside>
        </>}
      </div>
    </div>
  );
}
