package com.loanorigination.workflow;

import io.camunda.client.CamundaClient;
import io.camunda.client.api.worker.JobWorker;
import java.net.URI;
import java.util.Map;
import java.util.UUID;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

@Configuration(proxyBeanMethods = false)
public class LoanWorkflowWorkers {

    private static final long AUTO_APPROVAL_LIMIT_XAF = 100_000;
    private static final String WORKFLOW_ACTOR = "Loan Workflow";

    @Bean(destroyMethod = "close")
    @ConditionalOnProperty(name = "loan.workflow.workers-enabled", havingValue = "true", matchIfMissing = true)
    CamundaClient loanCamundaClient(@Value("${loan.camunda.rest-url}") String restUrl, @Value("${loan.camunda.grpc-url}") String grpcUrl) {
        return CamundaClient.newClientBuilder()
                .restAddress(URI.create(restUrl))
                .grpcAddress(URI.create(grpcUrl))
                .preferRestOverGrpc(false)
                .build();
    }

    @Bean(destroyMethod = "close")
    @ConditionalOnProperty(name = "loan.workflow.workers-enabled", havingValue = "true", matchIfMissing = true)
    JobWorker creditAssessmentWorker(
            CamundaClient camunda, JdbcClient jdbc,
            PlatformTransactionManager transactionManager) {

        var transaction = new TransactionTemplate(transactionManager);

        return camunda.newWorker()
                .jobType("loan-credit-assessment")
                .handler((client, job) -> {
                    UUID applicationId = applicationId(job.getVariablesAsMap());
                    boolean autoApprove = transaction.execute(
                            status -> assess(jdbc, applicationId));

                    client.newCompleteCommand(job.getKey())
                            .variables(Map.of("autoApprove", autoApprove))
                            .send()
                            .join();
                })
                .open();
    }

    @Bean(destroyMethod = "close")
    @ConditionalOnProperty(name = "loan.workflow.workers-enabled", havingValue = "true", matchIfMissing = true)
    JobWorker automaticApprovalWorker(
            CamundaClient camunda, JdbcClient jdbc,
            PlatformTransactionManager transactionManager) {

        var transaction = new TransactionTemplate(transactionManager);

        return camunda.newWorker()
                .jobType("loan-auto-approval")
                .handler((client, job) -> {
                    UUID applicationId = applicationId(job.getVariablesAsMap());
                    transaction.executeWithoutResult(
                            status -> approve(jdbc, applicationId));

                    client.newCompleteCommand(job.getKey()).send().join();
                })
                .open();
    }

    @Bean(destroyMethod = "close")
    @ConditionalOnProperty(name = "loan.workflow.workers-enabled", havingValue = "true", matchIfMissing = true)
    JobWorker managerDecisionWorker(
            CamundaClient camunda, JdbcClient jdbc,
            PlatformTransactionManager transactionManager) {

        var transaction = new TransactionTemplate(transactionManager);

        return camunda.newWorker()
                .jobType("loan-record-manager-decision")
                .handler((client, job) -> {
                    Map<String, Object> variables = job.getVariablesAsMap();
                    UUID applicationId = applicationId(variables);
                    String decision = requiredText(variables, "managerDecision", 8);
                    String reviewer = requiredText(variables, "managerReviewer", 160);
                    String reason = requiredText(variables, "managerReason", 1000);

                    String nextStatus = switch (decision) {
                        case "APPROVE" -> "APPROVED";
                        case "REJECT" -> "REJECTED";
                        default -> throw new IllegalArgumentException(
                                "managerDecision must be APPROVE or REJECT");
                    };

                    transaction.executeWithoutResult(status ->
                            recordManagerDecision(jdbc, applicationId, nextStatus, reviewer, reason));

                    client.newCompleteCommand(job.getKey()).send().join();
                })
                .open();
    }

    boolean assess(JdbcClient jdbc, UUID applicationId) {
        IntakeState application = lockApplication(jdbc, applicationId);

        return switch (application.status()) {
            case "RECEIVED" -> {
                boolean withinLimit = application.amountXaf() <= AUTO_APPROVAL_LIMIT_XAF;
                boolean eligible = withinLimit && application.incomeDocumentationComplete();
                String assessmentDetails = "Income documentation is complete and the requested amount is within the automatic approval limit.";
                if (!application.incomeDocumentationComplete()) {
                    assessmentDetails = "Referred for manager review. Income documentation is incomplete or unverified.";
                    if (!withinLimit) {
                        assessmentDetails += " Requested amount also exceeds 100,000 XAF.";
                    }
                } else if (!withinLimit) {
                    assessmentDetails = "Referred for manager review. Requested amount exceeds 100,000 XAF.";
                }
                String nextStatus = eligible
                        ? "ELIGIBLE_FOR_AUTO_APPROVAL"
                        : "AWAITING_MANAGER_REVIEW";

                updateStatus(jdbc, applicationId, nextStatus);
                audit(jdbc, applicationId, "CREDIT_ASSESSMENT_COMPLETED", WORKFLOW_ACTOR,
                        assessmentDetails);
                yield eligible;
            }
            case "ELIGIBLE_FOR_AUTO_APPROVAL" -> true;
            case "AWAITING_MANAGER_REVIEW", "REJECTED" -> false;
            case "APPROVED" -> jdbc.sql("""
                    SELECT EXISTS (
                        SELECT 1 FROM loan_audit_events
                        WHERE application_id = :id AND event_type = 'APPLICATION_AUTO_APPROVED'
                    )
                    """)
                    .param("id", applicationId)
                    .query(Boolean.class)
                    .single();
            default -> throw new IllegalStateException(
                    "Cannot assess an application with status " + application.status());
        };
    }

    void approve(JdbcClient jdbc, UUID applicationId) {
        IntakeState application = lockApplication(jdbc, applicationId);

        if ("APPROVED".equals(application.status())
                && application.amountXaf() <= AUTO_APPROVAL_LIMIT_XAF) {
            return;
        }

        if (!"ELIGIBLE_FOR_AUTO_APPROVAL".equals(application.status())) {
            throw new IllegalStateException(
                    "Application is not eligible for automatic approval: " + applicationId);
        }

        updateStatus(jdbc, applicationId, "APPROVED");
        audit(jdbc, applicationId, "APPLICATION_AUTO_APPROVED", WORKFLOW_ACTOR,
                "Automatically approved under the 100,000 XAF routing rule.");
    }

    void recordManagerDecision(
            JdbcClient jdbc, UUID applicationId, String nextStatus,
            String reviewer, String reason) {

        IntakeState application = lockApplication(jdbc, applicationId);
        String eventType = "APPROVED".equals(nextStatus)
                ? "APPLICATION_MANAGER_APPROVED"
                : "APPLICATION_MANAGER_REJECTED";

        if (nextStatus.equals(application.status())) {
            boolean alreadyRecorded = jdbc.sql("""
                    SELECT EXISTS (
                        SELECT 1 FROM loan_audit_events
                        WHERE application_id = :id AND event_type = :eventType
                          AND actor = :reviewer AND details = :reason
                    )
                    """)
                    .param("id", applicationId)
                    .param("eventType", eventType)
                    .param("reviewer", reviewer)
                    .param("reason", reason)
                    .query(Boolean.class)
                    .single();

            if (alreadyRecorded) {
                return;
            }
        }

        if (!"AWAITING_MANAGER_REVIEW".equals(application.status())) {
            throw new IllegalStateException(
                    "Application is not awaiting manager review: " + applicationId);
        }

        var authorized = jdbc.sql("SELECT outcome, reviewer_name, reason FROM loan_manager_decisions WHERE application_id = :id")
                .param("id", applicationId).query((row, index) -> new DecisionAuthorization(row.getString("outcome"), row.getString("reviewer_name"), row.getString("reason"))).optional();
        boolean authenticatedIntake = jdbc.sql("SELECT submitted_by_subject IS NOT NULL FROM loan_applications WHERE id = :id")
                .param("id", applicationId).query(Boolean.class).single();
        if (authorized.isEmpty() && authenticatedIntake) throw new IllegalStateException("A staff decision reservation is required for this application.");
        if (authorized.isPresent()) {
            var claim = authorized.get();
            if (!claim.reviewer().equals(reviewer) || !claim.reason().equals(reason)
                    || !claim.outcome().equals("APPROVED".equals(nextStatus) ? "APPROVE" : "REJECT"))
                throw new IllegalStateException("Workflow decision variables do not match the authorized staff request.");
        }

        updateStatus(jdbc, applicationId, nextStatus);
        audit(jdbc, applicationId, eventType, reviewer, reason);
        jdbc.sql("UPDATE loan_manager_decisions SET submission_state = 'RECORDED' WHERE application_id = :id")
                .param("id", applicationId).update();
    }

    private IntakeState lockApplication(JdbcClient jdbc, UUID applicationId) {
        return jdbc.sql("""
                SELECT amount_xaf, status, income_documentation_complete
                FROM loan_applications
                WHERE id = :id
                FOR UPDATE
                """)
                .param("id", applicationId)
                .query((row, index) -> new IntakeState(
                        row.getLong("amount_xaf"), row.getString("status"),
                        row.getBoolean("income_documentation_complete")))
                .optional()
                .orElseThrow(() -> new IllegalArgumentException(
                        "Loan application not found: " + applicationId));
    }

    private void updateStatus(JdbcClient jdbc, UUID applicationId, String status) {
        jdbc.sql("UPDATE loan_applications SET status = :status, row_version = row_version + 1 WHERE id = :id")
                .param("status", status)
                .param("id", applicationId)
                .update();
    }

    private void audit(
            JdbcClient jdbc, UUID applicationId, String eventType, String actor, String details) {

        jdbc.sql("""
                INSERT INTO loan_audit_events (application_id, event_type, actor, details)
                VALUES (:id, :eventType, :actor, :details)
                """)
                .param("id", applicationId)
                .param("eventType", eventType)
                .param("actor", actor)
                .param("details", details)
                .update();
    }

    private UUID applicationId(Map<String, Object> variables) {
        return UUID.fromString(requiredText(variables, "applicationId", 36));
    }

    private String requiredText(Map<String, Object> variables, String key, int maxLength) {
        if (variables.get(key) instanceof String text) {
            String trimmed = text.strip();
            if (!trimmed.isEmpty() && trimmed.length() <= maxLength) {
                return trimmed;
            }
        }

        throw new IllegalArgumentException(
                key + " must contain between 1 and " + maxLength + " characters");
    }

    @Bean(destroyMethod = "close")
    @ConditionalOnProperty(name = "loan.workflow.workers-enabled", havingValue = "true", matchIfMissing = true)
    JobWorker simulatedDisbursementWorker(
            CamundaClient camunda, JdbcClient jdbc,
            PlatformTransactionManager transactionManager) {

        var transaction = new TransactionTemplate(transactionManager);

        return camunda.newWorker()
                .jobType("loan-simulate-disbursement")
                .handler((client, job) -> {
                    UUID applicationId = applicationId(job.getVariablesAsMap());
                    transaction.executeWithoutResult(
                            status -> recordDisbursement(jdbc, applicationId));
                    client.newCompleteCommand(job.getKey()).send().join();
                })
                .open();
    }

    void recordDisbursement(JdbcClient jdbc, UUID applicationId) {
        IntakeState application = lockApplication(jdbc, applicationId);
        if (!"APPROVED".equals(application.status())) {
            throw new IllegalStateException(
                    "Disbursement requires an approved application: " + applicationId);
        }

        String reference = "SIM-" + applicationId.toString().replace("-", "");
        int inserted = jdbc.sql("""
                INSERT INTO loan_disbursements (
                    application_id, disbursement_reference, amount_xaf
                )
                VALUES (:id, :reference, :amount)
                ON CONFLICT (application_id) DO NOTHING
                """)
                .param("id", applicationId)
                .param("reference", reference)
                .param("amount", application.amountXaf())
                .update();

        if (inserted == 1) {
            audit(jdbc, applicationId, "DISBURSEMENT_SIMULATED", WORKFLOW_ACTOR,
                    "Recorded simulated payout " + reference
                            + " for " + application.amountXaf() + " XAF.");
        }
    }

    private record IntakeState(long amountXaf, String status, boolean incomeDocumentationComplete) {}
    private record DecisionAuthorization(String outcome, String reviewer, String reason) {}
}




