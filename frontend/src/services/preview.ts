import {
  branches,
  dateKey,
  inRange,
  ServiceError,
  validateApplication,
} from "../domain";
import type {
  ApplicationInput,
  ApplicationQuery,
  AuditEvent,
  DateRange,
  Disbursement,
  LoanApplication,
  LoanService,
  Overview,
  Staff,
  Status,
} from "../domain";

export const PREVIEW_STORAGE_KEY = "loa.preview.records.v1";
interface Database {
  schema: 1;
  applications: LoanApplication[];
  events: AuditEvent[];
  idempotency: Record<string, string>;
}
export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
const uuid = () => crypto.randomUUID();
const iso = () => new Date().toISOString();
export const previewStaff: Record<Staff["role"], Staff> = {
  LOAN_OFFICER: {
    id: "officer-nadia",
    name: "Nadia Mbarga",
    role: "LOAN_OFFICER",
    branch: "Buea Branch",
  },
  BRANCH_MANAGER: {
    id: "manager-emmanuel",
    name: "Emmanuel Nfor",
    role: "BRANCH_MANAGER",
    branch: "Buea Branch",
  },
  AUDITOR: {
    id: "auditor-claire",
    name: "Claire Mbah",
    role: "AUDITOR",
    branch: "All branches",
  },
};
function recordEvent(
  db: Database,
  app: LoanApplication,
  action: string,
  actor: string,
  timestamp: string,
  reason?: string,
) {
  db.events.push({
    id: uuid(),
    applicationId: app.id,
    reference: app.reference,
    actor,
    action,
    timestamp,
    reason,
  });
}
function payout(db: Database, app: LoanApplication, timestamp: string) {
  if (app.disbursement) return;
  app.disbursement = {
    id: uuid(),
    payoutReference: `SIM-${app.reference.slice(4)}`,
    applicationId: app.id,
    applicationReference: app.reference,
    applicantName: app.applicantName,
    amount: app.amount,
    timestamp,
    simulated: true,
  };
  recordEvent(
    db,
    app,
    "Simulated disbursement recorded",
    "Disbursement service",
    timestamp,
    app.disbursement.payoutReference,
  );
}
function assess(
  db: Database,
  app: LoanApplication,
  timestamp: string,
  flagged: boolean,
  pendingPayout = false,
) {
  app.incomeDocumentationComplete = !flagged;
  app.assessment = {
    outcome: flagged ? "FLAGGED" : "PASS",
    flags: flagged ? ["Incomplete income documentation"] : [],
    assessedAt: timestamp,
  };
  recordEvent(
    db,
    app,
    "Credit assessment completed",
    "Credit assessment service",
    timestamp,
    flagged
      ? "Incomplete income documentation"
      : "Assessment passed; no flags recorded.",
  );
  if (app.amount <= 100000 && !flagged) {
    app.status = "APPROVED";
    app.decision = {
      outcome: "APPROVED",
      actor: "Automatic approval rule",
      reason:
        "Assessment passed with no flags; amount is at or below 100,000 XAF.",
      timestamp,
      automatic: true,
    };
    recordEvent(
      db,
      app,
      "Application automatically approved",
      "Automatic approval rule",
      timestamp,
      app.decision.reason,
    );
    if (!pendingPayout) payout(db, app, timestamp);
  } else {
    app.status = "IN_REVIEW";
    app.taskId = `task-${app.id}`;
    app.assignedTo =
      app.branch === "Buea Branch"
        ? previewStaff.BRANCH_MANAGER.id
        : `manager-${app.branch}`;
    app.assessment.referralReason = flagged
      ? "Incomplete income documentation requires a branch manager decision."
      : "Requested amount exceeds the 100,000 XAF automatic approval threshold.";
    recordEvent(
      db,
      app,
      "Referred for Branch Manager Review",
      "Workflow service",
      timestamp,
      app.assessment.referralReason,
    );
  }
}
export function createSeed(now = new Date()): Database {
  const db: Database = {
    schema: 1,
    applications: [],
    events: [],
    idempotency: {},
  };
  const names = [
    "Joy Etoa",
    "Samuel Agbor",
    "Marie Fomum",
    "Paul Nkem",
    "Anita Tanyi",
    "Daniel Essomba",
    "Grace Njoya",
    "Peter Ekane",
    "Estelle Ngono",
    "Victor Fonkou",
    "Ruth Enow",
    "Alain Manga",
    "Berthe Simo",
    "Joseph Takam",
    "Cynthia Atem",
    "Eric Ngu",
    "Florence Abena",
    "Patrick Tchoumi",
    "Helen Ngwa",
    "Brice Mvondo",
    "Agnes Fai",
    "Thomas Njie",
    "Doris Ndam",
    "Jean Atangana",
    "Solange Talla",
    "Francis Neba",
    "Irene Ebong",
    "Kevin Sone",
    "Martha Ndifor",
    "Louis Mbida",
    "Diane Ngassa",
    "Emmanuel Nchinda",
    "Sylvie Ayuk",
    "Michael Bate",
    "Rose Muna",
    "David Folefack",
  ];
  const purposes = [
    "Retail stock for a neighbourhood shop",
    "Purchase a freezer for a provision shop",
    "Working capital for a produce business",
    "Equipment for a tailoring workshop",
    "Cocoa harvest transport",
    "Restaurant kitchen supplies",
    "Poultry feed and veterinary supplies",
    "School uniform production",
    "Motorcycle repair equipment",
  ];
  names.forEach((name, index) => {
    const time = new Date(now);
    time.setUTCDate(
      time.getUTCDate() - (index < 4 ? index : Math.floor(index * 1.65)),
    );
    time.setUTCHours(8 + (index % 8), 12 + (index % 40), 0, 0);
    if (time > now) time.setTime(now.getTime() - index * 60000);
    const submittedAt = time.toISOString();
    const amount = [
      75000, 450000, 85000, 320000, 95000, 600000, 65000, 250000, 100000,
    ][index % 9];
    const app: LoanApplication = {
      id: `seed-${index + 1}`,
      reference: `LOA-${time.getUTCFullYear()}-${String(index + 1041).padStart(5, "0")}`,
      applicantName: name,
      branch: index < 4 ? "Buea Branch" : branches[index % branches.length],
      amount,
      termMonths: [6, 12, 9, 18][index % 4],
      purpose: purposes[index % purposes.length],
      status: "ASSESSMENT_PENDING",
      submittedBy: index % 2 ? "Nadia Mbarga" : "Cédric Fotso",
      submittedAt,
      assessment: { outcome: "PENDING", flags: [] },
      version: 1,
    };
    db.applications.push(app);
    recordEvent(db, app, "Application submitted", app.submittedBy, submittedAt);
    const assessedAt = new Date(time.getTime() + 1000).toISOString();
    if (index === 11 || index === 26) return;
    assess(
      db,
      app,
      assessedAt,
      index === 2 || index === 14 || index === 23,
      index === 4,
    );
    if (
      app.status === "IN_REVIEW" &&
      (index === 3 || (index > 5 && index % 3 !== 2))
    ) {
      const rejected = index === 3 || index % 4 === 0;
      app.status = rejected ? "REJECTED" : "APPROVED";
      app.decision = {
        outcome: app.status,
        actor:
          app.branch === "Buea Branch" ? "Emmanuel Nfor" : "Patricia Ngole",
        reason: rejected
          ? "Verified business cash flow does not support the requested monthly repayment."
          : "Verified business income supports repayment; branch review completed.",
        timestamp: assessedAt,
        automatic: false,
      };
      recordEvent(
        db,
        app,
        rejected ? "Application rejected" : "Application approved",
        app.decision.actor,
        assessedAt,
        app.decision.reason,
      );
      if (!rejected) payout(db, app, assessedAt);
    }
  });
  return db;
}
export function buildOverview(
  db: Pick<Database, "applications" | "events">,
  range: DateRange,
): Overview {
  const apps = db.applications.filter(
    (app) =>
      inRange(app.submittedAt, range) &&
      (!range.branch || app.branch === range.branch),
  );
  const payouts = apps.flatMap((app) =>
    app.disbursement ? [app.disbursement] : [],
  );
  const statuses: Status[] = [
    "ASSESSMENT_PENDING",
    "IN_REVIEW",
    "APPROVED",
    "REJECTED",
    "AUTO_APPROVAL_PENDING",
  ];
  const counts = statuses.map((status) => ({
    status,
    count: apps.filter((app) => app.status === status).length,
  }));
  const first =
    range.from ||
    apps.reduce(
      (date, app) =>
        dateKey(app.submittedAt) < date ? dateKey(app.submittedAt) : date,
      range.to,
    );
  const start = new Date(`${first || dateKey(new Date())}T00:00:00+01:00`);
  const end = new Date(`${range.to || dateKey(new Date())}T23:59:59+01:00`);
  const days = Math.max(
    1,
    Math.ceil((end.getTime() - start.getTime()) / 86400000),
  );
  const buckets = Math.min(10, days);
  const volume = Array.from({ length: buckets }, (_, i) => {
    const a = new Date(
      start.getTime() + Math.floor((i * days) / buckets) * 86400000,
    );
    const b =
      i === buckets - 1
        ? end
        : new Date(
            start.getTime() +
              Math.floor(((i + 1) * days) / buckets) * 86400000 -
              1,
          );
    const group = apps.filter((app) =>
      inRange(app.submittedAt, { from: dateKey(a), to: dateKey(b) }),
    );
    return {
      date: dateKey(a),
      received: group.length,
      approved: group.filter((app) => app.status === "APPROVED").length,
      rejected: group.filter((app) => app.status === "REJECTED").length,
    };
  });
  const ids = new Set(apps.map((app) => app.id));
  return {
    received: apps.length,
    awaitingReview: counts[1].count,
    approved: counts[2].count,
    rejected: counts[3].count,
    disbursements: payouts.length,
    requestedAmount: apps.reduce((sum, app) => sum + app.amount, 0),
    disbursedAmount: payouts.reduce((sum, p) => sum + p.amount, 0),
    statuses: counts,
    volume,
    recentApplications: [...apps]
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
      .slice(0, 5),
    activity: db.events
      .filter((e) => ids.has(e.applicationId) && inRange(e.timestamp, range))
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 6),
  };
}
export class PreviewService implements LoanService {
  constructor(
    private storage: StoragePort,
    private getStaff: () => Staff | null,
  ) {}
  private read(): Database {
    let raw: string | null;
    try {
      raw = this.storage.getItem(PREVIEW_STORAGE_KEY);
    } catch {
      throw new ServiceError(
        "Browser storage is unavailable. Allow local storage to use preview mode.",
        503,
      );
    }
    if (!raw) {
      const db = createSeed();
      this.save(db);
      return db;
    }
    try {
      const db = JSON.parse(raw) as Database;
      if (
        db.schema !== 1 ||
        !Array.isArray(db.applications) ||
        !Array.isArray(db.events) ||
        !db.idempotency
      )
        throw new Error();
      return db;
    } catch {
      throw new ServiceError(
        "Saved preview records cannot be read. Your data has been preserved. Clear this site’s preview storage only if you wish to start again.",
        503,
      );
    }
  }
  private save(db: Database) {
    try {
      this.storage.setItem(PREVIEW_STORAGE_KEY, JSON.stringify(db));
    } catch {
      throw new ServiceError(
        "Preview records could not be saved. Browser storage may be full or disabled.",
        503,
      );
    }
  }
  private staff(role?: Staff["role"]) {
    const staff = this.getStaff();
    if (!staff)
      throw new ServiceError(
        "Your session has expired. Sign in again to continue.",
        401,
      );
    if (role && role !== staff.role)
      throw new ServiceError("Your role does not permit this action.", 403);
    return staff;
  }
  async getBranches() {
    this.staff();
    return [...branches];
  }
  async getApplications(query: ApplicationQuery) {
    this.staff();
    const search = query.search?.trim().toLowerCase() || "";
    const filtered = this.read()
      .applications.filter(
        (app) =>
          (!search ||
            `${app.reference} ${app.applicantName}`
              .toLowerCase()
              .includes(search)) &&
          (!query.status || app.status === query.status) &&
          (!query.branch || app.branch === query.branch) &&
          inRange(app.submittedAt, {
            from: query.from || "",
            to: query.to || "",
          }),
      )
      .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
    return {
      items: filtered.slice(
        (query.page - 1) * query.pageSize,
        query.page * query.pageSize,
      ),
      total: filtered.length,
      page: query.page,
      pageSize: query.pageSize,
    };
  }
  async getApplication(id: string) {
    this.staff();
    const app = this.read().applications.find((app) => app.id === id);
    if (!app)
      throw new ServiceError("This application could not be found.", 404);
    return app;
  }
  async createApplication(input: ApplicationInput, idempotencyKey: string) {
    const staff = this.staff("LOAN_OFFICER");
    const errors = validateApplication(input);
    if (!branches.includes(input.branch))
      errors.branch = "Select a recognised branch.";
    if (Object.keys(errors).length)
      throw new ServiceError(
        "Please correct the highlighted fields.",
        422,
        errors,
      );
    const db = this.read();
    if (db.idempotency[idempotencyKey])
      return db.applications.find(
        (a) => a.id === db.idempotency[idempotencyKey],
      )!;
    const timestamp = iso();
    const number =
      Math.max(
        1040,
        ...db.applications.map((a) => Number(a.reference.split("-").at(-1))),
      ) + 1;
    const app: LoanApplication = {
      applicantName: input.applicantName.trim(),
      branch: input.branch,
      amount: input.amount,
      termMonths: input.termMonths,
      purpose: input.purpose.trim(),
      incomeDocumentationComplete: input.incomeDocumentationComplete,
      id: uuid(),
      reference: `LOA-${new Date().getUTCFullYear()}-${String(number).padStart(5, "0")}`,
      status: "ASSESSMENT_PENDING",
      submittedBy: staff.name,
      submittedAt: timestamp,
      assessment: { outcome: "PENDING", flags: [] },
      version: 1,
    };
    db.applications.push(app);
    recordEvent(db, app, "Application submitted", staff.name, timestamp);
    assess(
      db,
      app,
      timestamp,
      input.previewFlag === true || input.incomeDocumentationComplete === false,
    );
    db.idempotency[idempotencyKey] = app.id;
    this.save(db);
    return app;
  }
  async getAssessment(id: string) {
    return (await this.getApplication(id)).assessment;
  }
  async getAudit(id: string) {
    await this.getApplication(id);
    return this.read()
      .events.filter((e) => e.applicationId === id)
      .sort((a, b) => a.timestamp.localeCompare(b.timestamp));
  }
  async getTasks() {
    const staff = this.staff("BRANCH_MANAGER");
    return this.read()
      .applications.filter(
        (a) => a.status === "IN_REVIEW" && a.assignedTo === staff.id,
      )
      .map((application) => ({
        id: application.taskId!,
        application,
        assignedTo: staff.id,
        referralReason:
          application.assessment.referralReason || "Manual review required.",
      }));
  }
  async decide(
    taskId: string,
    input: {
      outcome: "APPROVED" | "REJECTED";
      reason: string;
      version: number;
    },
  ) {
    const staff = this.staff("BRANCH_MANAGER");
    if (!input.reason.trim() || input.reason.length > 1000)
      throw new ServiceError(
        "Provide a decision reason of 1 to 1,000 characters.",
        422,
        { reason: "Enter a decision reason." },
      );
    if (!["APPROVED", "REJECTED"].includes(input.outcome))
      throw new ServiceError("Select a valid decision.", 422);
    const db = this.read();
    const app = db.applications.find((a) => a.taskId === taskId);
    if (!app)
      throw new ServiceError(
        "This review task no longer exists. Refresh the queue.",
        409,
      );
    if (app.assignedTo !== staff.id || app.branch !== staff.branch)
      throw new ServiceError(
        "This task is assigned to another branch manager.",
        403,
      );
    if (app.status !== "IN_REVIEW" || app.version !== input.version)
      throw new ServiceError(
        "This review has already been completed or changed. The record has been refreshed; review the latest status.",
        409,
      );
    const timestamp = iso();
    app.status = input.outcome;
    app.version += 1;
    app.decision = {
      outcome: input.outcome,
      reason: input.reason.trim(),
      actor: staff.name,
      timestamp,
      automatic: false,
    };
    recordEvent(
      db,
      app,
      input.outcome === "APPROVED"
        ? "Application approved"
        : "Application rejected",
      staff.name,
      timestamp,
      input.reason.trim(),
    );
    if (input.outcome === "APPROVED") payout(db, app, timestamp);
    this.save(db);
    return app;
  }
  async getDisbursements(): Promise<Disbursement[]> {
    this.staff();
    return this.read()
      .applications.flatMap((app) =>
        app.disbursement ? [app.disbursement] : [],
      )
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  }
  async getOverview(range: DateRange) {
    this.staff();
    return buildOverview(this.read(), range);
  }
}
