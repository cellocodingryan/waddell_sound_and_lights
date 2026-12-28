import { pool } from "../db/pool.js";
import { loadPricedShows } from "../quote/quotes.controller.js";
import { logRequestError } from "../utils/logging.js";
import { buildBusinessSummary, dateOnly, normalizeOverhead, overheadCategories } from "./businessSummary.js";

export async function getBusinessSummary(req, res) {
  const requestedYear = req.query.year;
  if (requestedYear !== undefined && requestedYear !== "all" && !/^[1-9]\d{3}$/.test(String(requestedYear))) {
    return res.status(400).json({ error: "invalid_year" });
  }
  try {
    const [shows, clients, expenses, overhead, clock] = await Promise.all([
      loadPricedShows("analytics"),
      pool.query(`
        select distinct on (s.id) s.id as show_id, u.id, u.company_name, u.first_name, u.last_name, u.email
        from shows s
        left join show_clients sc on sc.show_id = s.id
        join users u on u.id = coalesce(s.client_user_id, sc.client_user_id)
        where s.deleted_at is null and s.status in ('CONFIRMED', 'QUOTE')
        order by s.id, sc.created_at, u.id
      `),
      pool.query(`select se.show_id, se.name, se.amount_cents, se.is_reimbursable
        from show_expenses se join shows s on s.id = se.show_id
        where s.deleted_at is null and s.status in ('CONFIRMED', 'QUOTE') order by se.sort_order, se.created_at`),
      pool.query(`select e.id, e.name, e.category, c.name as category_name, e.amount_cents, e.incurred_on::text from overhead_expenses e left join overhead_expense_categories c on c.id=e.category order by e.incurred_on desc, e.created_at desc`),
      pool.query(`select current_date::text as today`),
    ]);
    const today = clock.rows[0].today;
    return res.json(buildBusinessSummary({ shows, clients: clients.rows, expenses: expenses.rows, overhead: overhead.rows, today, year: String(requestedYear || today.slice(0, 4)) }));
  } catch (err) {
    logRequestError(req, err, "Business analytics failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function createOverheadExpense(req, res) {
  const category = req.body?.category;
  const categories = [...overheadCategories, 'equipment', 'supplies'];
  if (typeof category === 'string' && /^[0-9a-f-]{36}$/i.test(category)) categories.push(category);
  const expense = normalizeOverhead(req.body, categories);
  if (!expense || expense.incurred_on > dateOnly(new Date())) return res.status(400).json({ error: "invalid_overhead_expense" });
  try {
    const result = await pool.query(`insert into overhead_expenses (name, category, amount_cents, incurred_on)
      values ($1, $2, $3, $4) returning id`, [expense.name, expense.category, expense.amount_cents, expense.incurred_on]);
    return res.status(201).json({ expense: { id: result.rows[0].id, ...expense } });
  } catch (err) {
    if (err.code === "23503") return res.status(400).json({ error: "invalid_overhead_category" });
    logRequestError(req, err, "Saving overhead expense failed");
    return res.status(500).json({ error: "server_error" });
  }
}

export async function deleteOverheadExpense(req, res) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(req.params.id)) return res.status(400).json({ error: "invalid_id" });
  try {
    const result = await pool.query(`delete from overhead_expenses where id = $1 returning id`, [req.params.id]);
    return result.rows.length ? res.json({ ok: true }) : res.status(404).json({ error: "not_found" });
  } catch (err) {
    logRequestError(req, err, "Deleting overhead expense failed");
    return res.status(500).json({ error: "server_error" });
  }
}
