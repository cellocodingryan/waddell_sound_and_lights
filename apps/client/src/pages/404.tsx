import { Link } from "react-router-dom";
import { AlertTriangle } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-black text-white flex items-center justify-center px-4">
      <div className="max-w-md w-full rounded-3xl border border-white/15 bg-white/10 backdrop-blur-xl p-8 text-center">
        <div className="flex justify-center mb-4">
          <div className="h-14 w-14 rounded-2xl border border-white/20 bg-white/10 backdrop-blur grid place-items-center">
            <AlertTriangle className="h-8 w-8 text-yellow-300" />
          </div>
        </div>

        <h1 className="text-2xl font-semibold mb-2">Page Not Found</h1>
        <p className="text-white/70 text-sm mb-6">
          The page you’re looking for doesn’t exist or has been moved.
        </p>

        <Link
          to="/"
          className="inline-flex items-center justify-center rounded-2xl border border-white/20 bg-white/20 px-4 py-2 text-sm font-medium text-white hover:bg-white/30"
        >
          Go Home
        </Link>
      </div>
    </div>
  );
}
