import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import express from "express";
import { pool } from "../db/pool.js";
import { PROMPTS } from "../llm/prompts.js";
import { buildPromptMessages } from "../llm/promptTemplates.js";
import { buildConfiguredPromptMessages, getPromptSettings, updatePromptSetting, validatePromptSetting } from "./promptSettings.js";
import { settingsRouter } from "./settings.routes.js";

function mockStorage(t) {
  const stored = {};
  t.mock.method(pool, "query", async (sql, values = []) => {
    if (sql.includes("create table if not exists app_settings")) return { rows: [] };
    if (sql.includes("select value from app_settings where key = 'llm_prompts'")) return { rows: [{ value: structuredClone(stored) }] };
    if (sql.includes("insert into app_settings")) {
      assert.match(sql, /app_settings.value \|\| excluded.value/);
      Object.assign(stored, JSON.parse(values[0]));
      return { rows: [{ value: structuredClone(stored) }] };
    }
    throw new Error(`Unexpected query: ${sql}`);
  });
  return stored;
}

test("all seven prompts expose their defaults, documented variables, and usable fictional preview values", async (t) => {
  mockStorage(t);
  const prompts = await getPromptSettings();
  assert.equal(prompts.length, 7);
  for (const prompt of prompts) {
    assert.equal(prompt.customized, false);
    assert.equal(prompt.system, PROMPTS[prompt.key].system);
    assert.deepEqual(prompt.variables.map(({ key }) => key), Object.keys(PROMPTS[prompt.key].variables));
    const rendered = await buildConfiguredPromptMessages(prompt.key, prompt.sample_variables);
    assert.deepEqual(rendered, buildPromptMessages(prompt.key, prompt.sample_variables));
    assert.doesNotMatch(JSON.stringify(rendered), /\{\{[^{}]*\}\}/);
  }
});

test("saved templates survive reload, apply to every workflow immediately, and restore defaults independently", async (t) => {
  const stored = mockStorage(t);
  const prompts = await getPromptSettings();
  for (const prompt of prompts) {
    const system = `Custom ${prompt.key}: {{output_schema}}`;
    const user = prompt.variables.filter(({ key }) => key !== "output_schema").map(({ key }) => `{{${key}}}`).join("\n");
    const saved = await updatePromptSetting(prompt.key, { system, user, variables: { ignored: true } });
    assert.equal(saved.customized, true);
    assert.equal(saved.default_system, PROMPTS[prompt.key].system);
    assert.deepEqual(Object.keys(stored[prompt.key]), ["system", "user"]);
    const runtime = await buildConfiguredPromptMessages(prompt.key, prompt.sample_variables);
    assert.ok(runtime[0].content.startsWith(`Custom ${prompt.key}: `));
    assert.doesNotMatch(JSON.stringify(runtime), /\{\{/);
  }
  assert.equal((await getPromptSettings()).filter(({ customized }) => customized).length, 7);
  const restored = await updatePromptSetting("quoteParse", PROMPTS.quoteParse);
  assert.equal(restored.customized, false);
  assert.equal((await getPromptSettings()).filter(({ customized }) => customized).length, 6);
  const instructions = '$& {{keep_literal}} ${doNotExecute()}';
  await updatePromptSetting("eventPageRefinement", { system: "Return {{output_schema}}", user: "Guidance: {{ai_instructions}}\n{{draft_fields}}" });
  const runtime = await buildConfiguredPromptMessages("eventPageRefinement", { ai_instructions: instructions, draft_fields: {} });
  assert.equal(runtime[1].content, `Guidance: ${instructions}\n{}`);
});

test("invalid templates are rejected before writing, with fixed variables and response format protected", async (t) => {
  mockStorage(t);
  const valid = { system: "Return {{output_schema}}", user: "{{description}}" };
  assert.doesNotThrow(() => validatePromptSetting("quoteParse", valid));
  assert.doesNotThrow(() => validatePromptSetting("quoteParse", { ...valid, user: 'Example: {"outer":{"inner":true}}\n{{description}}' }));
  for (const templates of [
    null, {}, { ...valid, user: "" }, { ...valid, system: " ".repeat(3) },
    { ...valid, user: "x".repeat(30001) }, { ...valid, user: "{{typo}}" },
    { ...valid, user: "{{description" },
    { ...valid, user: "{{{description}}}" }, { ...valid, user: "{{nested.path}}" },
    { ...valid, user: "{{toString}}" }, { ...valid, system: "No response schema" },
  ]) {
    await assert.rejects(updatePromptSetting("quoteParse", templates), { status: 400 });
  }
  await assert.rejects(updatePromptSetting("toString", valid), { status: 404 });
  assert.equal(pool.query.mock.callCount(), 0);
});

test("prompt API requires authentication, persists valid edits, and reports validation and storage errors", async (t) => {
  mockStorage(t);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (req.get("Authorization") === "test-user") req.session = { user: { id: "test-user" } };
    next();
  });
  app.use("/api/settings", settingsRouter);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/api/settings/llm/prompts`;
  const headers = { Authorization: "test-user", "Content-Type": "application/json" };
  const body = JSON.stringify({ system: "Only JSON: {{output_schema}}", user: "{{description}}" });
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(`${url}/quoteParse`, { method: "PUT", body, headers: { "Content-Type": "application/json" } })).status, 401);
  assert.equal(pool.query.mock.callCount(), 0);
  assert.equal((await fetch(url, { headers })).status, 200);
  const saved = await fetch(`${url}/quoteParse`, { method: "PUT", headers, body });
  assert.equal(saved.status, 200);
  assert.equal((await saved.json()).prompt.system, "Only JSON: {{output_schema}}");
  const invalid = await fetch(`${url}/quoteParse`, { method: "PUT", headers, body: JSON.stringify({ system: "missing schema", user: "{{description}}" }) });
  assert.equal(invalid.status, 400);
  assert.match((await invalid.json()).error, /output_schema/);
  assert.equal((await fetch(`${url}/unknown`, { method: "PUT", headers, body })).status, 404);
  t.mock.method(pool, "query", async () => { throw new Error("Database unavailable"); });
  t.mock.method(console, "error", () => {});
  const failed = await fetch(`${url}/quoteParse`, { method: "PUT", headers, body });
  assert.equal(failed.status, 500);
  assert.match((await failed.json()).error, /Could not save/);
});
