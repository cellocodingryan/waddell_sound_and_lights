# Editing AI prompts

All seven workflows use the constants in [prompts.js](./prompts.js). Each entry contains:

- `description`: what this prompt does.
- `variables`: the available placeholders and what their values mean.
- `outputSchema`: the JSON shape expected by the application, when fixed.
- `system`: the AI's role, writing rules, and output requirements.
- `user`: the facts and instructions for the particular request.

Edit the text directly inside the backticks. Keep the task and JSON response shape first, followed by short rules. Each rule should cover one requirement. Avoid repeating schemas, source data, or fallback examples; social drafting uses the event page and private AI instructions as its inputs. Changes take effect when the server restarts (or after rebuilding/redeploying a container).

## Variables

Use `{{variable_name}}` anywhere in either template. For example, in `eventPageRefinement.user`:

```text
Draft event page fields:
{{draft_fields}}
Private author guidance:
{{ai_instructions}}
Output JSON only.
```

You can move or repeat an existing placeholder. Keep its name unchanged. Strings are inserted as plain text; objects, arrays, numbers, and null are JSON encoded automatically. Inserted text is never evaluated as code or processed for further placeholders. Ordinary JSON braces do not need escaping.

`{{output_schema}}` is filled from the entry's `outputSchema`. Social drafting builds its response schema at runtime from the requested platforms, so its caller supplies that variable.

To add a new variable, document it in the entry's `variables` object and supply it in that workflow's `buildPromptMessages(...)` call. The callers in `event-pages/eventPages.controller.js` and `quote/quotes.controller.js` prepare and sanitize these values. Missing values, unknown variable names, and undocumented placeholders produce explicit errors; template typos are checked at startup.

Keep the required output field names unless you also update the code that reads the AI response. Within JavaScript template literals, escape a literal backtick as `\`` and a literal `${` as `\${`. Use `{{name}}` for prompt substitutions.

## Preview without calling AI

Run from the repository root:

```sh
node apps/server/scripts/preview-prompt.mjs --list
node apps/server/scripts/preview-prompt.mjs eventPageRefinement
```

The second command lists the available variables. To preview a full request, create a JSON file such as `/tmp/prompt-vars.json`:

```json
{
  "draft_fields": {
    "title": "Concert audio support",
    "services_provided": ["A1 Labor"]
  },
  "ai_instructions": "Use first person. Emphasize the audio role."
}
```

Then run:

```sh
node apps/server/scripts/preview-prompt.mjs eventPageRefinement /tmp/prompt-vars.json
```

This prints the system and user messages without contacting the AI server or modifying any shows. The model selection, token limits, and request handling remain in their existing settings and workflow code.

Check prompt edits with:

```sh
node apps/server/llm/promptTemplates.test.js
node apps/server/event-pages/eventPages.test.js
```

## Request logs

Every outgoing AI request writes one complete JSON record to the server's standard output with `event: "ai_prompt"`. Records contain the timestamp, a unique `request_id`, workflow name, selected model, generation parameters, and full rendered system/user messages, including supplied AI instructions. Prompts are logged before sending, so failed requests can be inspected too. These appear in the server/container logs; previews do not create request log records.
