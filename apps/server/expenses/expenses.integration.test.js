import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';

test('expense categories, cents, private PDFs and repeatable upgrades persist in PostgreSQL', { skip: !process.env.EXPENSES_TEST_DATABASE_URL }, async t => {
  const url = new URL(process.env.EXPENSES_TEST_DATABASE_URL);
  assert.equal(url.pathname, '/expenses_test');
  process.env.DATABASE_URL = url.toString();
  const { pool } = await import('../db/pool.js');
  const schema = `expenses_${randomUUID().replaceAll('-', '')}`;
  pool.on('connect', client => { void client.query(`set search_path to ${schema}`); });
  await pool.query(`create schema ${schema}`);
  t.after(async () => { await pool.query(`drop schema ${schema} cascade`); await pool.end(); });
  const ddl = await readFile(new URL('../schema.sql', import.meta.url), 'utf8');
  await pool.query(ddl);
  await pool.query("insert into overhead_expenses(name,category,amount_cents,incurred_on) values('Legacy storage','storage',1000,'2026-01-01')");
  await pool.query(ddl);
  const { expensesRouter } = await import('./expenses.routes.js');
  const app = express(); app.use(express.json());
  app.use((req, _res, next) => { if (req.headers['x-test-user']) req.session = { user: { id: 'test-user' } }; next(); });
  app.use('/api/expenses', expensesRouter);
  const server = app.listen(0, '127.0.0.1'); await once(server, 'listening'); t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}/api/expenses`;
  const request = (path = '', options = {}) => fetch(base + path, { ...options, headers: { 'x-test-user': 'test-user', ...options.headers } });
  const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  for (const [path, method] of [['', 'GET'], ['/categories', 'GET'], ['/categories', 'POST'], [`/${randomUUID()}/receipt`, 'GET'], [`/${randomUUID()}/receipt`, 'PUT']]) {
    assert.equal((await fetch(base + path, { method })).status, 401);
  }
  const initial = await (await request()).json();
  assert.equal(initial.expenses[0].category_name, 'Storage');
  const created = await request('/categories', json('POST', { name: 'Markers & tape' }));
  assert.equal(created.status, 201); const category = (await created.json()).category;
  assert.equal((await request('/categories', json('POST', { name: 'markers & TAPE' }))).status, 409);
  const data = { name: 'Paint markers', category: category.id, amount_cents: 12345, incurred_on: '2026-01-01' };
  const saved = await request('', json('POST', data)); assert.equal(saved.status, 201);
  const expense = (await saved.json()).expense;
  for (const invalid of [{ amount_cents: 1.5 }, { amount_cents: -1 }, { category: 'missing' }, { incurred_on: '2026-02-30' }, { incurred_on: '2099-01-01' }]) {
    assert.equal((await request('', json('POST', { ...data, ...invalid }))).status, 400);
  }
  assert.equal((await request(`/categories/${category.id}`, { method: 'DELETE' })).status, 409);
  assert.equal((await request(`/categories/${category.id}`, json('PUT', { name: 'Supplies and markers' }))).status, 200);
  const upload = async (bytes, filename) => {
    const body = new FormData(); body.append('receipt', new Blob([bytes], { type: 'application/pdf' }), filename);
    return request(`/${expense.id}/receipt`, { method: 'PUT', body });
  };
  assert.equal((await upload('not a PDF', 'fake.pdf')).status, 400);
  assert.equal((await upload(Buffer.alloc(15 * 1024 * 1024 + 1), 'oversized.pdf')).status, 400);
  assert.equal((await upload('%PDF-1.7\nreceipt proof', 'proof.pdf')).status, 200);
  const listed = await (await request()).json();
  assert.equal(listed.expenses.find(row => row.id === expense.id).receipt_filename, 'proof.pdf');
  assert.equal(listed.expenses.find(row => row.id === expense.id).category_name, 'Supplies and markers');
  const receipt = await request(`/${expense.id}/receipt`);
  assert.equal(receipt.headers.get('content-type'), 'application/pdf');
  assert.match(receipt.headers.get('cache-control'), /no-store/);
  assert.match(receipt.headers.get('content-disposition'), /attachment/);
  assert.equal(await receipt.text(), '%PDF-1.7\nreceipt proof');
  await upload('%PDF-1.7\nreplacement', 'new.pdf');
  assert.equal(await (await request(`/${expense.id}/receipt`)).text(), '%PDF-1.7\nreplacement');
  assert.equal((await request(`/${expense.id}`, json('PUT', { ...data, amount_cents: 54321 }))).status, 200);
  const unused = (await (await request('/categories', json('POST', { name: 'Unused' }))).json()).category;
  assert.equal((await request(`/categories/${unused.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await request('/categories/equipment', { method: 'DELETE' })).status, 200);
  await pool.query(ddl);
  const groups = (await (await request('/categories')).json()).categories;
  assert.equal(groups.some(row => row.id === 'equipment' || row.id === unused.id), false);
  assert.equal((await request(`/${expense.id}`, { method: 'DELETE' })).status, 200);
  assert.equal((await request(`/${expense.id}/receipt`)).status, 404);
  assert.equal((await pool.query('select count(*)::int as count from overhead_expense_receipts')).rows[0].count, 0);
  assert.equal((await request(`/categories/${category.id}`, { method: 'DELETE' })).status, 200);
});
