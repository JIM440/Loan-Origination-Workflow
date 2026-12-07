package com.loanorigination.workflow;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import tools.jackson.databind.json.JsonMapper;

@SpringBootTest(properties = {
        "spring.datasource.url=${LOAN_TEST_DATABASE_URL:jdbc:postgresql://127.0.0.1:5432/loan_origination_integration_test}",
        "loan.workflow.workers-enabled=false", "loan.workflow.dispatch-enabled=false"
})
class StaffDashboardIntegrationTests {
    @Autowired WebApplicationContext context;
    @Autowired JdbcClient jdbc;
    @Autowired PlatformTransactionManager manager;
    @MockitoBean CamundaTasks tasks;
    @MockitoBean JwtDecoder jwtDecoder;
    private MockMvc mvc;
    private final JsonMapper json = new JsonMapper();
    private final LoanWorkflowWorkers workers = new LoanWorkflowWorkers();
    private TransactionTemplate transaction;

    @BeforeEach void setup() {
        assertFalse(context.containsBean("loanWorkflowStartReconciler"), "Lost-response reconciliation is deferred and must be off by default.");
        assertEquals("loan_origination_integration_test", jdbc.sql("SELECT current_database()").query(String.class).single(), "Refuse to clean a database other than the isolated test database.");
        jdbc.sql("TRUNCATE loan_manager_decisions, loan_intake_requests, loan_workflow_starts, loan_disbursements, loan_audit_events, loan_applications RESTART IDENTITY").update();
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).build();
        transaction = new TransactionTemplate(manager);
        when(tasks.active()).thenReturn(List.of());
    }
    private RequestPostProcessor staff(String role, String branch) {
        return jwt().jwt(token -> token.subject(role + "-subject").claim("name", role.equals("BRANCH_MANAGER") ? "Emmanuel Nfor" : "Nadia Mbarga")
                .claim("preferred_username", role.toLowerCase()).claim("branch", branch).claim("realm_access", Map.of("roles", List.of(role))));
    }
    private RequestPostProcessor officer() { return staff("LOAN_OFFICER", "Buea Branch"); }
    private RequestPostProcessor reviewer() { return staff("BRANCH_MANAGER", "Buea Branch"); }
    private String body(long amount, boolean complete) {
        return """
            {"applicantName":"Nathalie Ekane","branch":"Buea Branch","amountXaf":%d,"repaymentTermMonths":6,
             "purpose":"Retail stock for a provision shop","incomeDocumentationComplete":%s}
            """.formatted(amount, complete);
    }
    private UUID create(long amount, boolean complete) throws Exception {
        String response = mvc.perform(post("/api/loan-applications").with(officer()).contentType("application/json").content(body(amount, complete)))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.application.status").value("RECEIVED"))
                .andExpect(jsonPath("$.application.workflowStart.state").value("QUEUED"))
                .andExpect(jsonPath("$.auditHistory[0].actor").value("Nadia Mbarga")).andReturn().getResponse().getContentAsString();
        return UUID.fromString(json.readTree(response).path("application").path("id").asString());
    }
    private void assess(UUID id) { transaction.executeWithoutResult(status -> workers.assess(jdbc, id)); }
    private void autoApprove(UUID id) { transaction.executeWithoutResult(status -> workers.approve(jdbc, id)); }
    private void payout(UUID id) { transaction.executeWithoutResult(status -> workers.recordDisbursement(jdbc, id)); }
    private long count(String table, UUID id) { return jdbc.sql("SELECT COUNT(*) FROM " + table + " WHERE application_id = :id").param("id", id).query(Long.class).single(); }
    private CamundaTasks.Task task(UUID id) { return new CamundaTasks.Task("12345", "45678", "ManagerReview", "loan-origination", 3, "CREATED", null, id); }

    @Test void intakeIsAtomicAuthenticatedAndIdempotent() throws Exception {
        String key = UUID.randomUUID().toString();
        String first = mvc.perform(post("/api/loan-applications").with(officer()).header("Idempotency-Key", key).contentType("application/json").content(body(75000, true)))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        String id = json.readTree(first).path("application").path("id").asString();
        mvc.perform(post("/api/loan-applications").with(officer()).header("Idempotency-Key", key).contentType("application/json").content(body(75000, true)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.application.id").value(id));
        mvc.perform(post("/api/loan-applications").with(officer()).header("Idempotency-Key", key).contentType("application/json").content(body(85000, false)))
                .andExpect(status().isConflict());
        assertEquals(1, count("loan_workflow_starts", UUID.fromString(id)));
        assertEquals(1, count("loan_audit_events", UUID.fromString(id)));
        assertEquals("LOAN_OFFICER-subject", jdbc.sql("SELECT submitted_by_subject FROM loan_applications WHERE id = :id").param("id", UUID.fromString(id)).query(String.class).single());
    }
    @Test void qualifyingLoanPaysExactlyOnceWithIdempotentWorkerRetries() throws Exception {
        UUID id = create(75000, true);
        assess(id); assess(id); autoApprove(id); autoApprove(id); payout(id); payout(id);
        assertEquals(1, count("loan_disbursements", id));
        assertEquals(4, count("loan_audit_events", id));
        mvc.perform(get("/api/loan-applications/" + id).with(officer()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.application.status").value("APPROVED"))
                .andExpect(jsonPath("$.application.assessment.outcome").value("PASS"))
                .andExpect(jsonPath("$.application.decision.automatic").value(true))
                .andExpect(jsonPath("$.application.disbursement.amount").value(75000))
                .andExpect(jsonPath("$.application.disbursement.simulated").value(true));
    }
    @Test void incompleteDocumentationBelowThresholdStillRequiresReview() throws Exception {
        UUID id = create(85000, false); assess(id);
        mvc.perform(get("/api/loan-applications/" + id).with(officer()))
                .andExpect(jsonPath("$.application.status").value("AWAITING_MANAGER_REVIEW"))
                .andExpect(jsonPath("$.application.assessment.outcome").value("FLAGGED"))
                .andExpect(jsonPath("$.application.assessment.referralReason").isNotEmpty());
        assertEquals(0, count("loan_disbursements", id));
    }
    @Test void managerApprovalUsesAuthenticatedIdentityAndBlocksStaleAndRepeatedRequests() throws Exception {
        UUID id = create(350000, true); assess(id);
        CamundaTasks.Task task = task(id);
        when(tasks.requireReviewable("12345")).thenReturn(task);
        when(tasks.active()).thenReturn(List.of(task));
        mvc.perform(get("/api/manager-tasks").with(reviewer())).andExpect(status().isOk()).andExpect(jsonPath("$[0].application.id").value(id.toString()));
        mvc.perform(post("/api/manager-tasks/12345/decision").with(reviewer()).header("If-Match", "0").contentType("application/json").content("{\"outcome\":\"APPROVED\",\"reason\":\"Income verified\"}"))
                .andExpect(status().isConflict());
        String decision = "{\"outcome\":\"APPROVED\",\"reason\":\"Income verified\",\"reviewer\":\"Untrusted browser name\"}";
        mvc.perform(post("/api/manager-tasks/12345/decision").with(reviewer()).header("If-Match", "1").contentType("application/json").content(decision))
                .andExpect(status().isAccepted()).andExpect(jsonPath("$.application.status").value("AWAITING_MANAGER_REVIEW"))
                .andExpect(jsonPath("$.application.decisionSubmission.state").value("ACCEPTED"));
        verify(tasks).complete(task, "APPROVE", "Emmanuel Nfor", "Income verified");
        mvc.perform(post("/api/manager-tasks/12345/decision").with(reviewer()).header("If-Match", "1").contentType("application/json").content(decision)).andExpect(status().isConflict());
        transaction.executeWithoutResult(status -> workers.recordManagerDecision(jdbc, id, "APPROVED", "Emmanuel Nfor", "Income verified"));
        transaction.executeWithoutResult(status -> workers.recordManagerDecision(jdbc, id, "APPROVED", "Emmanuel Nfor", "Income verified"));
        payout(id); payout(id);
        assertEquals(4, count("loan_audit_events", id)); assertEquals(1, count("loan_disbursements", id));
        mvc.perform(get("/api/loan-applications/" + id).with(reviewer())).andExpect(jsonPath("$.application.decision.reviewerSubject").value("BRANCH_MANAGER-subject"));
    }
    @Test void managerRejectionRecordsReasonButCannotPay() throws Exception {
        UUID id = create(280000, true); assess(id);
        when(tasks.requireReviewable("12345")).thenReturn(task(id));
        mvc.perform(post("/api/manager-tasks/12345/decision").with(reviewer()).header("If-Match", "1").contentType("application/json").content("{\"outcome\":\"REJECTED\",\"reason\":\"Income could not support repayment.\"}"))
                .andExpect(status().isAccepted());
        transaction.executeWithoutResult(status -> workers.recordManagerDecision(jdbc, id, "REJECTED", "Emmanuel Nfor", "Income could not support repayment."));
        assertThrows(IllegalStateException.class, () -> payout(id));
        assertEquals(0, count("loan_disbursements", id));
        mvc.perform(get("/api/loan-applications/" + id).with(reviewer())).andExpect(jsonPath("$.application.decision.outcome").value("REJECTED"))
                .andExpect(jsonPath("$.auditHistory[2].details").value("Income could not support repayment."));
    }
    @Test void newStaffIntakesCannotBeDecidedByUnreservedWorkflowVariables() throws Exception {
        UUID id = create(350000, true); assess(id);
        assertThrows(IllegalStateException.class, () -> transaction.executeWithoutResult(status -> workers.recordManagerDecision(jdbc, id, "APPROVED", "Unverified identity", "Not authorized by the staff API")));
        assertEquals(2, count("loan_audit_events", id));
        assertEquals(0, count("loan_disbursements", id));
    }
    @Test void tokenRolesAndBranchScopesAreEnforcedOnDirectCalls() throws Exception {
        mvc.perform(get("/api/loan-applications")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/loan-applications").with(staff("AUDITOR", "All branches")).contentType("application/json").content(body(75000, true))).andExpect(status().isForbidden());
        mvc.perform(post("/api/manager-tasks/12345/decision").with(staff("AUDITOR", "All branches")).header("If-Match", "1").contentType("application/json").content("{\"outcome\":\"APPROVED\",\"reason\":\"Forbidden\"}"))
                .andExpect(status().isForbidden());
        UUID id = create(350000, true); assess(id);
        mvc.perform(get("/api/loan-applications/" + id).with(staff("LOAN_OFFICER", "Douala Branch"))).andExpect(status().isForbidden());
        mvc.perform(get("/api/loan-applications").param("branch", "Douala Branch").with(officer())).andExpect(status().isForbidden());
        mvc.perform(get("/api/loan-applications/" + id + "/audit").with(staff("AUDITOR", "All branches"))).andExpect(status().isOk());
        when(tasks.requireReviewable("12345")).thenReturn(task(id));
        mvc.perform(post("/api/manager-tasks/12345/decision").with(staff("BRANCH_MANAGER", "Douala Branch")).header("If-Match", "1").contentType("application/json").content("{\"outcome\":\"APPROVED\",\"reason\":\"Wrong branch\"}"))
                .andExpect(status().isForbidden());
        verify(tasks, never()).complete(any(), anyString(), anyString(), anyString());
    }
    @Test void taskMustStillBelongToTheSavedApplicationProcess() throws Exception {
        UUID id = create(350000, true); assess(id);
        jdbc.sql("UPDATE loan_workflow_starts SET process_instance_key = '99999' WHERE application_id = :id").param("id", id).update();
        when(tasks.requireReviewable("12345")).thenReturn(task(id));
        mvc.perform(post("/api/manager-tasks/12345/decision").with(reviewer()).header("If-Match", "1").contentType("application/json").content("{\"outcome\":\"APPROVED\",\"reason\":\"Mismatched process\"}"))
                .andExpect(status().isConflict());
        assertEquals(0, count("loan_manager_decisions", id));
    }
    @Test void listSearchPaginationAndOverviewUsePersistedBranchScopedRecords() throws Exception {
        UUID first = create(75000, true); assess(first); autoApprove(first); payout(first);
        create(85000, false);
        mvc.perform(get("/api/loan-applications").with(officer()).param("search", "Nathalie").param("pageSize", "1"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(2)).andExpect(jsonPath("$.items.length()").value(1));
        mvc.perform(get("/api/overview").with(officer())).andExpect(status().isOk()).andExpect(jsonPath("$.received").value(2))
                .andExpect(jsonPath("$.approved").value(1)).andExpect(jsonPath("$.disbursements").value(1)).andExpect(jsonPath("$.disbursedAmount").value(75000));
        mvc.perform(get("/api/overview").with(officer()).param("from", "2000-01-01").param("to", "2000-01-02"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.received").value(0));
        mvc.perform(get("/api/overview").with(staff("LOAN_OFFICER", "Douala Branch"))).andExpect(jsonPath("$.received").value(0));
    }
    @Test void validationRejectsMissingDocumentationFractionalAmountsAndBlankReasons() throws Exception {
        mvc.perform(post("/api/loan-applications").with(officer()).contentType("application/json").content(body(75000, true).replace("\"incomeDocumentationComplete\":true", "\"incomeDocumentationComplete\":null"))).andExpect(status().isUnprocessableEntity());
        mvc.perform(post("/api/loan-applications").with(officer()).contentType("application/json").content(body(75000, true).replace("75000", "75000.5"))).andExpect(status().isBadRequest());
        mvc.perform(post("/api/manager-tasks/12345/decision").with(reviewer()).header("If-Match", "1").contentType("application/json").content("{\"outcome\":\"APPROVED\",\"reason\":\"  \"}"))
                .andExpect(status().isUnprocessableEntity());
    }
    @Test void legacyAndUnconfirmedStartsAreNotRepresentedAsLendingRejections() throws Exception {
        UUID id = create(75000, true);
        jdbc.sql("UPDATE loan_workflow_starts SET dispatch_state = 'UNCONFIRMED', next_attempt_at = 'infinity' WHERE application_id = :id").param("id", id).update();
        mvc.perform(get("/api/loan-applications/" + id).with(officer())).andExpect(jsonPath("$.application.workflowStart.state").value("UNCONFIRMED")).andExpect(jsonPath("$.application.status").value("RECEIVED"));
        jdbc.sql("DELETE FROM loan_workflow_starts WHERE application_id = :id").param("id", id).update();
        mvc.perform(get("/api/loan-applications/" + id).with(officer())).andExpect(jsonPath("$.application.workflowStart.state").value("LEGACY_NO_START_RECORD")).andExpect(jsonPath("$.auditHistory[0].actor").value("Nadia Mbarga"));
    }
    @Test void dispatcherWaitsForRecoveryAndNeverRetriesAnUnconfirmedAcceptedStart() throws Exception {
        UUID first = create(75000, true);
        AtomicBoolean healthy = new AtomicBoolean(false), returnKey = new AtomicBoolean(true);
        AtomicInteger starts = new AtomicInteger();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/health", exchange -> {
            byte[] bytes = (healthy.get() ? "{\"status\":\"UP\"}" : "{\"status\":\"DOWN\"}").getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(healthy.get() ? 200 : 503, bytes.length); exchange.getResponseBody().write(bytes); exchange.close();
        });
        server.createContext("/v2/process-instances", exchange -> {
            starts.incrementAndGet();
            String request = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            assertTrue(request.contains("\"processDefinitionVersion\": 3"));
            byte[] bytes = (returnKey.get() ? "{\"processInstanceKey\":\"77777\"}" : "{}").getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, bytes.length); exchange.getResponseBody().write(bytes); exchange.close();
        });
        server.start();
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        var dispatcher = new LoanWorkflowDispatcher(jdbc, manager, base, base + "/health", 3);
        try {
            dispatcher.dispatchNext(); assertEquals(0, starts.get());
            healthy.set(true); dispatcher.dispatchNext(); assertEquals(1, starts.get());
            assertEquals("STARTED", jdbc.sql("SELECT dispatch_state FROM loan_workflow_starts WHERE application_id = :id").param("id", first).query(String.class).single());
            UUID second = create(75000, true); returnKey.set(false);
            dispatcher.dispatchNext(); dispatcher.dispatchNext(); assertEquals(2, starts.get());
            assertEquals("UNCONFIRMED", jdbc.sql("SELECT dispatch_state FROM loan_workflow_starts WHERE application_id = :id").param("id", second).query(String.class).single());
        } finally { server.stop(0); }
    }
}
