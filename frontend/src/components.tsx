import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDownLeft,
  Check,
  Clock3,
  ClipboardCheck,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  LoaderCircle,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import type { LoanApplication, Status } from "./domain";
import { formatDate, formatMoney, statusLabels } from "./domain";
import type { ReactNode } from "react";

export function StatusBadge({ status }: { status: Status }) {
  const Icon =
    status === "APPROVED"
      ? Check
      : status === "REJECTED"
        ? X
        : status === "IN_REVIEW"
          ? Clock3
          : ClipboardCheck;
  return (
    <span className={`status status-${status.toLowerCase()}`}>
      <Icon size={13} aria-hidden="true" />
      {statusLabels[status]}
    </span>
  );
}
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <div className="eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="heading-actions">{actions}</div>}
    </div>
  );
}
export function ErrorNotice({
  error,
  retry,
}: {
  error: Error;
  retry?: () => void;
}) {
  return (
    <div className="notice error" role="alert">
      <AlertCircle size={19} />
      <div>
        <strong>Unable to complete this request</strong>
        <p>{error.message}</p>
        {retry && (
          <button className="text-button" onClick={retry}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}
export function Loading({ label = "Loading records…" }: { label?: string }) {
  return (
    <div className="loading" role="status">
      <LoaderCircle className="spin" size={22} />
      <span>{label}</span>
    </div>
  );
}
export function EmptyState({
  title = "No applications found",
  description = "Try adjusting your search or filters.",
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">
        <FileSearch size={26} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Initials({ name, size = "" }: { name: string; size?: string }) {
  return (
    <span className={`avatar ${size}`} aria-hidden="true">
      {name
        .split(" ")
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0])
        .join("")}
    </span>
  );
}
export function ApplicationsTable({
  applications,
  compact = false,
}: {
  applications: LoanApplication[];
  compact?: boolean;
}) {
  return (
    <div className="table-scroll">
      <table>
        <caption className="sr-only">
          Loan application records. All amounts are in XAF and timestamps are in
          Africa/Douala.
        </caption>
        <thead>
          <tr>
            <th>Applicant / Reference</th>
            {!compact && <th>Branch</th>}
            <th className="numeric">Requested amount</th>
            <th>Status</th>
            <th>Submitted</th>
            <th>
              <span className="sr-only">Open record</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {applications.map((app) => (
            <tr key={app.id}>
              <td>
                <div className="applicant-cell">
                  <Initials name={app.applicantName} />
                  <div>
                    <Link
                      className="record-link"
                      to={`/applications/${app.id}`}
                    >
                      {app.applicantName}
                    </Link>
                    <span className="cell-secondary mono">{app.reference}</span>
                  </div>
                </div>
              </td>
              {!compact && <td>{app.branch}</td>}
              <td className="numeric amount">{formatMoney(app.amount)}</td>
              <td>
                <StatusBadge status={app.status} />
              </td>
              <td className="date-cell">
                {formatDate(app.submittedAt)}
                {!compact && (
                  <span className="cell-secondary">
                    {new Intl.DateTimeFormat("en-GB", {
                      timeZone: "Africa/Douala",
                      hour: "2-digit",
                      minute: "2-digit",
                      hour12: false,
                    }).format(new Date(app.submittedAt))}{" "}
                    WAT
                  </span>
                )}
              </td>
              <td>
                <Link
                  className="icon-button record-open"
                  to={`/applications/${app.id}`}
                  aria-label={`Open ${app.reference}`}
                >
                  <ChevronRight size={17} />
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="pagination">
      <span>
        {total
          ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)}`
          : "0"}{" "}
        of {total} records
      </span>
      <div>
        <button
          className="icon-button"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft size={17} />
        </button>
        <span>
          Page {page} of {pages}
        </span>
        <button
          className="icon-button"
          disabled={page >= pages}
          onClick={() => onPage(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight size={17} />
        </button>
      </div>
    </div>
  );
}
export function Metric({
  label,
  value,
  note,
  icon: Icon,
  tone = "neutral",
}: {
  label: string;
  value: string | number;
  note: string;
  icon: LucideIcon;
  tone?: string;
}) {
  return (
    <div className="metric">
      <div className="metric-top">
        <span>{label}</span>
        <span className={`metric-icon ${tone}`}>
          <Icon size={18} strokeWidth={1.7} />
        </span>
      </div>
      <strong className="metric-number">{value}</strong>
      <span className="metric-note">{note}</span>
    </div>
  );
}
export function Dialog({
  title,
  children,
  onClose,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    dialog
      .querySelector<HTMLElement>(
        "[data-dialog-initial-focus], textarea, input, [autofocus]",
      )
      ?.focus();
    return () => {
      dialog.close();
      previous?.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="dialog"
      tabIndex={-1}
      aria-labelledby="dialog-title"
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const controls = [
          ...event.currentTarget.querySelectorAll<HTMLElement>(
            'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]',
          ),
        ].filter((element) => element.getClientRects().length > 0);
        const first = controls[0];
        const last = controls.at(-1);
        if (!first) {
          event.preventDefault();
          event.currentTarget.focus();
          return;
        }
        if (
          event.shiftKey &&
          (document.activeElement === first ||
            document.activeElement === event.currentTarget)
        ) {
          event.preventDefault();
          last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
    >
      <div className="dialog-header">
        <h2 id="dialog-title">{title}</h2>
        <button
          className="icon-button"
          aria-label="Close dialog"
          disabled={busy}
          onClick={onClose}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function ConfirmationDialog({
  title,
  children,
  confirmLabel,
  confirmVariant = "danger",
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  confirmVariant?: "primary" | "danger";
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error>();
  const inFlight = useRef(false);
  async function confirm() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await onConfirm();
      onClose();
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure
          : new Error("The action could not be completed. Try again."),
      );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog title={title} onClose={onClose} busy={busy}>
      <div className="dialog-body">
        {children}
        {error && <ErrorNotice error={error} />}
      </div>
      <div className="dialog-actions">
        <button
          type="button"
          className="btn secondary"
          data-dialog-initial-focus
          disabled={busy}
          onClick={onClose}
        >
          Cancel
        </button>
        <button
          type="button"
          className={`btn ${confirmVariant}`}
          disabled={busy}
          onClick={() => void confirm()}
        >
          {busy ? "Please wait…" : confirmLabel}
        </button>
      </div>
    </Dialog>
  );
}
export function SuccessNotice({ children }: { children: ReactNode }) {
  return (
    <div className="notice success" role="status">
      <Check size={19} />
      <div>{children}</div>
    </div>
  );
}
export function SimulatedLabel() {
  return (
    <span className="simulation-label">
      <ArrowDownLeft size={14} />
      Simulated payout
    </span>
  );
}
