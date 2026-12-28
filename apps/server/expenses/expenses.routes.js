import { Router } from 'express';
import multer from 'multer';
import { randomUUID } from 'node:crypto';
import { pool } from '../db/pool.js';
import { requireAuth } from '../auth/requireAuth.js';
import { normalizeOverhead, dateOnly } from '../analytics/businessSummary.js';
import { logRequestError } from '../utils/logging.js';

export const expensesRouter = Router();
expensesRouter.use(requireAuth);
expensesRouter.use((_req, res, next) => { res.set({ 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' }); next(); });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const route = handler => async (req, res) => {
  if (req.params.id && !uuid.test(req.params.id)) return res.status(400).json({ error: 'Invalid expense ID.' });
  try { await handler(req, res); }
  catch (error) {
    if (error.code === '23503') return res.status(409).json({ error: 'This category is used by an expense. Change those expenses before deleting it.' });
    if (error.code === '23505') return res.status(409).json({ error: 'A category with that name already exists.' });
    logRequestError(req, error, 'Expense operation failed');
    return res.status(500).json({ error: 'Could not save or load expenses. Check the database schema and try again.' });
  }
};
const categoryName = body => typeof body?.name === 'string' && body.name.trim().length > 0 && body.name.trim().length <= 100 ? body.name.trim() : null;

expensesRouter.get('/categories', route(async (_req, res) => {
  res.json({ categories: (await pool.query('select id, name from overhead_expense_categories order by lower(name)')).rows });
}));
expensesRouter.post('/categories', route(async (req, res) => {
  const name = categoryName(req.body);
  if (!name) return res.status(400).json({ error: 'Enter a category name of 1–100 characters.' });
  const result = await pool.query('insert into overhead_expense_categories(id, name) values ($1, $2) returning id, name', [randomUUID(), name]);
  res.status(201).json({ category: result.rows[0] });
}));
expensesRouter.put('/categories/:categoryId', route(async (req, res) => {
  const name = categoryName(req.body);
  if (!name) return res.status(400).json({ error: 'Enter a category name of 1–100 characters.' });
  const result = await pool.query('update overhead_expense_categories set name=$2 where id=$1 returning id, name', [req.params.categoryId, name]);
  return result.rows.length ? res.json({ category: result.rows[0] }) : res.status(404).json({ error: 'Category not found.' });
}));
expensesRouter.delete('/categories/:categoryId', route(async (req, res) => {
  const result = await pool.query('delete from overhead_expense_categories where id=$1 returning id', [req.params.categoryId]);
  return result.rows.length ? res.json({ ok: true }) : res.status(404).json({ error: 'Category not found.' });
}));
expensesRouter.get('/', route(async (_req, res) => {
  const result = await pool.query(`select e.id, e.name, e.category, c.name as category_name, e.amount_cents, e.incurred_on::text,
    r.filename as receipt_filename from overhead_expenses e join overhead_expense_categories c on c.id=e.category
    left join overhead_expense_receipts r on r.expense_id=e.id order by e.incurred_on desc, e.created_at desc`);
  res.json({ expenses: result.rows });
}));
async function saveExpense(req, res) {
  const categories = await pool.query('select id from overhead_expense_categories');
  const expense = normalizeOverhead(req.body, categories.rows.map(row => row.id));
  if (!expense || expense.incurred_on > dateOnly(new Date())) return res.status(400).json({ error: 'Enter a name, category, positive amount and valid date through today.' });
  const args = [expense.name, expense.category, expense.amount_cents, expense.incurred_on];
  const result = req.params.id
    ? await pool.query('update overhead_expenses set name=$1, category=$2, amount_cents=$3, incurred_on=$4 where id=$5 returning id', [...args, req.params.id])
    : await pool.query('insert into overhead_expenses(name, category, amount_cents, incurred_on) values($1,$2,$3,$4) returning id', args);
  if (!result.rows.length) return res.status(404).json({ error: 'Expense not found.' });
  return res.status(req.params.id ? 200 : 201).json({ expense: { id: result.rows[0].id, ...expense } });
}
expensesRouter.post('/', route(saveExpense));
expensesRouter.put('/:id', route(saveExpense));
expensesRouter.delete('/:id', route(async (req, res) => {
  const result = await pool.query('delete from overhead_expenses where id=$1 returning id', [req.params.id]);
  return result.rows.length ? res.json({ ok: true }) : res.status(404).json({ error: 'Expense not found.' });
}));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } }).single('receipt');
expensesRouter.put('/:id/receipt', (req, res, next) => {
  if (!uuid.test(req.params.id)) return res.status(400).json({ error: 'Invalid expense ID.' });
  upload(req, res, error => error ? res.status(400).json({ error: 'Upload one PDF receipt of at most 15 MB.' }) : next());
}, route(async (req, res) => {
  const file = req.file;
  if (!file || file.buffer.subarray(0, 5).toString() !== '%PDF-') return res.status(400).json({ error: 'The receipt must be a PDF file.' });
  const exists = await pool.query('select id from overhead_expenses where id=$1', [req.params.id]);
  if (!exists.rows.length) return res.status(404).json({ error: 'Expense not found.' });
  const filename = file.originalname.replace(/.*[\\/]/, '').replace(/[\x00-\x1f\x7f]/g, '').slice(0, 200) || 'receipt.pdf';
  await pool.query(`insert into overhead_expense_receipts(expense_id, filename, content) values($1,$2,$3)
    on conflict(expense_id) do update set filename=excluded.filename, content=excluded.content, updated_at=now()`, [req.params.id, filename, file.buffer]);
  return res.json({ receipt_filename: filename });
}));
expensesRouter.get('/:id/receipt', route(async (req, res) => {
  const result = await pool.query('select filename, content from overhead_expense_receipts where expense_id=$1', [req.params.id]);
  const receipt = result.rows[0];
  if (!receipt) return res.status(404).json({ error: 'Receipt not found.' });
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="receipt.pdf"; filename*=UTF-8''${encodeURIComponent(receipt.filename)}` });
  return res.send(receipt.content);
}));
expensesRouter.delete('/:id/receipt', route(async (req, res) => {
  const result = await pool.query('delete from overhead_expense_receipts where expense_id=$1 returning expense_id', [req.params.id]);
  return result.rows.length ? res.json({ ok: true }) : res.status(404).json({ error: 'Receipt not found.' });
}));
