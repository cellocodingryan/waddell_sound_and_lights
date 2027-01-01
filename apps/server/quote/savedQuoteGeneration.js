import { pool } from "../db/pool.js";

async function transaction(db, run) {
  const client = await db.connect();
  try {
    await client.query("begin");
    const value = await run(client);
    await client.query("commit");
    return value;
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
async function notes(client, id, value) {
  await client.query(
    `insert into show_parameter_values(show_id,parameter_id,value)
    select $1,id,$2 from show_parameter_definitions where key='notes' and parent_id is null
    on conflict(show_id,parameter_id) do update set value=excluded.value`,
    [id, value],
  );
}
export function savedQuoteGeneration(db = pool) {
  return {
    async create(prompt, userId) {
      return transaction(db, async (client) => {
        const { rows } = await client.query(
          `insert into shows(title,status,quote_generation_prompt,quote_generation_status,quote_generation_created_by)
          values ('Generating quote…','QUOTE',$1,'queued',$2) returning id`,
          [prompt, userId],
        );
        await notes(client, rows[0].id, `Original AI prompt:\n${prompt}`);
        return rows[0].id;
      });
    },
    async run(id, generate) {
      await db.query(
        "update shows set quote_generation_status='running' where id=$1",
        [id],
      );
      try {
        const quote = await generate();
        await transaction(db, async (client) => {
          const { rows } = await client.query(
            "select quote_generation_prompt,updated_at,created_at,deleted_at from shows where id=$1 for update",
            [id],
          );
          const show = rows[0];
          if (!show) return;
          // A user may edit or delete the draft while the model is working.
          const edited =
            show.deleted_at ||
            new Date(show.updated_at).getTime() !==
              new Date(show.created_at).getTime();
          if (!edited) {
            await client.query(
              `update shows set title=$2,location_text=$3,venue_id=$4 where id=$1`,
              [
                id,
                quote.title || "Generated quote",
                quote.location_text || null,
                quote.venue_id || null,
              ],
            );
            await notes(
              client,
              id,
              [
                `Original AI prompt:\n${show.quote_generation_prompt}`,
                quote.notes,
              ]
                .filter(Boolean)
                .join("\n\n"),
            );
            for (const [index, item] of (
              quote.schedule_items || []
            ).entries()) {
              await client.query(
                `insert into show_schedule_items(show_id,item_type,starts_at,ends_at,labor_rate_id,notes,sort_order)
                values($1,$2,$3,$4,$5,$6,$7)`,
                [
                  id,
                  item.item_type || "show",
                  item.starts_at || null,
                  item.ends_at || null,
                  item.labor_rate_id || null,
                  item.notes || null,
                  index,
                ],
              );
            }
          }
          await client.query(
            `update shows set quote_generation_status=$2,quote_generation_result=$3::jsonb,quote_generation_finished_at=now() where id=$1`,
            [
              id,
              edited ? "review_required" : "completed",
              JSON.stringify(quote),
            ],
          );
        });
        return { quote, show_id: id };
      } catch (error) {
        await db.query(
          `update shows set quote_generation_status='failed',quote_generation_error=$2,quote_generation_finished_at=now() where id=$1`,
          [id, error.message || "Quote generation failed."],
        );
        throw error;
      }
    },
  };
}
export async function recoverSavedQuoteGenerations(db = pool) {
  await db.query(
    "update shows set quote_generation_status='failed',quote_generation_error='Generation was interrupted by a server restart. The original prompt is saved in Notes; start a new generation when ready.',quote_generation_finished_at=now() where quote_generation_status in ('queued','running')",
  );
}

export async function getSavedQuoteGeneration(req, res, next) {
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(req.params.id))
    return res.status(400).json({ error: "invalid_show_id" });
  try {
    const { rows } = await pool.query(
      `select id,quote_generation_prompt as prompt,quote_generation_status as status,
      quote_generation_error as error,quote_generation_result as result from shows where id=$1 and quote_generation_created_by=$2`,
      [req.params.id, req.session.user.id],
    );
    if (!rows.length) return res.status(404).json({ error: "not_found" });
    res.set("Cache-Control", "no-store");
    return res.json({ generation: rows[0] });
  } catch (error) {
    next(error);
  }
}
