package com.loanorigination.api;

import com.loanorigination.security.StaffPrincipal;
import com.loanorigination.workflow.CamundaTasks;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

@Service
public class ManagerReviewService {
    private final CamundaTasks camunda;
    private final LoanReadService reads;
    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;
    public ManagerReviewService(CamundaTasks camunda, LoanReadService reads, JdbcClient jdbc, PlatformTransactionManager manager) {
        this.camunda = camunda; this.reads = reads; this.jdbc = jdbc; this.transaction = new TransactionTemplate(manager);
    }

    public List<LoanModels.ReviewTask> tasks(StaffPrincipal staff) {
        staff.requireManager();
        return camunda.active().stream().filter(task -> assigneeAllowed(task, staff)).flatMap(task -> {
            try {
                var app = reads.detail(task.applicationId(), staff).application();
                if (!"AWAITING_MANAGER_REVIEW".equals(app.status()) || app.decisionSubmission() != null || !processMatches(app, task)) return java.util.stream.Stream.empty();
                return java.util.stream.Stream.of(new LoanModels.ReviewTask(task.key(), app, staff.subject(), app.assessment().referralReason()));
            } catch (ResponseStatusException failure) {
                if (List.of(403, 404).contains(failure.getStatusCode().value())) return java.util.stream.Stream.empty();
                throw failure;
            }
        }).toList();
    }

    public LoanModels.Detail decide(String key, String outcome, String reason, long version, StaffPrincipal staff) {
        staff.requireManager();
        if (!List.of("APPROVED", "REJECTED").contains(outcome)) throw new ResponseStatusException(HttpStatus.UNPROCESSABLE_ENTITY, "Select an approval or rejection.");
        CamundaTasks.Task task = camunda.requireReviewable(key);
        if (!assigneeAllowed(task, staff)) StaffPrincipal.forbidden("This task is assigned to another manager.");
        UUID applicationId = task.applicationId();
        String camundaOutcome = "APPROVED".equals(outcome) ? "APPROVE" : "REJECT";
        transaction.executeWithoutResult(status -> {
            jdbc.sql("SELECT id FROM loan_applications WHERE id = :id FOR UPDATE").param("id", applicationId).query(UUID.class).optional()
                    .orElseThrow(() -> new ResponseStatusException(HttpStatus.CONFLICT, "The task does not map to a saved application."));
            var app = reads.detail(applicationId, staff).application();
            if (!processMatches(app, task)) throw new ResponseStatusException(HttpStatus.CONFLICT, "The task belongs to another workflow instance.");
            if (!"AWAITING_MANAGER_REVIEW".equals(app.status()) || app.decisionSubmission() != null || app.version() != version)
                throw new ResponseStatusException(HttpStatus.CONFLICT, "This review has already been submitted or changed. Refresh the saved record.");
            jdbc.sql("""
                INSERT INTO loan_manager_decisions(application_id, task_key, outcome, reviewer_subject, reviewer_name, reason)
                VALUES(:id, :task, :outcome, :subject, :name, :reason)
                """).param("id", applicationId).param("task", key).param("outcome", camundaOutcome)
                    .param("subject", staff.subject()).param("name", staff.name()).param("reason", reason.strip()).update();
        });
        try {
            // The workflow worker, rather than this controller, persists the final lending outcome.
            camunda.complete(task, camundaOutcome, staff.name(), reason.strip());
            jdbc.sql("UPDATE loan_manager_decisions SET submission_state = 'ACCEPTED', acknowledged_at = CURRENT_TIMESTAMP WHERE application_id = :id AND submission_state = 'SUBMITTING'")
                    .param("id", applicationId).update();
        } catch (ResponseStatusException failure) {
            jdbc.sql("UPDATE loan_manager_decisions SET submission_state = :state WHERE application_id = :id AND submission_state = 'SUBMITTING'")
                    .param("state", failure.getStatusCode().value() == 409 ? "STALE" : "UNCONFIRMED").param("id", applicationId).update();
            throw failure;
        }
        return reads.detail(applicationId, staff);
    }
    private boolean processMatches(LoanModels.Application app, CamundaTasks.Task task) {
        return app.workflowStart().processInstanceKey() == null || app.workflowStart().processInstanceKey().equals(task.processInstanceKey());
    }
    private boolean assigneeAllowed(CamundaTasks.Task task, StaffPrincipal staff) {
        return task.assignee() == null || task.assignee().isBlank() || task.assignee().equals(staff.subject()) || task.assignee().equals(staff.username());
    }
}
