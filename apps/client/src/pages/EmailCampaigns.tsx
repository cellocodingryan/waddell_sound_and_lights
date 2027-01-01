import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../AuthContext";
type Settings = {
  enabled: boolean;
  daily_limit: number;
  cooldown_days: number;
  mailing_address: string;
  timezone: string;
  start_hour: number;
  end_hour: number;
  weekdays: number[];
};
type Campaign = {
  id: string;
  name: string;
  kind: string;
  status: string;
  subject_template: string;
  body_template: string;
  follow_up_days: number[];
  recurrence_days: number | null;
  starts_at: string;
  daily_limit: number;
  enrolled: string;
  responses: string;
  unsubscribed: string;
  inquiries: string;
  associated_quotes: string;
  associated_bookings: string;
};
type Draft = {
  id: string;
  subject: string;
  body: string;
  status: string;
  due_at: string;
  recipient: string;
  contact_name: string;
  company_name: string;
  generation_status?: string;
  ai_result?: { subject: string; body: string };
  error?: string;
};
const field =
  "block w-full rounded-lg border border-white/20 bg-black/60 p-2 text-white";
async function api(path: string, options?: RequestInit) {
  const response = await fetch(`/api/outreach${path}`, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Request failed");
  return data;
}
const toLocal = (value: string) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
};
export default function EmailCampaigns() {
  const { user } = useAuth();
  const [sender, setSender] = useState<{
    from: string;
    name: string;
    signature: string;
  } | null>(null);
  const [settings, setSettings] = useState<Settings>({
    enabled: false,
    daily_limit: 20,
    cooldown_days: 14,
    mailing_address: "",
    timezone: "America/New_York",
    start_hour: 9,
    end_hour: 17,
    weekdays: [1, 2, 3, 4, 5],
  });
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [counts, setCounts] = useState<{ status: string; count: string }[]>([]);
  const [templates, setTemplates] = useState<
    { id: string; name: string; subject: string; body: string }[]
  >([]);
  const [selected, setSelected] = useState<Campaign | null>(null);
  const [emails, setEmails] = useState<Draft[]>([]);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [contacts, setContacts] = useState<
    {
      id: string;
      company_name: string;
      contact_name: string;
      email: string;
      status: string;
      opted_out: boolean;
      do_not_contact: boolean;
    }[]
  >([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [filters, setFilters] = useState<Record<string, string>>({
    search: "",
    type: "",
    industry: "",
    location: "",
    source: "",
    tag: "",
    status: "",
    channel: "",
    last_contact_before: "",
    last_contact_after: "",
  });
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [instructions, setInstructions] = useState("");
  const [suppressed, setSuppressed] = useState<
    { email: string; reason: string }[]
  >([]);
  const [suppress, setSuppress] = useState("");
  const [audit, setAudit] = useState<
    { id: number; action: string; created_at: string }[]
  >([]);
  const [form, setForm] = useState({
    name: "",
    kind: "cold",
    subject_template: "A production question for {{company_name}}",
    body_template:
      "Hi {{contact_name}},\n\nI’m reaching out from Waddell Sound & Lights about production support for your next event. Would it help to discuss your plans?",
  });
  const [offsets, setOffsets] = useState("14,30");
  const [recurrence, setRecurrence] = useState("");
  const [starts, setStarts] = useState("");
  const [campaignLimit, setCampaignLimit] = useState(20);
  const [templateName, setTemplateName] = useState("");
  async function refresh() {
    const [
      campaignData,
      settingData,
      templateData,
      suppressionData,
      auditData,
    ] = await Promise.all([
      api("/campaigns"),
      api("/settings"),
      api("/templates"),
      api("/suppression"),
      api("/audit"),
    ]);
    setCampaigns(campaignData.campaigns);
    setCounts(campaignData.counts);
    setSettings(settingData.settings);
    setSender(settingData.sender || null);
    setTemplates(templateData.templates);
    setSuppressed(suppressionData.suppressions);
    setAudit(auditData.audit);
  }
  async function loadEmails(id: string) {
    setEmails((await api(`/campaigns/${id}/emails`)).emails || []);
  }
  useEffect(() => {
    if (user?.is_master)
      void refresh().catch((error) => setMessage(error.message));
  }, [user?.is_master]);
  const query = new URLSearchParams(filters).toString();
  useEffect(() => {
    if (!user?.is_master) return;
    const controller = new AbortController();
    fetch(`/api/prospects/contacts?${query}`, {
      credentials: "include",
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw Error(data.error);
        setContacts(data.contacts || []);
        setChosen([]);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setMessage(error.message);
      });
    return () => controller.abort();
  }, [user?.is_master, query]);
  useEffect(() => {
    if (!selected) return;
    const id = selected.id;
    const timer = setInterval(() => void loadEmails(id).catch(() => {}), 5000);
    return () => clearInterval(timer);
  }, [selected?.id]);
  if (!user?.is_master) return <p>Administrator access required.</p>;
  async function act(run: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await run();
      await refresh();
      if (selected) await loadEmails(selected.id);
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  function campaignBody() {
    return {
      ...form,
      follow_up_days: offsets.trim() ? offsets.split(",").map(Number) : [],
      recurrence_days: recurrence ? Number(recurrence) : null,
      starts_at: starts ? new Date(starts).toISOString() : undefined,
      daily_limit: campaignLimit,
    };
  }
  const generated = emails.find((email) => email.id === edit?.id)?.ai_result;
  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 text-white">
      <Link className="underline" to="/media-marketing">
        Media & Marketing
      </Link>
      <h1 className="text-3xl">Email outreach campaigns</h1>
      <p>
        Choose recipients explicitly, review each email and approve it before
        activating delivery. Imports never enroll contacts.
      </p>
      <p role="status">{message}</p>
      <section className="flex flex-wrap gap-5">
        {counts.map((count) => (
          <div
            className="rounded-xl border border-white/20 p-4"
            key={count.status}
          >
            <strong className="text-2xl">{count.count}</strong>
            <p>
              {count.status === "draft" ? "Awaiting approval" : count.status}
            </p>
          </div>
        ))}
      </section>
      <details className="rounded-xl border border-white/20 p-5">
        <summary className="text-xl">
          Delivery settings and sender address
        </summary>
        <div className="my-4 grid gap-4 md:grid-cols-3">
          <label className="md:col-span-3">
            Business mailing address
            <textarea
              className={field}
              value={settings.mailing_address}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  mailing_address: event.target.value,
                })
              }
            />
          </label>
          {(
            ["daily_limit", "cooldown_days", "start_hour", "end_hour"] as const
          ).map((key) => (
            <label key={key}>
              {key.replaceAll("_", " ")}
              <input
                className={field}
                type="number"
                value={settings[key]}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    [key]: Number(event.target.value),
                  })
                }
              />
            </label>
          ))}
          <label>
            Time zone
            <input
              className={field}
              value={settings.timezone}
              onChange={(event) =>
                setSettings({ ...settings, timezone: event.target.value })
              }
            />
          </label>
          <div>
            <p>Sending weekdays</p>
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(
              (day, index) => (
                <label className="mr-3 inline-block" key={day}>
                  <input
                    type="checkbox"
                    checked={settings.weekdays.includes(index)}
                    onChange={(event) =>
                      setSettings({
                        ...settings,
                        weekdays: event.target.checked
                          ? [...settings.weekdays, index]
                          : settings.weekdays.filter(
                              (value) => value !== index,
                            ),
                      })
                    }
                  />{" "}
                  {day}
                </label>
              ),
            )}
          </div>
        </div>
        <label className="block">
          <input
            type="checkbox"
            checked={settings.enabled}
            onChange={(event) =>
              setSettings({ ...settings, enabled: event.target.checked })
            }
          />{" "}
          Enable background campaign delivery
        </label>
        <p>
          Saving delivery settings invalidates existing email approvals for a
          fresh review.
        </p>
        <button
          className="mt-3 rounded-lg border border-white/30 p-2"
          disabled={busy}
          onClick={() =>
            void act(async () => {
              await api("/settings", {
                method: "PUT",
                body: JSON.stringify(settings),
              });
              setMessage(
                "Delivery settings saved. Review drafts before resuming campaigns.",
              );
            })
          }
        >
          Save delivery settings
        </button>
      </details>
      <details className="rounded-xl border border-white/20 p-5">
        <summary className="text-xl">
          Create campaign and reusable templates
        </summary>
        <div className="space-y-4 py-4">
          <label>
            Campaign name
            <input
              className={field}
              value={form.name}
              onChange={(event) =>
                setForm({ ...form, name: event.target.value })
              }
            />
          </label>
          <label>
            Campaign type
            <select
              className={field}
              value={form.kind}
              onChange={(event) => {
                const kind = event.target.value;
                setForm({ ...form, kind });
                setOffsets(kind === "cold" ? "14,30" : "");
                setRecurrence(kind === "existing" ? "90" : "");
              }}
            >
              <option value="cold">Cold prospect outreach</option>
              <option value="existing">Existing client outreach</option>
              <option value="general">General marketing</option>
            </select>
          </label>
          <label>
            Use saved template
            <select
              className={field}
              onChange={(event) => {
                const template = templates.find(
                  (item) => item.id === event.target.value,
                );
                if (template)
                  setForm({
                    ...form,
                    subject_template: template.subject,
                    body_template: template.body,
                  });
              }}
            >
              <option value="">Choose a template</option>
              {templates.map((template) => (
                <option value={template.id} key={template.id}>
                  {template.name}
                </option>
              ))}
            </select>
          </label>
          <p>
            Fields:{" "}
            {
              "{{contact_name}}, {{company_name}}, {{previous_event}}, {{location}}"
            }
          </p>
          <label>
            Subject template
            <input
              className={field}
              value={form.subject_template}
              onChange={(event) =>
                setForm({ ...form, subject_template: event.target.value })
              }
            />
          </label>
          <label>
            Message template
            <textarea
              rows={6}
              className={field}
              value={form.body_template}
              onChange={(event) =>
                setForm({ ...form, body_template: event.target.value })
              }
            />
          </label>
          <div className="grid gap-3 md:grid-cols-3">
            <label>
              Follow-up offsets after initial email (days, comma separated)
              <input
                className={field}
                value={offsets}
                onChange={(event) => setOffsets(event.target.value)}
              />
            </label>
            <label>
              Recurring cycle (days, blank disables)
              <input
                className={field}
                type="number"
                value={recurrence}
                onChange={(event) => setRecurrence(event.target.value)}
              />
            </label>
            <label>
              Start sending after
              <input
                className={field}
                type="datetime-local"
                value={starts}
                onChange={(event) => setStarts(event.target.value)}
              />
            </label>
            <label>
              Campaign daily limit
              <input
                className={field}
                type="number"
                value={campaignLimit}
                onChange={(event) =>
                  setCampaignLimit(Number(event.target.value))
                }
              />
            </label>
          </div>
          <button
            disabled={busy}
            className="rounded-lg bg-white p-3 text-black"
            onClick={() =>
              void act(async () => {
                await api("/campaigns", {
                  method: "POST",
                  body: JSON.stringify(campaignBody()),
                });
                setMessage(
                  "Draft campaign created. Select it, enroll recipients and review emails.",
                );
              })
            }
          >
            Create draft campaign
          </button>
          <label>
            Reusable template name
            <input
              className={field}
              value={templateName}
              onChange={(event) => setTemplateName(event.target.value)}
            />
          </label>
          <button
            disabled={busy || !templateName}
            onClick={() =>
              void act(async () => {
                await api("/templates", {
                  method: "POST",
                  body: JSON.stringify({
                    name: templateName,
                    subject: form.subject_template,
                    body: form.body_template,
                  }),
                });
                setMessage("Reusable template saved.");
              })
            }
          >
            Save reusable template
          </button>
        </div>
      </details>
      <section>
        <h2 className="mb-4 text-2xl">Campaigns and results</h2>
        <div className="grid gap-4 md:grid-cols-2">
          {campaigns.map((campaign) => (
            <article
              className="space-y-3 rounded-xl border border-white/20 p-4"
              key={campaign.id}
            >
              <h3 className="text-xl">{campaign.name}</h3>
              <p>
                {campaign.kind} · {campaign.status} · Starts{" "}
                {new Date(campaign.starts_at).toLocaleString()}
              </p>
              <p>
                Enrolled: {campaign.enrolled} · Responses: {campaign.responses}{" "}
                (
                {Number(campaign.enrolled)
                  ? Math.round(
                      (Number(campaign.responses) / Number(campaign.enrolled)) *
                        100,
                    )
                  : 0}
                %) · Unsubscribed: {campaign.unsubscribed} (
                {Number(campaign.enrolled)
                  ? Math.round(
                      (Number(campaign.unsubscribed) /
                        Number(campaign.enrolled)) *
                        100,
                    )
                  : 0}
                %)
              </p>
              <p>
                Interested contacts: {campaign.inquiries} · Associated quotes:{" "}
                {campaign.associated_quotes} · Associated bookings:{" "}
                {campaign.associated_bookings}
              </p>
              <p className="text-sm text-white/60">
                Associated records do not establish campaign attribution.
              </p>
              <div className="flex flex-wrap gap-4">
                <button
                  disabled={busy}
                  onClick={() =>
                    void act(async () => {
                      setSelected(campaign);
                      setEdit(null);
                      await loadEmails(campaign.id);
                    })
                  }
                >
                  Manage {campaign.name}
                </button>
                {!["completed", "cancelled"].includes(campaign.status) && (
                  <>
                    {["active", "paused", "cancelled"].map((status) => (
                      <button
                        disabled={busy}
                        key={status}
                        onClick={() =>
                          void act(async () => {
                            await api(`/campaigns/${campaign.id}`, {
                              method: "PATCH",
                              body: JSON.stringify({ status }),
                            });
                            setMessage(`Campaign ${status}.`);
                          })
                        }
                      >
                        {status === "active"
                          ? "Activate / resume"
                          : status === "paused"
                            ? "Pause"
                            : "Cancel"}
                      </button>
                    ))}
                  </>
                )}
              </div>
            </article>
          ))}
        </div>
      </section>
      {selected && (
        <section className="space-y-4 rounded-xl border border-white/25 p-5">
          <h2 className="text-2xl">Manage: {selected.name}</h2>
          <button
            onClick={() => {
              setForm({
                name: selected.name,
                kind: selected.kind,
                subject_template: selected.subject_template,
                body_template: selected.body_template,
              });
              setOffsets(selected.follow_up_days.join(","));
              setRecurrence(selected.recurrence_days?.toString() || "");
              setStarts(toLocal(selected.starts_at));
              setCampaignLimit(selected.daily_limit);
              setMessage(
                "Campaign values loaded into the form above. Pause the campaign, edit the form and save changes here.",
              );
            }}
          >
            Load campaign settings into form
          </button>
          <button
            disabled={busy}
            onClick={() =>
              void act(async () => {
                await api(`/campaigns/${selected.id}`, {
                  method: "PUT",
                  body: JSON.stringify(campaignBody()),
                });
                setMessage(
                  "Campaign updated. Existing email text is preserved and pending approvals reset. Template changes apply to new enrollments.",
                );
              })
            }
          >
            Save campaign changes from form
          </button>
          <h3 className="text-xl">Choose recipients</h3>
          <div className="grid gap-3 md:grid-cols-4">
            {Object.entries(filters).map(([key, value]) => (
              <label key={key}>
                {key}
                <input
                  className={field}
                  type={key.startsWith("last_contact_") ? "date" : "text"}
                  value={value}
                  onChange={(event) =>
                    setFilters({ ...filters, [key]: event.target.value })
                  }
                />
              </label>
            ))}
          </div>
          <p>
            Use type “prospect” or “client”; filter status, industry, location,
            source, tag, channel or last-contact search through the CRM.
          </p>
          <button
            onClick={() =>
              setChosen(
                contacts
                  .filter(
                    (contact) =>
                      !contact.opted_out &&
                      !contact.do_not_contact &&
                      contact.email,
                  )
                  .slice(0, 500)
                  .map((contact) => contact.id),
              )
            }
          >
            Select eligible filtered contacts (up to 500)
          </button>
          <button onClick={() => setChosen([])}>Clear selection</button>
          <div className="max-h-72 overflow-auto">
            {contacts.map((contact) => (
              <label className="block p-2" key={contact.id}>
                <input
                  type="checkbox"
                  disabled={
                    contact.opted_out ||
                    contact.do_not_contact ||
                    !contact.email
                  }
                  checked={chosen.includes(contact.id)}
                  onChange={(event) =>
                    setChosen(
                      event.target.checked
                        ? [...chosen, contact.id]
                        : chosen.filter((id) => id !== contact.id),
                    )
                  }
                />{" "}
                {contact.company_name || contact.contact_name} · {contact.email}{" "}
                · {contact.status}
              </label>
            ))}
          </div>
          <button
            disabled={busy || !chosen.length}
            className="rounded-lg border border-white/30 p-3"
            onClick={() =>
              void act(async () => {
                const data = await api(`/campaigns/${selected.id}/enroll`, {
                  method: "POST",
                  body: JSON.stringify({ contact_ids: chosen }),
                });
                setChosen([]);
                setMessage(
                  data.results
                    .map(
                      (row: { action: string; reason?: string }) =>
                        `${row.action}${row.reason ? ": " + row.reason : ""}`,
                    )
                    .join(" · "),
                );
              })
            }
          >
            Enroll selected contacts; create unsent drafts
          </button>
          <h3 className="text-xl">
            Email drafts, schedule and delivery history
          </h3>
          <button onClick={() => void act(() => loadEmails(selected.id))}>
            Refresh email status
          </button>
          <ul>
            {emails.map((email) => (
              <li
                className="flex flex-wrap justify-between gap-3 border-t border-white/15 py-3"
                key={email.id}
              >
                <div>
                  <strong>
                    {email.recipient}: {email.subject}
                  </strong>
                  <p>
                    {email.status} · {new Date(email.due_at).toLocaleString()}{" "}
                    {email.generation_status &&
                      `· AI ${email.generation_status}`}
                  </p>
                  {email.error && <p>{email.error}</p>}
                </div>
                <button
                  onClick={() => {
                    setEdit({ ...email, due_at: toLocal(email.due_at) });
                    setInstructions("");
                  }}
                >
                  Review email
                </button>
              </li>
            ))}
          </ul>
          {edit && (
            <section className="space-y-3 rounded-xl border border-white/20 p-4">
              <h3 className="text-xl">Review for {edit.recipient}</h3>
              <label>
                Email subject
                <input
                  className={field}
                  value={edit.subject}
                  onChange={(event) =>
                    setEdit({ ...edit, subject: event.target.value })
                  }
                />
              </label>
              <label>
                Email message
                <textarea
                  className={field}
                  rows={8}
                  value={edit.body}
                  onChange={(event) =>
                    setEdit({ ...edit, body: event.target.value })
                  }
                />
              </label>
              <label>
                Scheduled send time
                <input
                  className={field}
                  type="datetime-local"
                  value={edit.due_at}
                  onChange={(event) =>
                    setEdit({ ...edit, due_at: event.target.value })
                  }
                />
              </label>
              <p>
                The configured sender, email signature, business mailing address
                and unsubscribe link are appended when delivered.
              </p>
              {sender && (
                <div>
                  <p>
                    From: {sender.name} &lt;{sender.from}&gt;
                  </p>
                  <p className="whitespace-pre-wrap">{sender.signature}</p>
                </div>
              )}
              <address className="whitespace-pre-wrap">
                {settings.mailing_address}
              </address>
              {["draft", "approved"].includes(edit.status) && (
                <>
                  <label>
                    AI personalization instructions
                    <textarea
                      className={field}
                      value={instructions}
                      onChange={(event) => setInstructions(event.target.value)}
                    />
                  </label>
                  <button
                    disabled={busy}
                    onClick={() =>
                      void act(async () => {
                        await api(`/emails/${edit.id}/generate`, {
                          method: "POST",
                          body: JSON.stringify({ instructions }),
                        });
                        setMessage(
                          "Personalized draft generation started. Saved results appear here when complete.",
                        );
                      })
                    }
                  >
                    Generate personalized draft
                  </button>
                  {generated && (
                    <>
                      <pre className="overflow-auto whitespace-pre-wrap">
                        {generated.subject}
                        {"\n\n"}
                        {generated.body}
                      </pre>
                      <button
                        onClick={() => setEdit({ ...edit, ...generated })}
                      >
                        Use generated email for review
                      </button>
                    </>
                  )}
                  <div className="flex gap-5">
                    {["save", "approve"].map((action) => (
                      <button
                        className="rounded-lg border border-white/30 p-3"
                        disabled={busy}
                        key={action}
                        onClick={() =>
                          void act(async () => {
                            await api(`/emails/${edit.id}/${action}`, {
                              method: "POST",
                              body: JSON.stringify({
                                subject: edit.subject,
                                body: edit.body,
                                due_at: new Date(edit.due_at).toISOString(),
                              }),
                            });
                            setEdit(null);
                            setMessage(
                              action === "approve"
                                ? "Email approved. An active campaign will send it in the configured window."
                                : "Draft saved without approval.",
                            );
                          })
                        }
                      >
                        {action === "approve"
                          ? "Approve this email for scheduled delivery"
                          : "Save unsent draft"}
                      </button>
                    ))}
                  </div>
                </>
              )}
              <button onClick={() => setEdit(null)}>Close review</button>
            </section>
          )}
        </section>
      )}
      <details className="rounded-xl border border-white/20 p-5">
        <summary className="text-xl">
          Suppression list and audit history
        </summary>
        <label>
          Suppress an email address
          <input
            className={field}
            value={suppress}
            onChange={(event) => setSuppress(event.target.value)}
          />
        </label>
        <button
          disabled={busy}
          onClick={() =>
            void act(async () => {
              await api("/suppression", {
                method: "POST",
                body: JSON.stringify({ email: suppress }),
              });
              setMessage("Address suppressed across campaigns.");
              setSuppress("");
            })
          }
        >
          Add suppression
        </button>
        <ul>
          {suppressed.map((item) => (
            <li key={item.email}>
              {item.email} · {item.reason}
            </li>
          ))}
        </ul>
        <h3 className="mt-5 text-xl">Audit log</h3>
        <ul>
          {audit.map((item) => (
            <li key={item.id}>
              {new Date(item.created_at).toLocaleString()} · {item.action}
            </li>
          ))}
        </ul>
      </details>
    </main>
  );
}
