// src/pages/register.tsx
import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Lock, Mail, UserPlus } from "lucide-react";
import { useAuth } from "../AuthContext";

const API_BASE = "/api/auth"; // same as login

function hasSessionUser(user: unknown): user is { id: string; email: string } {
  return Boolean(
    user &&
    typeof user === "object" &&
    "id" in user &&
    typeof user.id === "string" &&
    user.id.length > 0 &&
    "email" in user &&
    typeof user.email === "string"
  );
}

export default function RegisterPage() {
  const navigate = useNavigate();
  const { user, setUser } = useAuth();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // If already logged in, redirect away from register page
  useEffect(() => {
    if (user?.id) {
      navigate("/", { replace: true });
    }
  }, [user, navigate]);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setLoading(true);

    const form = e.currentTarget;
    const formData = new FormData(form);
    const email = String(formData.get("email") ?? "");
    const password = String(formData.get("password") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");

    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include", // important for sessions
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data?.error === "password_too_short") {
          setError("Password must be at least 8 characters long.");
        } else if (data?.error === "email_exists") {
          setError("An account with this email already exists.");
        } else if (data?.error === "invalid_input") {
          setError("Please enter a valid email and password.");
        } else {
          setError("Something went wrong. Please try again.");
        }
        return;
      }

      if (!hasSessionUser(data?.user)) {
        setUser(null);
        setError("Account was created, but no valid session was returned. Please log in.");
        return;
      }

      setUser(data.user);
      navigate("/");
    } catch (err) {
      setError("Unable to reach the server. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen bg-black text-white">
      <header className="sticky top-[var(--site-nav-height,0px)] z-40 border-b border-white/10 bg-black/30 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 md:px-6">
          <a href="/" className="text-sm text-gray-200 hover:text-white">
            ← Home
          </a>
          <h1 className="text-lg font-semibold">Create account</h1>
          <div className="w-16" />
        </div>
      </header>

      <main className="mx-auto flex max-w-7xl flex-1 items-center justify-center px-4 py-8 md:px-6">
        <section className="w-full max-w-md rounded-3xl border border-white/15 bg-white/10 p-6 backdrop-blur-xl md:p-8">
          <div className="mb-6">
            <h2 className="flex items-center gap-2 text-xl font-semibold">
              <UserPlus className="h-5 w-5" />
              <span>Get started</span>
            </h2>
            <p className="mt-1 text-sm text-white/80">
              Create an account to save quotes, track upcoming events, and reuse your details.
            </p>
          </div>

          {error && (
            <div className="mb-4 rounded-2xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-xs text-red-100">
              {error}
            </div>
          )}

          <form className="space-y-4" onSubmit={handleSubmit}>
            {/* Name fields (optional, not sent to backend yet) */}
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-white/90" htmlFor="firstName">
                  First name
                </label>
                <input
                  id="firstName"
                  name="firstName"
                  type="text"
                  className="w-full rounded-2xl border border-white/20 bg-black/40 px-3 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-white/60 focus:outline-none"
                  placeholder="Alex"
                  autoComplete="given-name"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-white/90" htmlFor="lastName">
                  Last name
                </label>
                <input
                  id="lastName"
                  name="lastName"
                  type="text"
                  className="w-full rounded-2xl border border-white/20 bg-black/40 px-3 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-white/60 focus:outline-none"
                  placeholder="Rivera"
                  autoComplete="family-name"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-white/90" htmlFor="email">
                Email
              </label>
              <div className="flex items-center gap-2 rounded-2xl border border-white/20 bg-black/40 px-3 py-2.5 focus-within:border-white/60">
                <Mail className="h-4 w-4 text-white/60" />
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  className="w-full bg-transparent text-sm text-white placeholder:text-white/40 focus:outline-none"
                  placeholder="you@example.com"
                  autoComplete="email"
                />
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-sm font-medium text-white/90" htmlFor="password">
                Password
              </label>
              <div className="flex items-center gap-2 rounded-2xl border border-white/20 bg-black/40 px-3 py-2.5 focus-within:border-white/60">
                <Lock className="h-4 w-4 text-white/60" />
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  className="w-full bg-transparent text-sm text-white placeholder:text-white/40 focus:outline-none"
                  placeholder="••••••••"
                  autoComplete="new-password"
                  minLength={8}
                />
              </div>
              <p className="mt-1 text-xs text-white/60">
                Use at least 8 characters with a mix of letters and numbers.
              </p>
            </div>

            <div>
              <label
                className="mb-1.5 block text-sm font-medium text-white/90"
                htmlFor="confirmPassword"
              >
                Confirm password
              </label>
              <input
                id="confirmPassword"
                name="confirmPassword"
                type="password"
                required
                className="w-full rounded-2xl border border-white/20 bg-black/40 px-3 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-white/60 focus:outline-none"
                placeholder="••••••••"
                autoComplete="new-password"
                minLength={8}
              />
            </div>

            <div className="text-xs text-white/70">
              <label className="inline-flex items-center gap-2">
                <input
                  type="checkbox"
                  name="terms"
                  required
                  className="h-3.5 w-3.5 rounded border border-white/40 bg-black/60"
                />
                <span>
                  I agree to the{" "}
                  <button
                    type="button"
                    className="underline underline-offset-2 hover:text-white"
                  >
                    terms of service
                  </button>{" "}
                  and{" "}
                  <button
                    type="button"
                    className="underline underline-offset-2 hover:text-white"
                  >
                    privacy policy
                  </button>
                  .
                </span>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/20 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-white/30 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? "Creating account…" : "Create account"}
            </button>
          </form>

          <p className="mt-6 text-center text-xs text-white/70">
            Already have an account?{" "}
            <Link
              to="/login"
              className="text-white underline underline-offset-2 hover:text-white"
            >
              Log in
            </Link>
          </p>
        </section>
      </main>

      <footer className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-gray-400 md:px-6">
        © {new Date().getFullYear()} Waddell Sound & Lights
      </footer>
    </div>
  );
}
