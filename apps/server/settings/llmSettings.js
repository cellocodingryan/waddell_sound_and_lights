import { pool } from "../db/pool.js";

const defaultModel = process.env.LOCAL_LLM_MODEL || "Qwen2.5-14B-Instruct-Q4_K_M";
const localLlmBaseUrl = process.env.LOCAL_LLM_BASE_URL || "http://localhost:8080";

const workflowLabels = {
  event_pages: "Event pages",
  message_replies: "Message reply drafts",
  quote_creation: "Creating quote",
  event_editing: "Editing an event",
};

const fallbackModelSettings = new Map(
  Object.keys(workflowLabels).map((key) => [key, defaultModel])
);

function cleanModel(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, 160);
}

export function llmWorkflowKeys() {
  return Object.keys(workflowLabels);
}

async function ensureSettingsTable(db = pool) {
  await db.query(`
    create table if not exists app_settings (
      key text primary key,
      value jsonb not null default '{}'::jsonb,
      updated_at timestamptz not null default now()
    )
  `);
}

async function loadStoredModels(db = pool) {
  await ensureSettingsTable(db);
  const result = await db.query(
    `select value from app_settings where key = 'llm_models' limit 1`
  );
  const value = result.rows[0]?.value;
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

// Draft generation can reuse its lock-holding client instead of waiting for
// another pool connection while concurrent requests hold the remaining clients.
export async function getLlmModelForWorkflow(workflow, db = pool) {
  if (!workflowLabels[workflow]) return defaultModel;
  try {
    const storedModels = await loadStoredModels(db);
    return cleanModel(storedModels[workflow]) || defaultModel;
  } catch (err) {
    console.error("Loading LLM model setting failed", err);
    return fallbackModelSettings.get(workflow) || defaultModel;
  }
}

export async function getLlmSettings() {
  const storedModels = await loadStoredModels();
  return {
    default_model: defaultModel,
    workflows: Object.entries(workflowLabels).map(([key, label]) => ({
      key,
      label,
      model: cleanModel(storedModels[key]) || defaultModel,
    })),
  };
}

export async function updateLlmSettings(values = {}) {
  const nextModels = {};
  for (const key of llmWorkflowKeys()) {
    const model = cleanModel(values[key]);
    nextModels[key] = model || defaultModel;
    fallbackModelSettings.set(key, nextModels[key]);
  }
  await ensureSettingsTable();
  await pool.query(
    `
      insert into app_settings (key, value, updated_at)
      values ('llm_models', $1::jsonb, now())
      on conflict (key)
      do update set value = excluded.value, updated_at = now()
    `,
    [JSON.stringify(nextModels)]
  );
  return getLlmSettings();
}

export async function listAvailableLlmModels() {
  const res = await fetch(`${localLlmBaseUrl.replace(/\/$/, "")}/v1/models`, {
    headers: { "Content-Type": "application/json" },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = new Error(data.error?.message || data.error || "llm_models_unavailable");
    error.status = res.status;
    throw error;
  }

  const models = Array.isArray(data.data)
    ? data.data
        .map((model) => cleanModel(model?.id || model?.name))
        .filter(Boolean)
    : [];

  return {
    base_url: localLlmBaseUrl,
    models: [...new Set(models)].sort((a, b) => a.localeCompare(b)),
  };
}
