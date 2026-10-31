import test from "node:test";
import assert from "node:assert/strict";
import { PROMPTS } from "./prompts.js";
import { buildPromptMessages, renderPromptTemplate, validatePromptDefinitions } from "./promptTemplates.js";

const examples = {
  show_context: { title: "Community concert", schedule_items: [] },
  event_page: { title: "Concert audio support", services_provided: ["A1 Labor"] },
  ai_instructions: "Emphasize audio operation; keep the client anonymous.",
  draft_fields: { title: "Concert", summary: "Audio support", services_provided: ["A1"] },
  social_post: { platform: "Instagram", text: "Original caption" },
  revision_instructions: "Make this shorter.",
  venue_text: "Gaylord",
  possible_venues: [{ venue_id: "venue_test", venue_name: "Gaylord National Harbor" }],
  possible_labor_rates: [{ id: "rate_test", name: "A1", possible_minimum_hours: [5, 10] }],
  current_date: "2026-10-30T12:00:00.000Z",
  description: "Confirmed community concert at 8am.",
  output_schema: { social_posts: [{ platform: "Instagram", post_type: "Feed caption", text: "", notes: "" }] },
};

for (const [name, prompt] of Object.entries(PROMPTS)) {
  test(`${name} renders all documented inputs and its JSON response schema`, () => {
    const variables = Object.fromEntries(Object.keys(prompt.variables)
      .filter((key) => key !== "output_schema" || !prompt.outputSchema)
      .map((key) => [key, examples[key]]));
    const messages = buildPromptMessages(name, variables);
    assert.deepEqual(messages.map(({ role }) => role), ["system", "user"]);
    for (const message of messages) assert.doesNotMatch(message.content, /\{\{[^{}]*\}\}/);
    for (const [key, value] of Object.entries(variables)) {
      assert.ok(messages.some(({ content }) => content.includes(typeof value === "string" ? value : JSON.stringify(value))), `Missing ${key}`);
    }
    assert.ok(messages[0].content.includes(JSON.stringify(prompt.outputSchema || variables.output_schema)));
  });
}

test("substitutions support repetition, whitespace, JSON data and literal dollar signs", () => {
  const result = renderPromptTemplate('{{ title }} / {{title}} / {{data}} / {{empty}} / {{nil}}', { title: "$& $$ $1", data: { count: 2 }, empty: "", nil: null });
  assert.equal(result, '$& $$ $1 / $& $$ $1 / {"count":2} /  / null');
});

test("inserted user instructions are literal and are never interpolated again", () => {
  const instructions = 'Keep {{client_name}} private. ${doNotEvaluate()}';
  const result = buildPromptMessages("eventPageRefinement", { draft_fields: {}, ai_instructions: instructions });
  assert.ok(result[1].content.includes(instructions));
  assert.equal(renderPromptTemplate('{"title":"example"}', {}), '{"title":"example"}');
});

test("missing values and misspelled caller variables produce useful errors", () => {
  assert.throws(() => buildPromptMessages("eventPageRefinement", { draft_fields: {} }), /missing a value for \{\{ai_instructions\}\}/);
  assert.throws(() => buildPromptMessages("eventPageRefinement", { draft_fields: {}, ai_instructions: undefined }), /missing a value for \{\{ai_instructions\}\}/);
  assert.throws(() => buildPromptMessages("eventPageRefinement", { ai_instruction: "typo" }), /unknown variable: "ai_instruction"/);
  assert.throws(() => buildPromptMessages("unknownPrompt"), /Unknown AI prompt/);
  assert.throws(() => buildPromptMessages("toString"), /Unknown AI prompt/);
});

test("template validation rejects undocumented or malformed placeholder names", () => {
  for (const variable of ["misspelled_name", "nested.path", "", "toString"]) {
    assert.throws(() => validatePromptDefinitions({ test: { system: `Use {{${variable}}}`, user: "", variables: {} } }), /undocumented placeholder/);
  }
  assert.doesNotThrow(() => validatePromptDefinitions());
});
