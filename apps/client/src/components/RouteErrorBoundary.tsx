import { AlertTriangle, ArrowLeft, Home, RefreshCw } from "lucide-react";
import { Link, isRouteErrorResponse, useNavigate, useRouteError } from "react-router-dom";

function errorMessage(error: unknown) {
  if (isRouteErrorResponse(error)) {
    if (error.status === 404) return "That page could not be found.";
    if (error.status >= 500) return "The server had trouble handling that request.";
    return error.statusText || "The request could not be completed.";
  }

  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return "";
}

function isChunkLoadError(message: string) {
  return /dynamically imported module|failed to fetch dynamically imported module|loading chunk|importing a module script/i.test(message);
}

export default function RouteErrorBoundary() {
  const error = useRouteError();
  const navigate = useNavigate();
  const message = errorMessage(error);
  const chunkLoadError = isChunkLoadError(message);
  const title = isRouteErrorResponse(error)
    ? error.status === 404
      ? "Page not found"
      : `Request error ${error.status}`
    : chunkLoadError
      ? "Update needed"
      : "Something went sideways";
  const description = chunkLoadError
    ? "The app has newer files than the ones your browser tried to load. Refreshing should pull in the latest version."
    : "The page could not finish loading. You can retry, go back, or head home.";

  return (
    <main className="flex min-h-screen items-center justify-center bg-black px-4 py-10 text-white">
      <section className="w-full max-w-lg rounded-2xl border border-white/15 bg-white/[0.06] p-6 shadow-2xl shadow-black/30">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-yellow-300/25 bg-yellow-300/10">
          <AlertTriangle className="h-6 w-6 text-yellow-200" />
        </div>

        <h1 className="mt-5 text-2xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-white/65">{description}</p>

        {message && !chunkLoadError ? (
          <p className="mt-4 rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white/55">
            {message}
          </p>
        ) : null}

        <div className="mt-6 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-4 py-2 text-sm font-medium text-black transition hover:bg-white/90"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm text-white/80 transition hover:border-white/35 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm text-white/80 transition hover:border-white/35 hover:text-white"
          >
            <Home className="h-4 w-4" />
            Home
          </Link>
        </div>
      </section>
    </main>
  );
}
