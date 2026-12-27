import { useEffect, useId, useMemo, useRef, useState } from "react";

type Client = {
  email: string | null;
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
};

function searchText(value: string) {
  return value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export default function ClientEmailInput({ value, onChange, disabled }: {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [clients, setClients] = useState<Client[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  useEffect(() => {
    const controller = new AbortController();
    async function loadClients() {
      try {
        const response = await fetch("/api/clients", { credentials: "include", signal: controller.signal });
        if (!response.ok) throw new Error("Clients unavailable");
        const data = await response.json();
        if (!controller.signal.aborted) {
          setClients(Array.isArray(data.clients) ? data.clients : []);
          setStatus("ready");
        }
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }
    void loadClients();
    return () => controller.abort();
  }, []);

  const matches = useMemo(() => {
    const query = searchText(value.trim());
    const seen = new Set<string>();
    return clients.flatMap((client) => {
      const email = client.email?.trim() || "";
      const key = email.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+$/.test(email) || seen.has(key)) return [];
      const name = [client.first_name, client.last_name].filter(Boolean).join(" ").trim();
      const label = [name, client.company_name].filter(Boolean).join(" · ");
      if (!searchText(`${label} ${email}`).includes(query)) return [];
      seen.add(key);
      return [{ email, label }];
    }).sort((a, b) => (a.label || a.email).localeCompare(b.label || b.email)).slice(0, 8);
  }, [clients, value]);
  const expanded = open && !disabled && matches.length > 0;

  function choose(email: string) {
    onChange(email);
    inputRef.current?.focus();
    setOpen(false);
    setActiveIndex(-1);
  }

  return (
    <div className="relative min-w-0" onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }}>
      <input
        ref={inputRef}
        type="email"
        role="combobox"
        aria-label="To"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? `${id}-options` : undefined}
        aria-activedescendant={expanded && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
        aria-describedby={`${id}-help`}
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder="To"
        required
        disabled={disabled}
        className="min-h-11 w-full min-w-0 rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-base text-white placeholder:text-white/40 focus:border-white/50 focus:outline-none md:text-sm"
        onFocus={() => { setOpen(true); setActiveIndex(-1); }}
        onChange={(event) => { onChange(event.target.value); setOpen(true); setActiveIndex(-1); }}
        onKeyDown={(event) => {
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && matches.length) {
            event.preventDefault();
            setOpen(true);
            if (!expanded) setActiveIndex(event.key === "ArrowDown" ? 0 : matches.length - 1);
            else setActiveIndex((current) => event.key === "ArrowDown"
              ? (current + 1) % matches.length
              : (current <= 0 ? matches.length : current) - 1);
          } else if (event.key === "Enter" && expanded && activeIndex >= 0) {
            event.preventDefault();
            choose(matches[activeIndex].email);
          } else if (event.key === "Escape") {
            event.preventDefault();
            setOpen(false);
            setActiveIndex(-1);
          }
        }}
      />
      <p id={`${id}-help`} className="mt-1 text-xs text-white/50">
        Search clients by name, company, or email, or enter a new address.
      </p>
      {expanded && (
        <div id={`${id}-options`} role="listbox" aria-label="Client emails" className="absolute top-12 z-50 max-h-64 w-full overflow-y-auto rounded-xl border border-white/20 bg-zinc-950 p-1 shadow-xl">
          {matches.map((client, index) => (
            <button
              key={client.email.toLowerCase()}
              id={`${id}-option-${index}`}
              type="button"
              role="option"
              aria-selected={index === activeIndex}
              tabIndex={-1}
              className={`block min-h-11 w-full rounded-lg px-3 py-2 text-left text-sm [overflow-wrap:anywhere] ${index === activeIndex ? "bg-white/20" : "hover:bg-white/10"}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(client.email)}
            >
              {client.label && <span className="block font-medium text-white">{client.label}</span>}
              <span className="block text-white/70">{client.email}</span>
            </button>
          ))}
        </div>
      )}
      {open && !disabled && !matches.length && (
        <p role="status" className="mt-1 text-xs text-white/60">
          {status === "loading" ? "Loading client emails…" : status === "error"
            ? "Client suggestions are unavailable. You can still enter an email address."
            : "No matching clients. You can enter a new email address."}
        </p>
      )}
    </div>
  );
}
