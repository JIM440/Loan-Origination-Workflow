import { useEffect, useState } from "react";
import {
  BrowserRouter,
  Link,
  NavLink,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import {
  Activity,
  Banknote,
  Building2,
  ChevronDown,
  CircleHelp,
  ClipboardCheck,
  FileText,
  LayoutDashboard,
  Landmark,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  X,
} from "lucide-react";
import {
  accessToken,
  expireSession,
  getStaff,
  getSessionNotice,
  isPreview,
  signIn,
  signOut,
  switchPreviewRole,
} from "./auth";
import { AppContext, useApp } from "./context";
import { roleLabels } from "./domain";
import type { Role } from "./domain";
import { PreviewService } from "./services/preview";
import { ApiService } from "./services/api";
import {
  ConfirmationDialog,
  Dialog,
  ErrorNotice,
  Initials,
} from "./components";
import OverviewPage from "./pages/OverviewPage";
import ApplicationsPage from "./pages/ApplicationsPage";
import NewApplicationPage from "./pages/NewApplicationPage";
import DetailPage from "./pages/DetailPage";
import ReviewPage from "./pages/ReviewPage";
import DisbursementsPage from "./pages/DisbursementsPage";

const service = isPreview
  ? new PreviewService(window.localStorage, getStaff)
  : new ApiService(
      import.meta.env.VITE_API_BASE_URL || "",
      accessToken,
      expireSession,
    );
function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <Landmark size={27} strokeWidth={1.8} />
      </span>
      <span>
        Loan Origination<span>and Approval</span>
      </span>
    </div>
  );
}
function SignIn() {
  const [error, setError] = useState<Error>();
  const [busy, setBusy] = useState(false);
  return (
    <main className="signin">
      <section className="signin-form">
        <div className="signin-card">
          <Brand />
          <div className="signin-divider" />
          <div className="eyebrow">INTERNAL BANKING OPERATIONS</div>
          <h1>Staff sign-in</h1>
          <p>
            {isPreview
              ? "Open the lending workspace with fictional applications and simulated payouts."
              : "Use your staff account to access applications, reviews, and audit records."}
          </p>
          {getSessionNotice() && (
            <div className="notice info" role="status">
              {getSessionNotice()}
            </div>
          )}
          {isPreview && (
            <div className="notice info">
              Local preview · No real loans or payments
            </div>
          )}
          {error && <ErrorNotice error={error} />}
          <button
            className="btn primary"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void signIn().catch((err: Error) => {
                setError(err);
                setBusy(false);
              });
            }}
          >
            {busy
              ? "Signing in…"
              : isPreview
                ? "Enter preview workspace"
                : "Sign in with staff account"}
          </button>
          <div className="signin-role-list" aria-label="Supported staff roles">
            <span>Loan Officer</span>
            <span>Branch Manager</span>
            <span>Auditor</span>
          </div>
          <p className="fine-print">
            <ShieldCheck size={15} />
            {isPreview
              ? "Preview roles can be switched inside the workspace."
              : "Your credentials are entered on the secure Keycloak sign-in page."}
          </p>
          <div className="signin-location">Cameroon · Africa/Douala (WAT)</div>
        </div>
      </section>
    </main>
  );
}
function Shell() {
  const { staff } = useApp();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const location = useLocation();
  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);
  const active = location.pathname.startsWith("/reviews")
    ? "Manager review"
    : location.pathname.startsWith("/disbursements")
      ? "Disbursements"
      : location.pathname === "/applications/new"
        ? "New application"
        : location.pathname.startsWith("/applications")
          ? "Loan applications"
          : "Overview";
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      {mobileOpen && (
        <button
          className="sidebar-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        />
      )}
      <aside
        className={`sidebar ${mobileOpen ? "open" : ""}`}
        aria-label="Main navigation"
      >
        <div className="sidebar-brand">
          <Brand />
          <button
            className="icon-button mobile-close"
            aria-label="Close navigation"
            onClick={() => setMobileOpen(false)}
          >
            <X size={20} />
          </button>
        </div>
        <div className="workspace-label">
          <span className="workspace-dot" />
          OPERATIONS WORKSPACE
        </div>
        <nav>
          <span className="nav-label">WORKSPACE</span>
          <NavLink to="/" end>
            <LayoutDashboard size={19} />
            Overview
          </NavLink>
          <NavLink to="/applications">
            <FileText size={19} />
            Loan applications
          </NavLink>
          {staff.role === "BRANCH_MANAGER" && (
            <NavLink to="/reviews">
              <ClipboardCheck size={19} />
              Manager review
            </NavLink>
          )}
          <NavLink to="/disbursements">
            <Banknote size={19} />
            Disbursements
          </NavLink>
        </nav>
        {staff.role === "LOAN_OFFICER" && (
          <Link className="sidebar-create" to="/applications/new">
            <Plus size={18} />
            New application
          </Link>
        )}
        <div className="sidebar-bottom">
          <div className="security-note">
            <ShieldCheck size={19} />
            <div>
              Staff access only
              <span>
                {isPreview
                  ? "Local preview environment"
                  : "Authenticated workspace"}
              </span>
            </div>
          </div>
          <div className="profile">
            <Initials name={staff.name} />
            <div>
              <strong>{staff.name}</strong>
              <span>{roleLabels[staff.role]}</span>
            </div>
            <button
              className="icon-button"
              title="Sign out"
              aria-label="Sign out"
              onClick={() => setSignOutOpen(true)}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={21} />
            </button>
            <Building2 size={16} />
            <span>Lending operations</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{active}</strong>
          </div>
          <div className="topbar-right">
            {isPreview ? (
              <div className="role-switch">
                <span className="preview-label">PREVIEW</span>
                <label className="sr-only" htmlFor="preview-role">
                  Preview role
                </label>
                <select
                  id="preview-role"
                  value={staff.role}
                  onChange={(e) => switchPreviewRole(e.target.value as Role)}
                >
                  {Object.entries(roleLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} className="select-chevron" />
              </div>
            ) : (
              <span className="integrated-label">
                <ShieldCheck size={14} />
                Staff session
              </span>
            )}
            <button
              className="icon-button"
              aria-label="About this workspace"
              onClick={() => setHelp(true)}
            >
              <CircleHelp size={19} />
            </button>
          </div>
        </header>
        <main id="main-content" tabIndex={-1}>
          <Outlet />
        </main>
        <footer className="main-footer">
          <span>Loan Origination and Approval</span>
          <span>
            <Activity size={13} />
            {isPreview
              ? "Local preview · Fictional records"
              : "Connected to lending services"}
            <span className="footer-separator">·</span>Africa/Douala (WAT)
          </span>
        </footer>
      </div>
      {signOutOpen && (
        <ConfirmationDialog
          title="Sign out?"
          confirmLabel="Confirm sign out"
          confirmVariant="primary"
          onConfirm={signOut}
          onClose={() => setSignOutOpen(false)}
        >
          <p>Are you sure you want to sign out of your staff account?</p>
          <p>Any unsaved form entries will be lost.</p>
        </ConfirmationDialog>
      )}
      {help && (
        <Dialog title="About this workspace" onClose={() => setHelp(false)}>
          <div className="dialog-body">
            <p>
              {isPreview
                ? "You are using a local preview. All applicants and records are fictional. Changes are saved in this browser, including after refresh and sign-out. No real funds move."
                : "Business validation, credit assessment, manager decisions, audit history, and disbursement are provided by Spring Boot. Staff access is managed by Keycloak."}
            </p>
            <p>
              Loan Officers submit applications. Branch Managers decide assigned
              reviews. Auditors have read-only access.
            </p>
            {isPreview && (
              <p>
                The illustrative approval rule automatically approves passing,
                unflagged applications of 100,000 XAF or less. Use the preview
                role switcher to explore each role.
              </p>
            )}
            <p>
              All amounts use whole XAF. Timestamps use Africa/Douala (UTC+1).
              Disbursements are simulated.
            </p>
          </div>
          <div className="dialog-actions">
            <button className="btn primary" onClick={() => setHelp(false)}>
              Got it
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
function Restricted({
  role,
  children,
}: {
  role: Role;
  children: React.ReactNode;
}) {
  const { staff } = useApp();
  return staff.role === role ? children : <AccessDenied />;
}
function AccessDenied() {
  return (
    <div className="route-state">
      <ShieldCheck size={36} />
      <h1>Access restricted</h1>
      <p>Your staff role does not have permission to open this page.</p>
      <Link className="btn primary" to="/">
        Return to overview
      </Link>
    </div>
  );
}
function NotFound() {
  return (
    <div className="route-state">
      <FileText size={36} />
      <h1>Page not found</h1>
      <p>
        This page is no longer available. Your records are in Loan applications.
      </p>
      <Link className="btn primary" to="/applications">
        View applications
      </Link>
    </div>
  );
}
export default function App() {
  const [staff, setStaff] = useState(getStaff);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const update = () => {
      setStaff(getStaff());
      setRevision((value) => value + 1);
    };
    const storage = () => setRevision((value) => value + 1);
    window.addEventListener("loa-auth-change", update);
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("loa-auth-change", update);
      window.removeEventListener("storage", storage);
    };
  }, []);
  return (
    <BrowserRouter>
      {staff ? (
        <AppContext.Provider
          key={staff.id}
          value={{
            staff,
            service,
            revision,
            refresh: () => setRevision((value) => value + 1),
          }}
        >
          <Routes>
            <Route element={<Shell />}>
              <Route index element={<OverviewPage />} />
              <Route path="applications" element={<ApplicationsPage />} />
              <Route
                path="applications/new"
                element={
                  <Restricted role="LOAN_OFFICER">
                    <NewApplicationPage />
                  </Restricted>
                }
              />
              <Route path="applications/:id" element={<DetailPage />} />
              <Route
                path="reviews"
                element={
                  <Restricted role="BRANCH_MANAGER">
                    <ReviewPage />
                  </Restricted>
                }
              />
              <Route
                path="reviews/:id"
                element={
                  <Restricted role="BRANCH_MANAGER">
                    <DetailPage review />
                  </Restricted>
                }
              />
              <Route path="disbursements" element={<DisbursementsPage />} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </AppContext.Provider>
      ) : (
        <SignIn />
      )}
    </BrowserRouter>
  );
}
