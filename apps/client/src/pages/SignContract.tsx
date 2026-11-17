import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { useParams } from "react-router-dom";

type Point = [number, number];
type SigningRequest = {
  number: string;
  title: string | null;
  recipient_name: string;
  expires_at: string;
  signed: boolean;
  signed_at: string | null;
  consent: string;
};

const messages: Record<string, string> = {
  signing_link_not_found: "This signing link is invalid or no longer available. Please contact Waddell Sound & Lights for a new link.",
  signing_link_expired: "This signing link has expired. Please contact Waddell Sound & Lights for a new link.",
  contract_already_signed: "This contract has already been signed. Reload this page to download your signed copy.",
  invalid_signer_name: "Enter your full name (up to 150 characters).",
  consent_required: "Please agree to the contract and electronic signature terms before signing.",
  invalid_drawing: "Please draw your signature in the box, or choose Type signature.",
};

export default function SignContract() {
  const { token = "" } = useParams();
  const base = `/api/contract-signing/${encodeURIComponent(token)}`;
  const [request, setRequest] = useState<SigningRequest | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [method, setMethod] = useState<"typed" | "drawn">("typed");
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [hasDrawing, setHasDrawing] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Point[][]>([]);
  const drawingPointer = useRef<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    setRequest(null);
    setName("");
    setConsent(false);
    setMethod("typed");
    setError("");
    strokes.current = [];
    drawingPointer.current = null;
    setHasDrawing(false);
    fetch(base, { signal: controller.signal, cache: "no-store", referrerPolicy: "no-referrer" })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(messages[data.error] || "Could not load the contract. Please try again.");
        setRequest(data);
      })
      .catch((err) => { if (!controller.signal.aborted) setLoadError(err.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [base]);

  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, 900, 240);
    context.strokeStyle = "#111827";
    context.lineWidth = 3;
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const stroke of strokes.current) {
      context.beginPath();
      stroke.forEach(([x, y], i) => { if (i) context.lineTo(x * 900, y * 240); else context.moveTo(x * 900, y * 240); });
      context.stroke();
    }
  }, [method, hasDrawing]);

  function point(event: PointerEvent<HTMLCanvasElement>): Point {
    const bounds = event.currentTarget.getBoundingClientRect();
    const normalize = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 10000) / 10000;
    return [normalize((event.clientX - bounds.left) / bounds.width), normalize((event.clientY - bounds.top) / bounds.height)];
  }

  function startDrawing(event: PointerEvent<HTMLCanvasElement>) {
    if (submitting || drawingPointer.current !== null || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (strokes.current.length >= 80) { setError("The signature box is full. Clear it and try again."); return; }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drawingPointer.current = event.pointerId;
    strokes.current.push([point(event)]);
  }

  function draw(event: PointerEvent<HTMLCanvasElement>) {
    if (drawingPointer.current !== event.pointerId || submitting) return;
    if (strokes.current.reduce((count, stroke) => count + stroke.length, 0) >= 3000) return;
    const stroke = strokes.current[strokes.current.length - 1];
    const previous = stroke[stroke.length - 1];
    const next = point(event);
    stroke.push(next);
    const context = event.currentTarget.getContext("2d");
    if (context) {
      context.beginPath();
      context.moveTo(previous[0] * 900, previous[1] * 240);
      context.lineTo(next[0] * 900, next[1] * 240);
      context.stroke();
    }
    setHasDrawing(true);
  }

  function stopDrawing(event: PointerEvent<HTMLCanvasElement>) {
    if (drawingPointer.current === event.pointerId) drawingPointer.current = null;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting || request?.signed) return;
    setError("");
    if (method === "drawn" && !hasDrawing) { setError(messages.invalid_drawing); return; }
    setSubmitting(true);
    try {
      const res = await fetch(`${base}/sign`, {
        method: "POST", headers: { "Content-Type": "application/json" }, referrerPolicy: "no-referrer",
        body: JSON.stringify({ name: name.trim(), method, consent, ...(method === "drawn" ? { strokes: strokes.current } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(messages[data.error] || "Could not save your signature. Please try again.");
      setRequest((current) => current ? { ...current, signed: true, signed_at: data.signed_at } : current);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your signature. Please try again.");
    } finally { setSubmitting(false); }
  }

  return (
    <main className="min-h-screen bg-neutral-950 px-4 py-8 text-white sm:py-12">
      <div className="mx-auto max-w-5xl">
        <p className="text-sm font-semibold uppercase tracking-widest text-teal-300">Waddell Sound &amp; Lights</p>
        <h1 className="mt-3 text-3xl font-bold">{request?.signed ? "Contract signed" : "Review and sign your contract"}</h1>
        {loading && <p className="mt-6" role="status">Loading contract…</p>}
        {loadError && <p className="mt-6 rounded-xl border border-red-400/30 bg-red-400/10 p-4" role="alert">{loadError}</p>}
        {request && <>
          <p className="mt-3 text-white/70">{request.number}{request.title ? ` · ${request.title}` : ""}</p>
          {request.signed ? (
            <section className="mt-6 rounded-2xl border border-teal-400/30 bg-teal-400/10 p-6" role="status">
              <h2 className="text-xl font-semibold">Thank you. Your signed contract is saved.</h2>
              <p className="mt-2 text-white/75">A copy has been saved with your event. Download a copy for your records.</p>
              <a className="mt-5 inline-block rounded-xl bg-teal-300 px-5 py-3 font-semibold text-black" href={`${base}/pdf`} referrerPolicy="no-referrer">Download signed contract</a>
            </section>
          ) : (
            <p className="mt-4 text-sm text-white/65">For {request.recipient_name}. You can sign online below or sign and return the PDF attached to your email. This link expires {new Date(request.expires_at).toLocaleDateString()}.</p>
          )}
          <section className="mt-6">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-semibold">{request.signed ? "Your signed contract" : "Review the contract"}</h2>
              <a className="text-sm text-teal-300 underline" href={`${base}/pdf`} referrerPolicy="no-referrer">{request.signed ? "Download signed PDF" : "Download PDF"}</a>
            </div>
            <iframe key={request.signed ? "signed" : "unsigned"} title="Contract preview" src={`${base}/document`} sandbox="" referrerPolicy="no-referrer" className="h-[65vh] min-h-96 w-full rounded-xl border border-white/20 bg-white" />
          </section>
          {!request.signed && (
            <form onSubmit={submit} className="mt-8 rounded-2xl border border-white/15 bg-white/5 p-5 sm:p-8">
              <h2 className="text-xl font-semibold">Sign the contract</h2>
              <fieldset disabled={submitting} className="mt-5 space-y-5 disabled:opacity-60">
                <label className="block">Full name
                  <input required maxLength={150} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} className="mt-2 block w-full rounded-xl border border-white/25 bg-neutral-900 px-4 py-3" />
                </label>
                <div className="flex flex-wrap gap-6" role="radiogroup" aria-label="Signature method">
                  <label className="flex items-center gap-2"><input type="radio" name="method" checked={method === "typed"} onChange={() => setMethod("typed")} />Type signature</label>
                  <label className="flex items-center gap-2"><input type="radio" name="method" checked={method === "drawn"} onChange={() => setMethod("drawn")} />Draw signature</label>
                </div>
                {method === "typed" ? (
                  <div aria-label="Typed signature preview" className="min-h-28 break-words rounded-xl bg-white p-5 text-3xl text-neutral-900" style={{ fontFamily: "cursive" }}>{name.trim() || "Your signature"}</div>
                ) : (
                  <div>
                    <p id="drawing-help" className="mb-2 text-sm text-white/70">Draw with your mouse, finger, or pen. You can also choose Type signature.</p>
                    <canvas ref={canvas} width={900} height={240} aria-label="Draw your signature" aria-describedby="drawing-help" onPointerDown={startDrawing} onPointerMove={draw} onPointerUp={stopDrawing} onPointerCancel={stopDrawing} onLostPointerCapture={stopDrawing} className="w-full touch-none rounded-xl bg-white" />
                    <button type="button" className="mt-2 text-sm text-teal-300 underline" onClick={() => {
                      strokes.current = []; drawingPointer.current = null; setHasDrawing(false);
                      canvas.current?.getContext("2d")?.clearRect(0, 0, 900, 240);
                    }}>Clear signature</button>
                  </div>
                )}
                <label className="flex items-start gap-3 text-sm leading-relaxed"><input type="checkbox" required checked={consent} onChange={(event) => setConsent(event.target.checked)} className="mt-1 h-4 w-4 shrink-0" />{request.consent}</label>
                <button type="submit" className="rounded-xl bg-teal-300 px-6 py-3 font-semibold text-black disabled:cursor-wait">{submitting ? "Saving signed contract…" : "Sign contract"}</button>
              </fieldset>
              {error && <p className="mt-4 text-red-300" role="alert">{error}</p>}
            </form>
          )}
        </>}
      </div>
    </main>
  );
}
