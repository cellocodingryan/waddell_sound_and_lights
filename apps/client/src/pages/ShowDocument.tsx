import { Children, type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, Loader2, Mail, Printer } from "lucide-react";
import { useAuth } from "../AuthContext";
import { OWNER_NAME } from "../config/site";
import { getDocumentDisplayLines, type DocumentLine } from "../utils/documents";

type DocumentType = "quote" | "invoice" | "contract";

type ScheduledLaborItem = {
  type: string;
  starts_at: string | null;
  ends_at: string | null;
  notes: string;
};

type ActualLaborItem = {
  id: string;
  type: string;
  rate_name: string;
  clock_in_at: string | null;
  clock_out_at: string | null;
};

type ReimbursableExpense = {
  id: string;
  name: string;
  amount_cents: number;
  receipt_media_upload_id: string | null;
  receipt_filename: string;
  receipt_mime_type: string;
  receipt_image_data_url: string;
};

type DocumentRecipient = {
  id: string;
  name: string;
  email: string;
};

type DocumentSend = {
  id: string;
  document_type: DocumentType;
  document_number: string;
  recipient_user_id: string | null;
  bcc_user_id: string | null;
  sent_at: string;
};

type DocumentDisplayOptions = {
  showLineCosts: boolean;
  packagePricing: "package" | "items";
};

type ShowDocument = {
  type: DocumentType;
  title: string;
  number: string;
  issue_date: string | null;
  due_date: string | null;
  expiration_date: string | null;
  company: {
    name: string;
    tagline: string;
    signature_image_data_url?: string;
  };
  display_options?: {
    show_line_costs: boolean;
    package_pricing?: "package" | "items";
  };
  client: {
    name: string;
    email: string;
    phone: string;
    additional_names: string[];
  };
  recipients?: DocumentRecipient[];
  show: {
    id: string;
    title: string | null;
    job: string;
    event_date: string | null;
    venue: string;
    notes: string;
  };
  lines: DocumentLine[];
  reimbursable_expenses?: ReimbursableExpense[];
  scheduled_labor: ScheduledLaborItem[];
  actual_labor?: ActualLaborItem[];
  document_sends?: DocumentSend[];
  totals: {
    calculated_subtotal_cents: number;
    fixed_price_cents: number | null;
    fixed_price_savings_cents: number;
    fixed_price_discount_percent: number;
    subtotal_cents: number;
    discount_percent: number;
    discount_cents: number;
    service_total_cents?: number;
    reimbursable_expense_total_cents?: number;
    total_cents: number;
  };
  terms: string;
  payment_methods?: string[];
};

function formatCurrency(cents: number | null | undefined) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "USD",
  }).format((cents ?? 0) / 100);
}

function formatDate(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function quantityLabel(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "";
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

function DocumentLineDescription({ line }: { line: DocumentLine }) {
  return <>
    {line.description}
    {Boolean(line.package_items?.length) && (
      <div className="mt-1.5 text-xs text-neutral-600">
        Included equipment (total)
        <ul aria-label={`Contents of ${line.description}`} className="mt-1 list-disc space-y-0.5 pl-5">
          {line.package_items?.map((item, index) => <li key={index}>{quantityLabel(item.quantity)} × {item.name}</li>)}
        </ul>
      </div>
    )}
  </>;
}

function formatPercent(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return "TBD";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "TBD";

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatShortDateTime(value: string | null | undefined) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function formatScheduledType(value: string) {
  return value
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

function actualLaborLabel(item: ActualLaborItem) {
  const type = formatScheduledType(item.type || "Actual");
  return item.rate_name ? `${type} - ${item.rate_name}` : type;
}

function outerHeight(element: HTMLElement) {
  const styles = window.getComputedStyle(element);
  return element.getBoundingClientRect().height + parseFloat(styles.marginTop) + parseFloat(styles.marginBottom);
}

function samePages(left: number[][], right: number[][]) {
  return JSON.stringify(left) === JSON.stringify(right);
}

function ContinuationHeader({ document }: { document: ShowDocument }) {
  return (
    <div className="document-continuation-header document-keep-together mb-4 flex items-center justify-between border-b border-neutral-300 pb-2 text-xs font-semibold uppercase tracking-normal text-neutral-500">
      <span>{document.title} continued</span>
      <span>{document.number}</span>
    </div>
  );
}

function PaginatedDocument({
  children,
  document,
  pageClassName,
}: {
  children: ReactNode;
  document: ShowDocument;
  pageClassName: string;
}) {
  const blocks = Children.toArray(children);
  const measureRef = useRef<HTMLDivElement>(null);
  const continuationHeaderRef = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<number[][]>(() => [blocks.map((_, index) => index)]);

  useLayoutEffect(() => {
    function paginate() {
      const measureElement = measureRef.current;
      if (!measureElement) return;

      const styles = window.getComputedStyle(measureElement);
      const pageHeight = 11 * 96;
      const contentHeight = pageHeight - parseFloat(styles.paddingTop) - parseFloat(styles.paddingBottom);
      const continuationHeaderHeight = continuationHeaderRef.current ? outerHeight(continuationHeaderRef.current) : 0;
      const childrenToMeasure = Array.from(measureElement.children).filter(
        (child) => !child.classList.contains("document-continuation-measure"),
      ) as HTMLElement[];

      const nextPages: number[][] = [];
      let currentPage: number[] = [];
      let pageIndex = 0;
      let remainingHeight = contentHeight;

      childrenToMeasure.forEach((child, blockIndex) => {
        const blockHeight = outerHeight(child);
        const continuationHeight = pageIndex === 0 ? 0 : continuationHeaderHeight;
        const availableHeight = contentHeight - continuationHeight;

        if (currentPage.length > 0 && blockHeight > remainingHeight) {
          nextPages.push(currentPage);
          currentPage = [];
          pageIndex += 1;
          remainingHeight = contentHeight - continuationHeaderHeight;
        }

        if (currentPage.length === 0 && blockHeight > availableHeight) {
          currentPage.push(blockIndex);
          remainingHeight = 0;
          return;
        }

        currentPage.push(blockIndex);
        remainingHeight -= blockHeight;
      });

      if (currentPage.length > 0) {
        nextPages.push(currentPage);
      }

      setPages((currentPages) => samePages(currentPages, nextPages) ? currentPages : nextPages);
    }

    const frame = window.requestAnimationFrame(paginate);
    window.addEventListener("resize", paginate);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", paginate);
    };
  }, [blocks.length, document.number, document.title]);

  return (
    <>
      <section ref={measureRef} aria-hidden="true" className={`document-measure ${pageClassName}`}>
        <div ref={continuationHeaderRef} className="document-continuation-measure">
          <ContinuationHeader document={document} />
        </div>
        {blocks}
      </section>

      {pages.map((page, pageIndex) => (
        <section key={`${document.number}-page-${pageIndex}`} className={pageClassName}>
          {pageIndex > 0 && <ContinuationHeader document={document} />}
          {page.map((blockIndex) => blocks[blockIndex])}
        </section>
      ))}
    </>
  );
}

function InvoiceDocument({ document, displayOptions }: { document: ShowDocument; displayOptions: DocumentDisplayOptions }) {
  const actualLabor = document.actual_labor ?? [];
  const reimbursableExpenses = document.reimbursable_expenses ?? [];
  const paymentMethods = document.payment_methods ?? [];
  const showLineCosts = displayOptions.showLineCosts;
  const documentLines = getDocumentDisplayLines(document.lines, displayOptions.packagePricing);

  const invoicePageClassName = "document-page print-page mx-auto min-h-[11in] w-full max-w-[8.5in] bg-white px-8 py-10 font-['Times_New_Roman',Times,serif] text-[#111] shadow-2xl sm:px-[60px] print:min-h-0 print:max-w-none print:shadow-none";
  const receiptExpenses = reimbursableExpenses.filter((expense) => expense.receipt_image_data_url);

  return (
    <>
    <PaginatedDocument
      key={`${displayOptions.packagePricing}-${displayOptions.showLineCosts}`}
      document={document}
      pageClassName={invoicePageClassName}
    >
      <header className="document-invoice-accent document-keep-together bg-[#cfe6fb] px-4 py-[18px] text-center text-[42px] font-bold leading-tight tracking-normal">
        {document.title}
      </header>

      <div className="document-keep-together mt-[18px] flex flex-col gap-2 text-sm sm:flex-row sm:items-start sm:justify-between">
        <div className="font-semibold">{document.number}</div>
        <div className="text-left sm:text-right">
          <div>Date sent: {formatDate(document.issue_date)}</div>
          {document.due_date && <div className="mt-1">Payment due: {formatDate(document.due_date)}</div>}
        </div>
      </div>

      <div className="document-keep-together mt-[30px] grid gap-6 sm:grid-cols-2">
        <div className="document-muted-panel min-h-[90px] border border-[#d9d9d9] bg-[#efefef] px-[18px] py-4">
          <div className="mb-[6px] font-bold">From</div>
          <div>{document.company.name}</div>
          {document.company.tagline && <div>({document.company.tagline})</div>}
        </div>

        <div className="document-muted-panel min-h-[90px] border border-[#d9d9d9] bg-[#efefef] px-[18px] py-4">
          <div className="mb-[6px] font-bold">To</div>
          <div>{document.client.name}</div>
          {document.client.email && <div>{document.client.email}</div>}
          {document.client.phone && <div>{document.client.phone}</div>}
          {document.client.additional_names.map((name, index) => (
            <div key={`${name}-${index}`}>Client {index + 2}: {name}</div>
          ))}
          {document.show.venue && <div>Venue: {document.show.venue}</div>}
        </div>
      </div>

      <table className="mt-[26px] w-full border-collapse text-sm">
        <thead>
          <tr className="document-keep-together">
            <th className="document-invoice-accent w-20 border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-left font-bold">Qty</th>
            <th className="document-invoice-accent border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-left font-bold">Description</th>
            {showLineCosts && (
              <>
                <th className="document-invoice-accent w-28 border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-right font-bold">Rate</th>
                <th className="document-invoice-accent w-28 border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-right font-bold">Amount</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border border-[#d9d9d9] px-2 py-[10px]" />
            <td className="border border-[#d9d9d9] px-2 py-[10px]">
              <div className="font-bold">{document.show.job}</div>
              <div className="mt-1 text-xs text-neutral-600">
                {[formatDate(document.show.event_date), document.show.venue].filter(Boolean).join(" • ")}
              </div>
            </td>
            {showLineCosts && (
              <>
                <td className="border border-[#d9d9d9] px-2 py-[10px]" />
                <td className="border border-[#d9d9d9] px-2 py-[10px]" />
              </>
            )}
          </tr>

          {documentLines.map((line, index) => (
            <tr key={`${line.kind}-${index}`} className="document-keep-together">
              <td className="border border-[#d9d9d9] px-2 py-[10px]">
                {line.is_sub_item ? "" : quantityLabel(line.quantity)}
              </td>
              <td className={`border border-[#d9d9d9] px-2 py-[10px] ${line.is_sub_item || line.is_package_item ? "pl-7 text-neutral-600" : ""}`}>
                <DocumentLineDescription line={line} />
              </td>
              {showLineCosts && (
                <>
                  <td className="border border-[#d9d9d9] px-2 py-[10px] text-right">
                    {line.is_sub_item || line.hide_price ? "" : formatCurrency(line.unit_price_cents)}
                  </td>
                  <td className="border border-[#d9d9d9] px-2 py-[10px] text-right">{line.hide_price ? "" : formatCurrency(line.total_cents)}</td>
                </>
              )}
            </tr>
          ))}

          {document.lines.length === 0 && (
            <tr>
              <td className="border border-[#d9d9d9] px-2 py-8 text-center text-neutral-600" colSpan={showLineCosts ? 4 : 2}>
                No billable lines have been added to this show yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {actualLabor.length > 0 && (
        <section className="document-keep-together mt-6">
          <div className="mb-2 text-sm font-bold">Actual Work Times</div>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="document-invoice-accent border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-left font-bold">Work</th>
                <th className="document-invoice-accent w-44 border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-left font-bold">Actual in</th>
                <th className="document-invoice-accent w-44 border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-left font-bold">Actual out</th>
              </tr>
            </thead>
            <tbody>
              {actualLabor.map((item) => (
                <tr key={item.id} className="document-keep-together">
                  <td className="border border-[#d9d9d9] px-2 py-[10px]">{actualLaborLabel(item)}</td>
                  <td className="border border-[#d9d9d9] px-2 py-[10px]">{formatDateTime(item.clock_in_at)}</td>
                  <td className="border border-[#d9d9d9] px-2 py-[10px]">{formatDateTime(item.clock_out_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {reimbursableExpenses.length > 0 && (
        <section className="document-keep-together mt-6">
          <div className="mb-2 text-sm font-bold">Reimbursements</div>
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="document-invoice-accent border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-left font-bold">Expense</th>
                <th className="document-invoice-accent w-28 border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-right font-bold">Amount</th>
                <th className="document-invoice-accent w-36 border border-[#d9d9d9] bg-[#cfe6fb] px-2 py-[10px] text-left font-bold">Receipt</th>
              </tr>
            </thead>
            <tbody>
              {reimbursableExpenses.map((expense) => (
                <tr key={expense.id} className="document-keep-together">
                  <td className="border border-[#d9d9d9] px-2 py-[10px]">{expense.name}</td>
                  <td className="border border-[#d9d9d9] px-2 py-[10px] text-right">{formatCurrency(expense.amount_cents)}</td>
                  <td className="border border-[#d9d9d9] px-2 py-[10px]">
                    {expense.receipt_image_data_url ? (
                      <>
                        <img
                          src={expense.receipt_image_data_url}
                          alt={expense.receipt_filename || `${expense.name} receipt`}
                          className="max-h-28 max-w-32 border border-[#d9d9d9] object-contain"
                        />
                        <div className="mt-1 text-[11px] text-neutral-600">
                          Receipt page {receiptExpenses.findIndex((receiptExpense) => receiptExpense.id === expense.id) + 1}
                        </div>
                      </>
                    ) : (
                      <span>{expense.receipt_filename || "No receipt photo"}</span>
                    )}
                  </td>
                </tr>
              ))}
              <tr className="document-keep-together bg-neutral-50 font-bold">
                <td className="border border-[#d9d9d9] px-2 py-[10px]">Reimbursement subtotal</td>
                <td className="border border-[#d9d9d9] px-2 py-[10px] text-right">
                  {formatCurrency(document.totals.reimbursable_expense_total_cents)}
                </td>
                <td className="border border-[#d9d9d9] px-2 py-[10px]" />
              </tr>
            </tbody>
          </table>
        </section>
      )}

      <div className="document-keep-together ml-auto mt-6 w-full max-w-[360px] border border-[#d9d9d9] text-sm">
        {showLineCosts && <div className="grid grid-cols-[1fr_160px]">
          <span className="px-3 py-[10px]">{document.totals.fixed_price_cents == null ? "Subtotal" : "Calculated subtotal"}</span>
          <span className="border-l border-[#d9d9d9] px-3 py-[10px] text-right">{formatCurrency(document.totals.calculated_subtotal_cents)}</span>
        </div>}
        {showLineCosts && document.totals.fixed_price_cents != null && document.totals.fixed_price_savings_cents > 0 && (
          <div className="grid grid-cols-[1fr_160px] border-t border-[#d9d9d9]">
            <span className="px-3 py-[10px]">Discount ({formatPercent(document.totals.fixed_price_discount_percent)}% off)</span>
            <span className="border-l border-[#d9d9d9] px-3 py-[10px] text-right">-{formatCurrency(document.totals.fixed_price_savings_cents)}</span>
          </div>
        )}
        {showLineCosts && document.totals.discount_cents > 0 && (
          <div className="grid grid-cols-[1fr_160px] border-t border-[#d9d9d9]">
            <span className="px-3 py-[10px]">Additional discount ({formatPercent(document.totals.discount_percent)}%)</span>
            <span className="border-l border-[#d9d9d9] px-3 py-[10px] text-right">-{formatCurrency(document.totals.discount_cents)}</span>
          </div>
        )}
        {showLineCosts && (document.totals.reimbursable_expense_total_cents ?? 0) > 0 && (
          <div className="grid grid-cols-[1fr_160px] border-t border-[#d9d9d9]">
            <span className="px-3 py-[10px]">Reimbursements</span>
            <span className="border-l border-[#d9d9d9] px-3 py-[10px] text-right">
              {formatCurrency(document.totals.reimbursable_expense_total_cents)}
            </span>
          </div>
        )}
        <div className="grid grid-cols-[1fr_160px] border-t border-[#d9d9d9] font-bold">
          <span className="px-3 py-[10px]">Total</span>
          <span className="border-l border-[#d9d9d9] px-3 py-[10px] text-right">{formatCurrency(document.totals.total_cents)}</span>
        </div>
      </div>

      <footer className="document-keep-together mt-11 w-full max-w-[420px] border border-[#d9d9d9] px-[18px] py-4 text-sm">
        <div className="mb-[10px] font-bold">PAYMENT TERMS</div>
        <p>{document.terms}</p>
        {paymentMethods.length > 0 && (
          <div className="mt-4">
            <div className="mb-[6px] font-bold">PAYMENT METHODS</div>
            <ul className="list-disc pl-5">
              {paymentMethods.map((method) => (
                <li key={method}>{method}</li>
              ))}
            </ul>
          </div>
        )}
      </footer>
    </PaginatedDocument>
    {receiptExpenses.map((expense, index) => (
      <section key={`receipt-page-${expense.id}`} className={invoicePageClassName}>
        <header className="document-keep-together flex justify-between border-b border-[#d9d9d9] pb-3 text-sm leading-snug">
          <div>
            <div className="font-bold">Receipt {index + 1}</div>
            <div>{expense.name}</div>
          </div>
          <div className="text-right">
            <div className="font-bold">{formatCurrency(expense.amount_cents)}</div>
            <div>{document.number}</div>
          </div>
        </header>
        <div className="flex h-[9.55in] items-center justify-center pt-5">
          <img
            src={expense.receipt_image_data_url}
            alt={expense.receipt_filename || `${expense.name} receipt`}
            className="max-h-full max-w-full object-contain"
          />
        </div>
      </section>
    ))}
    </>
  );
}

export default function ShowDocumentPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user, loading: authLoading } = useAuth();
  const requestedDocumentType = searchParams.get("type");
  const documentType: DocumentType = requestedDocumentType === "invoice" || requestedDocumentType === "contract"
    ? requestedDocumentType
    : "quote";
  const [document, setDocument] = useState<ShowDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sendStatus, setSendStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [sendingRecipientId, setSendingRecipientId] = useState<string | null>(null);
  const [sendMessage, setSendMessage] = useState("");
  const [showDocumentLineCosts, setShowDocumentLineCosts] = useState(true);
  const [packagePricing, setPackagePricing] = useState<"package" | "items">("package");
  const showPath = useMemo(() => (id ? `/shows/${id}` : "/upcoming-shows"), [id]);
  const displayOptions = useMemo(() => ({
    showLineCosts: showDocumentLineCosts,
    packagePricing,
  }), [showDocumentLineCosts, packagePricing]);
  const documentLines = useMemo(() => getDocumentDisplayLines(document?.lines ?? [], packagePricing), [document, packagePricing]);
  const documentRecipients = useMemo(() => {
    if (!document) return [];
    if (document.recipients?.length) return document.recipients;
    return [];
  }, [document]);
  const latestSendByRecipient = useMemo(() => {
    const sends = document?.document_sends ?? [];
    const entries: Array<readonly [string, DocumentSend]> = [];

    for (const send of sends) {
      if (send.recipient_user_id && !entries.some(([entryKey]) => entryKey === send.recipient_user_id)) {
        entries.push([send.recipient_user_id, send]);
      }
    }

    return new Map(entries);
  }, [document]);

  useEffect(() => {
    if (!authLoading && !user) {
      navigate("/login", { replace: true });
    }
  }, [user, authLoading, navigate]);

  const loadDocument = useCallback(async (signal?: AbortSignal) => {
    if (!id) return;

    setLoading(true);
    setError(null);

    try {
      const url = new URL(`/api/shows/${id}/document`, window.location.origin);
      url.searchParams.set("type", documentType);
      url.searchParams.set("regenerate", String(Date.now()));

      const res = await fetch(url.toString(), {
        credentials: "include",
        cache: "no-store",
        signal,
      });

      if (signal?.aborted) return;

      if (res.status === 404) {
        setError("Show not found.");
        return;
      }

      if (!res.ok) {
        setError("Failed to generate document.");
        return;
      }

      const data = await res.json();
      if (signal?.aborted) return;
      setDocument(data.document ?? null);
      setSendStatus("idle");
      setSendingRecipientId(null);
      setSendMessage("");
    } catch (err) {
      if (signal?.aborted || err instanceof DOMException && err.name === "AbortError") return;
      setError("Unable to reach the server.");
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, [documentType, id]);

  useEffect(() => {
    if (!user || authLoading || !id) return;

    const controller = new AbortController();
    void loadDocument(controller.signal);

    return () => {
      controller.abort();
    };
  }, [user, authLoading, id, documentType, loadDocument]);

  async function sendDocumentToClient(recipient: DocumentRecipient) {
    if (!id || !document) return;

    const latestSend = latestSendByRecipient.get(recipient.id);
    if (latestSend) {
      const recipientLabel = recipient.name || recipient.email || "this client";
      const sentLabel = formatShortDateTime(latestSend.sent_at) || "before";
      const shouldSendAgain = window.confirm(
        `This ${document.title.toLowerCase()} was already sent to ${recipientLabel} on ${sentLabel}.\n\nSend it again?`,
      );

      if (!shouldSendAgain) return;
    }

    setSendStatus("sending");
    setSendingRecipientId(recipient.id);
    setSendMessage("");

    try {
      const res = await fetch(`/api/shows/${id}/document/send`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: documentType,
          recipient_id: recipient.id,
          show_line_costs: showDocumentLineCosts,
          package_pricing: packagePricing,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (data?.error === "missing_client_email") {
          setSendMessage(`Add an email for ${recipient.name || "this client"} before sending.`);
        } else if (data?.error === "invalid_recipient") {
          setSendMessage("That client is not attached to this show.");
        } else {
          setSendMessage("Could not send the document email.");
        }
        setSendStatus("error");
        setSendingRecipientId(null);
        return;
      }

      setSendMessage(`Sent to ${recipient.name || data?.to || recipient.email}.`);
      setSendStatus("sent");
      setSendingRecipientId(null);
      setDocument((currentDocument) => {
        if (!currentDocument || !data?.id || !data?.sent_at) return currentDocument;

        const nextSend: DocumentSend = {
          id: data.id,
          document_type: currentDocument.type,
          document_number: currentDocument.number,
          recipient_user_id: recipient.id,
          bcc_user_id: null,
          sent_at: data.sent_at,
        };

        return {
          ...currentDocument,
          document_sends: [
            nextSend,
            ...(currentDocument.document_sends ?? []).filter((send) => send.id !== nextSend.id),
          ],
        };
      });
    } catch {
      setSendMessage("Unable to reach the server.");
      setSendStatus("error");
      setSendingRecipientId(null);
    }
  }

  return (
    <div className="min-h-screen bg-neutral-950 px-4 pb-12 pt-8 text-white md:px-6 print:bg-white print:p-0">
      <main className="mx-auto max-w-6xl print:mx-0 print:max-w-none">
        <div className="no-print mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Link to={showPath} className="inline-flex items-center gap-2 text-sm text-white/65 hover:text-white">
            <ArrowLeft className="h-4 w-4" />
            Show
          </Link>

          <div className="flex flex-col gap-2 sm:items-end">
            <div className="flex flex-wrap gap-2 sm:justify-end">
              <label className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75">
                <input
                  type="checkbox"
                  checked={showDocumentLineCosts}
                  onChange={(event) => setShowDocumentLineCosts(event.target.checked)}
                  className="h-4 w-4"
                />
                Line costs
              </label>
              {document?.lines.some((line) => line.package_items?.length) && (
                <label className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-sm text-white/75">
                  Package pricing
                  <select
                    value={packagePricing}
                    onChange={(event) => setPackagePricing(event.target.value as "package" | "items")}
                    className="rounded-lg border border-white/15 bg-neutral-900 px-2 py-1 text-white"
                  >
                    <option value="package">Package totals</option>
                    <option value="items">Individual item prices</option>
                  </select>
                </label>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              {documentRecipients.map((recipient) => {
                const isSendingThisRecipient = sendStatus === "sending" && sendingRecipientId === recipient.id;
                const latestSend = latestSendByRecipient.get(recipient.id);

                return (
                  <div key={recipient.id || recipient.email} className="flex flex-col gap-1">
                    <button
                      type="button"
                      onClick={() => sendDocumentToClient(recipient)}
                      disabled={!document || loading || sendStatus === "sending" || !recipient.email}
                      className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-teal-400 px-3 py-2 text-sm font-medium text-black transition hover:bg-teal-300 disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isSendingThisRecipient ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mail className="h-4 w-4" />}
                      {isSendingThisRecipient ? "Sending..." : `Send to ${recipient.name || recipient.email}`}
                    </button>
                    {latestSend && (
                      <div className="text-right text-[11px] text-white/55">
                        Last sent {formatShortDateTime(latestSend.sent_at)}
                      </div>
                    )}
                  </div>
                );
              })}

              <button
                type="button"
                onClick={() => window.print()}
                disabled={!document || loading}
                className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white px-3 py-2 text-sm font-medium text-black transition hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <Printer className="h-4 w-4" />
                Print / Save PDF
              </button>
            </div>

            {document?.type === "contract" && (
              <p className="text-xs text-white/65">Contract emails include the PDF and a unique online signing link. Signed contracts are saved in the show’s Media section.</p>
            )}
            {document && documentRecipients.length === 0 && (
              <div className="text-xs text-amber-200">Add a client email before sending.</div>
            )}
            {documentRecipients.some((recipient) => !recipient.email) && (
              <div className="text-xs text-amber-200">Clients without email addresses cannot be sent documents.</div>
            )}
            {sendMessage && (
              <div className={`text-xs ${sendStatus === "sent" ? "text-teal-200" : "text-red-200"}`}>
                {sendMessage}
              </div>
            )}
          </div>
        </div>

        {loading && (
          <div className="flex items-center justify-center rounded-xl border border-white/15 bg-white/10 py-16">
            <div className="inline-flex items-center gap-2 text-sm text-white/75">
              <Loader2 className="h-4 w-4 animate-spin" />
              Generating document...
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="rounded-xl border border-red-500/60 bg-red-500/10 px-3 py-2 text-sm text-red-100">
            {error}
          </div>
        )}

        {!loading && !error && document && (document.type === "invoice" ? (
          <InvoiceDocument document={document} displayOptions={displayOptions} />
        ) : (
          <PaginatedDocument
            key={`${displayOptions.packagePricing}-${displayOptions.showLineCosts}`}
            document={document}
            pageClassName="document-page print-page mx-auto min-h-[11in] w-full max-w-[8.5in] bg-white p-8 text-neutral-900 shadow-2xl print:min-h-0 print:max-w-none print:shadow-none"
          >
            <header className="document-keep-together document-teal-border flex flex-col gap-6 border-b-4 border-teal-500 pb-6 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <div className="text-4xl font-semibold tracking-normal text-neutral-700">{document.title}</div>
                <div className="mt-3 text-sm text-neutral-500">{document.number}</div>
              </div>

              <div className="text-left sm:text-right">
                <div className="text-xl font-semibold">{document.company.name}</div>
                <div className="mt-1 text-sm text-neutral-500">{document.company.tagline}</div>
              </div>
            </header>

            <div className="document-keep-together mt-7 grid gap-6 sm:grid-cols-2">
              <div>
                <div className="text-xs font-semibold uppercase text-teal-700">Bill To</div>
                <div className="mt-2 text-base font-semibold">{document.client.name}</div>
                {document.client.email && <div className="mt-1 text-sm text-neutral-600">{document.client.email}</div>}
                {document.client.phone && <div className="mt-1 text-sm text-neutral-600">{document.client.phone}</div>}
                {document.client.additional_names.map((name, index) => (
                  <div key={`${name}-${index}`} className="mt-2 text-sm font-medium text-neutral-800">
                    Client {index + 2}: {name}
                  </div>
                ))}
              </div>

              <div className="grid gap-2 text-sm sm:justify-end">
                <div className="grid grid-cols-[8rem_1fr] gap-3">
                  <span className="text-neutral-500">Issue date</span>
                  <span className="font-medium">{formatDate(document.issue_date)}</span>
                </div>
                {document.expiration_date && (
                  <div className="grid grid-cols-[8rem_1fr] gap-3">
                    <span className="text-neutral-500">Expires</span>
                    <span className="font-medium">{formatDate(document.expiration_date)}</span>
                  </div>
                )}
                {document.due_date && (
                  <div className="grid grid-cols-[8rem_1fr] gap-3">
                    <span className="text-neutral-500">Due date</span>
                    <span className="font-medium">{formatDate(document.due_date)}</span>
                  </div>
                )}
              </div>
            </div>

            <table className="mt-7 w-full border-collapse text-sm">
              <thead>
                <tr className="document-teal-accent bg-teal-600 text-left text-white">
                  <th className="w-24 px-3 py-2 font-semibold">Qty</th>
                  <th className="px-3 py-2 font-semibold">Description</th>
                  {displayOptions.showLineCosts && (
                    <>
                      <th className="w-32 px-3 py-2 text-right font-semibold">Unit</th>
                      <th className="w-32 px-3 py-2 text-right font-semibold">Total</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                <tr className="document-keep-together">
                  <td className="border border-teal-200 px-3 py-2" />
                  <td className="border border-teal-200 px-3 py-2">
                    <div className="font-semibold">{document.show.job}</div>
                    <div className="mt-1 text-xs text-neutral-500">
                      {[formatDate(document.show.event_date), document.show.venue].filter(Boolean).join(" • ")}
                    </div>
                  </td>
                  {displayOptions.showLineCosts && (
                    <>
                      <td className="border border-teal-200 px-3 py-2 text-right" />
                      <td className="border border-teal-200 px-3 py-2 text-right" />
                    </>
                  )}
                </tr>

                {documentLines.map((line, index) => (
                  <tr key={`${line.kind}-${index}`} className={`document-keep-together ${index % 2 === 0 ? "document-soft-row bg-neutral-50" : "bg-white"}`}>
                    <td className="border border-teal-200 px-3 py-2">{line.is_sub_item ? "" : quantityLabel(line.quantity)}</td>
                    <td className={`border border-teal-200 px-3 py-2 ${line.is_sub_item || line.is_package_item ? "pl-8 text-neutral-600" : ""}`}>
                      <DocumentLineDescription line={line} />
                    </td>
                    {displayOptions.showLineCosts && (
                      <>
                        <td className="border border-teal-200 px-3 py-2 text-right">
                          {line.is_sub_item || line.hide_price ? "" : formatCurrency(line.unit_price_cents)}
                        </td>
                        <td className="border border-teal-200 px-3 py-2 text-right">{line.hide_price ? "" : formatCurrency(line.total_cents)}</td>
                      </>
                    )}
                  </tr>
                ))}

                {document.lines.length === 0 && (
                  <tr>
                    <td className="border border-teal-200 px-3 py-8 text-center text-neutral-500" colSpan={displayOptions.showLineCosts ? 4 : 2}>
                      No billable lines have been added to this show yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <div className="document-keep-together mt-6 flex justify-end">
              <div className="w-full max-w-xs text-sm">
                {displayOptions.showLineCosts && <div className="flex justify-between border border-teal-200 px-3 py-2">
                  <span>{document.totals.fixed_price_cents == null ? "Subtotal" : "Calculated subtotal"}</span>
                  <span className="font-medium">{formatCurrency(document.totals.calculated_subtotal_cents)}</span>
                </div>}
                {displayOptions.showLineCosts && document.totals.fixed_price_cents != null && document.totals.fixed_price_savings_cents > 0 && (
                  <div className="flex justify-between border-x border-b border-teal-200 px-3 py-2 text-teal-800">
                    <span>Discount ({formatPercent(document.totals.fixed_price_discount_percent)}% off)</span>
                    <span className="font-medium">-{formatCurrency(document.totals.fixed_price_savings_cents)}</span>
                  </div>
                )}
                {displayOptions.showLineCosts && document.totals.discount_cents > 0 && (
                  <div className="flex justify-between border-x border-b border-teal-200 px-3 py-2">
                    <span>Additional discount ({formatPercent(document.totals.discount_percent)}%)</span>
                    <span className="font-medium">-{formatCurrency(document.totals.discount_cents)}</span>
                  </div>
                )}
                <div className="document-soft-total flex justify-between border-x border-b border-teal-200 bg-neutral-100 px-3 py-2 text-base font-semibold">
                  <span>Total</span>
                  <span>{formatCurrency(document.totals.total_cents)}</span>
                </div>
              </div>
            </div>

            {document.type === "contract" && (
              <section className="document-keep-together mt-7">
                <div className="mb-3 text-xs font-semibold uppercase text-teal-700">Labor Schedule Included</div>
                <table className="w-full border-collapse text-sm">
                  <thead>
                    <tr className="document-teal-accent bg-teal-600 text-left text-white">
                      <th className="w-32 px-3 py-2 font-semibold">Work</th>
                      <th className="px-3 py-2 font-semibold">Scheduled Start</th>
                      <th className="px-3 py-2 font-semibold">Scheduled End</th>
                    </tr>
                  </thead>
                  <tbody>
                    {document.scheduled_labor.length > 0 ? document.scheduled_labor.map((item, index) => (
                      <tr key={`${item.type}-${item.starts_at ?? index}`} className={`document-keep-together ${index % 2 === 0 ? "document-soft-row bg-neutral-50" : "bg-white"}`}>
                        <td className="border border-teal-200 px-3 py-2 font-medium">{formatScheduledType(item.type)}</td>
                        <td className="border border-teal-200 px-3 py-2">{formatDateTime(item.starts_at)}</td>
                        <td className="border border-teal-200 px-3 py-2">{formatDateTime(item.ends_at)}</td>
                      </tr>
                    )) : (
                      <tr>
                        <td className="border border-teal-200 px-3 py-5 text-center text-neutral-500" colSpan={3}>
                          No scheduled labor events have been added.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </section>
            )}

            <footer className="document-keep-together mt-10 border-t border-neutral-200 pt-6">
              <div>
                <div className="text-xs font-semibold uppercase text-teal-700">Terms</div>
                <p className="mt-2 whitespace-pre-line text-sm text-neutral-600">{document.terms}</p>
              </div>

              {document.type === "contract" && (
                <div className="mt-12 grid gap-x-12 gap-y-10 sm:grid-cols-2">
                  <div>
                    <div className="flex h-[48px] items-end border-b border-neutral-500 px-1 pb-0.5">
                      {document.company.signature_image_data_url ? (
                        <img
                          src={document.company.signature_image_data_url}
                          alt={`${OWNER_NAME} signature`}
                          className="max-h-[38px] w-[340px] object-contain object-left-bottom"
                        />
                      ) : (
                        <span className="font-['Snell_Roundhand','Zapfino','Apple_Chancery','Brush_Script_MT','Segoe_Script',cursive] text-[2.45rem] italic leading-none text-neutral-800">
                          {OWNER_NAME}
                        </span>
                      )}
                    </div>
                    <div className="mt-2 text-sm font-medium">{OWNER_NAME}</div>
                    <div className="mt-4 flex h-8 items-end border-b border-neutral-500 px-1 pb-1 text-sm text-neutral-800">
                      {formatDate(document.issue_date)}
                    </div>
                    <div className="mt-2 text-xs text-neutral-500">Date</div>
                  </div>
                  <div>
                    <div className="h-12 border-b border-neutral-500" />
                    <div className="mt-2 text-sm font-medium">{document.client.name}</div>
                    <div className="mt-4 h-8 border-b border-neutral-500" />
                    <div className="mt-2 text-xs text-neutral-500">Date</div>
                  </div>
                </div>
              )}
            </footer>
          </PaginatedDocument>
        ))}
      </main>
    </div>
  );
}
