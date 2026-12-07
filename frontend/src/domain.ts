export type Role = "LOAN_OFFICER" | "BRANCH_MANAGER" | "AUDITOR";
export type Status =
  | "ASSESSMENT_PENDING"
  | "AUTO_APPROVAL_PENDING"
  | "IN_REVIEW"
  | "APPROVED"
  | "REJECTED";
export interface Staff {
  id: string;
  name: string;
  role: Role;
  branch: string;
}
export interface ApplicationInput {
  applicantName: string;
  branch: string;
  amount: number;
  termMonths: number;
  purpose: string;
  incomeDocumentationComplete?: boolean;
  previewFlag?: boolean;
}
export interface Assessment {
  outcome: "PENDING" | "PASS" | "FLAGGED" | "FAIL";
  flags: string[];
  assessedAt?: string;
  referralReason?: string;
}
export interface AuditEvent {
  id: string;
  applicationId: string;
  reference: string;
  actor: string;
  action: string;
  timestamp: string;
  reason?: string;
}
export interface Decision {
  outcome: "APPROVED" | "REJECTED";
  reason: string;
  actor: string;
  timestamp: string;
  automatic: boolean;
}
export interface Disbursement {
  id: string;
  payoutReference: string;
  applicationId: string;
  applicationReference: string;
  applicantName: string;
  amount: number;
  timestamp: string;
  simulated: true;
}
export interface LoanApplication extends ApplicationInput {
  backendStatus?: string;
  submittedBySubject?: string;
  workflowStart?: {
    state:
      | "QUEUED"
      | "STARTING"
      | "STARTED"
      | "UNCONFIRMED"
      | "LEGACY_NO_START_RECORD";
    attempts: number;
    processInstanceKey?: string;
    requestedAt?: string;
    claimedAt?: string;
    dispatchedAt?: string;
    nextAttemptAt?: string;
  };
  decisionSubmission?: {
    state: "SUBMITTING" | "ACCEPTED" | "UNCONFIRMED" | "STALE" | "RECORDED";
    requestedAt: string;
    reviewerSubject: string;
  };
  id: string;
  reference: string;
  status: Status;
  submittedBy: string;
  submittedAt: string;
  assessment: Assessment;
  decision?: Decision;
  disbursement?: Disbursement;
  taskId?: string;
  assignedTo?: string;
  version: number;
}
export interface ReviewTask {
  id: string;
  application: LoanApplication;
  assignedTo: string;
  referralReason: string;
}
export interface ApplicationQuery {
  search?: string;
  status?: Status | "";
  branch?: string;
  from?: string;
  to?: string;
  page: number;
  pageSize: number;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
export interface DateRange {
  branch?: string;
  from: string;
  to: string;
}
export interface Overview {
  received: number;
  awaitingReview: number;
  approved: number;
  rejected: number;
  disbursements: number;
  requestedAmount: number;
  disbursedAmount: number;
  statuses: { status: Status; count: number }[];
  volume: {
    date: string;
    received: number;
    approved: number;
    rejected: number;
  }[];
  recentApplications: LoanApplication[];
  activity: AuditEvent[];
}
export interface LoanService {
  getBranches(): Promise<string[]>;
  getApplications(query: ApplicationQuery): Promise<Page<LoanApplication>>;
  getApplication(id: string): Promise<LoanApplication>;
  createApplication(
    input: ApplicationInput,
    idempotencyKey: string,
  ): Promise<LoanApplication>;
  getAssessment(id: string): Promise<Assessment>;
  getAudit(id: string): Promise<AuditEvent[]>;
  getTasks(): Promise<ReviewTask[]>;
  decide(
    taskId: string,
    input: {
      outcome: "APPROVED" | "REJECTED";
      reason: string;
      version: number;
    },
  ): Promise<LoanApplication>;
  getDisbursements(): Promise<Disbursement[]>;
  getOverview(range: DateRange): Promise<Overview>;
}
export class ServiceError extends Error {
  constructor(
    message: string,
    public status = 500,
    public fieldErrors?: Record<string, string>,
  ) {
    super(message);
    this.name = "ServiceError";
  }
}
export const roleLabels: Record<Role, string> = {
  LOAN_OFFICER: "Loan Officer",
  BRANCH_MANAGER: "Branch Manager",
  AUDITOR: "Auditor",
};
export const statusLabels: Record<Status, string> = {
  ASSESSMENT_PENDING: "Assessment pending",
  AUTO_APPROVAL_PENDING: "Automatic approval pending",
  IN_REVIEW: "Awaiting review",
  APPROVED: "Approved",
  REJECTED: "Rejected",
};
export const branches = [
  "Buea Branch",
  "Douala Branch",
  "Bamenda Branch",
  "Yaoundé Branch",
  "Limbe Branch",
];
export const formatMoney = (value: number) =>
  `${new Intl.NumberFormat("en-CM", { maximumFractionDigits: 0 }).format(value)} XAF`;
export const formatDate = (value: string, withTime = false) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Douala",
    day: "2-digit",
    month: "short",
    year: "numeric",
    ...(withTime
      ? ({ hour: "2-digit", minute: "2-digit", hour12: false } as const)
      : {}),
  }).format(new Date(value));
export const dateKey = (value: string | Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Douala",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(value));
export const today = () => dateKey(new Date());
export function rangeFor(days: number): DateRange {
  const end = new Date(`${today()}T12:00:00+01:00`);
  end.setUTCDate(end.getUTCDate() - days + 1);
  return { from: days === 0 ? "" : dateKey(end), to: today() };
}
export const inRange = (timestamp: string, range: DateRange) =>
  (!range.from || dateKey(timestamp) >= range.from) &&
  (!range.to || dateKey(timestamp) <= range.to);
export function validateApplication(input: ApplicationInput) {
  const errors: Record<string, string> = {};
  if (!input.applicantName.trim())
    errors.applicantName = "Enter the applicant’s full name.";
  if (!input.branch) errors.branch = "Select a branch.";
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0)
    errors.amount = "Enter a positive whole amount in XAF.";
  if (
    !Number.isSafeInteger(input.termMonths) ||
    input.termMonths <= 0 ||
    input.termMonths > 120
  )
    errors.termMonths = "Enter a whole repayment term from 1 to 120 months.";
  if (!input.purpose.trim())
    errors.purpose = "Describe the purpose of the loan.";
  if (typeof input.incomeDocumentationComplete !== "boolean")
    errors.incomeDocumentationComplete =
      "Select whether income documentation is complete and verified.";
  if (input.applicantName.length > 150)
    errors.applicantName = "Use no more than 150 characters.";
  if (input.purpose.length > 500)
    errors.purpose = "Use no more than 500 characters.";
  return errors;
}
