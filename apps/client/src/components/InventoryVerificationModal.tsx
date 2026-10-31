import { useEffect, useRef, type ReactNode } from "react";
import { CheckCircle2, X } from "lucide-react";
import { verificationRows, type InventoryVerification } from "./inventoryVerification";

type Props = {
  verification: InventoryVerification;
  scanner: ReactNode;
  onClose: () => void;
  onReset: () => void;
  onRemoveScan: (barcode: string) => void;
};

export default function InventoryVerificationModal({ verification, scanner, onClose, onReset, onRemoveScan }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    dialog?.showModal();
    dialog?.querySelector("input")?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  const rows = verificationRows(verification);
  const expected = rows.reduce((sum, row) => sum + row.quantity, 0);
  const counted = verification.scans.length;
  const missing = rows.reduce((sum, row) => sum + Math.max(0, row.quantity - row.counted), 0);
  const extra = rows.reduce((sum, row) => sum + Math.max(0, row.counted - row.quantity), 0);
  const complete = rows.length > 0 && missing === 0 && extra === 0;

  return (
    <dialog ref={dialogRef} aria-labelledby="verification-title" aria-describedby="verification-description"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      className="m-auto max-h-[90dvh] w-[92vw] max-w-5xl overflow-y-auto rounded-2xl border border-white/20 bg-slate-950 p-0 text-white shadow-2xl backdrop:bg-black/75">
      <div className="flex items-start justify-between gap-4 border-b border-white/10 p-5 sm:p-6">
        <div>
          <h2 id="verification-title" className="text-lg font-semibold">{verification.title}</h2>
          <p id="verification-description" className="mt-2 text-sm leading-6 text-white/65">
            Scan every physical unit to compare its count with the expected quantity. Each unique barcode counts once.
            {verification.scope === "container" && " Counts are for one container, including items in nested containers."}
          </p>
        </div>
        <button type="button" aria-label="Close verification" onClick={onClose}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 text-white/75 hover:bg-white/10">
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        <div role="status" className={`rounded-xl border p-4 ${complete ? "border-green-300/30 bg-green-500/10" : "border-white/15 bg-white/5"}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="font-semibold">{counted} scanned / {expected} expected</div>
            <div className="flex items-center gap-2 text-sm">
              {complete ? <><CheckCircle2 className="h-5 w-5 text-green-300" /> All counts match</> : rows.length === 0 ? "Nothing to verify" : `${missing} missing · ${extra} extra`}
            </div>
          </div>
          <progress aria-label="Verification progress" value={expected - missing} max={expected || 1}
            className="mt-3 h-2 w-full accent-green-400" />
        </div>

        <div className="grid items-start gap-5 lg:grid-cols-2">
          {scanner}
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-xl border border-white/15">
              <table className="w-full text-left text-sm" aria-label="Verification counts">
                <thead className="bg-white/5 text-xs text-white/60">
                  <tr><th scope="col" className="p-3">Item</th><th scope="col" className="p-3">Expected</th><th scope="col" className="p-3">Scanned</th><th scope="col" className="p-3">Status</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-t border-white/10">
                      <th scope="row" className="break-words p-3 font-medium">{row.name}</th>
                      <td className="p-3">{row.quantity}</td><td className="p-3">{row.counted}</td>
                      <td className={`whitespace-nowrap p-3 ${row.counted === row.quantity ? "text-green-300" : row.counted > row.quantity ? "text-red-200" : "text-amber-200"}`}>
                        {row.counted === row.quantity ? "Verified" : row.counted > row.quantity ? `Extra ${row.counted - row.quantity}` : `Missing ${row.quantity - row.counted}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <p className="p-4 text-sm text-white/60">No items are configured for this verification.</p>}
            </div>
            <p className="text-xs leading-5 text-white/55">Units need registered barcodes to count toward their inventory type. Unknown or unexpected barcodes appear as extras.</p>
            {verification.scans.length > 0 && <details className="rounded-xl border border-white/15 p-3">
              <summary className="cursor-pointer text-sm text-white/75">Scanned barcodes ({counted})</summary>
              <ul className="mt-3 max-h-60 space-y-3 overflow-y-auto">
                {verification.scans.map((scan) => <li key={scan.barcode} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 break-words">{scan.name}<span className="block font-mono text-xs text-white/55">{scan.barcode}</span></span>
                  <button type="button" aria-label={`Remove scan ${scan.barcode}`} onClick={() => onRemoveScan(scan.barcode)}
                    className="h-10 shrink-0 rounded-lg border border-white/15 px-3 text-white/70">Remove</button>
                </li>)}
              </ul>
            </details>}
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-3 border-t border-white/10 p-5 sm:p-6">
        <button type="button" onClick={onReset} disabled={counted === 0}
          className="h-10 rounded-xl border border-white/15 px-4 text-sm text-white/75 disabled:opacity-50">Start over</button>
        <button type="button" onClick={onClose}
          className="h-10 rounded-xl bg-white px-5 text-sm font-medium text-black">Done</button>
      </div>
    </dialog>
  );
}
