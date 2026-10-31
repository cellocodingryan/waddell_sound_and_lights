import { readFile } from "node:fs/promises";
import { PROMPTS } from "../llm/prompts.js";
import { buildPromptMessages } from "../llm/promptTemplates.js";

const [name, variablesFile] = process.argv.slice(2);
if (!name || name === "--list") {
  for (const [key, prompt] of Object.entries(PROMPTS)) console.log(`${key}: ${prompt.description}`);
} else if (!Object.hasOwn(PROMPTS, name)) {
  console.error(`Unknown prompt: ${name}. Use --list to see available prompts.`);
  process.exitCode = 1;
} else if (!variablesFile) {
  console.log(`${name}: ${PROMPTS[name].description}\n\nVariables (supply a JSON file to preview):`);
  for (const [key, description] of Object.entries(PROMPTS[name].variables)) {
    console.log(`  ${key}${key === "output_schema" && PROMPTS[name].outputSchema ? " (automatic)" : ""}: ${description}`);
  }
} else {
  try {
    const variables = JSON.parse(await readFile(variablesFile, "utf8"));
    if (!variables || typeof variables !== "object" || Array.isArray(variables)) throw new Error("The variables file must contain a JSON object.");
    for (const message of buildPromptMessages(name, variables)) console.log(`--- ${message.role.toUpperCase()} ---\n${message.content}\n`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
