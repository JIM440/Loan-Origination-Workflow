import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CalendarDays, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { useApp } from "../context";
import { useAsync } from "../hooks";
import { statusLabels } from "../domain";
import type { Status } from "../domain";
import {
  ApplicationsTable,
  EmptyState,
  ErrorNotice,
  Loading,
  PageHeader,
  Pagination,
} from "../components";

export default function ApplicationsPage() {
  const { service, revision, staff } = useApp();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("search") || "");
  const requestedPage = Number(params.get("page"));
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const filters = {
    search: params.get("search") || "",
    status: (params.get("status") || "") as Status | "",
    branch: params.get("branch") || "",
    from: params.get("from") || "",
    to: params.get("to") || "",
  };
  const { data: branches } = useAsync(() => service.getBranches(), [revision]);
  const { data, error, loading, retry } = useAsync(
    () => service.getApplications({ ...filters, page, pageSize: 10 }),
    [params.toString(), revision],
  );
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  const hasFilters = Object.values(filters).some(Boolean);
  const invalidDates = !!(
    filters.from &&
    filters.to &&
    filters.from > filters.to
  );
  return (
    <>
      <PageHeader
        eyebrow="APPLICATION MANAGEMENT"
        title="Loan applications"
        description="Track every application from intake to its final outcome."
        actions={
          staff.role === "LOAN_OFFICER" && (
            <Link className="btn primary" to="/applications/new">
              <Plus size={17} />
              New application
            </Link>
          )
        }
      />
      <section className="panel records-panel">
        <div className="records-heading">
          <div className="records-title">
            <h2>All applications</h2>
            {data && <span className="count-badge">{data.total}</span>}
          </div>
          <span className="muted small">Amounts in XAF · Times in WAT</span>
        </div>
        <div className="filters">
          <form
            className="search-field"
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              update("search", search);
            }}
          >
            <Search size={17} />
            <label className="sr-only" htmlFor="application-search">
              Search by reference or applicant
            </label>
            <input
              id="application-search"
              placeholder="Search applicant or reference…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                update("search", e.target.value);
              }}
            />
            <button className="sr-only" type="submit">
              Search
            </button>
          </form>
          <div className="filter-select">
            <SlidersHorizontal size={15} />
            <label className="sr-only" htmlFor="status-filter">
              Filter by status
            </label>
            <select
              id="status-filter"
              value={filters.status}
              onChange={(e) => update("status", e.target.value)}
            >
              <option value="">All statuses</option>
              {Object.entries(statusLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="filter-select">
            <label className="sr-only" htmlFor="branch-filter">
              Filter by branch
            </label>
            <select
              id="branch-filter"
              value={filters.branch}
              onChange={(e) => update("branch", e.target.value)}
            >
              <option value="">All branches</option>
              {(branches || []).map((branch) => (
                <option key={branch}>{branch}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="date-filters">
          <CalendarDays size={15} />
          <span>Submission date</span>
          <label htmlFor="date-from">From</label>
          <input
            type="date"
            id="date-from"
            value={filters.from}
            onChange={(e) => update("from", e.target.value)}
          />
          <label htmlFor="date-to">To</label>
          <input
            type="date"
            id="date-to"
            min={filters.from || undefined}
            value={filters.to}
            onChange={(e) => update("to", e.target.value)}
          />
          {hasFilters && (
            <button
              className="text-button clear-filters"
              onClick={() => {
                setParams({});
                setSearch("");
              }}
            >
              <X size={14} />
              Clear filters
            </button>
          )}
        </div>
        {invalidDates ? (
          <div className="notice error" role="alert">
            The end date must be on or after the start date.
          </div>
        ) : error ? (
          <ErrorNotice error={error} retry={retry} />
        ) : loading ? (
          <Loading />
        ) : data?.items.length ? (
          <ApplicationsTable applications={data.items} />
        ) : (
          <EmptyState
            action={
              hasFilters ? (
                <button
                  className="btn secondary"
                  onClick={() => {
                    setParams({});
                    setSearch("");
                  }}
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        )}
        {data && !loading && !error && !invalidDates && (
          <Pagination
            page={page}
            pageSize={10}
            total={data.total}
            onPage={(next) => update("page", String(next))}
          />
        )}
      </section>
    </>
  );
}
