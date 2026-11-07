import { PROMPTS } from "./prompts.js";

const placeholderPattern = /\{\{\s*([^{}]*?)\s*\}\}/g;
const variableNamePattern = /^[a-z][a-z0-9_]*$/;

export function validatePromptDefinitions(definitions = PROMPTS) {
  for (const [name, prompt] of Object.entries(definitions)) {
    for (const role of ["system", "user"]) {
      if (typeof prompt[role] !== "string") throw new Error(`Prompt "${name}" needs a ${role} template.`);
      for (const [, variable] of prompt[role].matchAll(placeholderPattern)) {
        if (!variableNamePattern.test(variable) || !Object.hasOwn(prompt.variables, variable)) {
          throw new Error(`Prompt "${name}" has an undocumented placeholder: {{${variable}}}. Add it to variables and supply its value in the caller.`);
        }
      }
    }
  }
}

export function renderPromptTemplate(template, variables, name = "template") {
  // Replace once: placeholder-like text inside a user's instructions stays literal.
  return template.replace(placeholderPattern, (_match, variable) => {
    if (!Object.hasOwn(variables, variable) || variables[variable] === undefined) {
      throw new Error(`Prompt "${name}" is missing a value for {{${variable}}}.`);
    }
    const value = variables[variable];
    return typeof value === "string" ? value : JSON.stringify(value);
  });
}

export function buildPromptMessages(name, variables = {}, templates = PROMPTS[name]) {
  if (!Object.hasOwn(PROMPTS, name)) throw new Error(`Unknown AI prompt: "${name}".`);
  const prompt = PROMPTS[name];
  for (const variable of Object.keys(variables)) {
    if (!Object.hasOwn(prompt.variables, variable)) {
      throw new Error(`Prompt "${name}" received an unknown variable: "${variable}".`);
    }
  }
  const values = { ...(prompt.outputSchema ? { output_schema: prompt.outputSchema } : {}), ...variables };
  return ["system", "user"].map((role) => ({
    role,
    content: renderPromptTemplate(templates[role], values, name),
  }));
}

// Report prompt typos on server startup, before a request can reach the AI.
validatePromptDefinitions();
