import { pool } from "../db/pool.js";

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || "");
const clamp = (s, n) => (s ?? "").toString().slice(0, n).trim();

function clientIp(req) {
  return (
    req.headers["cf-connecting-ip"] ||
    req.headers["x-forwarded-for"]?.split(",")[0]?.trim() ||
    req.headers["x-real-ip"] ||
    req.socket?.remoteAddress ||
    null
  );
}

export async function createQuickQuestion(req, res) {
  const { name = "", email = "", message = "", subject = "", company = "" } = req.body ?? {};

  // honeypot
  if (company.trim()) return res.status(204).end();

  // required fields
  if (!name.trim() || !isEmail(email) || !message.trim()) {
    return res.status(400).json({ error: "invalid_input" });
  }

  // inferred metadata
  const ua = clamp(req.headers["user-agent"], 500);
  const referer = clamp(req.headers["referer"], 500);
  const origin = clamp(req.headers["origin"], 300);
  const host = clamp(req.headers["host"], 200);
  const acceptLanguage = clamp(req.headers["accept-language"], 120);
  const ip = clientIp(req);

  // pick UTM from query string if present
  const url = new URL(req.originalUrl, `http://${host || "localhost"}`);
  const utm = {
    source: clamp(url.searchParams.get("utm_source"), 120),
    medium: clamp(url.searchParams.get("utm_medium"), 120),
    campaign: clamp(url.searchParams.get("utm_campaign"), 120),
    term: clamp(url.searchParams.get("utm_term"), 120),
    content: clamp(url.searchParams.get("utm_content"), 120),
  };

  try {
    const { rows } = await pool.query(
      `insert into quick_questions
         (name,email,subject,message,ip,ua,referer,origin,host,accept_language,
          utm_source,utm_medium,utm_campaign,utm_term,utm_content)
       values
         ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       returning id, created_at`,
      [
        clamp(name, 120),
        clamp(email.toLowerCase(), 200),
        subject ? clamp(subject, 200) : null,
        clamp(message, 8000),
        ip,
        ua,
        referer,
        origin,
        host,
        acceptLanguage,
        utm.source || null,
        utm.medium || null,
        utm.campaign || null,
        utm.term || null,
        utm.content || null,
      ]
    );

    return res.status(201).json({
      ok: true,
      id: rows[0].id,
      created_at: rows[0].created_at,
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "server_error" });
  }
}
