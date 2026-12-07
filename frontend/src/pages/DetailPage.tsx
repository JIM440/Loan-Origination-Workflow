import { useEffect, useRef, useState } from "react";
import { isPreview } from "../auth";
import { Link, useLocation, useParams } from "react-router-dom";
import {
  AlertTriangle,
  ArrowDownLeft,
  Banknote,
  Check,
  ChevronLeft,
  ClipboardCheck,
  Clock3,
  FileText,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { useAsync } from "../hooks";
import { formatDate, formatMoney, ServiceError } from "../domain";
import type { LoanApplication } from "../domain";
import {
  Dialog,
  EmptyState,
  ErrorNotice,
  Loading,
  PageHeader,
  SimulatedLabel,
  StatusBadge,
  SuccessNotice,
} from "../components";

function DecisionDialog({
  application,
  outcome,
  onClose,
  onComplete,
  onStale,
}: {
  application: LoanApplication;
  outcome: "APPROVED" | "REJECTED";
  onClose: () => void;
  onComplete: () => void;
  onStale: (error: Error) => void;
}) {
  const { service } = useApp();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<Error>();
  const [reasonError, setReasonError] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const approve = outcome === "APPROVED";
  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current) return;
    if (!reason.trim()) {
      setReasonError("Enter a reason for this decision.");
      return;
    }
    setError(undefined);
    setReasonError("");
    setBusy(true);
    inFlight.current = true;
    try {
      await service.decide(application.taskId!, {
        outcome,
        reason,
        version: application.version,
      });
      onComplete();
    } catch (err) {
      const failure =
        err instanceof Error
          ? err
          : new Error("The decision could not be recorded.");
      if (err instanceof ServiceError && [404, 409, 412].includes(err.status))
        onStale(failure);
      else {
        setError(failure);
        if (err instanceof ServiceError && err.fieldErrors?.reason)
          setReasonError(err.fieldErrors.reason);
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={approve ? "Approve application" : "Reject application"}
      onClose={onClose}
      busy={busy}
    >
      <form noValidate onSubmit={confirm}>
        <div className="dialog-body">
          <div className="decision-summary">
            <strong>{application.applicantName}</strong>
            <span className="mono">{application.reference}</span>
            <b>{formatMoney(application.amount)}</b>
          </div>
          <p>
            {approve
              ? "Approval will complete this review and request one simulated disbursement."
              : "Rejection will end this application’s workflow without a disbursement."}
          </p>
          <div className="field">
            <label htmlFor="decision-reason">
              Decision reason <span className="muted">(required)</span>
            </label>
            <textarea
              id="decision-reason"
              required
              rows={4}
              maxLength={1000}
              autoFocus
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setReasonError("");
              }}
              placeholder={
                approve
                  ? "Explain the basis for approving this application…"
                  : "Explain why this application is being rejected…"
              }
              disabled={busy}
              aria-invalid={!!reasonError}
              aria-describedby={
                reasonError ? "decision-reason-error" : undefined
              }
            />
            {reasonError && (
              <span id="decision-reason-error" className="field-error">
                {reasonError}
              </span>
            )}
          </div>
          <p className="fine-print">
            Your identity, decision, reason, and timestamp will be recorded in
            Audit History.
          </p>
          {error && <ErrorNotice error={error} />}
        </div>
        <div className="dialog-actions">
          <button
            className="btn secondary"
            type="button"
            disabled={busy}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            className={`btn ${approve ? "primary" : "danger"}`}
            type="submit"
            disabled={busy}
          >
            {busy ? (
              <LoaderCircle size={17} className="spin" />
            ) : approve ? (
              <Check size={17} />
            ) : (
              <X size={17} />
            )}
            {busy
              ? "Recording decision…"
              : approve
                ? "Confirm approval"
                : "Confirm rejection"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
export default function DetailPage({ review = false }: { review?: boolean }) {
  const { id = "" } = useParams();
  const location = useLocation();
  const { service, revision, refresh, staff } = useApp();
  const [decision, setDecision] = useState<"APPROVED" | "REJECTED">();
  const [success, setSuccess] = useState("");
  const [actionError, setActionError] = useState<Error>();
  const [poll, setPoll] = useState(0);
  const { data, error, loading, retry } = useAsync(async () => {
    const [application, assessment, audit, taskResult] = await Promise.all([
      service.getApplication(id),
      service.getAssessment(id),
      service.getAudit(id),
      staff.role === "BRANCH_MANAGER"
        ? service
            .getTasks()
            .then((tasks) => ({ tasks, error: undefined as Error | undefined }))
            .catch((error: unknown) => ({
              tasks: [],
              error:
                error instanceof Error
                  ? error
                  : new Error("The review queue is unavailable."),
            }))
        : Promise.resolve({ tasks: [], error: undefined as Error | undefined }),
    ]);
    const task = taskResult.tasks.find((task) => task.application.id === id);
    return {
      app: {
        ...application,
        assessment,
        ...(task ? { taskId: task.id, assignedTo: task.assignedTo } : {}),
      },
      audit,
      assignmentError: taskResult.error,
      assigned: !!task,
    };
  }, [id, revision, poll]);
  const pending =
    !!data &&
    data.app.id === id &&
    (["ASSESSMENT_PENDING", "AUTO_APPROVAL_PENDING"].includes(
      data.app.status,
    ) ||
      (data.app.status === "APPROVED" && !data.app.disbursement) ||
      (!!data.app.decisionSubmission && data.app.status === "IN_REVIEW"));
  useEffect(() => {
    if (
      isPreview ||
      !pending ||
      loading ||
      error ||
      poll >= 30 ||
      (data?.app.workflowStart?.state === "UNCONFIRMED" &&
        data.app.status === "ASSESSMENT_PENDING")
    )
      return;
    const timeout = window.setTimeout(
      () => setPoll((value) => value + 1),
      2000,
    );
    return () => window.clearTimeout(timeout);
  }, [pending, loading, error, poll, data]);
  useEffect(() => {
    setPoll(0);
  }, [id]);
  if (loading && (!data || data.app.id !== id))
    return <Loading label="Loading application and audit history…" />;
  if (error && (!data || data.app.id !== id))
    return (
      <>
        <Link className="back-link" to={review ? "/reviews" : "/applications"}>
          <ChevronLeft size={16} />
          Back to {review ? "review queue" : "applications"}
        </Link>
        <ErrorNotice error={error} retry={retry} />
      </>
    );
  if (!data || data.app.id !== id) return <Loading />;
  const { app, audit, assigned } = data;
  const canDecide =
    staff.role === "BRANCH_MANAGER" &&
    assigned &&
    app.status === "IN_REVIEW" &&
    !app.decisionSubmission &&
    !loading &&
    !error &&
    !data.assignmentError;
  const steps = [
    { label: "Application intake", complete: true, description: "Recorded" },
    {
      label: "Credit Assessment",
      complete: app.assessment.outcome !== "PENDING",
      description:
        app.assessment.outcome === "PENDING" ? "In progress" : "Completed",
    },
    {
      label:
        app.decision?.automatic || app.status === "AUTO_APPROVAL_PENDING"
          ? "Automatic approval"
          : "Manager decision",
      complete: !!app.decision,
      description: app.decision
        ? app.status === "APPROVED"
          ? "Approved"
          : "Rejected"
        : app.status === "IN_REVIEW"
          ? "Awaiting review"
          : "Pending",
    },
    {
      label: "Disbursement",
      complete: !!app.disbursement,
      description: app.disbursement
        ? "Simulated payout"
        : app.status === "REJECTED"
          ? "Not applicable"
          : "Pending",
    },
  ];
  return (
    <>
      <Link className="back-link" to={review ? "/reviews" : "/applications"}>
        <ChevronLeft size={16} />
        {review ? "Assigned review queue" : "Loan applications"}
      </Link>
      <PageHeader
        eyebrow={app.reference}
        title={app.applicantName}
        description={`Submitted ${formatDate(app.submittedAt, true)} WAT by ${app.submittedBy}`}
        actions={
          <>
            <StatusBadge status={app.status} />
            <button
              className="btn secondary"
              onClick={() => {
                setPoll(0);
                retry();
              }}
              disabled={loading}
            >
              <RefreshCw size={15} />
              Refresh
            </button>
          </>
        }
      />
      {error && <ErrorNotice error={error} retry={retry} />}
      {data.assignmentError && (
        <ErrorNotice error={data.assignmentError} retry={retry} />
      )}
      {location.state?.created && !success && (
        <SuccessNotice>
          {isPreview
            ? "Application submitted. Credit assessment and workflow results are shown below."
            : "Application saved. Credit assessment runs in the background; the saved status and payout will refresh below."}
        </SuccessNotice>
      )}
      {success && <SuccessNotice>{success}</SuccessNotice>}
      {actionError && <ErrorNotice error={actionError} />}
      {app.backendStatus && (
        <p className="persisted-status">
          Saved status:{" "}
          <strong>{app.backendStatus.replaceAll("_", " ")}</strong>
          {!isPreview && pending && (
            <span>
              {poll < 30
                ? " · Refreshing pending transitions (up to 30 checks)"
                : " · Automatic refresh limit reached. Use Refresh to check again."}
            </span>
          )}
        </p>
      )}
      {app.workflowStart && app.workflowStart.state !== "STARTED" && (
        <div
          className={`notice ${app.workflowStart.state === "UNCONFIRMED" ? "error" : "info"}`}
        >
          <Clock3 size={18} />
          <div>
            <strong>
              {app.workflowStart.state === "QUEUED"
                ? "Workflow queued"
                : app.workflowStart.state === "LEGACY_NO_START_RECORD"
                  ? "Legacy application: no workflow-start tracking record"
                  : "Workflow start is unconfirmed"}
            </strong>
            <p>
              {app.workflowStart.state === "QUEUED"
                ? "The application is saved. The dispatcher will start assessment when Camunda is ready."
                : app.workflowStart.state === "LEGACY_NO_START_RECORD"
                  ? "This record predates workflow-start tracking. Its saved assessment, decision, and history remain available; no new workflow is started by this page."
                  : "A start is in progress or could not be confirmed. It will not be blindly retried. This is not a lending rejection; staff follow-up may be required."}
            </p>
          </div>
        </div>
      )}
      {app.decisionSubmission && !app.decision && (
        <div className="notice info">
          <ClipboardCheck size={18} />
          <div>
            <strong>
              {app.decisionSubmission.state === "ACCEPTED"
                ? "Decision submitted; awaiting the recorded outcome"
                : "Decision request requires confirmation"}
            </strong>
            <p>
              The workflow worker records the final status and Audit History. No
              second decision can be sent for this application. Refresh to check
              its saved outcome.
            </p>
          </div>
        </div>
      )}
      {review && !canDecide && (
        <div className="notice info">
          <ClipboardCheck size={19} />
          <div>
            <strong>
              {["APPROVED", "REJECTED"].includes(app.status)
                ? "This review is already complete."
                : app.decisionSubmission
                  ? "A decision request has already been submitted."
                  : app.status !== "IN_REVIEW"
                    ? "This application is still awaiting its assessment or automatic decision."
                    : "No reviewable task is currently available to your staff account."}
            </strong>
            <p>
              The latest record is shown below.{" "}
              <Link to="/reviews">Return to your assigned queue</Link>.
            </p>
          </div>
        </div>
      )}
      <div className="workflow-strip" aria-label="Workflow progress">
        {steps.map((step, i) => (
          <div
            key={step.label}
            className={`workflow-step ${step.complete ? "complete" : ""} ${!step.complete && steps[i - 1]?.complete ? "current" : ""}`}
          >
            <span className="step-symbol">
              {step.complete ? <Check size={15} /> : i + 1}
            </span>
            <div>
              <strong>{step.label}</strong>
              <span>{step.description}</span>
            </div>
          </div>
        ))}
      </div>
      <div className={`detail-layout ${canDecide ? "with-review" : ""}`}>
        <div className="detail-primary">
          <section className="panel application-summary-panel">
            <div className="panel-heading">
              <h2>Application summary</h2>
              <FileText size={18} className="muted" />
            </div>
            <div className="loan-summary">
              <div>
                <span>Requested amount</span>
                <strong>{formatMoney(app.amount)}</strong>
              </div>
              <div>
                <span>Repayment term</span>
                <strong>
                  {app.termMonths} <small>months</small>
                </strong>
              </div>
              <div>
                <span>Originating branch</span>
                <strong className="branch-value">{app.branch}</strong>
              </div>
              <div>
                <span>Income documentation</span>
                <strong>
                  {app.incomeDocumentationComplete === true
                    ? "Complete and verified"
                    : app.incomeDocumentationComplete === false
                      ? "Incomplete or unverified"
                      : "Not recorded (legacy)"}
                </strong>
              </div>
            </div>
            <div className="purpose-block">
              <span className="detail-label">Loan purpose</span>
              <p>{app.purpose}</p>
            </div>
          </section>
          <section className="panel credit-assessment-panel">
            <div className="panel-heading">
              <h2>Credit Assessment</h2>
              <span
                className={`assessment-label ${app.assessment.outcome.toLowerCase()}`}
              >
                {app.assessment.outcome === "PASS" ? (
                  <ShieldCheck size={15} />
                ) : app.assessment.outcome === "PENDING" ? (
                  <Clock3 size={15} />
                ) : (
                  <AlertTriangle size={15} />
                )}
                {app.assessment.outcome === "PASS"
                  ? "Passed"
                  : app.assessment.outcome === "PENDING"
                    ? "Pending"
                    : app.assessment.outcome === "FAIL"
                      ? "Failed"
                      : "Flagged"}
              </span>
            </div>
            <div className="panel-body">
              {app.assessment.outcome === "PENDING" ? (
                <p className="muted">
                  Credit assessment is in progress. Refresh this record to see
                  the latest result.
                </p>
              ) : (
                <>
                  <p>
                    {app.assessment.outcome === "PASS"
                      ? "The credit assessment passed. No assessment flags were recorded."
                      : app.assessment.outcome === "FAIL"
                        ? "The credit assessment did not pass. Review the recorded findings below."
                        : "The credit assessment identified items requiring a manager’s attention."}
                  </p>
                  {app.assessment.flags.length > 0 && (
                    <ul className="flag-list">
                      {app.assessment.flags.map((flag) => (
                        <li key={flag}>
                          <AlertTriangle size={16} />
                          {flag}
                        </li>
                      ))}
                    </ul>
                  )}
                  {app.assessment.referralReason && (
                    <div className="referral-reason">
                      <span className="detail-label">
                        Reason for Branch Manager Review
                      </span>
                      <p>{app.assessment.referralReason}</p>
                    </div>
                  )}
                  {app.assessment.assessedAt && (
                    <p className="fine-print">
                      Assessed {formatDate(app.assessment.assessedAt, true)} WAT
                    </p>
                  )}
                </>
              )}
            </div>
          </section>
          <section className="panel audit-panel">
            <div className="panel-heading">
              <h2>Audit History</h2>
              <span className="count-badge">{audit.length} events</span>
            </div>
            {audit.length ? (
              <ol className="audit-timeline">
                {[...audit]
                  .sort((a, b) => a.timestamp.localeCompare(b.timestamp))
                  .map((event) => (
                    <li key={event.id}>
                      <span className="audit-marker">
                        <Check size={12} />
                      </span>
                      <div>
                        <div className="audit-event-title">
                          <strong>{event.action}</strong>
                          <time dateTime={event.timestamp}>
                            {formatDate(event.timestamp, true)} WAT
                          </time>
                        </div>
                        <span className="audit-actor">{event.actor}</span>
                        {event.reason && <p>{event.reason}</p>}
                      </div>
                    </li>
                  ))}
              </ol>
            ) : (
              <EmptyState
                title="No audit events recorded"
                description="History returned by the lending service will appear here."
              />
            )}
          </section>
        </div>
        <aside className="detail-aside">
          {canDecide && (
            <section className="panel review-action-panel">
              <div className="panel-heading">
                <h2>
                  <ClipboardCheck size={19} />
                  Branch Manager Review
                </h2>
              </div>
              <div className="panel-body">
                <span className="assigned-label">ASSIGNED TO YOU</span>
                <p>
                  Review the credit assessment and referral reason before
                  recording your decision.
                </p>
                <div className="review-buttons">
                  <button
                    className="btn primary"
                    onClick={() => setDecision("APPROVED")}
                  >
                    <Check size={17} />
                    Approve
                  </button>
                  <button
                    className="btn reject-outline"
                    onClick={() => setDecision("REJECTED")}
                  >
                    <X size={17} />
                    Reject
                  </button>
                </div>
                <p className="fine-print">
                  A reason and confirmation are required.
                </p>
              </div>
            </section>
          )}
          <section className="panel decision-panel">
            <div className="panel-heading">
              <h2>Decision</h2>
            </div>
            <div className="panel-body">
              {app.decision ? (
                <>
                  <div className="decision-outcome">
                    <span
                      className={`outcome-icon ${app.decision.outcome.toLowerCase()}`}
                    >
                      {app.decision.outcome === "APPROVED" ? (
                        <Check size={19} />
                      ) : (
                        <X size={19} />
                      )}
                    </span>
                    <div>
                      <strong>
                        {app.decision.outcome === "APPROVED"
                          ? "Application approved"
                          : "Application rejected"}
                      </strong>
                      <span>
                        {app.decision.automatic
                          ? "Automatic decision"
                          : "Branch manager decision"}
                      </span>
                    </div>
                  </div>
                  <dl className="metadata">
                    <div>
                      <dt>Decided by</dt>
                      <dd>{app.decision.actor}</dd>
                    </div>
                    <div>
                      <dt>Recorded at</dt>
                      <dd>{formatDate(app.decision.timestamp, true)} WAT</dd>
                    </div>
                  </dl>
                  <div className="decision-reason">
                    <span className="detail-label">Decision reason</span>
                    <p>{app.decision.reason}</p>
                  </div>
                </>
              ) : (
                <div className="pending-block">
                  <Clock3 size={24} />
                  <strong>
                    {app.status === "IN_REVIEW"
                      ? "Awaiting branch manager decision"
                      : app.status === "AUTO_APPROVAL_PENDING"
                        ? "Awaiting automatic approval"
                        : "Awaiting credit assessment"}
                  </strong>
                  <p>
                    {app.status === "IN_REVIEW"
                      ? "The assigned branch manager will review this application and record a decision."
                      : "The next step will be determined after credit assessment."}
                  </p>
                </div>
              )}
            </div>
          </section>
          <section
            className={`panel payout-panel ${app.disbursement ? "has-payout" : ""}`}
          >
            <div className="panel-heading">
              <h2>
                <Banknote size={19} />
                Disbursement
              </h2>
              <span className="preview-label">SIMULATION</span>
            </div>
            <div className="panel-body">
              {app.disbursement ? (
                <>
                  <span className="payout-complete">
                    <Check size={15} />
                    Simulated disbursement recorded
                  </span>
                  <strong className="payout-amount">
                    {formatMoney(app.disbursement.amount)}
                  </strong>
                  <dl className="metadata">
                    <div>
                      <dt>Payout reference</dt>
                      <dd className="mono">
                        {app.disbursement.payoutReference}
                      </dd>
                    </div>
                    <div>
                      <dt>Recorded at</dt>
                      <dd>
                        {formatDate(app.disbursement.timestamp, true)} WAT
                      </dd>
                    </div>
                  </dl>
                  <SimulatedLabel />
                  <p className="fine-print">
                    No real funds have been transferred.
                  </p>
                </>
              ) : (
                <div className="pending-block">
                  <ArrowDownLeft size={24} />
                  <strong>
                    {app.status === "REJECTED"
                      ? "No disbursement"
                      : app.status === "APPROVED"
                        ? "Awaiting simulated disbursement"
                        : "Pending application approval"}
                  </strong>
                  <p>
                    {app.status === "REJECTED"
                      ? "Rejected applications do not receive a payout."
                      : app.status === "APPROVED"
                        ? "This application is approved. A simulated payout has not yet been recorded. Refresh to check its status."
                        : "A simulated disbursement is recorded only after approval."}
                  </p>
                </div>
              )}
            </div>
          </section>
        </aside>
      </div>
      {decision && (
        <DecisionDialog
          application={app}
          outcome={decision}
          onClose={() => setDecision(undefined)}
          onComplete={() => {
            setSuccess(
              isPreview
                ? `Application ${decision === "APPROVED" ? "approved" : "rejected"}. Your decision is recorded in Audit History.`
                : "Decision sent to the workflow. Waiting for its persisted result and Audit History.",
            );
            setPoll(0);
            setActionError(undefined);
            setDecision(undefined);
            refresh();
          }}
          onStale={(err) => {
            setActionError(err);
            setDecision(undefined);
            refresh();
          }}
        />
      )}
    </>
  );
}
