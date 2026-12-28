import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../AuthContext';

type Category = { id: string; name: string };
type Expense = { id: string; name: string; category: string; category_name: string; amount_cents: number; incurred_on: string; receipt_filename: string | null };
type Show = { id: string; title: string; date: string; expenses: { name: string; amount_cents: number }[] };
const money = (cents: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(cents / 100);
const input = 'mt-1 w-full rounded-lg border border-white/20 bg-slate-950 px-3 py-2 text-white';
const button = 'rounded-lg border border-white/20 px-3 py-2 text-sm disabled:opacity-50';
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { credentials: 'include', ...options });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Could not save or load expenses.');
  return data as T;
}
const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

export default function Expenses() {
  const { user, loading } = useAuth();
  const [search, setSearch] = useSearchParams();
  const showTab = search.get('tab') === 'shows';
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [shows, setShows] = useState<Show[]>([]);
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [revision, setRevision] = useState(0);
  const [categoryName, setCategoryName] = useState('');
  const [filter, setFilter] = useState('all');
  const [year, setYear] = useState('all');
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', category: '', amount: '', incurred_on: today() });
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) return;
    const controller = new AbortController();
    setReady(false); setError('');
    const options = { signal: controller.signal };
    const load = showTab ? request<{ shows: Show[] }>('/api/analytics/business?year=all', options).then(data => setShows(data.shows))
      : Promise.all([request<{ expenses: Expense[] }>('/api/expenses', options), request<{ categories: Category[] }>('/api/expenses/categories', options)])
        .then(([rows, groups]) => { setExpenses(rows.expenses); setCategories(groups.categories); });
    void load.then(() => { if (!controller.signal.aborted) setReady(true); })
      .catch(err => { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Could not load expenses.'); });
    return () => controller.abort();
  }, [user, showTab, revision]);

  async function mutate(action: () => Promise<unknown>, message: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); setNotice(message); setRevision(current => current + 1); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not save the change.'); }
    finally { setBusy(false); }
  }
  function reset() {
    setEditId(null); setForm({ name: '', category: '', amount: '', incurred_on: today() });
    if (fileInput.current) fileInput.current.value = '';
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    const amount = form.amount.trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) { setError('Enter a dollar amount with at most two decimal places.'); return; }
    await mutate(async () => {
      const saved = await request<{ expense: { id: string } }>(`/api/expenses${editId ? `/${editId}` : ''}`, json(editId ? 'PUT' : 'POST', { ...form, amount_cents: Math.round(Number(amount) * 100) }));
      setEditId(saved.expense.id);
      const file = fileInput.current?.files?.[0];
      if (file) {
        const body = new FormData(); body.append('receipt', file);
        try { await request(`/api/expenses/${saved.expense.id}/receipt`, { method: 'PUT', body }); }
        catch (err) { throw new Error(`Expense saved. PDF upload failed: ${err instanceof Error ? err.message : 'Try uploading again.'}`); }
      }
      reset();
    }, 'Overhead expense saved.');
  }
  if (loading) return <p className="p-8">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;
  const filtered = expenses.filter(row => (filter === 'all' || row.category === filter) && (year === 'all' || row.incurred_on.startsWith(year)));
  const years = [...new Set(expenses.map(row => row.incurred_on.slice(0, 4)))].sort().reverse();
  return <div className="min-h-screen bg-[#080b10] px-4 py-8 text-white"><div className="mx-auto max-w-6xl space-y-6">
    <h1 className="text-3xl font-semibold">Expenses</h1>
    <nav aria-label="Expense views" className="flex gap-3">
      <button className={button} aria-current={!showTab ? 'page' : undefined} onClick={() => setSearch({})}>Overhead</button>
      <button className={button} aria-current={showTab ? 'page' : undefined} onClick={() => setSearch({ tab: 'shows' })}>Show expenses</button>
      <Link className={button} to="/analytics">Business analytics</Link>
    </nav>
    {error && <p role="alert" className="text-rose-200">{error} <button className="underline" onClick={() => setRevision(current => current + 1)}>Reload</button></p>}
    {notice && <p role="status" className="text-emerald-200">{notice}</p>}
    {!ready && !error && <p role="status">Loading expenses…</p>}
    {!showTab && ready && <>
      <p className="text-sm text-white/60">Record individual business purchases, from equipment to supplies. These are the same overhead expenses included in analytics. Attach a PDF receipt to each item.</p>
      <section className="rounded-xl border border-white/15 p-5" aria-label="Overhead expense form">
        <h2 className="text-xl font-medium">{editId ? 'Edit overhead expense' : 'Add overhead expense'}</h2>
        <form onSubmit={event => void save(event)} className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label>Expense name<input className={input} required maxLength={200} value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
          <label>Category<select aria-label="Category" className={input} required value={form.category} onChange={event => setForm({ ...form, category: event.target.value })}><option value="">Choose category</option>{categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
          <label>Amount ($)<input className={input} type="number" required min="0.01" max="21474836.47" step="0.01" value={form.amount} onChange={event => setForm({ ...form, amount: event.target.value })} /></label>
          <label>Date incurred<input className={input} type="date" required max={today()} value={form.incurred_on} onChange={event => setForm({ ...form, incurred_on: event.target.value })} /></label>
          <label className="sm:col-span-2">PDF receipt (up to 15 MB)<input className={input} ref={fileInput} type="file" accept="application/pdf,.pdf" /></label>
          <div className="flex items-end gap-2"><button type="submit" disabled={busy} className={`${button} bg-cyan-300 text-slate-950`}>{busy ? 'Saving…' : 'Save expense'}</button>{editId && <button type="button" disabled={busy} className={button} onClick={reset}>Cancel edit</button>}</div>
        </form>
      </section>
      <details className="rounded-xl border border-white/15 p-5"><summary className="cursor-pointer font-medium">Manage categories</summary>
        <form onSubmit={event => { event.preventDefault(); void mutate(async () => { await request('/api/expenses/categories', json('POST', { name: categoryName })); setCategoryName(''); }, 'Category added.'); }} className="mt-4 flex flex-wrap items-end gap-3">
          <label>New category<input className={input} maxLength={100} required value={categoryName} onChange={event => setCategoryName(event.target.value)} /></label><button disabled={busy} className={button}>Add category</button>
        </form>
        <ul className="mt-4 space-y-2">{categories.map(row => <CategoryEditor key={`${row.id}:${row.name}`} category={row} busy={busy}
          onSave={name => void mutate(() => request(`/api/expenses/categories/${encodeURIComponent(row.id)}`, json('PUT', { name })), 'Category renamed.')}
          onDelete={() => { if (window.confirm(`Delete category “${row.name}”? Categories used by expenses must be reassigned first.`)) void mutate(() => request(`/api/expenses/categories/${encodeURIComponent(row.id)}`, { method: 'DELETE' }), 'Category deleted.'); }} />)}</ul>
      </details>
      <div className="flex flex-wrap items-end gap-4"><label>Filter category<select aria-label="Filter category" className={input} value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All categories</option>{categories.map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label>
        <label>Year<select aria-label="Year" className={input} value={year} onChange={event => setYear(event.target.value)}><option value="all">All time</option>{years.map(value => <option key={value}>{value}</option>)}</select></label>
        <p className="py-2 font-medium">Total: {money(filtered.reduce((sum, row) => sum + row.amount_cents, 0))}</p>
      </div>
      <ul className="space-y-3" aria-label="Overhead expenses">{filtered.map(row => <li key={row.id} className="rounded-xl border border-white/15 p-4">
        <div className="flex flex-wrap justify-between gap-3"><div><h2 className="font-semibold">{row.name}</h2><p className="text-sm text-white/60">{row.category_name} · {row.incurred_on}</p></div><p>{money(row.amount_cents)}</p></div>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">{row.receipt_filename ? <a className="text-cyan-200 underline" href={`/api/expenses/${row.id}/receipt`}>Download PDF: {row.receipt_filename}</a> : <span className="text-amber-200">No PDF receipt attached</span>}
          <button className={button} disabled={busy} onClick={() => { setEditId(row.id); setForm({ name: row.name, category: row.category, amount: (row.amount_cents / 100).toFixed(2), incurred_on: row.incurred_on }); if (fileInput.current) fileInput.current.value = ''; window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit / attach PDF</button>
          <button className={button} disabled={busy} onClick={() => { if (window.confirm(`Delete expense “${row.name}” and its PDF receipt?`)) void mutate(async () => { await request(`/api/expenses/${row.id}`, { method: 'DELETE' }); if (editId === row.id) reset(); }, 'Expense deleted.'); }}>Delete expense</button>
        </div>
      </li>)}</ul>
      {!filtered.length && <p className="py-6 text-white/60">No overhead expenses for this selection.</p>}
    </>}
    {showTab && ready && <section aria-label="Show expenses"><p className="mb-4 text-white/60">Open a show to edit its individual expenses and receipt media.</p>
      <ul className="space-y-4">{shows.map(show => <li key={show.id} className="rounded-xl border border-white/15 p-4"><Link className="text-cyan-200 underline" to={`/shows/${show.id}`}>{show.title}</Link><p className="mt-1 text-sm text-white/60">{show.date}</p>
        <ul className="mt-2">{show.expenses.map((row, index) => <li key={index} className="flex justify-between gap-4"><span>{row.name}</span><span>{money(row.amount_cents)}</span></li>)}</ul>{!show.expenses.length && <p className="text-sm text-white/50">No expenses recorded.</p>}
      </li>)}</ul>{!shows.length && <p>No shows found.</p>}
    </section>}
  </div></div>;
}

function CategoryEditor({ category, busy, onSave, onDelete }: { category: Category; busy: boolean; onSave: (name: string) => void; onDelete: () => void }) {
  const [name, setName] = useState(category.name);
  return <li className="flex flex-wrap items-end gap-2"><label className="min-w-0">Category name: {category.name}<input className={input} maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
    <button className={button} disabled={busy || !name.trim() || name === category.name} onClick={() => onSave(name)}>Rename {category.name}</button><button className={button} disabled={busy} onClick={onDelete}>Delete {category.name}</button></li>;
}
