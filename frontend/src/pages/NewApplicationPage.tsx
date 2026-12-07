import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Check,
  ChevronLeft,
  FilePlus2,
  RotateCcw,
  Info,
  LoaderCircle,
  ShieldCheck,
} from "lucide-react";
import { isPreview } from "../auth";
import { useApp } from "../context";
import { useAsync } from "../hooks";
import { formatMoney, ServiceError, validateApplication } from "../domain";
import type { ApplicationInput } from "../domain";
import { ConfirmationDialog, ErrorNotice, PageHeader } from "../components";

const joyExample: ApplicationInput = {
  applicantName: "Joy Etoa",
  branch: "Buea Branch",
  amount: 75000,
  termMonths: 6,
  purpose: "Purchase retail stock for her shop.",
  incomeDocumentationComplete: true,
  previewFlag: false,
};

export default function NewApplicationPage() {
  const { service, staff, refresh } = useApp();
  const navigate = useNavigate();
  const {
    data: branches,
    error: branchesError,
    retry,
  } = useAsync(() => service.getBranches(), []);
  const emptyInput: ApplicationInput = {
    applicantName: "",
    branch: staff.branch,
    amount: 0,
    termMonths: 0,
    purpose: "",
    incomeDocumentationComplete: undefined,
    previewFlag: false,
  };
  const [input, setInput] = useState<ApplicationInput>(
    isPreview ? { ...joyExample } : emptyInput,
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<Error>();
  const [busy, setBusy] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const inFlight = useRef(false);
  const idempotencyKey = useRef(crypto.randomUUID());
  const resetInput = (next: ApplicationInput) => {
    if (inFlight.current) return;
    setInput({ ...next });
    setErrors({});
    setError(undefined);
    idempotencyKey.current = crypto.randomUUID();
    document.getElementById("applicantName")?.focus();
  };
  const change = (
    key: keyof ApplicationInput,
    value: string | number | boolean,
  ) => {
    setInput((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: "" }));
  };
  const fieldProps = (key: string) => ({
    required: true,
    "aria-invalid": !!errors[key],
    "aria-describedby": errors[key] ? `${key}-error` : undefined,
  });
  const fieldError = (key: string) =>
    errors[key] ? (
      <span className="field-error" id={`${key}-error`}>
        {errors[key]}
      </span>
    ) : null;
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    const found = validateApplication(input);
    setErrors(found);
    setError(undefined);
    if (Object.keys(found).length) {
      document.getElementById(Object.keys(found)[0])?.focus();
      return;
    }
    inFlight.current = true;
    setBusy(true);
    try {
      const application = await service.createApplication(
        input,
        idempotencyKey.current,
      );
      refresh();
      navigate(`/applications/${application.id}`, {
        replace: true,
        state: { created: true },
      });
    } catch (err) {
      const serviceError =
        err instanceof Error
          ? err
          : new Error("The application could not be submitted.");
      setError(serviceError);
      if (err instanceof ServiceError && err.fieldErrors)
        setErrors(err.fieldErrors);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Link className="back-link" to="/applications">
        <ChevronLeft size={16} />
        Loan applications
      </Link>
      <PageHeader
        eyebrow="APPLICATION INTAKE"
        title="New loan application"
        description="Register the request on the applicant’s behalf. Credit assessment runs after the application is saved."
      />
      {isPreview && (
        <div className="intake-preview-bar">
          <span>
            <strong>Preview example</strong>Joy Etoa · {formatMoney(75000)} · 6
            months
          </span>
          <div>
            <button
              className="btn secondary"
              disabled={busy}
              onClick={() => resetInput(joyExample)}
            >
              <RotateCcw size={15} />
              Use Joy Etoa example
            </button>
            <button
              className="text-button"
              disabled={busy}
              onClick={() => setClearOpen(true)}
            >
              Clear form
            </button>
          </div>
        </div>
      )}
      {clearOpen && (
        <ConfirmationDialog
          title="Clear application form?"
          confirmLabel="Confirm clear form"
          onConfirm={() => resetInput(emptyInput)}
          onClose={() => setClearOpen(false)}
        >
          <p>Clear all entered application details? This cannot be undone.</p>
        </ConfirmationDialog>
      )}
      <div className="form-layout">
        <form className="panel application-form" noValidate onSubmit={submit}>
          <div className="panel-heading">
            <div className="section-icon">
              <FilePlus2 size={20} />
            </div>
            <div>
              <h2>Application details</h2>
              <p>All fields are required.</p>
            </div>
          </div>
          <fieldset disabled={busy}>
            <div className="form-section">
              <div className="form-section-title">
                <span>01</span>
                <h3>Applicant information</h3>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="applicantName">Applicant full name</label>
                  <input
                    id="applicantName"
                    autoComplete="name"
                    placeholder="e.g. Nathalie Ekane"
                    maxLength={150}
                    value={input.applicantName}
                    onChange={(e) => change("applicantName", e.target.value)}
                    {...fieldProps("applicantName")}
                  />
                  {fieldError("applicantName")}
                </div>
                <div className="field">
                  <label htmlFor="branch">Branch</label>
                  <select
                    id="branch"
                    value={input.branch}
                    onChange={(e) => change("branch", e.target.value)}
                    {...fieldProps("branch")}
                  >
                    <option value="">Select a branch</option>
                    {(branches || []).map((branch) => (
                      <option key={branch}>{branch}</option>
                    ))}
                  </select>
                  {fieldError("branch")}
                </div>
              </div>
            </div>
            <div className="form-section">
              <div className="form-section-title">
                <span>02</span>
                <h3>Loan information</h3>
              </div>
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="amount">Requested amount</label>
                  <div className="input-suffix">
                    <input
                      id="amount"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      step="1"
                      placeholder="75,000"
                      value={input.amount || ""}
                      onChange={(e) => change("amount", Number(e.target.value))}
                      {...fieldProps("amount")}
                    />
                    <span>XAF</span>
                  </div>
                  <span className="field-hint">
                    Enter a whole amount in Central African CFA francs.
                  </span>
                  {fieldError("amount")}
                </div>
                <div className="field">
                  <label htmlFor="termMonths">Repayment term</label>
                  <div className="input-suffix">
                    <input
                      id="termMonths"
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max="120"
                      step="1"
                      placeholder="6"
                      value={input.termMonths || ""}
                      onChange={(e) =>
                        change("termMonths", Number(e.target.value))
                      }
                      {...fieldProps("termMonths")}
                    />
                    <span>months</span>
                  </div>
                  <span className="field-hint">
                    A term from 1 to 120 months.
                  </span>
                  {fieldError("termMonths")}
                </div>
                <div className="field full-width">
                  <label htmlFor="incomeDocumentationComplete">
                    Income documentation
                  </label>
                  <select
                    id="incomeDocumentationComplete"
                    value={
                      input.incomeDocumentationComplete === undefined
                        ? ""
                        : String(input.incomeDocumentationComplete)
                    }
                    onChange={(event) => {
                      setInput((current) => ({
                        ...current,
                        incomeDocumentationComplete:
                          event.target.value === ""
                            ? undefined
                            : event.target.value === "true",
                        previewFlag: false,
                      }));
                      setErrors((current) => ({
                        ...current,
                        incomeDocumentationComplete: "",
                      }));
                    }}
                    {...fieldProps("incomeDocumentationComplete")}
                  >
                    <option value="">Select documentation status</option>
                    <option value="true">Complete and verified</option>
                    <option value="false">
                      Incomplete or unverified — requires manager review
                    </option>
                  </select>
                  <span className="field-hint">
                    Confirm the documentation you have verified. Incomplete or
                    unverified income documentation requires Branch Manager
                    Review, even below 100,000 XAF.
                  </span>
                  {fieldError("incomeDocumentationComplete")}
                </div>
                <div className="field full-width">
                  <label htmlFor="purpose">Loan purpose</label>
                  <textarea
                    id="purpose"
                    rows={4}
                    maxLength={500}
                    placeholder="Describe how the applicant will use the loan…"
                    value={input.purpose}
                    onChange={(e) => change("purpose", e.target.value)}
                    {...fieldProps("purpose")}
                  />
                  {fieldError("purpose")}
                </div>
              </div>
            </div>
          </fieldset>
          {branchesError && <ErrorNotice error={branchesError} retry={retry} />}
          {error && <ErrorNotice error={error} />}
          <div className="form-actions">
            <Link
              className="btn secondary"
              to="/applications"
              aria-disabled={busy}
              onClick={(e) => {
                if (busy) e.preventDefault();
              }}
            >
              Cancel
            </Link>
            <button
              className="btn primary"
              type="submit"
              disabled={busy || !branches}
            >
              {busy ? (
                <LoaderCircle size={17} className="spin" />
              ) : (
                <Check size={17} />
              )}
              {busy ? "Submitting application…" : "Submit application"}
            </button>
          </div>
        </form>
        <aside className="form-aside">
          <div className="workflow-note">
            <span className="section-icon">
              <ShieldCheck size={22} />
            </span>
            <h2>What happens next</h2>
            <ol>
              <li>
                <span>1</span>
                <div>
                  <strong>Application intake</strong>
                  <p>A unique reference and submission record are created.</p>
                </div>
              </li>
              <li>
                <span>2</span>
                <div>
                  <strong>Credit Assessment</strong>
                  <p>The application is assessed and any flags are recorded.</p>
                </div>
              </li>
              <li>
                <span>3</span>
                <div>
                  <strong>Decision & disbursement</strong>
                  <p>
                    Eligible applications are auto-approved. Others go to Branch
                    Manager Review.
                  </p>
                </div>
              </li>
            </ol>
          </div>
          <div className="notice info">
            <Info size={18} />
            <div>
              <strong>
                {isPreview
                  ? "Illustrative portfolio rule"
                  : "Backend credit assessment"}
              </strong>
              <p>
                {isPreview
                  ? "Passing applications of 100,000 XAF or less with no flags qualify for automatic approval."
                  : "Spring Boot determines the assessment, approval eligibility, and next workflow stage."}
              </p>
              <p>All payouts in this workspace are simulated.</p>
            </div>
          </div>
        </aside>
      </div>
    </>
  );
}
