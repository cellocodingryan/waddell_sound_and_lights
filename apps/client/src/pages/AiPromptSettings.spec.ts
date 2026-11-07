import { expect, test, type Page } from "@playwright/test";
import { expectPageToRender } from "../test/pageSmoke";

function promptFixture(key = "eventPageRefinement", label = "Event page refinement") {
  return {
    key, label, description: "Polish event copy with private instructions.", customized: false,
    system: "Return JSON: {{output_schema}}", user: "Facts: {{draft_fields}}\nGuidance: {{ai_instructions}}",
    default_system: "Return JSON: {{output_schema}}", default_user: "Facts: {{draft_fields}}\nGuidance: {{ai_instructions}}",
    variables: [
      { key: "output_schema", description: "Required response shape, supplied automatically." },
      { key: "draft_fields", description: "The event facts." },
      { key: "ai_instructions", description: "Private author guidance." },
    ],
    sample_variables: { output_schema: { title: "" }, draft_fields: { title: "Community concert" }, ai_instructions: "Use first person." },
  };
}

async function setup(page: Page, options: { failSave?: boolean } = {}) {
  await expectPageToRender(page, { path: "/settings", expectedText: "Settings" });
  const prompts = [promptFixture(), promptFixture("socialPostsDraft", "Social captions")];
  const writes: unknown[] = [];
  await page.route("**/api/settings/llm/prompts", (route) => route.fulfill({ json: { prompts } }));
  await page.route("**/api/settings/llm/prompts/*", (route) => {
    const value = route.request().postDataJSON();
    writes.push(value);
    if (options.failSave) return route.fulfill({ status: 500, json: { error: "Could not save this prompt. Please try again." } });
    const prompt = prompts.find((item) => item.key === route.request().url().split("/").pop())!;
    Object.assign(prompt, value);
    prompt.customized = prompt.system !== prompt.default_system || prompt.user !== prompt.default_user;
    return route.fulfill({ json: { prompt } });
  });
  await page.goto("/settings?tab=prompts");
  await expect(page.getByLabel("Instructions (system)")).toBeVisible();
  return { prompts, writes };
}

test("AI prompt editor inserts at the cursor, previews literal values, saves, reloads, and restores defaults", async ({ page }) => {
  const { writes, prompts } = await setup(page);
  const system = page.getByLabel("Instructions (system)");
  const user = page.getByLabel("Request template (user)");
  await user.fill("Facts: {{draft_fields}}\nGuidance: ");
  await user.evaluate((element: HTMLTextAreaElement) => { element.focus(); element.setSelectionRange(element.value.length, element.value.length); });
  await page.getByRole("button", { name: "Insert {{ai_instructions}}", exact: true }).click();
  await expect(user).toHaveValue("Facts: {{draft_fields}}\nGuidance: {{ai_instructions}}");
  await system.fill("Write in my voice. Return JSON: {{output_schema}}");
  await page.getByText("Preview with sample values", { exact: true }).click();
  await expect(page.getByTestId("prompt-preview-user")).toContainText('Facts: {"title":"Community concert"}');
  await page.getByLabel("Sample values (JSON)").fill(JSON.stringify({ draft_fields: { title: "Sample gala" }, ai_instructions: "$& {{keep_literal}}" }));
  await expect(page.getByTestId("prompt-preview-user")).toContainText("Guidance: $& {{keep_literal}}");
  await page.getByRole("button", { name: "Save prompt", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("New AI requests will use this prompt.");
  expect(writes).toEqual([{ system: "Write in my voice. Return JSON: {{output_schema}}", user: prompts[0].default_user }]);
  await page.reload();
  await expect(system).toHaveValue("Write in my voice. Return JSON: {{output_schema}}");
  await page.getByRole("button", { name: "Restore default text" }).click();
  await expect(system).toHaveValue(prompts[0].default_system);
  expect(writes).toHaveLength(1);
  await page.getByRole("button", { name: "Save prompt", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("saved");
  await page.reload();
  await expect(system).toHaveValue(prompts[0].default_system);
  expect(writes).toHaveLength(2);
});

test("AI prompt drafts survive task and settings tab changes; invalid placeholders prevent saving", async ({ page }) => {
  const { writes } = await setup(page);
  const system = page.getByLabel("Instructions (system)");
  const user = page.getByLabel("Request template (user)");
  await system.fill("Draft changes {{output_schema}}");
  await page.getByRole("button", { name: "Social captions", exact: false }).click();
  await user.fill("Second draft {{draft_fields}} {{ai_instructions}}");
  await page.getByRole("button", { name: "Event page refinement", exact: false }).click();
  await expect(system).toHaveValue("Draft changes {{output_schema}}");
  await page.getByRole("button", { name: "LLM Models", exact: true }).click();
  await page.getByRole("button", { name: "AI prompts", exact: true }).click();
  await expect(system).toHaveValue("Draft changes {{output_schema}}");
  for (const invalid of ["{{typo}}", "{{draft_fields", "{{{draft_fields}}}"]) {
    await user.fill(invalid);
    await expect(page.getByRole("button", { name: "Save prompt", exact: true })).toBeDisabled();
    await expect(page.getByRole("alert")).toBeVisible();
  }
  await user.fill("{{draft_fields}}");
  await system.fill('Example: {"outer":{"inner":true}}\n{{output_schema}}');
  await expect(page.getByRole("button", { name: "Save prompt", exact: true })).toBeEnabled();
  await system.fill("Missing the response schema");
  await expect(page.getByRole("alert")).toContainText("Keep {{output_schema}}");
  expect(writes).toEqual([]);
});

test("save failures keep the edited prompt and show an actionable error", async ({ page }) => {
  const { writes } = await setup(page, { failSave: true });
  const system = page.getByLabel("Instructions (system)");
  await system.fill("My custom rules {{output_schema}}");
  await page.getByRole("button", { name: "Save prompt", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Could not save this prompt. Please try again.");
  await expect(system).toHaveValue("My custom rules {{output_schema}}");
  await expect(page.getByRole("button", { name: "Save prompt", exact: true })).toBeEnabled();
  expect(writes).toHaveLength(1);
});
