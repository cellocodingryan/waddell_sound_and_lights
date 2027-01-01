import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../AuthContext";
type Contact = {
  id?: string;
  company_name: string;
  contact_name: string;
  email: string;
  phone: string;
  website: string;
  industry: string;
  location: string;
  acquisition_source: string;
  tags: string[];
  notes: string;
  status: string;
  follow_up_days: number;
  do_not_contact: boolean;
  opted_out: boolean;
  follow_up_disabled: boolean;
  follow_up_dismissed: boolean;
  snoozed_until: string | null;
  client_user_id?: string | null;
  last_contact_at?: string;
  next_follow_up_at?: string;
  follow_up_state?: string;
};
type Communication = {
  id: string;
  channel: string;
  direction: string;
  occurred_at: string;
  notes: string;
  outcome: string;
  contact_name?: string;
  company_name?: string;
};
const statuses = [
  "new",
  "contacted",
  "follow-up required",
  "interested",
  "quote requested",
  "converted",
  "not interested",
];
const channels = [
  "email",
  "text",
  "phone",
  "instagram",
  "linkedin",
  "in-person",
];
const columns = [
  "company_name",
  "contact_name",
  "email",
  "phone",
  "website",
  "industry",
  "location",
  "acquisition_source",
  "tags",
  "notes",
  "status",
];
const empty: Contact = {
  company_name: "",
  contact_name: "",
  email: "",
  phone: "",
  website: "",
  industry: "",
  location: "",
  acquisition_source: "",
  tags: [],
  notes: "",
  status: "new",
  follow_up_days: 14,
  do_not_contact: false,
  opted_out: false,
  follow_up_disabled: false,
  follow_up_dismissed: false,
  snoozed_until: null,
};
const field =
  "block w-full rounded-lg border border-white/20 bg-black/60 p-2 text-white";
async function api(path: string, options?: RequestInit) {
  const response = await fetch(`/api/prospects${path}`, {
    ...options,
    credentials: "include",
    headers: { "Content-Type": "application/json", ...options?.headers },
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Request failed");
  return data;
}
export default function Prospects() {
  const { user } = useAuth();
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [recent, setRecent] = useState<Communication[]>([]);
  const [filters, setFilters] = useState<Record<string, string>>({
    search: "",
    type: "",
    status: "",
    industry: "",
    location: "",
    source: "",
    tag: "",
    channel: "",
  });
  const [draft, setDraft] = useState<Contact | null>(null);
  const [selected, setSelected] = useState<Contact | null>(null);
  const [history, setHistory] = useState<Communication[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [channel, setChannel] = useState("phone");
  const [direction, setDirection] = useState("outgoing");
  const [notes, setNotes] = useState("");
  const [outcome, setOutcome] = useState("");
  const [occurred, setOccurred] = useState("");
  const [identity, setIdentity] = useState("");
  const [csv, setCsv] = useState("");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [headers, setHeaders] = useState<string[]>([]);
  const [source, setSource] = useState("");
  const [tags, setTags] = useState("");
  const [duplicates, setDuplicates] = useState("skip");
  const [preview, setPreview] = useState<{
    counts: Record<string, number>;
    rows: { row: number; action: string; error?: string; contact?: Contact }[];
  } | null>(null);
  const [previewSpec, setPreviewSpec] = useState("");
  const query = new URLSearchParams(filters).toString();
  const importBody = {
    csv,
    mapping,
    source,
    tags: tags
      .split(/[;,]/)
      .map((value) => value.trim())
      .filter(Boolean),
    duplicates,
  };
  const spec = JSON.stringify(importBody);
  async function load() {
    const data = await api(`/contacts?${query}`);
    setContacts(data.contacts || []);
    setRecent(data.recent || []);
  }
  useEffect(() => {
    if (user?.is_master)
      void load().catch((error) => setMessage(error.message));
  }, [user?.is_master, query]);
  if (!user?.is_master) return <p>Administrator access required.</p>;
  async function act(run: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await run();
      await load();
    } catch (error) {
      setMessage(String(error));
    } finally {
      setBusy(false);
    }
  }
  async function openHistory(contact: Contact) {
    setSelected(contact);
    setHistory(
      (await api(`/contacts/${contact.id}/communications`)).communications,
    );
  }
  async function logCommunication(quick = false) {
    if (!selected) return;
    await api(`/contacts/${selected.id}/communications`, {
      method: "POST",
      body: JSON.stringify({
        channel,
        direction: quick ? "outgoing" : direction,
        notes: quick ? "Marked contacted" : notes,
        outcome,
        occurred_at: occurred ? new Date(occurred).toISOString() : undefined,
      }),
    });
    setNotes("");
    setOutcome("");
    await openHistory(selected);
    setMessage("Communication saved and follow-up recalculated.");
  }
  async function previewImport() {
    const data = await api("/import/preview", { method: "POST", body: spec });
    setHeaders(data.headers);
    setPreview(data);
    setPreviewSpec(spec);
  }
  return (
    <main className="mx-auto max-w-7xl space-y-6 px-4 py-8 text-white">
      <Link className="underline" to="/media-marketing">
        Media & Marketing
      </Link>
      <h1 className="text-3xl">Prospects and client outreach</h1>
      <p>
        Track communication and plan follow-ups. Adding or importing a contact
        never sends an email.
      </p>
      <p role="status">{message}</p>
      <div className="flex flex-wrap gap-4">
        <button
          className="rounded-lg bg-white p-3 text-black"
          onClick={() => setDraft({ ...empty })}
        >
          New prospect
        </button>
        <button
          disabled={busy}
          onClick={() =>
            void act(async () => {
              await api("/sync-clients", { method: "POST" });
              setMessage("Existing clients and email history synchronized.");
            })
          }
        >
          Sync existing clients and email history
        </button>
        <a className="underline" href={`/api/prospects/export.csv?${query}`}>
          Export filtered CSV
        </a>
        <a className="underline" href="/api/prospects/template.csv">
          Download CSV template
        </a>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        {Object.entries(filters).map(([key, value]) => (
          <label key={key}>
            {key === "source" ? "Acquisition source" : key.replaceAll("_", " ")}
            {["status", "type", "channel"].includes(key) ? (
              <select
                className={field}
                value={value}
                onChange={(event) =>
                  setFilters({ ...filters, [key]: event.target.value })
                }
              >
                <option value="">All</option>
                {(key === "status"
                  ? statuses
                  : key === "channel"
                    ? channels
                    : ["prospect", "client"]
                ).map((option) => (
                  <option key={option}>{option}</option>
                ))}
              </select>
            ) : (
              <input
                className={field}
                value={value}
                onChange={(event) =>
                  setFilters({ ...filters, [key]: event.target.value })
                }
              />
            )}
          </label>
        ))}
      </div>
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          "no recorded communication",
          "overdue",
          "upcoming",
          "active booking",
        ].map((state) => (
          <div className="rounded-xl border border-white/20 p-4" key={state}>
            <strong className="text-2xl">
              {
                contacts.filter((contact) => contact.follow_up_state === state)
                  .length
              }
            </strong>
            <p>{state}</p>
          </div>
        ))}
      </section>
      <section>
        <h2 className="text-2xl">Contacts by status</h2>
        <div className="flex flex-wrap gap-4">
          {statuses.map((status) => (
            <button
              key={status}
              onClick={() => setFilters({ ...filters, status })}
            >
              {status}:{" "}
              {contacts.filter((contact) => contact.status === status).length}
            </button>
          ))}
        </div>
      </section>
      <div className="overflow-auto">
        <table className="w-full text-left">
          <thead>
            <tr>
              {[
                "Contact",
                "Status",
                "Last contact",
                "Next follow-up",
                "Actions",
              ].map((label) => (
                <th className="p-3" key={label}>
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {contacts.map((contact) => (
              <tr className="border-t border-white/15" key={contact.id}>
                <td className="p-3">
                  <strong>
                    {contact.company_name || contact.contact_name}
                  </strong>
                  <p>
                    {contact.contact_name} · {contact.email}
                  </p>
                  <p>
                    {contact.client_user_id ? "Client" : "Prospect"} ·{" "}
                    {contact.tags.join(", ")}
                  </p>
                </td>
                <td>{contact.status}</td>
                <td>
                  {contact.last_contact_at
                    ? new Date(contact.last_contact_at).toLocaleDateString()
                    : "Never"}
                </td>
                <td>
                  <p>{contact.follow_up_state}</p>
                  {!["disabled", "active booking", "do not contact"].includes(
                    contact.follow_up_state || "",
                  ) &&
                    contact.next_follow_up_at &&
                    new Date(contact.next_follow_up_at).toLocaleDateString()}
                </td>
                <td>
                  <div className="flex flex-wrap gap-3">
                    <button onClick={() => setDraft({ ...contact })}>
                      Edit
                    </button>
                    <button
                      onClick={() => void act(() => openHistory(contact))}
                    >
                      Communication
                    </button>
                    {!contact.client_user_id && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          void act(async () => {
                            await api(`/contacts/${contact.id}/convert`, {
                              method: "POST",
                            });
                            setMessage(
                              "Converted to a client. Communication and acquisition history are preserved.",
                            );
                          })
                        }
                      >
                        Convert to client
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() =>
                        void act(async () => {
                          await api(`/contacts/${contact.id}`, {
                            method: "DELETE",
                          });
                          setMessage("Contact archived.");
                        })
                      }
                    >
                      Archive
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {draft && (
        <section className="space-y-4 rounded-xl border border-white/25 p-5">
          <h2 className="text-2xl">
            {draft.id ? "Edit contact" : "New prospect"}
          </h2>
          <div className="grid gap-3 md:grid-cols-2">
            {columns
              .filter((key) => !["tags", "status", "notes"].includes(key))
              .map((key) => (
                <label key={key}>
                  {key.replaceAll("_", " ")}
                  <input
                    className={field}
                    value={String(draft[key as keyof Contact] || "")}
                    onChange={(event) =>
                      setDraft({ ...draft, [key]: event.target.value })
                    }
                  />
                </label>
              ))}
            <label>
              Status
              <select
                className={field}
                value={draft.status}
                onChange={(event) =>
                  setDraft({ ...draft, status: event.target.value })
                }
              >
                {statuses.map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
            </label>
            <label>
              Tags, separated by semicolons
              <input
                className={field}
                value={draft.tags.join(";")}
                onChange={(event) =>
                  setDraft({ ...draft, tags: event.target.value.split(";") })
                }
              />
            </label>
            <label>
              Follow-up interval (days)
              <input
                className={field}
                type="number"
                min={1}
                max={3650}
                value={draft.follow_up_days}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    follow_up_days: Number(event.target.value),
                  })
                }
              />
            </label>
            <label>
              Postpone reminder until
              <input
                className={field}
                type="date"
                value={draft.snoozed_until?.slice(0, 10) || ""}
                onChange={(event) =>
                  setDraft({
                    ...draft,
                    snoozed_until: event.target.value
                      ? new Date(`${event.target.value}T12:00:00`).toISOString()
                      : null,
                  })
                }
              />
            </label>
          </div>
          <label>
            Notes
            <textarea
              className={field}
              value={draft.notes}
              onChange={(event) =>
                setDraft({ ...draft, notes: event.target.value })
              }
            />
          </label>
          {(
            [
              "do_not_contact",
              "opted_out",
              "follow_up_disabled",
              "follow_up_dismissed",
            ] as const
          ).map((key) => (
            <label className="block" key={key}>
              <input
                type="checkbox"
                checked={draft[key]}
                onChange={(event) =>
                  setDraft({ ...draft, [key]: event.target.checked })
                }
              />{" "}
              {key.replaceAll("_", " ")}
            </label>
          ))}
          <div className="flex gap-5">
            <button
              disabled={busy}
              className="rounded-lg bg-white p-2 text-black"
              onClick={() =>
                void act(async () => {
                  await api(`/contacts${draft.id ? `/${draft.id}` : ""}`, {
                    method: draft.id ? "PATCH" : "POST",
                    body: JSON.stringify(draft),
                  });
                  setDraft(null);
                  setMessage("Contact saved.");
                })
              }
            >
              Save contact
            </button>
            <button onClick={() => setDraft(null)}>Close editor</button>
          </div>
        </section>
      )}
      {selected && (
        <section className="space-y-3 rounded-xl border border-white/25 p-5">
          <h2 className="text-2xl">
            Communication: {selected.company_name || selected.contact_name}
          </h2>
          <div className="grid gap-3 md:grid-cols-3">
            <label>
              Method
              <select
                className={field}
                value={channel}
                onChange={(event) => setChannel(event.target.value)}
              >
                {channels.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Direction
              <select
                className={field}
                value={direction}
                onChange={(event) => setDirection(event.target.value)}
              >
                <option>outgoing</option>
                <option>incoming</option>
              </select>
            </label>
            <label>
              Communication date
              <input
                className={field}
                type="datetime-local"
                value={occurred}
                onChange={(event) => setOccurred(event.target.value)}
              />
            </label>
          </div>
          <label>
            Communication notes
            <textarea
              className={field}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          <label>
            Outcome
            <input
              className={field}
              value={outcome}
              onChange={(event) => setOutcome(event.target.value)}
            />
          </label>
          <div className="flex gap-4">
            <button
              disabled={busy}
              onClick={() => void act(() => logCommunication())}
            >
              Log communication
            </button>
            <button
              disabled={busy}
              onClick={() => void act(() => logCommunication(true))}
            >
              Mark contacted now
            </button>
            <button onClick={() => setSelected(null)}>Close history</button>
          </div>
          <label>
            Instagram participant ID
            <input
              className={field}
              value={identity}
              onChange={(event) => setIdentity(event.target.value)}
            />
          </label>
          <button
            onClick={() =>
              void act(async () => {
                await api(`/contacts/${selected.id}/identities`, {
                  method: "POST",
                  body: JSON.stringify({
                    channel: "instagram",
                    external_id: identity,
                  }),
                });
                setMessage(
                  "Instagram identity linked. Inbox reads and replies now update this contact.",
                );
              })
            }
          >
            Link Instagram identity
          </button>
          <ol>
            {history.map((item) => (
              <li className="border-t border-white/15 py-3" key={item.id}>
                {new Date(item.occurred_at).toLocaleString()} · {item.channel} ·{" "}
                {item.direction}
                <p>{item.notes}</p>
                <p>{item.outcome}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
      <details className="rounded-xl border border-white/20 p-5">
        <summary className="text-2xl">CSV import with preview</summary>
        <div className="space-y-3 py-4">
          <p>
            Import up to 5,000 records (2 MB). Map columns, preview errors and
            duplicates, then import explicitly. Existing opt-outs and
            do-not-contact preferences are preserved.
          </p>
          <label>
            CSV file
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file && file.size <= 2 * 1024 * 1024)
                  void file.text().then(setCsv);
                else setMessage("Choose a CSV smaller than 2 MB.");
              }}
            />
          </label>
          <label>
            CSV text
            <textarea
              className={field}
              rows={6}
              value={csv}
              onChange={(event) => setCsv(event.target.value)}
            />
          </label>
          <label>
            Batch acquisition source
            <input
              className={field}
              value={source}
              onChange={(event) => setSource(event.target.value)}
            />
          </label>
          <label>
            Batch tags
            <input
              className={field}
              value={tags}
              onChange={(event) => setTags(event.target.value)}
            />
          </label>
          <label>
            Duplicate records
            <select
              className={field}
              value={duplicates}
              onChange={(event) => setDuplicates(event.target.value)}
            >
              <option value="skip">Skip</option>
              <option value="update">Update</option>
            </select>
          </label>
          <button
            disabled={busy || !csv}
            onClick={() => void act(previewImport)}
          >
            Read columns / preview import
          </button>
          <div className="grid gap-3 md:grid-cols-3">
            {headers.length > 0 &&
              columns.map((key) => (
                <label key={key}>
                  {key.replaceAll("_", " ")}
                  <select
                    className={field}
                    value={mapping[key] || ""}
                    onChange={(event) => {
                      const next = { ...mapping };
                      if (event.target.value) next[key] = event.target.value;
                      else delete next[key];
                      setMapping(next);
                    }}
                  >
                    <option value="">Match field name automatically</option>
                    {headers.map((header) => (
                      <option key={header}>{header}</option>
                    ))}
                  </select>
                </label>
              ))}
          </div>
          {preview && (
            <>
              <p>
                {Object.entries(preview.counts)
                  .map(([key, value]) => `${key}: ${value}`)
                  .join(" · ")}
              </p>
              <ul>
                {preview.rows.slice(0, 50).map((row) => (
                  <li key={row.row}>
                    Row {row.row}: {row.action}{" "}
                    {row.contact?.company_name || row.contact?.contact_name}{" "}
                    {row.error}
                  </li>
                ))}
              </ul>
              <button
                disabled={
                  busy ||
                  previewSpec !== spec ||
                  preview.counts.created + preview.counts.updated === 0
                }
                onClick={() =>
                  void act(async () => {
                    const result = await api("/import", {
                      method: "POST",
                      body: spec,
                    });
                    setPreview(result);
                    setPreviewSpec("");
                    setMessage(
                      "Import finished. No contacts were enrolled in outreach.",
                    );
                  })
                }
              >
                Import previewed records
              </button>
            </>
          )}
        </div>
      </details>
      <section>
        <h2 className="text-2xl">Recent communication activity</h2>
        <ul>
          {recent.map((item) => (
            <li className="border-t border-white/15 py-2" key={item.id}>
              {item.company_name || item.contact_name} · {item.channel} ·{" "}
              {new Date(item.occurred_at).toLocaleString()}
              <p>{item.notes}</p>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
