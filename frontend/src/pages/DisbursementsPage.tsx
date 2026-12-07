import { exportCsv } from "../csv";
import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDownLeft,
  Banknote,
  CalendarDays,
  Download,
  Info,
  Search,
} from "lucide-react";
import { useApp } from "../context";
import { useAsync } from "../hooks";
import { formatDate, formatMoney } from "../domain";
import {
  EmptyState,
  ErrorNotice,
  Loading,
  Metric,
  PageHeader,
  Pagination,
  SimulatedLabel,
} from "../components";

export default function DisbursementsPage() {
  const { service, revision } = useApp();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const { data, error, loading, retry } = useAsync(
    () => service.getDisbursements(),
    [revision],
  );
  const filtered =
    data?.filter((row) =>
      `${row.payoutReference} ${row.applicationReference} ${row.applicantName}`
        .toLowerCase()
        .includes(search.toLowerCase()),
    ) || [];
  const rows = filtered.slice((page - 1) * 10, page * 10);
  const exportPayouts = () =>
    exportCsv("simulated-disbursements.csv", [
      [
        "Payout reference",
        "Application reference",
        "Applicant",
        "Amount (XAF)",
        "Timestamp (Africa/Douala)",
        "Type",
      ],
      ...filtered.map((row) => [
        row.payoutReference,
        row.applicationReference,
        row.applicantName,
        row.amount,
        formatDate(row.timestamp, true),
        "SIMULATED",
      ]),
    ]);
  return (
    <>
      <PageHeader
        eyebrow="PAYOUT OPERATIONS"
        title="Disbursements"
        description="Trace simulated payouts back to their approved applications."
        actions={
          <button
            className="btn secondary"
            onClick={exportPayouts}
            disabled={loading || !!error || !filtered.length}
          >
            <Download size={16} />
            Export payouts
          </button>
        }
      />
      <div className="notice simulation-notice">
        <Info size={20} />
        <div>
          <strong>Simulation environment</strong>
          <p>
            Every disbursement shown here is simulated. No real funds are
            transferred.
          </p>
        </div>
        <span className="simulation-tag">SIMULATED PAYOUTS</span>
      </div>
      {error ? (
        <ErrorNotice error={error} retry={retry} />
      ) : loading || !data ? (
        <Loading label="Loading simulated disbursements…" />
      ) : (
        <>
          <div className="metrics-grid payout-metrics">
            <Metric
              label="Simulated disbursements"
              value={data.length}
              note="One payout per approved application"
              icon={Banknote}
            />
            <Metric
              label="Total simulated amount"
              value={formatMoney(
                data.reduce((sum, row) => sum + row.amount, 0),
              )}
              note="Across all recorded payouts"
              icon={ArrowDownLeft}
              tone="blue"
            />
            <Metric
              label="Latest simulated payout"
              value={data[0] ? formatDate(data[0].timestamp) : "No payouts"}
              note="Africa/Douala (WAT)"
              icon={CalendarDays}
              tone="gray"
            />
          </div>
          <section className="panel records-panel">
            <div className="records-heading">
              <div className="records-title">
                <h2>Simulated payout register</h2>
                <span className="count-badge">{filtered.length}</span>
              </div>
              <span className="muted small">Amounts in XAF · Times in WAT</span>
            </div>
            <div className="filters">
              <div className="search-field">
                <Search size={17} />
                <label className="sr-only" htmlFor="payout-search">
                  Search disbursements
                </label>
                <input
                  id="payout-search"
                  placeholder="Search payout, application, or applicant…"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                />
              </div>
            </div>
            {rows.length ? (
              <div className="table-scroll">
                <table>
                  <caption className="sr-only">
                    Simulated disbursements; no real funds transferred
                  </caption>
                  <thead>
                    <tr>
                      <th>Payout reference</th>
                      <th>Application / Applicant</th>
                      <th className="numeric">Amount</th>
                      <th>Recorded at (WAT)</th>
                      <th>Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => (
                      <tr key={row.id}>
                        <td className="mono payout-ref">
                          {row.payoutReference}
                        </td>
                        <td>
                          <Link
                            className="record-link mono"
                            to={`/applications/${row.applicationId}`}
                          >
                            {row.applicationReference}
                          </Link>
                          <span className="cell-secondary">
                            {row.applicantName}
                          </span>
                        </td>
                        <td className="numeric amount">
                          {formatMoney(row.amount)}
                        </td>
                        <td className="date-cell">
                          {formatDate(row.timestamp, true)}
                        </td>
                        <td>
                          <SimulatedLabel />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState
                title="No simulated disbursements found"
                description={
                  search
                    ? "Try another payout reference, application, or applicant name."
                    : "Simulated payouts will appear after application approval."
                }
              />
            )}
            <Pagination
              page={page}
              pageSize={10}
              total={filtered.length}
              onPage={setPage}
            />
          </section>
        </>
      )}
    </>
  );
}
