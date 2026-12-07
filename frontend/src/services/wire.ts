import { ServiceError } from "../domain";
import type {
  Assessment,
  AuditEvent,
  Decision,
  Disbursement,
  LoanApplication,
  Status,
} from "../domain";

/** Existing Spring Boot intake DTO, extended with the proposed workflow fields. */
export interface ApiApplication {
  id: string;
  applicationReference: string;
  applicantName: string;
  branch: string;
  amountXaf: number;
  repaymentTermMonths: number;
  purpose: string;
  status:
    | Status
    | "RECEIVED"
    | "ELIGIBLE_FOR_AUTO_APPROVAL"
    | "AWAITING_MANAGER_REVIEW";
  incomeDocumentationComplete?: boolean;
  submittedBySubject?: string;
  workflowStart?: LoanApplication["workflowStart"];
  decisionSubmission?: LoanApplication["decisionSubmission"];
  submittedAt: string;
  submittedBy?: string;
  assessment?: Assessment;
  decision?: Decision;
  disbursement?: Disbursement;
  taskId?: string;
  assignedTo?: string;
  version?: number;
}
export interface ApiAuditEvent {
  id?: string;
  eventType: string;
  actor: string;
  details: string;
  occurredAt: string;
}
export interface ApiApplicationDetail {
  application: ApiApplication;
  auditHistory: ApiAuditEvent[];
}

export function mapStatus(status: string): Status {
  const aliases: Record<string, Status> = {
    RECEIVED: "ASSESSMENT_PENDING",
    ELIGIBLE_FOR_AUTO_APPROVAL: "AUTO_APPROVAL_PENDING",
    AWAITING_MANAGER_REVIEW: "IN_REVIEW",
  };
  const value = aliases[status] || status;
  if (
    ![
      "ASSESSMENT_PENDING",
      "AUTO_APPROVAL_PENDING",
      "IN_REVIEW",
      "APPROVED",
      "REJECTED",
    ].includes(value)
  )
    throw new ServiceError(
      `The lending service returned an unsupported application status: ${status}.`,
      502,
    );
  return value as Status;
}
export function apiStatus(status: Status | "") {
  return {
    ASSESSMENT_PENDING: "RECEIVED",
    AUTO_APPROVAL_PENDING: "ELIGIBLE_FOR_AUTO_APPROVAL",
    IN_REVIEW: "AWAITING_MANAGER_REVIEW",
    APPROVED: "APPROVED",
    REJECTED: "REJECTED",
    "": "",
  }[status];
}
export function mapApplication(
  record: ApiApplication,
  audit: ApiAuditEvent[] = [],
): LoanApplication {
  if (
    !record ||
    typeof record.id !== "string" ||
    typeof record.applicationReference !== "string" ||
    !Number.isSafeInteger(record.amountXaf) ||
    !Number.isSafeInteger(record.repaymentTermMonths) ||
    !record.submittedAt
  ) {
    throw new ServiceError(
      "The lending service returned an incompatible application response. See API-CONTRACT.md for the expected Spring Boot DTO.",
      502,
    );
  }
  const status = mapStatus(record.status);
  return {
    id: record.id,
    reference: record.applicationReference,
    applicantName: record.applicantName,
    branch: record.branch,
    amount: record.amountXaf,
    termMonths: record.repaymentTermMonths,
    purpose: record.purpose,
    status,
    backendStatus: record.status,
    incomeDocumentationComplete: record.incomeDocumentationComplete,
    submittedBySubject: record.submittedBySubject,
    workflowStart: record.workflowStart,
    decisionSubmission: record.decisionSubmission,
    submittedAt: record.submittedAt,
    submittedBy:
      record.submittedBy ||
      audit.find((event) => event.eventType === "APPLICATION_RECEIVED")
        ?.actor ||
      "Not provided by service",
    assessment: record.assessment || { outcome: "PENDING", flags: [] },
    decision: record.decision,
    disbursement: record.disbursement,
    taskId: record.taskId,
    assignedTo: record.assignedTo,
    version: record.version ?? 0,
  };
}
export function mapAudit(detail: ApiApplicationDetail): AuditEvent[] {
  if (!Array.isArray(detail.auditHistory))
    throw new ServiceError(
      "The lending service did not return auditHistory for this application.",
      502,
    );
  const actions: Record<string, string> = {
    APPLICATION_RECEIVED: "Application submitted",
    CREDIT_ASSESSMENT_COMPLETED: "Credit assessment completed",
    REFERRED_TO_MANAGER: "Referred for Branch Manager Review",
    APPLICATION_APPROVED: "Application approved",
    APPLICATION_AUTO_APPROVED: "Application automatically approved",
    APPLICATION_MANAGER_APPROVED: "Application approved",
    APPLICATION_MANAGER_REJECTED: "Application rejected",
    APPLICATION_REJECTED: "Application rejected",
    DISBURSEMENT_SIMULATED: "Simulated disbursement recorded",
  };
  return detail.auditHistory.map((event, index) => ({
    id:
      event.id ||
      `${detail.application.id}:${event.occurredAt}:${index}:${event.eventType}`,
    applicationId: detail.application.id,
    reference: detail.application.applicationReference,
    actor: event.actor,
    action:
      actions[event.eventType] ||
      event.eventType.replaceAll("_", " ").toLowerCase(),
    reason: event.details,
    timestamp: event.occurredAt,
  }));
}
