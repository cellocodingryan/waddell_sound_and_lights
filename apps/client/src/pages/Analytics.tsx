import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../AuthContext";
import BusinessAnalytics from "../components/BusinessAnalytics";
import SiteActivity from "./SiteActivity";

export default function Analytics() {
  const { user, loading } = useAuth();
  const [search, setSearch] = useSearchParams();
  const site = search.get("view") === "site";
  if (loading) return <div className="px-4 py-20 text-center text-white/70">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  return (
    <div className="min-h-screen bg-[#080b10] text-white">
      <nav aria-label="Analytics views" className="mx-auto flex max-w-7xl gap-2 px-4 pt-8 md:px-8">
        {[{ label: "Business", value: "business" }, { label: "Site activity", value: "site" }].map((tab) => (
          <button key={tab.value} type="button" aria-current={(site ? "site" : "business") === tab.value ? "page" : undefined}
            onClick={() => setSearch(tab.value === "site" ? { view: "site" } : {})}
            className={`rounded-lg px-4 py-2 text-sm font-medium ${(site ? "site" : "business") === tab.value ? "bg-white text-slate-950" : "border border-white/15 text-white/65 hover:text-white"}`}>
            {tab.label}
          </button>
        ))}
      </nav>
      {site ? <SiteActivity /> : <BusinessAnalytics />}
    </div>
  );
}
