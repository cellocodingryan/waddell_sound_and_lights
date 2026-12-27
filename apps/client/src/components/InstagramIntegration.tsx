import { useEffect, useState } from "react";
import { Instagram, Loader2 } from "lucide-react";

type Account = { id: string; username: string };
type Diagnostics = {
  login_method: string;
  attempted_at?: string;
  outcome?: string;
  permissions: { permission: string; status: string }[];
  pages: { id: string; name: string; instagram_account_id: string | null; link_status: string; error_code: number | null }[];
  discovery_complete: boolean;
  error_code: number | null;
};
type Status = { configured: boolean; connected: boolean; publishing_ready?: boolean; account_id?: string; username?: string; expires_at?: string | null; configuration_issues?: string[]; pending_accounts?: Account[]; connection_diagnostics?: Diagnostics | null };

async function loadInstagramStatus(): Promise<Status> {
  const response = await fetch("/api/instagram/status", { credentials: "include" });
  if (!response.ok) throw new Error("Could not check the Instagram connection.");
  return response.json();
}

export default function InstagramIntegration() {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [disconnecting, setDisconnecting] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const pendingAccounts = status?.pending_accounts || [];
  const result = new URLSearchParams(window.location.search).get("instagram");
  const messages: Record<string, string> = {
    connected: "Instagram connected. You can publish approved social posts from Media & Marketing.",
    cancelled: "Instagram connection was cancelled. You can try again.",
    failed: "Could not connect Instagram. Check the Meta configuration, publishing permissions, and redirect URL, then try again.",
    choose_account: "Choose which Instagram account your team should use.",
    no_account: "Meta did not return an accessible Instagram professional account. Make sure the company Instagram account is a Business or Creator account linked to a Facebook Page you manage, then connect again and grant access to both.",
    no_pages: "Facebook login succeeded, but Meta returned no Facebook Pages for this login. Use the Facebook account that manages the company Page and include that Page when granting access. Check that your Meta login configuration includes Facebook Page assets, then connect again.",
    no_linked_account: "Facebook shared Pages, but no linked Instagram professional account was readable. Check that the company Page was shared and that its linked Instagram account is connected in the Page's settings. If your Page access comes through Business Manager, add ads_read to the Meta login configuration, then reconnect and approve access.",
    permissions: "Instagram was not connected because required permissions were missing. Include instagram_basic, instagram_content_publish, instagram_manage_contents, pages_show_list, and pages_read_engagement in your Meta login configuration, then reconnect and approve them.",
  };
  useEffect(() => {
    let cancelled = false;
    void loadInstagramStatus().then((data) => {
      if (!cancelled) setStatus(data);
    }).catch((err: Error) => { if (!cancelled) setError(err.message); });
    return () => { cancelled = true; };
  }, []);

  async function selectAccount() {
    if (!selectedAccountId || selecting || disconnecting) return;
    setSelecting(true);
    setError(null);
    try {
      const response = await fetch("/api/instagram/select-account", {
        method: "POST", credentials: "include", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_id: selectedAccountId }),
      });
      const data = await response.json();
      if (!response.ok || !data.connected || data.account_id !== selectedAccountId) throw new Error(data.error || "Could not save the Instagram account selection.");
      setStatus(await loadInstagramStatus());
      setSelectedAccountId("");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not save the Instagram account selection."); }
    finally { setSelecting(false); }
  }

  async function disconnect() {
    setDisconnecting(true);
    setError(null);
    try {
      const response = await fetch("/api/instagram/disconnect", { method: "POST", credentials: "include" });
      if (!response.ok) throw new Error("Could not disconnect Instagram.");
      setStatus((current) => current ? { ...current, connected: false, publishing_ready: false, account_id: undefined, username: undefined, expires_at: null, pending_accounts: [], connection_diagnostics: null } : current);
      setSelectedAccountId("");
    } catch (err) { setError(err instanceof Error ? err.message : "Could not disconnect Instagram."); }
    finally { setDisconnecting(false); }
  }

  return (
    <div className="border-b border-white/10 p-4 md:p-6">
      <div className="flex items-center gap-3"><Instagram className="h-6 w-6" /><h3 className="text-xl font-semibold">Instagram</h3></div>
      <p className="mt-2 text-sm text-white/60">Connect the company account to publish approved photos, carousels, and Reels from Media & Marketing and reply to Instagram messages in Messages. This connection is shared with your team.</p>
      {result && messages[result] && (result !== "choose_account" || pendingAccounts.length > 0) && <p role="status" className="mt-3 text-sm">{messages[result]}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-200">{error}</p>}
      {status ? <>
        <p className="mt-3 text-sm text-white/75">{status.connected
          ? `Connected: ${status.username ? `@${status.username}` : status.account_id}`
          : "Instagram is not connected."}</p>
        {Boolean(status.configuration_issues?.length) && <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-100">
          {status.configuration_issues?.map((issue) => <li key={issue}>{issue}</li>)}
        </ul>}
        {status.connection_diagnostics?.login_method === "facebook" && <details open className="mt-4 rounded-xl border border-white/15 bg-white/5 p-4">
          <summary className="cursor-pointer text-sm font-medium">Connection details from Meta</summary>
          {status.connection_diagnostics.attempted_at && <p className="mt-2 text-xs text-white/60">Attempt: {new Date(status.connection_diagnostics.attempted_at).toLocaleString()} · Result: {status.connection_diagnostics.outcome}</p>}
          <div className="mt-3 grid gap-4 text-sm md:grid-cols-2">
            <div>
              <h4 className="font-medium">Facebook Pages shared with this app</h4>
              {status.connection_diagnostics.pages.length > 0 ? <ul className="mt-2 space-y-3">
                {status.connection_diagnostics.pages.map((page, index) => <li key={page.id || index}>
                  <p>{page.name || (page.id ? `Facebook Page ${page.id}` : "Unnamed Facebook Page")}</p>
                  <p className="mt-1 text-xs text-white/60">{page.link_status === "readable" ? "Instagram account readable" : page.link_status === "unreadable" ? "Instagram link returned, but its profile could not be read" : "No readable Instagram link returned by Meta"}{page.error_code ? ` (Meta code ${page.error_code})` : ""}</p>
                  {page.instagram_account_id && <p className="mt-1 text-xs text-white/60">Instagram ID: {page.instagram_account_id}</p>}
                </li>)}
              </ul> : <p className="mt-2 text-white/60">{status.connection_diagnostics.discovery_complete ? "Meta returned no Facebook Pages." : "Account discovery did not finish."}</p>}
              <p className="mt-3 text-xs text-white/60">If your company Page is missing from this list, reconnect and include it in Facebook's access choices.</p>
            </div>
            <div>
              <h4 className="font-medium">Permissions returned by Meta</h4>
              <ul className="mt-2 space-y-1 text-xs">
                {status.connection_diagnostics.permissions.map((permission) => <li key={permission.permission}>
                  <code>{permission.permission}</code>: {permission.status === "granted" ? "Granted" : permission.status === "declined" ? "Declined" : permission.status === "expired" ? "Expired" : "Not granted"}
                </li>)}
              </ul>
              {status.connection_diagnostics.error_code && <p className="mt-2 text-white/60">Meta rejected the request with code {status.connection_diagnostics.error_code}.</p>}
            </div>
          </div>
          <label htmlFor="instagram-diagnostic-log" className="mt-4 block text-sm font-medium">Verbose connection log</label>
          <p className="mt-1 text-xs text-white/60">Request paths, timing, HTTP results, permission checks, and Page links from this attempt. You can copy this log to help diagnose the connection.</p>
          <textarea id="instagram-diagnostic-log" readOnly rows={14} value={JSON.stringify(status.connection_diagnostics, null, 2)} spellCheck={false}
            className="mt-2 w-full rounded-lg border border-white/15 bg-black/40 p-3 font-mono text-xs text-white/80" />
        </details>}
        {status.expires_at && <p className="mt-2 text-sm text-white/60">Instagram access expires {new Date(status.expires_at).toLocaleString()}. Reconnect Instagram to renew access.</p>}
        {pendingAccounts.length > 0 && <form onSubmit={(event) => { event.preventDefault(); void selectAccount(); }} className="mt-4 space-y-3 rounded-xl border border-white/15 bg-white/5 p-4">
          <label htmlFor="instagram-account" className="block text-sm font-medium">Instagram account</label>
          <select id="instagram-account" value={selectedAccountId} onChange={(event) => setSelectedAccountId(event.target.value)} disabled={selecting || disconnecting}
            className="w-full rounded-xl border border-white/20 bg-neutral-900 px-3 py-2 text-sm disabled:opacity-50">
            <option value="">Choose an account</option>
            {pendingAccounts.map((account) => <option key={account.id} value={account.id}>{account.username ? `@${account.username}` : `Instagram account ${account.id}`}</option>)}
          </select>
          <p className="text-xs text-white/60">The selected account will be used for your team's Instagram publishing.</p>
          <button type="submit" disabled={!selectedAccountId || selecting || disconnecting} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 py-2 text-sm font-medium text-black disabled:opacity-50">
            {selecting && <Loader2 className="h-4 w-4 animate-spin" />}{selecting ? "Connecting…" : "Use selected account"}
          </button>
        </form>}
        <div className="mt-3 flex flex-wrap gap-3">
          {status.configured && <a href="/api/instagram/connect" className="inline-flex min-h-10 items-center rounded-xl bg-white px-4 py-2 text-sm font-medium text-black">{pendingAccounts.length > 0 ? "Restart Instagram login" : status.connected ? "Reconnect Instagram" : "Connect Instagram"}</a>}
          {status.connected && <button type="button" onClick={() => void disconnect()} disabled={disconnecting || selecting} className="rounded-xl border border-white/20 px-4 py-2 text-sm disabled:opacity-50">{disconnecting ? "Disconnecting…" : "Disconnect Instagram"}</button>}
        </div>
        {!status.configured && <p className="mt-3 text-sm text-white/55">Configure the Meta app ID, app secret, configuration ID, and redirect URI on the server to enable Connect Instagram with OAuth2.</p>}
      </> : !error && <p role="status" className="mt-3 flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Checking Instagram connection…</p>}
    </div>
  );
}
