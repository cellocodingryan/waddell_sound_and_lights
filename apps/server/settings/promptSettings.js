import { pool } from "../db/pool.js";
import { PROMPTS } from "../llm/prompts.js";
import { buildPromptMessages, validatePromptDefinitions } from "../llm/promptTemplates.js";

const labels = {
  eventPageDraft: "Event page draft",
  eventPageRefinement: "Event page refinement",
  socialPostsDraft: "Social captions",
  socialPostRevision: "Social caption revision",
  quoteParse: "Quote from description",
  showUpdate: "Show updates",
  venueMatch: "Venue matching",
};

// Fictional inputs for the editor preview, never data from a real show or client.
const examples = {
  show_context: { title: "Community concert", venue: { name: "Example Hall", city: "Frederick", state: "MD" }, has_rental_equipment: false, schedule_items: [{ item_type: "show", notes: "A1 audio operator" }] },
  event_page: { title: "Community concert audio", summary: "I handled audio operation for a community concert at Example Hall.", services_provided: ["Audio operation"], url: "https://example.com/events/community-concert" },
  draft_fields: { title: "Community concert", city: "Frederick", state: "MD", venue_name: "Example Hall", services_provided: ["Audio operation"], equipment_used: "A1 audio operator; labor only.", summary: "Audio support for a community concert." },
  ai_instructions: "Emphasize my audio role. Keep the client anonymous.",
  social_post: { platform: "Instagram", post_type: "Feed caption", text: "Audio support for a community concert at Example Hall." },
  revision_instructions: "Make this shorter and more conversational.",
  venue_text: "Example Hall",
  possible_venues: [{ venue_id: "example-venue", venue_name: "Example Hall", city: "Frederick", state: "MD" }],
  possible_labor_rates: [{ id: "example-rate", name: "A1", possible_minimum_hours: [5, 10] }],
  current_date: "2026-11-02T12:00:00-05:00",
  description: "Confirmed community concert at Example Hall on November 14, 2026. A1 audio operator, show 6–10pm.",
  output_schema: { social_posts: [{ platform: "Instagram", post_type: "Feed caption", text: "", notes: "" }] },
};

function promptError(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function definition(name) {
  if (!Object.hasOwn(PROMPTS, name)) throw promptError("Unknown AI prompt.", 404);
  return PROMPTS[name];
}

export function validatePromptSetting(name, templates) {
  const prompt = definition(name);
  for (const role of ["system", "user"]) {
    const text = templates?.[role];
    if (typeof text !== "string" || !text.trim() || text.length > 30000) {
      throw promptError(`The ${role} template must contain 1–30,000 characters.`);
    }
    const withoutPlaceholders = text.replace(/(?<!\{)\{\{[^{}]*\}\}(?!\})/g, "");
    // Closing braces also occur in ordinary nested JSON examples.
    if (withoutPlaceholders.includes("{{")) {
      throw promptError(`The ${role} template has an incomplete variable. Use {{variable_name}}.`);
    }
  }
  try {
    validatePromptDefinitions({ [name]: { ...prompt, system: templates.system, user: templates.user } });
  } catch (err) {
    throw promptError(err.message);
  }
  if (!/\{\{\s*output_schema\s*\}\}/.test(`${templates.system}\n${templates.user}`)) {
    throw promptError("Keep {{output_schema}} in one template so the AI knows the response format.");
  }
  return { system: templates.system, user: templates.user };
}

async function loadOverrides() {
  await pool.query(`create table if not exists app_settings (
    key text primary key,
    value jsonb not null default '{}'::jsonb,
    updated_at timestamptz not null default now()
  )`);
  const { rows } = await pool.query("select value from app_settings where key = 'llm_prompts' limit 1");
  const value = rows[0]?.value;
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function promptSetting(name, overrides) {
  const prompt = definition(name);
  const templates = Object.hasOwn(overrides, name) ? validatePromptSetting(name, overrides[name]) : prompt;
  return {
    key: name,
    label: labels[name],
    description: prompt.description,
    system: templates.system,
    user: templates.user,
    default_system: prompt.system,
    default_user: prompt.user,
    customized: templates.system !== prompt.system || templates.user !== prompt.user,
    variables: Object.entries(prompt.variables).map(([key, description]) => ({ key, description })),
    sample_variables: Object.fromEntries(Object.keys(prompt.variables).map((key) => [key, key === "output_schema" ? prompt.outputSchema || examples.output_schema : examples[key]])),
  };
}

export async function getPromptSettings() {
  const overrides = await loadOverrides();
  return Object.keys(labels).map((name) => promptSetting(name, overrides));
}

export async function updatePromptSetting(name, templates) {
  const value = validatePromptSetting(name, templates);
  await loadOverrides();
  // Merge only this workflow so simultaneous saves to different prompts are preserved.
  const { rows } = await pool.query(`insert into app_settings (key, value, updated_at)
    values ('llm_prompts', $1::jsonb, now())
    on conflict (key) do update
    set value = app_settings.value || excluded.value, updated_at = now()
    returning value`, [JSON.stringify({ [name]: value })]);
  return promptSetting(name, rows[0].value);
}

export async function buildConfiguredPromptMessages(name, variables = {}) {
  definition(name);
  const overrides = await loadOverrides();
  const templates = Object.hasOwn(overrides, name) ? validatePromptSetting(name, overrides[name]) : PROMPTS[name];
  return buildPromptMessages(name, variables, templates);
}
