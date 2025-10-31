import bcrypt from "bcrypt";
import { pool } from "../db/pool.js";

export async function register(req, res) {
  try {
    const { email, password } = req.body ?? {};
    if (typeof email !== "string" || typeof password !== "string")
      return res.status(400).json({ error: "invalid_input", type: typeof email});
    if (password.length < 8)
      return res.status(400).json({ error: "password_too_short" });

    const hash = await bcrypt.hash(password, 12);
    const q = `insert into users(email, password_hash)
               values ($1,$2)
               returning id, email, created_at`;
    const { rows } = await pool.query(q, [email.trim().toLowerCase(), hash]);

    req.session.user = { id: rows[0].id, email: rows[0].email };
    res.status(201).json({ user: req.session.user });
  } catch (e) {
    if (e.code === "23505") return res.status(409).json({ error: "email_exists" });
    console.error(e);
    res.status(500).json({ error: "server_error" });
  }
}

export async function login(req, res) {
  try {
    const { email, password } = req.body ?? {};
    if (typeof email !== "string" || typeof password !== "string")
      return res.status(400).json({ error: "invalid_input" });

    const { rows } = await pool.query(
      `select id, email, password_hash from users where email = $1`,
      [email.trim().toLowerCase()]
    );
    const user = rows[0];
    if (!user) return res.status(401).json({ error: "invalid_credentials" });

    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: "invalid_credentials" });

    req.session.user = { id: user.id, email: user.email };
    res.json({ user: req.session.user });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "server_error" });
  }
}

export function logout(req, res) {
  req.session.destroy(() => {
    res.clearCookie("sid");
    res.json({ ok: true });
  });
}

export function me(req, res) {
  res.json({ user: req.session?.user ?? null });
}
