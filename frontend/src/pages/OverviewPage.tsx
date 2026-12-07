import { exportCsv } from "../csv";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownLeft,
  Banknote,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronRight,
  ClipboardCheck,
  Download,
  FileText,
  Plus,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { useAsync } from "../hooks";
import { formatDate, formatMoney, rangeFor, statusLabels } from "../domain";
import type { Overview, Status } from "../domain";
import {
  ApplicationsTable,
  EmptyState,
  ErrorNotice,
  Loading,
  Metric,
  PageHeader,
} from "../components";

const colors: Record<Status, string> = {
  AUTO_APPROVAL_PENDING: "#BEBEBE",
  APPROVED: "#2D2926",
  IN_REVIEW: "#DD3333",
  REJECTED: "#999999",
  ASSESSMENT_PENDING: "#D5D5D5",
};
function VolumeChart({ data }: { data: Overview }) {
  const max = Math.max(4, ...data.volume.map((v) => v.received));
  const ceiling = Math.ceil(max / 4) * 4;
  return (
    <div className="volume-chart">
      <div className="chart-y" aria-hidden="true">
        {[ceiling, ceiling * 0.75, ceiling * 0.5, ceiling * 0.25, 0].map(
          (n) => (
            <span key={n}>{n}</span>
          ),
        )}
      </div>
      <div className="plot">
        <div className="chart-grid" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((n) => (
            <span key={n} />
          ))}
        </div>
        <div
          className="chart-bars"
          role="img"
          aria-label={`Application volume by submission date: ${data.volume.map((v) => `${formatDate(v.date)}: ${v.received} received, ${v.approved} approved`).join("; ")}`}
        >
          {data.volume.map((point) => (
            <div className="bar-group" key={point.date}>
              <div className="bar-pair">
                <div
                  className="bar received"
                  style={{ height: `${(point.received / ceiling) * 100}%` }}
                  title={`${formatDate(point.date)}: ${point.received} received`}
                />
                <div
                  className="bar approved"
                  style={{ height: `${(point.approved / ceiling) * 100}%` }}
                  title={`${formatDate(point.date)}: ${point.approved} approved`}
                />
              </div>
              <span className="bar-label">
                {new Intl.DateTimeFormat("en-GB", {
                  timeZone: "Africa/Douala",
                  day: "2-digit",
                  month: "short",
                }).format(new Date(`${point.date}T12:00:00+01:00`))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
function StatusChart({ data }: { data: Overview }) {
  const ordered = [...data.statuses].sort(
    (a, b) =>
      ["APPROVED", "IN_REVIEW", "REJECTED", "ASSESSMENT_PENDING"].indexOf(
        a.status,
      ) -
      ["APPROVED", "IN_REVIEW", "REJECTED", "ASSESSMENT_PENDING"].indexOf(
        b.status,
      ),
  );
  return (
    <>
      <div className="donut-wrapper">
        <svg
          viewBox="0 0 180 180"
          className="donut"
          role="img"
          aria-label={ordered
            .map((s) => `${statusLabels[s.status]}: ${s.count}`)
            .join(", ")}
        >
          <circle
            cx="90"
            cy="90"
            r="69"
            fill="none"
            stroke="#eeeeee"
            strokeWidth="20"
          />
          {ordered.map((entry, index) => {
            const length = data.received
              ? (entry.count / data.received) * 100
              : 0;
            const start = data.received
              ? (ordered
                  .slice(0, index)
                  .reduce((sum, item) => sum + item.count, 0) /
                  data.received) *
                100
              : 0;
            return (
              <circle
                key={entry.status}
                cx="90"
                cy="90"
                r="69"
                pathLength="100"
                fill="none"
                stroke={colors[entry.status]}
                strokeWidth="20"
                strokeDasharray={`${Math.max(0, length - (length > 0 ? 1.2 : 0))} ${100 - Math.max(0, length - (length > 0 ? 1.2 : 0))}`}
                strokeDashoffset={-start}
                transform="rotate(-90 90 90)"
              />
            );
          })}
        </svg>
        <div className="donut-center">
          <strong>{data.received}</strong>
          <span>applications</span>
        </div>
      </div>
      <div className="status-legend">
        {ordered.map((entry) => (
          <div key={entry.status}>
            <span>
              <i style={{ background: colors[entry.status] }} />
              {statusLabels[entry.status]}
            </span>
            <strong>
              {entry.count}
              <small>
                {data.received
                  ? Math.round((entry.count / data.received) * 100)
                  : 0}
                %
              </small>
            </strong>
          </div>
        ))}
      </div>
    </>
  );
}
export default function OverviewPage() {
  const { service, revision, staff } = useApp();
  const [period, setPeriod] = useState("30");
  const [branch, setBranch] = useState("");
  const { data: availableBranches, error: branchError } = useAsync(
    () => service.getBranches(),
    [revision],
  );
  const range = { ...rangeFor(Number(period)), branch };
  const { data, error, loading, retry } = useAsync(
    () => service.getOverview(range),
    [period, branch, revision],
  );
  const exportReport = () => {
    if (data)
      exportCsv("lending-overview.csv", [
        ["Loan Origination and Approval — portfolio by submission date"],
        ["From", range.from || "All dates"],
        ["To", range.to],
        ["Branch", branch || staff.branch],
        ["Applications received", data.received],
        ["Awaiting manager review", data.awaitingReview],
        ["Approved", data.approved],
        ["Rejected", data.rejected],
        ["Simulated payouts", data.disbursements],
        ["Requested amount (XAF)", data.requestedAmount],
        ["Simulated amount (XAF)", data.disbursedAmount],
        [],
        ["Bucket starting (Africa/Douala)", "Received", "Approved", "Rejected"],
        ...data.volume.map((row) => [
          row.date,
          row.received,
          row.approved,
          row.rejected,
        ]),
      ]);
  };
  return (
    <>
      <PageHeader
        eyebrow="YOUR LENDING WORKSPACE"
        title="Portfolio overview"
        description="A clear view of your applications, decisions, and disbursements."
        actions={
          <>
            {data && !loading && (
              <button className="btn secondary" onClick={exportReport}>
                <Download size={16} />
                Export report
              </button>
            )}
            {staff.role === "LOAN_OFFICER" && (
              <Link className="btn primary" to="/applications/new">
                <Plus size={17} />
                New application
              </Link>
            )}
          </>
        }
      />
      <div className="section-toolbar">
        <div className="section-tabs">
          <span className="section-tab active">Portfolio performance</span>
        </div>
        <div className="overview-filters">
          <div className="period-control">
            <label className="sr-only" htmlFor="overview-branch">
              Overview branch
            </label>
            <select
              id="overview-branch"
              value={branch}
              onChange={(event) => setBranch(event.target.value)}
            >
              <option value="">All authorized branches</option>
              {availableBranches?.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </div>
          <div className="period-control">
            <CalendarDays size={16} />
            <label className="sr-only" htmlFor="overview-period">
              Overview date range
            </label>
            <select
              id="overview-period"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
              <option value="0">All time</option>
            </select>
          </div>
        </div>
      </div>
      {branchError && <ErrorNotice error={branchError} />}
      <div className="scope-label">
        {range.from
          ? `${formatDate(`${range.from}T12:00:00+01:00`)} – ${formatDate(`${range.to}T12:00:00+01:00`)}`
          : "All submission dates"}
        <span>Based on application submission date</span>
      </div>
      {error ? (
        <ErrorNotice error={error} retry={retry} />
      ) : loading || !data ? (
        <Loading label="Loading portfolio overview…" />
      ) : (
        <>
          <div className="metrics-grid">
            <Metric
              label="Applications received"
              value={data.received}
              note={`${formatMoney(data.requestedAmount)} requested`}
              icon={FileText}
              tone="gray"
            />
            <Metric
              label="Awaiting manager review"
              value={data.awaitingReview}
              note="Pending a branch decision"
              icon={ClipboardCheck}
              tone="amber"
            />
            <Metric
              label="Approved"
              value={data.approved}
              note="Includes automatic approvals"
              icon={CheckCheck}
            />
            <Metric
              label="Rejected"
              value={data.rejected}
              note="Completed without a payout"
              icon={X}
              tone="red"
            />
            <Metric
              label="Simulated disbursements"
              value={data.disbursements}
              note={`${formatMoney(data.disbursedAmount)} simulated`}
              icon={Banknote}
              tone="blue"
            />
          </div>
          <div className="charts-grid">
            <section className="panel volume-panel">
              <div className="panel-heading">
                <div>
                  <h2>Application volume</h2>
                  <p>Intake and outcomes across the selected period</p>
                </div>
                <div className="chart-legend">
                  <span>
                    <i className="received" />
                    Received
                  </span>
                  <span>
                    <i className="approved" />
                    Approved
                  </span>
                </div>
              </div>
              <VolumeChart data={data} />
              <div className="chart-summary">
                <span className="summary-icon">
                  <FileText size={16} />
                </span>
                <span>
                  <strong>{data.received} applications</strong> received in this
                  period
                </span>
                <span className="chart-summary-value">
                  {formatMoney(data.requestedAmount)}
                </span>
              </div>
            </section>
            <section className="panel status-panel">
              <div className="panel-heading">
                <div>
                  <h2>Status breakdown</h2>
                  <p>Where applications stand today</p>
                </div>
              </div>
              <StatusChart data={data} />
            </section>
          </div>
          <div className="overview-bottom">
            <section className="panel recent-applications">
              <div className="panel-heading">
                <div>
                  <h2>Recent applications</h2>
                  <p>The latest applications in your portfolio</p>
                </div>
                <Link
                  className="text-link"
                  to={`/applications?${new URLSearchParams({ from: range.from, to: range.to })}`}
                >
                  View all
                  <ChevronRight size={15} />
                </Link>
              </div>
              {data.recentApplications.length ? (
                <ApplicationsTable
                  applications={data.recentApplications}
                  compact
                />
              ) : (
                <EmptyState description="No applications were submitted in this period." />
              )}
            </section>
            <section className="panel activity-panel">
              <div className="panel-heading">
                <div>
                  <h2>Recent activity</h2>
                  <p>Latest workflow events</p>
                </div>
                <span className="live-label">
                  <span />
                  Audit trail
                </span>
              </div>
              {data.activity.length ? (
                <ol className="activity-list">
                  {data.activity.slice(0, 5).map((event) => (
                    <li key={event.id}>
                      <span
                        className={`activity-icon ${event.action.includes("rejected") ? "red" : event.action.includes("Review") ? "amber" : ""}`}
                      >
                        {event.action.includes("disbursement") ? (
                          <ArrowDownLeft size={15} />
                        ) : event.action.includes("submitted") ? (
                          <FileText size={14} />
                        ) : (
                          <Check size={14} />
                        )}
                      </span>
                      <div>
                        <strong>{event.action}</strong>
                        <Link
                          to={`/applications/${event.applicationId}`}
                          className="mono"
                        >
                          {event.reference}
                        </Link>
                        <span>{formatDate(event.timestamp, true)}</span>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <EmptyState
                  title="No activity in this period"
                  description="Recorded workflow events will appear here."
                />
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
