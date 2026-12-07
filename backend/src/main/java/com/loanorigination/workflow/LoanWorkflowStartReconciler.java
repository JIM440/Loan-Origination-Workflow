package com.loanorigination.workflow;

import java.net.http.HttpClient;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

@Component
@ConditionalOnProperty(name = "loan.workflow.reconciliation-enabled", havingValue = "true", matchIfMissing = false)
public class LoanWorkflowStartReconciler {

    private static final Logger log =
            LoggerFactory.getLogger(LoanWorkflowStartReconciler.class);

    private final JdbcClient jdbc;
    private final RestClient camunda;

    public LoanWorkflowStartReconciler(JdbcClient jdbc) {
        this.jdbc = jdbc;

        var http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        var requestFactory = new JdkClientHttpRequestFactory(http);
        requestFactory.setReadTimeout(Duration.ofSeconds(5));

        this.camunda = RestClient.builder()
                .baseUrl("http://127.0.0.1:8088")
                .requestFactory(requestFactory)
                .build();
    }

    @Scheduled(fixedDelay = 15000, initialDelay = 15000)
    public void reconcileParkedStarts() {
        List<UUID> parked = jdbc.sql("""
                SELECT application_id
                FROM loan_workflow_starts
                WHERE dispatched_at IS NULL
                  AND process_instance_key IS NULL
                  AND next_attempt_at = 'infinity'::timestamptz
                ORDER BY requested_at, application_id
                """)
                .query((row, index) -> row.getObject("application_id", UUID.class))
                .list();

        for (UUID applicationId : parked) {
            try {
                reconcile(applicationId);
            } catch (RestClientException unavailable) {
                log.warn("Camunda reconciliation search failed; will check again: {}",
                        unavailable.getMessage());
                return;
            }
        }
    }

    private void reconcile(UUID applicationId) {
        Map<?, ?> result = camunda.post()
                .uri("/v2/process-instances/search")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "filter", Map.of(
                                "businessId", applicationId.toString(),
                                "processDefinitionId", "loan-origination"),
                        "page", Map.of("limit", 2)))
                .retrieve()
                .body(Map.class);

        if (result == null || !(result.get("items") instanceof List<?> items)) {
            return;
        }

        if (items.size() > 1) {
            log.error("Multiple Camunda instances found for loan {}. Start remains parked.",
                    applicationId);
            return;
        }

        if (items.size() != 1
                || !(items.getFirst() instanceof Map<?, ?> instance)
                || !(instance.get("processInstanceKey") instanceof String instanceKey)
                || !instanceKey.matches("[0-9]{1,32}")) {
            return;
        }

        int updated = jdbc.sql("""
                UPDATE loan_workflow_starts
                SET process_instance_key = :key, dispatched_at = CURRENT_TIMESTAMP
                WHERE application_id = :id
                  AND dispatched_at IS NULL
                  AND process_instance_key IS NULL
                  AND next_attempt_at = 'infinity'::timestamptz
                """)
                .param("key", instanceKey)
                .param("id", applicationId)
                .update();

        if (updated == 1) {
            log.info("Reconciled loan {} with existing Camunda instance {}.",
                    applicationId, instanceKey);
        }
    }
}
