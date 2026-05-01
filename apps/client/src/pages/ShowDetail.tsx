import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, Loader2, Save } from "lucide-react";
import { useAuth } from "../AuthContext";

type ShowStatus = "QUOTE" | "CONFIRMED" | "CANCELLED";

type ParameterOption = {
  id: number;
  key: string;
  label: string;
  sort_order: number;
};

type ShowParameter = {
  id: number;
  key: string;
  label: string;
  description: string | null;
  data_type: "text" | "date" | "int" | "bool" | "json" | "select" | "multi_select";
  is_required: boolean;
  sort_order: number;
  value: string;
  options: ParameterOption[];
};

type ShowForm = {
  title: string;
  status: ShowStatus;
  starts_at: string;
  ends_at: string;
  location_text: string;
  parameters: Record<string, string>;
};

type ShowResponse = {
  id: string;
  title?: string | null;
  status?: ShowStatus;
  starts_at?: string | null;
  ends_at?: string | null;
  location_text?: string | null;
  created_at?: string;
  updated_at?: string;
  venue_name?: string | null;
  parameters?: ShowParameter[];
};

const emptyForm: ShowForm = {
  title: "",
  status: "QUOTE",
  starts_at: "",
  ends_at: "",
  location_text: "",
  parameters: {},
};

function toDatetimeLocal(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offsetMs = date.getTimezoneOffset() * 60 * 1000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 16);
}

function fromDatetimeLocal(value: string) {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString();
}

function fieldClass() {
  return "mt-1 w-full rounded-xl border border-white/15 bg-black/35 px-3 py-2 text-sm text-white outline-none transition placeholder:text-white/35 focus:border-white/45";
}

function optionValue(parameterKey: string, optionKey: string) {
  const prefix = `${parameterKey}:`;
  return optionKey.startsWith(prefix) ? optionKey.slice(prefix.length) : optionKey;
}

function formFromShow(show: ShowResponse): ShowForm {
  return {
    title: show.title ?? "",
    status: show.status ?? "QUOTE",
    starts_at: toDatetimeLocal(show.starts_at),
    ends_at: toDatetimeLocal(show.ends_at),
    location_text: show.location_text ?? "",
    parameters: Object.fromEntries(
      (show.parameters ?? []).map((parameter) => [parameter.key, parameter.value ?? ""])
    ),
  };
}

export default function ShowDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user, loading: authLoading } = useAuth();
  const [form, setForm] = useState<ShowForm>(emptyForm);
  const [parameters, setParameters] = useState<ShowParameter[]>([]);
  const [venueName, setVenueName] = useState("");
  const [createdAt, setCreatedAt] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedMessage, setSavedMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  useEffect(() => {
    if (!user || authLoading || !id) return;

    let cancelled = false;

    async function loadShow() {
      setLoading(true);
      setError(null);
      setSavedMessage(null);

      try {
        const res = await fetch(`/api/quotes/shows/${id}`, {
          credentials: "include",
        });

        if (res.status === 404) {
          setError("Show not found.");
          return;
        }

        if (!res.ok) {
          setError("Failed to load show.");
          return;
        }

        const data = await res.json();
        const show: ShowResponse = data.show;
        if (cancelled) return;

        setForm(formFromShow(show));
        setParameters(show.parameters ?? []);
        setVenueName(show.venue_name ?? "");
        setCreatedAt(show.created_at ?? "");
      } catch {
        if (!cancelled) setError("Unable to reach the server.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    loadShow();

    return () => {
      cancelled = true;
    };
  }, [user, authLoading, id]);

  function updateField<K extends keyof Omit<ShowForm, "parameters">>(key: K, value: ShowForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function updateParameter(key: string, value: string) {
    setForm((current) => ({
      ...current,
      parameters: {
        ...current.parameters,
        [key]: value,
      },
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!id) return;

    setSaving(true);
    setError(null);
    setSavedMessage(null);

    try {
      const res = await fetch(`/api/quotes/shows/${id}`, {
        method: "PATCH",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ...form,
          starts_at: fromDatetimeLocal(form.starts_at),
          ends_at: fromDatetimeLocal(form.ends_at),
        }),
      });

      if (!res.ok) {
        setError("Failed to save show.");
        return;
      }

      const data = await res.json();
      const show: ShowResponse = data.show;
      setForm(formFromShow(show));
      setParameters(show.parameters ?? []);
      setVenueName(show.venue_name ?? "");
      setSavedMessage("Show saved.");
    } catch {
      setError("Unable to reach the server.");
    } finally {
      setSaving(false);
    }
  }

  function renderParameter(parameter: ShowParameter) {
    const value = form.parameters[parameter.key] ?? "";
    const label = (
      <span>
        {parameter.label}
        {parameter.is_required && <span className="text-red-300"> *</span>}
      </span>
    );

    if (parameter.data_type === "select") {
      return (
        <label key={parameter.id} className="text-sm text-white/75">
          {label}
          <select
            value={value}
            onChange={(event) => updateParameter(parameter.key, event.target.value)}
            className={fieldClass()}
          >
            <option value="">Not set</option>
            {parameter.options.map((option) => (
              <option key={option.id} value={optionValue(parameter.key, option.key)}>
                {option.label}
              </option>
            ))}
          </select>
          {parameter.description && <p className="mt-1 text-xs text-white/45">{parameter.description}</p>}
        </label>
      );
    }

    if (parameter.data_type === "multi_select" && parameter.options.length > 0) {
      const selectedValues = value.split(",").map((item) => item.trim()).filter(Boolean);

      return (
        <label key={parameter.id} className="text-sm text-white/75">
          {label}
          <select
            multiple
            value={selectedValues}
            onChange={(event) => {
              const nextValue = Array.from(event.target.selectedOptions)
                .map((option) => option.value)
                .join(",");
              updateParameter(parameter.key, nextValue);
            }}
            className={`${fieldClass()} min-h-28`}
          >
            {parameter.options.map((option) => (
              <option key={option.id} value={optionValue(parameter.key, option.key)}>
                {option.label}
              </option>
            ))}
          </select>
          {parameter.description && <p className="mt-1 text-xs text-white/45">{parameter.description}</p>}
        </label>
      );
    }

    if (parameter.data_type === "bool") {
      return (
        <label key={parameter.id} className="flex items-center gap-3 rounded-xl border border-white/15 bg-black/20 px-3 py-2 text-sm text-white/75">
          <input
            type="checkbox"
            checked={value === "true"}
            onChange={(event) => updateParameter(parameter.key, event.target.checked ? "true" : "false")}
            className="h-4 w-4"
          />
          {label}
        </label>
      );
    }

    if (parameter.data_type === "json" || parameter.data_type === "multi_select" || parameter.key === "notes") {
      return (
        <label key={parameter.id} className="text-sm text-white/75 md:col-span-2">
          {label}
          <textarea
            value={value}
            onChange={(event) => updateParameter(parameter.key, event.target.value)}
            rows={parameter.key === "notes" ? 6 : 4}
            className={fieldClass()}
          />
          {parameter.description && <p className="mt-1 text-xs text-white/45">{parameter.description}</p>}
        </label>
      );
    }

    return (
      <label key={parameter.id} className="text-sm text-white/75">
        {label}
        <input
          type={parameter.data_type === "date" ? "date" : parameter.data_type === "int" ? "number" : "text"}
          value={parameter.data_type === "date" ? value.slice(0, 10) : value}
          onChange={(event) => updateParameter(parameter.key, event.target.value)}
          className={fieldClass()}
        />
        {parameter.description && <p className="mt-1 text-xs text-white/45">{parameter.description}</p>}
      </label>
    );
  }

  return (
    <div className="min-h-screen bg-black px-4 pb-12 pt-28 text-white md:px-6">
      <main className="mx-auto max-w-5xl">
        <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <Link to="/upcoming-shows" className="mb-4 inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
              <ArrowLeft className="h-4 w-4" />
              Shows
            </Link>
            <h1 className="text-3xl font-semibold md:text-4xl">Edit Show</h1>
            <p className="mt-2 text-sm text-white/60">
              {createdAt ? `Created ${new Date(createdAt).toLocaleString()}` : "Update show details."}
            </p>
          </div>
        </div>

        {loading && (
          <div className="flex items-center justify-center rounded-2xl border border-white/15 bg-white/10 py-16">
            <div className="inline-flex items-center gap-2 text-sm text-white/75">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading show...
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="mb-4 rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            {error}
          </div>
        )}

        {!loading && !error && (
          <form onSubmit={handleSubmit} className="rounded-2xl border border-white/15 bg-white/10 p-4 md:p-6">
            {savedMessage && (
              <div className="mb-4 rounded-xl border border-emerald-400/50 bg-emerald-400/10 px-3 py-2 text-sm text-emerald-100">
                {savedMessage}
              </div>
            )}

            <div className="grid gap-4 md:grid-cols-2">
              <label className="text-sm text-white/75">
                Title
                <input
                  value={form.title}
                  onChange={(event) => updateField("title", event.target.value)}
                  className={fieldClass()}
                />
              </label>

              <label className="text-sm text-white/75">
                Status
                <select
                  value={form.status}
                  onChange={(event) => updateField("status", event.target.value as ShowStatus)}
                  className={fieldClass()}
                >
                  <option value="QUOTE">QUOTE</option>
                  <option value="CONFIRMED">CONFIRMED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
              </label>

              <label className="text-sm text-white/75">
                Venue
                <input value={venueName || "No venue associated"} readOnly className={`${fieldClass()} text-white/50`} />
              </label>

              <label className="text-sm text-white/75">
                Show location text
                <input
                  value={form.location_text}
                  onChange={(event) => updateField("location_text", event.target.value)}
                  className={fieldClass()}
                />
              </label>

              <label className="text-sm text-white/75">
                Starts at
                <input
                  type="datetime-local"
                  value={form.starts_at}
                  onChange={(event) => updateField("starts_at", event.target.value)}
                  className={fieldClass()}
                />
              </label>

              <label className="text-sm text-white/75">
                Ends at
                <input
                  type="datetime-local"
                  value={form.ends_at}
                  onChange={(event) => updateField("ends_at", event.target.value)}
                  className={fieldClass()}
                />
              </label>
            </div>

            <div className="mt-6 border-t border-white/10 pt-6">
              <h2 className="text-lg font-semibold">Show Parameters</h2>
              <div className="mt-4 grid gap-4 md:grid-cols-2">
                {parameters.map((parameter) => renderParameter(parameter))}
              </div>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Save
              </button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
}
