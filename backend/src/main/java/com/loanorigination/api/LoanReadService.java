package com.loanorigination.api;

import static com.loanorigination.api.LoanModels.*;

import com.loanorigination.security.StaffPrincipal;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class LoanReadService {
    public static final ZoneId DOUALA = ZoneId.of("Africa/Douala");
    private final JdbcClient jdbc;
    public LoanReadService(JdbcClient jdbc) { this.jdbc = jdbc; }

    private static final String DETAIL_SQL = """
        SELECT a.*, s.application_id AS start_id, s.dispatch_state, s.attempts, s.process_instance_key,
               s.requested_at AS start_requested_at, s.claimed_at, s.dispatched_at,
               CASE WHEN s.next_attempt_at = 'infinity'::timestamptz THEN NULL ELSE s.next_attempt_at END AS next_attempt_at,
               m.submission_state, m.requested_at AS decision_requested_at, m.reviewer_subject,
               d.disbursement_reference, d.amount_xaf AS payout_amount, d.recorded_at
        FROM loan_applications a
        LEFT JOIN loan_workflow_starts s ON s.application_id = a.id
        LEFT JOIN loan_manager_decisions m ON m.application_id = a.id
        LEFT JOIN loan_disbursements d ON d.application_id = a.id
        WHERE a.id = :id
        """;

    public Detail detail(UUID id, StaffPrincipal staff) {
        List<AuditEvent> events = jdbc.sql("""
            SELECT id, event_type, actor, details, occurred_at FROM loan_audit_events
            WHERE application_id = :id ORDER BY occurred_at, id
            """).param("id", id).query((row, index) -> new AuditEvent(row.getString("id"), row.getString("event_type"),
                    row.getString("actor"), row.getString("details"), row.getObject("occurred_at", OffsetDateTime.class))).list();
        Application application = jdbc.sql(DETAIL_SQL).param("id", id).query((row, index) -> mapApplication(row, events))
                .optional().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Loan application not found."));
        staff.requireBranch(application.branch());
        return new Detail(application, events);
    }

    private Application mapApplication(ResultSet row, List<AuditEvent> events) throws SQLException {
        UUID id = row.getObject("id", UUID.class);
        Boolean complete = row.getObject("income_documentation_complete", Boolean.class);
        AuditEvent assessed = events.stream().filter(event -> event.eventType().equals("CREDIT_ASSESSMENT_COMPLETED")).reduce((a, b) -> b).orElse(null);
        boolean flagged = Boolean.FALSE.equals(complete) || complete == null && assessed != null && assessed.details() != null
                && (assessed.details().toLowerCase().contains("incomplete") || assessed.details().toLowerCase().contains("unverified"));
        String referral = assessed != null && (flagged || row.getLong("amount_xaf") > 100000) ? assessed.details() : null;
        Assessment assessment = new Assessment(assessed == null ? "PENDING" : flagged ? "FLAGGED" : "PASS",
                assessed != null && flagged ? List.of("Income documentation is incomplete or unverified") : List.of(),
                assessed == null ? null : assessed.occurredAt(), referral);
        AuditEvent decisionEvent = events.stream().filter(event -> List.of("APPLICATION_AUTO_APPROVED", "APPLICATION_MANAGER_APPROVED", "APPLICATION_MANAGER_REJECTED").contains(event.eventType())).reduce((a, b) -> b).orElse(null);
        Decision decision = decisionEvent == null ? null : new Decision(decisionEvent.eventType().endsWith("REJECTED") ? "REJECTED" : "APPROVED",
                decisionEvent.actor(), decisionEvent.details(), decisionEvent.occurredAt(), decisionEvent.eventType().equals("APPLICATION_AUTO_APPROVED"), row.getString("reviewer_subject"));
        Disbursement payout = row.getString("disbursement_reference") == null ? null : new Disbursement(id.toString(),
                row.getString("disbursement_reference"), id, row.getString("application_reference"), row.getString("applicant_name"),
                row.getLong("payout_amount"), row.getObject("recorded_at", OffsetDateTime.class), true);
        WorkflowStart workflow = row.getObject("start_id") == null
                ? new WorkflowStart("LEGACY_NO_START_RECORD", 0, null, null, null, null, null)
                : new WorkflowStart(row.getObject("dispatched_at") != null && row.getString("process_instance_key") != null ? "STARTED" : row.getString("dispatch_state"), row.getInt("attempts"), row.getString("process_instance_key"),
                    row.getObject("start_requested_at", OffsetDateTime.class), row.getObject("claimed_at", OffsetDateTime.class),
                    row.getObject("dispatched_at", OffsetDateTime.class), row.getObject("next_attempt_at", OffsetDateTime.class));
        DecisionSubmission submission = row.getString("submission_state") == null ? null : new DecisionSubmission(row.getString("submission_state"), row.getObject("decision_requested_at", OffsetDateTime.class), row.getString("reviewer_subject"));
        String submitter = row.getString("submitted_by_name");
        if (submitter == null) submitter = events.stream().filter(event -> event.eventType().equals("APPLICATION_RECEIVED")).map(AuditEvent::actor).findFirst().orElse("Not recorded (legacy)");
        return new Application(id, row.getString("application_reference"), row.getString("applicant_name"), row.getString("branch"),
                row.getLong("amount_xaf"), row.getInt("repayment_term_months"), row.getString("purpose"), row.getString("status"),
                row.getObject("submitted_at", OffsetDateTime.class), complete, submitter, row.getString("submitted_by_subject"),
                assessment, decision, payout, workflow, submission, row.getLong("row_version"));
    }

    public List<String> branches(StaffPrincipal staff) {
        if (!staff.auditor()) { staff.requireBranch(staff.branch()); return List.of(staff.branch()); }
        return jdbc.sql("SELECT DISTINCT branch FROM loan_applications ORDER BY branch").query(String.class).list();
    }

    private record Query(String where, Map<String, Object> params) {}
    private Query query(StaffPrincipal staff, String search, String status, String branch, String from, String to) {
        var sql = new StringBuilder(" WHERE 1=1");
        Map<String, Object> params = new LinkedHashMap<>();
        if (!staff.auditor()) {
            if (staff.branch() == null || staff.branch().isBlank()) StaffPrincipal.forbidden("Your staff account has no authorized branch.");
            sql.append(" AND branch = :scopeBranch"); params.put("scopeBranch", staff.branch());
        }
        if (branch != null && !branch.isBlank()) { staff.requireBranch(branch); sql.append(" AND branch = :branch"); params.put("branch", branch); }
        if (status != null && !status.isBlank()) {
            if (!List.of("RECEIVED", "ELIGIBLE_FOR_AUTO_APPROVAL", "AWAITING_MANAGER_REVIEW", "APPROVED", "REJECTED").contains(status)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown application status filter.");
            sql.append(" AND status = :status"); params.put("status", status);
        }
        if (search != null && !search.isBlank()) {
            sql.append(" AND (applicant_name ILIKE :search ESCAPE '\\' OR application_reference ILIKE :search ESCAPE '\\')");
            params.put("search", "%" + search.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%");
        }
        LocalDate start = from == null || from.isBlank() ? null : LocalDate.parse(from);
        LocalDate end = to == null || to.isBlank() ? null : LocalDate.parse(to);
        if (start != null && end != null && start.isAfter(end)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The end date must be on or after the start date.");
        if (start != null) { sql.append(" AND submitted_at >= :from"); params.put("from", start.atStartOfDay(DOUALA).toOffsetDateTime()); }
        if (end != null) { sql.append(" AND submitted_at < :until"); params.put("until", end.plusDays(1).atStartOfDay(DOUALA).toOffsetDateTime()); }
        return new Query(sql.toString(), params);
    }

    public Page<Application> applications(StaffPrincipal staff, String search, String status, String branch, String from, String to, int page, int pageSize) {
        if (page < 1 || pageSize < 1 || pageSize > 100) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Use page >= 1 and pageSize between 1 and 100.");
        Query query = query(staff, search, status, branch, from, to);
        long total = jdbc.sql("SELECT COUNT(*) FROM loan_applications" + query.where()).params(query.params()).query(Long.class).single();
        List<UUID> ids = jdbc.sql("SELECT id FROM loan_applications" + query.where() + " ORDER BY submitted_at DESC, id LIMIT :limit OFFSET :offset")
                .params(query.params()).param("limit", pageSize).param("offset", ((long) page - 1) * pageSize).query(UUID.class).list();
        return new Page<>(ids.stream().map(id -> detail(id, staff).application()).toList(), total, page, pageSize);
    }

    public List<Disbursement> disbursements(StaffPrincipal staff) {
        String where = staff.auditor() ? "" : " WHERE a.branch = :branch";
        if (!staff.auditor() && (staff.branch() == null || staff.branch().isBlank())) StaffPrincipal.forbidden("Your staff account has no authorized branch.");
        var statement = jdbc.sql("""
            SELECT a.id, a.application_reference, a.applicant_name, d.* FROM loan_disbursements d
            JOIN loan_applications a ON a.id = d.application_id
            """ + where + " ORDER BY d.recorded_at DESC, a.id");
        if (!staff.auditor()) statement = statement.param("branch", staff.branch());
        return statement.query((row, index) -> new Disbursement(row.getString("id"), row.getString("disbursement_reference"),
                row.getObject("application_id", UUID.class), row.getString("application_reference"), row.getString("applicant_name"),
                row.getLong("amount_xaf"), row.getObject("recorded_at", OffsetDateTime.class), true)).list();
    }

    public Overview overview(StaffPrincipal staff, String from, String to, String branch) {
        Query query = query(staff, null, null, branch, from, to);
        var details = jdbc.sql("SELECT id FROM loan_applications" + query.where() + " ORDER BY submitted_at DESC, id").params(query.params())
                .query(UUID.class).list().stream().map(id -> detail(id, staff)).toList();
        List<Application> apps = details.stream().map(Detail::application).toList();
        List<String> states = List.of("RECEIVED", "ELIGIBLE_FOR_AUTO_APPROVAL", "AWAITING_MANAGER_REVIEW", "APPROVED", "REJECTED");
        List<StatusCount> statuses = states.stream().map(state -> new StatusCount(state, apps.stream().filter(app -> app.status().equals(state)).count())).toList();
        LocalDate end = to == null || to.isBlank() ? LocalDate.now(DOUALA) : LocalDate.parse(to);
        LocalDate start = from == null || from.isBlank() ? apps.stream().map(app -> app.submittedAt().atZoneSameInstant(DOUALA).toLocalDate()).min(LocalDate::compareTo).orElse(end) : LocalDate.parse(from);
        long days = ChronoUnit.DAYS.between(start, end) + 1;
        int buckets = (int) Math.min(10, Math.max(1, days));
        List<Volume> volume = new ArrayList<>();
        for (int i = 0; i < buckets; i++) {
            LocalDate a = start.plusDays(i * days / buckets), b = start.plusDays((i + 1) * days / buckets);
            List<Application> group = apps.stream().filter(app -> { LocalDate date = app.submittedAt().atZoneSameInstant(DOUALA).toLocalDate(); return !date.isBefore(a) && date.isBefore(b); }).toList();
            volume.add(new Volume(a.toString(), group.size(), count(group, "APPROVED"), count(group, "REJECTED")));
        }
        List<Activity> activity = details.stream().flatMap(detail -> detail.auditHistory().stream()
                .filter(event -> { LocalDate date = event.occurredAt().atZoneSameInstant(DOUALA).toLocalDate(); return !date.isBefore(start) && !date.isAfter(end); })
                .map(event -> new Activity(event.id(), detail.application().id(), detail.application().applicationReference(), event.actor(), action(event.eventType()), event.occurredAt(), event.details())))
                .sorted(Comparator.comparing(Activity::timestamp).thenComparing(event -> Long.parseLong(event.id())).reversed()).limit(6).toList();
        return new Overview(apps.size(), count(apps, "AWAITING_MANAGER_REVIEW"), count(apps, "APPROVED"), count(apps, "REJECTED"),
                apps.stream().filter(app -> app.disbursement() != null).count(), apps.stream().mapToLong(Application::amountXaf).sum(),
                apps.stream().filter(app -> app.disbursement() != null).mapToLong(app -> app.disbursement().amount()).sum(), statuses, volume, apps.stream().limit(5).toList(), activity);
    }
    private long count(List<Application> apps, String status) { return apps.stream().filter(app -> app.status().equals(status)).count(); }
    public static String action(String type) {
        return switch (type) {
            case "APPLICATION_RECEIVED" -> "Application submitted";
            case "CREDIT_ASSESSMENT_COMPLETED" -> "Credit assessment completed";
            case "APPLICATION_AUTO_APPROVED" -> "Application automatically approved";
            case "APPLICATION_MANAGER_APPROVED" -> "Application approved";
            case "APPLICATION_MANAGER_REJECTED" -> "Application rejected";
            case "DISBURSEMENT_SIMULATED" -> "Simulated disbursement recorded";
            default -> type.replace('_', ' ').toLowerCase();
        };
    }
}
