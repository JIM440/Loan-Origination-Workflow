import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronRight,
  ClipboardCheck,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useApp } from "../context";
import { useAsync } from "../hooks";
import { formatDate, formatMoney } from "../domain";
import {
  EmptyState,
  ErrorNotice,
  Initials,
  Loading,
  PageHeader,
  StatusBadge,
} from "../components";

export default function ReviewPage() {
  const { service, revision, staff } = useApp();
  const [search, setSearch] = useState("");
  const [referral, setReferral] = useState("");
  const { data, error, loading, retry } = useAsync(
    () => service.getTasks(),
    [revision],
  );
  const tasks = data?.filter(
    (task) =>
      `${task.application.applicantName} ${task.application.reference}`
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (!referral ||
        (referral === "flags"
          ? task.application.assessment.flags.length > 0
          : task.application.amount > 100000 &&
            task.application.assessment.flags.length === 0)),
  );
  return (
    <>
      <PageHeader
        eyebrow="DECISION WORKSPACE"
        title="Branch Manager Review"
        description="Review your assigned applications and record a reasoned decision."
        actions={
          <button className="btn secondary" onClick={retry}>
            <RefreshCw size={16} />
            Refresh queue
          </button>
        }
      />
      <div className="assignment-banner">
        <span className="assignment-icon">
          <ShieldCheck size={25} />
        </span>
        <div>
          <strong>Your assigned review queue</strong>
          <p>
            {staff.name} · {staff.branch}
          </p>
        </div>
        {data && (
          <span className="queue-total">
            {data.length}
            <small>awaiting decision</small>
          </span>
        )}
      </div>
      <section className="panel records-panel">
        <div className="records-heading">
          <div className="records-title">
            <h2>Applications awaiting your review</h2>
            {data && <span className="count-badge">{data.length}</span>}
          </div>
          <ClipboardCheck size={20} className="muted" />
        </div>
        <div className="filters">
          <div className="search-field">
            <Search size={17} />
            <label className="sr-only" htmlFor="review-search">
              Search assigned reviews
            </label>
            <input
              id="review-search"
              placeholder="Search applicant or reference…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="filter-select">
            <label className="sr-only" htmlFor="referral-filter">
              Filter by referral reason
            </label>
            <select
              id="referral-filter"
              value={referral}
              onChange={(event) => setReferral(event.target.value)}
            >
              <option value="">All referral reasons</option>
              <option value="amount">Amount exceeds approval threshold</option>
              <option value="flags">Credit assessment flags</option>
            </select>
          </div>
          <span className="muted small">
            Only tasks assigned to your staff account are shown.
          </span>
        </div>
        {error ? (
          <ErrorNotice error={error} retry={retry} />
        ) : loading ? (
          <Loading label="Loading assigned reviews…" />
        ) : !tasks?.length ? (
          <EmptyState
            title={
              search || referral
                ? "No matching reviews"
                : "Your review queue is clear"
            }
            description={
              search || referral
                ? "Try another applicant name, reference, or referral reason."
                : "New applications assigned to you will appear here."
            }
          />
        ) : (
          <div className="table-scroll">
            <table>
              <caption className="sr-only">
                Assigned manager review tasks
              </caption>
              <thead>
                <tr>
                  <th>Applicant / Reference</th>
                  <th className="numeric">Requested amount</th>
                  <th>Referral reason</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {tasks.map((task) => (
                  <tr key={task.id}>
                    <td>
                      <div className="applicant-cell">
                        <Initials name={task.application.applicantName} />
                        <div>
                          <Link
                            className="record-link"
                            to={`/reviews/${task.application.id}`}
                          >
                            {task.application.applicantName}
                          </Link>
                          <span className="cell-secondary mono">
                            {task.application.reference}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="numeric amount">
                      {formatMoney(task.application.amount)}
                    </td>
                    <td className="referral-cell">
                      <StatusBadge status="IN_REVIEW" />
                      <span>{task.referralReason}</span>
                    </td>
                    <td className="date-cell">
                      {formatDate(task.application.submittedAt)}
                    </td>
                    <td>
                      <Link
                        className="btn secondary small-button"
                        to={`/reviews/${task.application.id}`}
                      >
                        Review
                        <ChevronRight size={15} />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="page-footnote">
        Decisions are recorded with your staff identity, reason, and timestamp.
        Completed tasks are removed from this queue.
      </p>
    </>
  );
}
