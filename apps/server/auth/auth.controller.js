import { isBusinessAdmin } from "./requireBusinessAdmin.js";
import bcrypt from "bcrypt";
import { pool } from "../db/pool.js";
import { logRequestError } from "../utils/logging.js";

export async function register(req, res) {
  try {
    const { email, password, first_name, last_name } = req.body ?? {};

    if (typeof email !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "invalid_input" });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: "password_too_short" });
    }

    const cleanEmail = email.trim().toLowerCase();
    const hash = await bcrypt.hash(password, 12);

    // --------------------------------------------------------
    // STEP 1 — See if a user exists with this email
    // --------------------------------------------------------
    const { rows: existing } = await pool.query(
      `select *
         from users
        where email = $1`,
      [cleanEmail]
    );

    // --------------------------------------------------------
    // CASE A — User exists
    // --------------------------------------------------------
    if (existing.length > 0) {
      const user = existing[0];

      // A1: If user is REAL → cannot register again
      if (user.is_created) {
        return res.status(409).json({ error: "email_exists" });
      }

      // Public registration must not claim the configured administrator placeholder.
      if (isBusinessAdmin(user)) return res.status(403).json({ error: "administrator_registration_disabled" });

      // A2: User is a placeholder → MERGE
      const mergedFirst = first_name || user.first_name;
      const mergedLast  = last_name  || user.last_name;

      const { rows: updated } = await pool.query(
        `update users
            set password_hash = $1,
                is_created = true,
                created_at = coalesce(created_at, now()),
                first_name = coalesce($2, first_name),
                last_name  = coalesce($3, last_name)
          where id = $4
          returning id, email, first_name, last_name, created_at`,
        [hash, mergedFirst, mergedLast, user.id]
      );

      req.session.user = { id: updated[0].id, email: updated[0].email };
      return res.status(200).json({ user: { ...req.session.user, is_master: isBusinessAdmin(req.session.user) } });
    }

    // --------------------------------------------------------
    // CASE B — No user exists → create new user
    // --------------------------------------------------------
    const { rows: created } = await pool.query(
      `insert into users (email, password_hash, is_created, created_at, first_name, last_name)
       values ($1, $2, true, now(), $3, $4)
       returning id, email, created_at`,
      [cleanEmail, hash, first_name || null, last_name || null]
    );

    req.session.user = { id: created[0].id, email: created[0].email };

    return res.status(201).json({ user: { ...req.session.user, is_master: isBusinessAdmin(req.session.user) } });

  } catch (e) {
    if (e.code === "23505") {
      return res.status(409).json({ error: "email_exists" });
    }
    logRequestError(req, e, "Register failed");
    return res.status(500).json({ error: "server_error" });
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
    res.json({ user: { ...req.session.user, is_master: isBusinessAdmin(req.session.user) } });
  } catch (e) {
    logRequestError(req, e, "Login failed");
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
  res.json({ user: req.session?.user ? { ...req.session.user, is_master: isBusinessAdmin(req.session.user) } : null });
}
