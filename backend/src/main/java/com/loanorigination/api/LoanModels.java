package com.loanorigination.api;

import java.time.OffsetDateTime;
import java.util.List;
import java.util.UUID;

public final class LoanModels {
    private LoanModels() {}
    public record Assessment(String outcome, List<String> flags, OffsetDateTime assessedAt, String referralReason) {}
    public record Decision(String outcome, String actor, String reason, OffsetDateTime timestamp, boolean automatic, String reviewerSubject) {}
    public record Disbursement(String id, String payoutReference, UUID applicationId, String applicationReference,
                               String applicantName, long amount, OffsetDateTime timestamp, boolean simulated) {}
    public record WorkflowStart(String state, int attempts, String processInstanceKey, OffsetDateTime requestedAt,
                                OffsetDateTime claimedAt, OffsetDateTime dispatchedAt, OffsetDateTime nextAttemptAt) {}
    public record DecisionSubmission(String state, OffsetDateTime requestedAt, String reviewerSubject) {}
    public record Application(UUID id, String applicationReference, String applicantName, String branch, long amountXaf,
                              int repaymentTermMonths, String purpose, String status, OffsetDateTime submittedAt,
                              Boolean incomeDocumentationComplete, String submittedBy, String submittedBySubject,
                              Assessment assessment, Decision decision, Disbursement disbursement,
                              WorkflowStart workflowStart, DecisionSubmission decisionSubmission, long version) {}
    public record AuditEvent(String id, String eventType, String actor, String details, OffsetDateTime occurredAt) {}
    public record Detail(Application application, List<AuditEvent> auditHistory) {}
    public record Page<T>(List<T> items, long total, int page, int pageSize) {}
    public record ReviewTask(String id, Application application, String assignedTo, String referralReason) {}
    public record StatusCount(String status, long count) {}
    public record Volume(String date, long received, long approved, long rejected) {}
    public record Activity(String id, UUID applicationId, String reference, String actor, String action, OffsetDateTime timestamp, String reason) {}
    public record Overview(long received, long awaitingReview, long approved, long rejected, long disbursements,
                           long requestedAmount, long disbursedAmount, List<StatusCount> statuses, List<Volume> volume,
                           List<Application> recentApplications, List<Activity> activity) {}
}
