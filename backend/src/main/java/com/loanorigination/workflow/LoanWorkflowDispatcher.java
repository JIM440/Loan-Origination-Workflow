package com.loanorigination.workflow;

import java.net.ConnectException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Configuration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.client.RestClient;

@Configuration(proxyBeanMethods = false)
@EnableScheduling
@ConditionalOnProperty(name = "loan.workflow.dispatch-enabled", havingValue = "true", matchIfMissing = true)
public class LoanWorkflowDispatcher {

    private static final Logger log = LoggerFactory.getLogger(LoanWorkflowDispatcher.class);
    private final URI startUri;
    private final URI healthUri;
    private final int workflowVersion;

    private final JdbcClient jdbc;
    private final TransactionTemplate transaction;
    private final HttpClient http = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(3))
            .build();

    public LoanWorkflowDispatcher(
            JdbcClient jdbc, PlatformTransactionManager transactionManager,
            @Value("${loan.camunda.rest-url}") String restUrl,
            @Value("${loan.camunda.health-url}") String healthUrl,
            @Value("${loan.workflow.version:3}") int version) {
        this.jdbc = jdbc;
        this.transaction = new TransactionTemplate(transactionManager);
        this.startUri = URI.create(restUrl + "/v2/process-instances");
        this.healthUri = URI.create(healthUrl);
        this.workflowVersion = version;
    }

    @Scheduled(fixedDelay = 2000)
    public void dispatchNext() {
        if (!camundaReady()) {
            return;
        }

        UUID applicationId = transaction.execute(status -> claimNext());
        if (applicationId == null) {
            return;
        }

        HttpRequest request = HttpRequest.newBuilder(startUri)
                .timeout(Duration.ofSeconds(8))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString("""
                        {
                          "processDefinitionId": "loan-origination",
                          "processDefinitionVersion": %2$d,
                          "businessId": "%1$s",
                          "variables": { "applicationId": "%1$s" }
                        }
                        """.formatted(applicationId, workflowVersion)))
                .build();

        try {
            HttpResponse<String> response =
                    http.send(request, HttpResponse.BodyHandlers.ofString());

            if (response.statusCode() < 200 || response.statusCode() >= 300) {
                log.error("Camunda returned HTTP {} for loan {}. Start is parked for inspection.",
                        response.statusCode(), applicationId);
                park(applicationId);
                return;
            }

            var keyMatch = java.util.regex.Pattern
                    .compile("\"processInstanceKey\"\\s*:\\s*\"([0-9]{1,32})\"")
                    .matcher(response.body());

            if (!keyMatch.find()) {
                log.error("Camunda start response did not contain an instance key for loan {}. "
                        + "Start is parked for inspection.", applicationId);
                park(applicationId);
                return;
            }

            jdbc.sql("""
                    UPDATE loan_workflow_starts
                    SET process_instance_key = :key, dispatched_at = CURRENT_TIMESTAMP, dispatch_state = 'STARTED'
                    WHERE application_id = :id
                    """)
                    .param("key", keyMatch.group(1))
                    .param("id", applicationId)
                    .update();

        } catch (ConnectException unavailable) {
            jdbc.sql("""
                    UPDATE loan_workflow_starts
                    SET next_attempt_at = CURRENT_TIMESTAMP + INTERVAL '5 seconds', dispatch_state = 'QUEUED'
                    WHERE application_id = :id
                    """)
                    .param("id", applicationId)
                    .update();
            log.warn("Camunda is unreachable. Loan {} will retry in five seconds.", applicationId);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            park(applicationId);
            log.warn("Camunda start interrupted for loan {}. Start is parked for inspection.",
                    applicationId);
        } catch (java.io.IOException | RuntimeException uncertain) {
            park(applicationId);
            log.error("Could not confirm Camunda start for loan {}. Start is parked for inspection.",
                    applicationId, uncertain);
        }
    }

    private boolean camundaReady() {
        HttpRequest request = HttpRequest.newBuilder(
                        healthUri)
                .timeout(Duration.ofSeconds(2))
                .GET()
                .build();

        try {
            HttpResponse<String> response =
                    http.send(request, HttpResponse.BodyHandlers.ofString());
            return response.statusCode() == 200
                    && java.util.regex.Pattern.compile("\"status\"\\s*:\\s*\"UP\"")
                            .matcher(response.body()).find();
        } catch (java.io.IOException unavailable) {
            return false;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private UUID claimNext() {
        return jdbc.sql("""
                UPDATE loan_workflow_starts
                SET attempts = attempts + 1,
                    next_attempt_at = 'infinity'::timestamptz,
                    dispatch_state = 'STARTING', claimed_at = CURRENT_TIMESTAMP
                WHERE application_id = (
                    SELECT application_id
                    FROM loan_workflow_starts
                    WHERE dispatched_at IS NULL AND next_attempt_at <= CURRENT_TIMESTAMP
                    ORDER BY next_attempt_at, application_id
                    LIMIT 1
                    FOR UPDATE SKIP LOCKED
                )
                RETURNING application_id
                """)
                .query((row, index) -> row.getObject("application_id", UUID.class))
                .optional()
                .orElse(null);
    }
    private void park(UUID id) {
        jdbc.sql("UPDATE loan_workflow_starts SET dispatch_state = 'UNCONFIRMED' WHERE application_id = :id AND dispatched_at IS NULL")
                .param("id", id).update();
    }
}

