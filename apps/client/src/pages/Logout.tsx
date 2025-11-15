import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

const API_BASE = "/api/auth";

export default function LogoutPage() {
  const [done, setDone] = useState(false);

  useEffect(() => {
    async function doLogout() {
      try {
        await fetch(`${API_BASE}/logout`, {
          method: "POST",
          credentials: "include",
        });
      } catch (_) {
        // Even on error, treat as logged out
      } finally {
        setDone(true);
      }
    }

    doLogout();
  }, []);

  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center px-4">
      <div className="w-full max-w-md rounded-3xl border border-white/15 bg-white/10 backdrop-blur-xl p-8 text-center">
        {done ? (
          <>
            <h1 className="text-2xl font-semibold mb-2">Logout successful</h1>
            <p className="text-sm text-white/70 mb-6">
              You’ve been signed out of your account.
            </p>

            <div className="flex flex-col gap-3">
              <Link
                to="/"
                className="rounded-2xl border border-white/20 bg-white/20 px-4 py-2 text-sm font-medium text-white hover:bg-white/30"
              >
                Back to Home
              </Link>

              <Link
                to="/request-quote"
                className="rounded-2xl border border-white/20 bg-white/20 px-4 py-2 text-sm font-medium text-white hover:bg-white/30"
              >
                Get a Quote
              </Link>
            </div>
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold mb-2">Logging out…</h1>
            <p className="text-sm text-white/70">
              One moment please.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
