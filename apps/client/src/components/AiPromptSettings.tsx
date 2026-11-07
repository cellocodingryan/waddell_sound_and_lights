import { useEffect, useRef, useState } from "react";
import { Braces, Loader2, RotateCcw, Save } from "lucide-react";

type Prompt = {
  key: string;
  label: string;
  description: string;
  system: string;
  user: string;
  default_system: string;
  default_user: string;
  customized: boolean;
  variables: { key: string; description: string }[];
  sample_variables: Record<string, unknown>;
};
type Draft = { system: string; user: string; sample: string };
type Role = "system" | "user";
const roles: Role[] = ["system", "user"];
const fieldClass = "mt-2 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-3 font-mono text-sm leading-6 text-white outline-none focus:border-white/45";
const secondaryButton = "inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/80 hover:border-white/40 hover:text-white disabled:opacity-50";

function makeDraft(prompt: Prompt): Draft {
  return {
    system: prompt.system,
    user: prompt.user,
    sample: JSON.stringify(Object.fromEntries(Object.entries(prompt.sample_variables).filter(([key]) => key !== "output_schema")), null, 2),
  };
}

function templateErrors(prompt: Prompt, draft: Draft) {
  const errors: string[] = [];
  const used = new Set<string>();
  for (const role of roles) {
    const text = draft[role];
    if (!text.trim() || text.length > 30000) errors.push(`The ${role} template must contain 1–30,000 characters.`);
    const rest = text.replace(/(?<!\{)\{\{\s*([^{}]*?)\s*\}\}(?!\})/g, (_match, key: string) => {
      used.add(key);
      if (!prompt.variables.some((variable) => variable.key === key)) errors.push(`Unknown variable {{${key}}} in the ${role} template. Choose a variable from the list.`);
      return "";
    });
    if (rest.includes("{{")) errors.push(`The ${role} template has an incomplete variable. Use {{variable_name}}.`);
  }
  if (!used.has("output_schema")) errors.push("Keep {{output_schema}} in one template so the AI knows the response format.");
  return errors;
}

function previewMessages(prompt: Prompt, draft: Draft) {
  const sample: unknown = JSON.parse(draft.sample);
  if (!sample || typeof sample !== "object" || Array.isArray(sample)) throw new Error("Sample values must be a JSON object.");
  const values: Record<string, unknown> = { ...sample, output_schema: prompt.sample_variables.output_schema };
  return roles.map((role) => ({
    role,
    content: draft[role].replace(/\{\{\s*([^{}]*?)\s*\}\}/g, (_match, key: string) => {
      if (!Object.hasOwn(values, key)) throw new Error(`Add a sample value for {{${key}}}.`);
      return typeof values[key] === "string" ? values[key] : JSON.stringify(values[key]);
    }),
  }));
}

export default function AiPromptSettings() {
  const [prompts, setPrompts] = useState<Prompt[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [activeKey, setActiveKey] = useState("");
  const [targetRole, setTargetRole] = useState<Role>("user");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const editors = useRef<Partial<Record<Role, HTMLTextAreaElement | null>>>({});

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/settings/llm/prompts", { credentials: "include", signal: controller.signal });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.prompts) || data.prompts.length === 0) throw new Error("Could not load AI prompts. Please try again.");
        if (controller.signal.aborted) return;
        setPrompts(data.prompts);
        setDrafts(Object.fromEntries((data.prompts as Prompt[]).map((prompt) => [prompt.key, makeDraft(prompt)])));
        setActiveKey(data.prompts[0].key);
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Could not load AI prompts.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [loadAttempt]);

  const prompt = prompts.find((item) => item.key === activeKey);
  const draft = drafts[activeKey];
  const dirty = Boolean(prompt && draft && (prompt.system !== draft.system || prompt.user !== draft.user));
  const errors = prompt && draft ? templateErrors(prompt, draft) : [];
  let preview: { role: Role; content: string }[] = [];
  let previewError = "";
  if (prompt && draft && errors.length === 0) {
    try { preview = previewMessages(prompt, draft); }
    catch (err) { previewError = err instanceof SyntaxError ? "Sample values must be valid JSON." : err instanceof Error ? err.message : "Could not preview this prompt."; }
  }

  function updateDraft(values: Partial<Draft>) {
    setDrafts((current) => ({ ...current, [activeKey]: { ...current[activeKey], ...values } }));
    setMessage(null);
    setError(null);
  }

  function insertVariable(key: string) {
    const editor = editors.current[targetRole];
    if (!draft || !editor) return;
    const start = editor.selectionStart;
    const end = editor.selectionEnd;
    const token = `{{${key}}}`;
    updateDraft({ [targetRole]: draft[targetRole].slice(0, start) + token + draft[targetRole].slice(end) });
    requestAnimationFrame(() => {
      editor.focus();
      editor.setSelectionRange(start + token.length, start + token.length);
    });
  }

  async function save() {
    if (!prompt || !draft || errors.length > 0) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const res = await fetch(`/api/settings/llm/prompts/${encodeURIComponent(prompt.key)}`, {
        method: "PUT", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ system: draft.system, user: draft.user }),
      });
      const data = await res.json();
      if (!res.ok || !data.prompt) throw new Error(data.error || "Could not save this prompt. Please try again.");
      setPrompts((current) => current.map((item) => item.key === prompt.key ? data.prompt : item));
      setMessage(`${prompt.label} saved. New AI requests will use this prompt.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save this prompt. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-white/15 bg-white/10">
      <div className="border-b border-white/10 px-4 py-4 md:px-6">
        <h2 className="text-lg font-semibold">AI prompts</h2>
        <p className="mt-1 text-sm text-white/60">Edit the instructions used by each AI task. Saved changes apply to new requests immediately.</p>
      </div>
      <div className="p-4 md:p-6">
        {error && <p role="alert" className="mb-4 text-sm text-red-200">{error}</p>}
        {message && <p role="status" className="mb-4 text-sm text-emerald-200">{message}</p>}
        {loading ? <p className="flex items-center gap-2 text-sm text-white/60"><Loader2 className="h-4 w-4 animate-spin" />Loading prompts…</p> : !prompt || !draft ? (
          <button type="button" onClick={() => setLoadAttempt((current) => current + 1)} className={secondaryButton}>Try again</button>
        ) : (
          <div className="grid gap-6 xl:grid-cols-[220px_minmax(0,1fr)]">
            <nav aria-label="AI tasks" className="flex flex-col gap-2">
              {prompts.map((item) => {
                const itemDraft = drafts[item.key];
                const unsaved = itemDraft && (item.system !== itemDraft.system || item.user !== itemDraft.user);
                return <button type="button" key={item.key} aria-pressed={item.key === activeKey} disabled={saving}
                  onClick={() => { setActiveKey(item.key); setMessage(null); setError(null); }}
                  className={`rounded-xl border px-3 py-3 text-left text-sm transition disabled:opacity-50 ${item.key === activeKey ? "border-white/30 bg-white text-black" : "border-white/10 bg-black/20 text-white/75 hover:border-white/30"}`}>
                  <span className="block font-medium">{item.label}</span>
                  <span className="mt-1 block text-xs opacity-65">{unsaved ? "Unsaved changes" : item.customized ? "Custom prompt" : "Default prompt"}</span>
                </button>;
              })}
            </nav>
            <div className="min-w-0 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h3 className="font-semibold">{prompt.label}</h3><p className="mt-1 text-sm text-white/60">{prompt.description}</p></div>
                <span className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/65">{dirty ? "Unsaved changes" : prompt.customized ? "Custom prompt" : "Default prompt"}</span>
              </div>
              <fieldset disabled={saving} className="min-w-0 space-y-5 disabled:opacity-60">
                <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
                  <div className="min-w-0 space-y-5">
                    {roles.map((role) => (
                      <label key={role} className="block text-sm font-medium text-white/85">
                        {role === "system" ? "Instructions (system)" : "Request template (user)"}
                        <span className="mt-1 block text-xs font-normal text-white/50">{role === "system" ? "The AI’s role, tone, rules, and response format." : "The task and the information supplied for each request."}</span>
                        <textarea ref={(element) => { editors.current[role] = element; }} value={draft[role]} onFocus={() => setTargetRole(role)}
                          onChange={(event) => updateDraft({ [role]: event.target.value })} rows={role === "system" ? 16 : 10} maxLength={30000}
                          spellCheck={false} className={fieldClass} />
                      </label>
                    ))}
                  </div>
                  <aside className="space-y-3 rounded-xl border border-white/10 bg-black/20 p-4">
                    <h4 className="flex items-center gap-2 text-sm font-semibold"><Braces className="h-4 w-4" />Insert a variable</h4>
                    <p className="text-xs leading-5 text-white/55">Place the cursor in a template, then click a variable. Its value is filled automatically for each request.</p>
                    <p className="text-xs text-white/65">Inserting into: {targetRole === "system" ? "Instructions" : "Request template"}</p>
                    {prompt.variables.map((variable) => {
                      const used = [...`${draft.system}\n${draft.user}`.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)].some((match) => match[1] === variable.key);
                      return <div key={variable.key} className="border-t border-white/10 pt-3">
                        <button type="button" onClick={() => insertVariable(variable.key)} aria-label={`Insert {{${variable.key}}}`}
                          className="max-w-full break-all rounded-lg border border-white/20 bg-white/10 px-2 py-1 font-mono text-xs text-white hover:bg-white/20">{`{{${variable.key}}}`}</button>
                        <p className="mt-2 text-xs leading-5 text-white/60">{variable.description}</p>
                        <p className={`mt-1 text-xs ${used ? "text-emerald-200/80" : "text-amber-200/80"}`}>{used ? "Included" : "Not included"}{variable.key === "output_schema" ? " · Required" : ""}</p>
                      </div>;
                    })}
                  </aside>
                </div>
                {errors.length > 0 && <div role="alert" className="space-y-1 rounded-xl border border-red-300/20 bg-red-400/10 p-3 text-sm text-red-200">{errors.map((item, index) => <p key={index}>{item}</p>)}</div>}
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void save()} disabled={!dirty || errors.length > 0}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-50">
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Save prompt
                  </button>
                  <button type="button" className={secondaryButton} onClick={() => { updateDraft({ system: prompt.default_system, user: prompt.default_user }); setMessage("Default text restored. Save prompt to apply it."); }}>
                    <RotateCcw className="h-4 w-4" />Restore default text
                  </button>
                  {dirty && <button type="button" className={secondaryButton} onClick={() => updateDraft({ system: prompt.system, user: prompt.user })}>Discard changes</button>}
                </div>
              </fieldset>
              <details className="rounded-xl border border-white/15 bg-black/20 p-4">
                <summary className="cursor-pointer text-sm font-medium">Preview with sample values</summary>
                <p className="mt-3 text-xs leading-5 text-white/55">This preview uses fictional data. Edit the sample values to see how the templates render. No AI request is sent, and sample values are not saved.</p>
                <label className="mt-4 block text-sm text-white/75">Sample values (JSON)
                  <textarea value={draft.sample} onChange={(event) => updateDraft({ sample: event.target.value })} rows={10} spellCheck={false} className={fieldClass} />
                </label>
                <details className="mt-3 text-xs text-white/60"><summary className="cursor-pointer">Automatic response format (output_schema)</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap break-words">{JSON.stringify(prompt.sample_variables.output_schema, null, 2)}</pre></details>
                {errors.length > 0 ? <p className="mt-4 text-sm text-amber-200">Fix the template errors to preview this prompt.</p> : previewError ? <p role="alert" className="mt-4 text-sm text-red-200">{previewError}</p> : preview.map((item) => (
                  <div key={item.role} className="mt-4"><h4 className="text-sm font-medium">{item.role === "system" ? "Rendered instructions" : "Rendered request"}</h4><pre data-testid={`prompt-preview-${item.role}`} className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-xl bg-black/30 p-3 font-mono text-xs leading-6 text-white/75">{item.content}</pre></div>
                ))}
              </details>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
