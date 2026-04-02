import "dotenv/config";
import path from "path";
import { fileURLToPath } from "url";
import { pool } from "../db/pool.js";
import { assessGarbageSpam } from "./spamFilter.js";

export async function reclassifyMessages() {
  const client = await pool.connect();

  try {
    const { rows } = await client.query(`
      SELECT
        m.id,
        m.subject,
        m.body,
        u.email AS from_email,
        trim(concat_ws(' ', u.first_name, u.last_name)) AS from_name
      FROM messages m
      JOIN users u ON u.id = m.from_user_id
      ORDER BY m.created_at ASC
    `);

    let filteredCount = 0;

    for (const message of rows) {
      const assessment = assessGarbageSpam({
        fromEmail: message.from_email,
        fromName: message.from_name,
        subject: message.subject,
        body: message.body,
      });

      await client.query(
        `
          UPDATE messages
          SET
            is_filtered = $2,
            filter_reasons = $3::text[]
          WHERE id = $1
        `,
        [message.id, assessment.blocked, assessment.reasons]
      );

      if (assessment.blocked) {
        filteredCount += 1;
      }
    }

    return {
      total: rows.length,
      filtered: filteredCount,
    };
  } finally {
    client.release();
  }
}

const isRunDirectly = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isRunDirectly) {
  reclassifyMessages()
    .then((result) => {
      console.log(`Reclassified ${result.total} messages.`);
      console.log(`Marked ${result.filtered} messages as filtered.`);
    })
    .catch((error) => {
      console.error("Failed to reclassify messages", error);
      process.exitCode = 1;
    })
    .finally(() => {
      pool.end().catch(() => {});
    });
}
