export const overheadCategories = ["insurance", "storage", "software", "vehicle", "marketing", "utilities", "other"];

export function dateOnly(value) {
  if (!value) return null;
  if (typeof value === "string") return value.slice(0, 10);
  return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
}

export function normalizeOverhead(body = {}, categories = overheadCategories) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const date = body.incurred_on;
  const parsed = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00Z`) : null;
  if (!name || name.length > 200 || !categories.includes(body.category)
    || !Number.isInteger(body.amount_cents) || body.amount_cents <= 0 || body.amount_cents > 2147483647
    || !parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) return null;
  return { name, category: body.category, amount_cents: body.amount_cents, incurred_on: date };
}

export function buildBusinessSummary({ shows, clients, expenses, overhead, today, year }) {
  const inYear = (date) => date && (year === "all" || date.startsWith(`${year}-`));
  const clientByShow = new Map(clients.map((client) => [client.show_id, client]));
  const expensesByShow = new Map();
  for (const expense of expenses) {
    const rows = expensesByShow.get(expense.show_id) || [];
    rows.push({ name: expense.name, amount_cents: Number(expense.amount_cents), is_reimbursable: expense.is_reimbursable });
    expensesByShow.set(expense.show_id, rows);
  }
  const eligible = shows.filter((show) => !show.deleted_at && ["CONFIRMED", "QUOTE"].includes(show.status));
  const years = [...new Set([Number(today.slice(0, 4)), ...eligible.map((show) => Number(dateOnly(show.event_date)?.slice(0, 4))), ...overhead.map((row) => Number(dateOnly(row.incurred_on)?.slice(0, 4)))])].filter(Boolean).sort((a, b) => b - a);
  const rows = eligible.filter((show) => inYear(dateOnly(show.event_date))).map((show) => {
    const client = clientByShow.get(show.id);
    const showExpenses = expensesByShow.get(show.id) || [];
    const service = Number(show.revenue_total_cents || 0);
    const reimbursement = showExpenses.filter((expense) => expense.is_reimbursable).reduce((sum, expense) => sum + expense.amount_cents, 0);
    const recordedCosts = showExpenses.reduce((sum, expense) => sum + expense.amount_cents, 0);
    const billed = service + reimbursement;
    const collected = show.paid_in_full ? Math.max(billed, Number(show.paid_amount_cents || 0)) : Number(show.paid_amount_cents || 0);
    return {
      id: show.id, title: show.title || show.requested_service || "Untitled show", date: dateOnly(show.event_date),
      stage: show.status === "QUOTE" ? "quote" : dateOnly(show.event_date) > today ? "upcoming" : "performed",
      client_id: client?.id || "unassigned",
      client_name: client?.company_name || [client?.first_name, client?.last_name].filter(Boolean).join(" ") || client?.email || "Unassigned client",
      revenue_cents: service, reimbursement_cents: reimbursement, billed_cents: billed,
      collected_cents: collected, outstanding_cents: Math.max(0, billed - collected),
      expense_cents: recordedCosts, remaining_cents: billed - recordedCosts, expenses: showExpenses,
    };
  });
  const performed = rows.filter((row) => row.stage === "performed");
  const sum = (list, key) => list.reduce((total, row) => total + row[key], 0);
  const selectedOverhead = overhead.filter((row) => inYear(dateOnly(row.incurred_on)) && dateOnly(row.incurred_on) <= today)
    .map((row) => ({ ...row, amount_cents: Number(row.amount_cents), incurred_on: dateOnly(row.incurred_on) }));
  const overheadTotal = sum(selectedOverhead, "amount_cents");
  const byClient = new Map();
  for (const row of rows) {
    if (!byClient.has(row.client_id)) byClient.set(row.client_id, {
      id: row.client_id, name: row.client_name, show_count: 0, revenue_cents: 0, collected_cents: 0,
      outstanding_cents: 0, expense_cents: 0, remaining_cents: 0, upcoming_cents: 0, quote_cents: 0,
    });
    const client = byClient.get(row.client_id);
    if (row.stage === "performed") {
      client.show_count++;
      for (const key of ["revenue_cents", "collected_cents", "outstanding_cents", "expense_cents", "remaining_cents"]) client[key] += row[key];
    } else client[row.stage === "quote" ? "quote_cents" : "upcoming_cents"] += row.revenue_cents;
  }
  const monthly = new Map();
  for (const row of performed) {
    const month = row.date.slice(0, 7);
    if (!monthly.has(month)) monthly.set(month, { month, revenue_cents: 0, expense_cents: 0, overhead_cents: 0 });
    monthly.get(month).revenue_cents += row.revenue_cents;
    monthly.get(month).expense_cents += row.expense_cents;
  }
  for (const row of selectedOverhead) {
    const month = row.incurred_on.slice(0, 7);
    if (!monthly.has(month)) monthly.set(month, { month, revenue_cents: 0, expense_cents: 0, overhead_cents: 0 });
    monthly.get(month).overhead_cents += row.amount_cents;
  }
  const rankedClients = [...byClient.values()].sort((a, b) => b.revenue_cents - a.revenue_cents || b.upcoming_cents - a.upcoming_cents || a.name.localeCompare(b.name));
  const revenue = sum(performed, "revenue_cents");
  return {
    year, years, today,
    totals: {
      revenue_cents: revenue, show_count: performed.length,
      collected_cents: sum(performed, "collected_cents"), outstanding_cents: sum(performed, "outstanding_cents"),
      reimbursement_cents: sum(performed, "reimbursement_cents"), expense_cents: sum(performed, "expense_cents"),
      overhead_cents: overheadTotal, remaining_cents: sum(performed, "remaining_cents") - overheadTotal,
      upcoming_cents: sum(rows.filter((row) => row.stage === "upcoming"), "revenue_cents"),
      quote_cents: sum(rows.filter((row) => row.stage === "quote"), "revenue_cents"),
      average_show_cents: performed.length ? Math.round(revenue / performed.length) : 0,
      repeat_client_count: rankedClients.filter((client) => client.id !== "unassigned" && client.show_count > 1).length,
      top_client_share: revenue ? Math.round(((rankedClients.find((client) => client.id !== "unassigned")?.revenue_cents || 0) / revenue) * 100) : 0,
      unassigned_show_count: performed.filter((row) => row.client_id === "unassigned").length,
      shows_without_expenses: performed.filter((row) => !row.expenses.length).length,
      undated_show_count: eligible.filter((show) => !dateOnly(show.event_date)).length,
    },
    clients: rankedClients, shows: rows, monthly: [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month)), overhead: selectedOverhead,
  };
}
