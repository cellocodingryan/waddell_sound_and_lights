import { Router } from "express";
import crypto from "node:crypto";
import { pool } from "../db/pool.js";
import { requireBusinessAdmin } from "../auth/requireBusinessAdmin.js";
import { createLlmJob } from "../llm/llmJobs.js";
import { requestJsonCompletion } from "../llm/completion.js";
import { getLlmModelForWorkflow } from "../settings/llmSettings.js";
export function normalizeArticle(result) {
  if (
    !result ||
    typeof result.title !== "string" ||
    !result.title.trim() ||
    result.title.length > 200 ||
    typeof result.description !== "string" ||
    result.description.length > 500 ||
    typeof result.intro !== "string" ||
    result.intro.length > 20000 ||
    !Array.isArray(result.sections) ||
    !result.sections.length ||
    result.sections.length > 30 ||
    result.sections.some(
      (item) =>
        typeof item?.heading !== "string" ||
        typeof item?.body !== "string" ||
        item.heading.length > 1000 ||
        item.body.length > 20000,
    )
  )
    throw Error(
      "The model did not return a usable article. Try a more specific brief.",
    );
  return {
    title: result.title,
    description: result.description,
    intro: result.intro,
    sections: result.sections,
  };
}
export async function generateArticleDraft(db, id, topic, generate) {
  await db.query("update site_pages set ai_status='running' where id=$1", [id]);
  try {
    const article = normalizeArticle(await generate(topic));
    await db.query(
      "update site_pages set ai_result=$2::jsonb,ai_status='completed',ai_error=null where id=$1",
      [id, JSON.stringify(article)],
    );
    return article;
  } catch (error) {
    await db.query(
      "update site_pages set ai_status='failed',ai_error=$2 where id=$1",
      [id, error.message],
    );
    throw error;
  }
}
export const articleAdminRouter = Router();
articleAdminRouter.post(
  "/admin/articles/generate",
  requireBusinessAdmin,
  async (req, res, next) => {
    const topic =
      typeof req.body?.topic === "string" ? req.body.topic.trim() : "";
    if (topic.length < 10 || topic.length > 10000)
      return res
        .status(400)
        .json({ error: "Describe the article in 10–10,000 characters." });
    try {
      const { rows } = await pool.query(
        `insert into site_pages(path,kind,title,ai_prompt,ai_status) values($1,'article',$2,$3,'queued') returning id`,
        [`/learn/draft-${crypto.randomUUID()}`, topic.slice(0, 180), topic],
      );
      const id = rows[0].id;
      const job = await createLlmJob({
        jobType: "article_generate",
        targetId: id,
        createdBy: req.session.user.id,
        input: { topic },
        run: () =>
          generateArticleDraft(pool, id, topic, async (brief) =>
            requestJsonCompletion({
              baseUrl:
                process.env.LOCAL_LLM_BASE_URL || "http://localhost:8080",
              workflow: "article",
              stage: "Resource article",
              model: await getLlmModelForWorkflow("event_pages"),
              max_tokens: 8192,
              response_format: { type: "json_object" },
              messages: [
                {
                  role: "system",
                  content:
                    "Write useful event-production resource content for people hiring Waddell Sound & Lights in DC, Maryland and Northern Virginia. Return a JSON object with title, description (under 500 characters), intro and sections (objects with heading and body). Write plain text. Do not invent prices, credentials, testimonials, completed work or guarantees. Be clear when an event-specific quote or qualified professional is needed. Do not include HTML. The owner will review this draft before publication.",
                },
                { role: "user", content: brief },
              ],
            }),
          ),
      });
      res.status(202).json({ id, llm_job: job });
    } catch (error) {
      next(error);
    }
  },
);
