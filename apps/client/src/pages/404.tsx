import { Link } from "react-router-dom";
import { AlertTriangle, Home } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-black px-4 py-10 text-white">
      <div className="w-full max-w-lg rounded-2xl border border-white/15 bg-white/[0.06] p-6 shadow-2xl shadow-black/30">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-yellow-300/25 bg-yellow-300/10">
          <AlertTriangle className="h-6 w-6 text-yellow-200" />
        </div>

        <h1 className="mt-5 text-2xl font-semibold">Page not found</h1>
        <p className="mt-2 text-sm leading-6 text-white/65">
          The page you are looking for does not exist, moved, or is no longer available.
        </p>

        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90"
          >
            <Home className="h-4 w-4" />
            Home
          </Link>
        </div>
      </div>
    </div>
  );
}
