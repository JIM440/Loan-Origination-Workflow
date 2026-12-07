package com.loanorigination.workflow;

import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

@Component
public class CamundaTasks {
    public record Task(String key, String processInstanceKey, String elementId, String processDefinitionId,
                       int processDefinitionVersion, String state, String assignee, UUID applicationId) {}
    private final RestClient rest;
    private final int workflowVersion;
    public CamundaTasks(@Value("${loan.camunda.rest-url}") String baseUrl, @Value("${loan.workflow.version:3}") int workflowVersion) {
        this.workflowVersion = workflowVersion;
        var requests = new SimpleClientHttpRequestFactory();
        requests.setConnectTimeout(Duration.ofSeconds(3)); requests.setReadTimeout(Duration.ofSeconds(8));
        rest = RestClient.builder().baseUrl(baseUrl).requestFactory(requests).build();
    }

    public List<Task> active() {
        List<Task> tasks = new ArrayList<>();
        String cursor = null;
        do {
            Map<String, Object> page = new LinkedHashMap<>(); page.put("limit", 100);
            if (cursor != null) page.put("after", cursor);
            Map<String, Object> response = post("/v2/user-tasks/search", Map.of("filter", Map.of("state", "CREATED", "elementId", "ManagerReview", "processDefinitionId", "loan-origination"), "page", page));
            List<Map<String, Object>> items = items(response);
            for (Map<String, Object> item : items) {
                // Earlier prototype definitions may end at the user task; do not invent their downstream behavior.
                if (integer(item, "processDefinitionVersion") != workflowVersion) continue;
                Task task = map(item);
                tasks.add(withApplication(task));
            }
            Map<?, ?> metadata = response.get("page") instanceof Map<?, ?> map ? map : Map.of();
            String next = metadata.get("endCursor") instanceof String value ? value : null;
            if (items.size() < 100 || next == null || next.equals(cursor)) break;
            cursor = next;
        } while (true);
        return tasks;
    }

    public Task requireReviewable(String key) {
        if (!key.matches("[0-9]{1,32}")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid manager task identifier.");
        Map<String, Object> result;
        try { result = get("/v2/user-tasks/" + key); }
        catch (ResponseStatusException failure) { throw failure; }
        Task task = map(result);
        if (!"CREATED".equals(task.state()) || !"ManagerReview".equals(task.elementId())
                || !"loan-origination".equals(task.processDefinitionId()) || task.processDefinitionVersion() != workflowVersion)
            throw new ResponseStatusException(HttpStatus.CONFLICT, "This task is no longer reviewable by this workflow.");
        return withApplication(task);
    }

    public void complete(Task task, String outcome, String reviewer, String reason) {
        post("/v2/user-tasks/" + task.key() + "/completion", Map.of("variables", Map.of(
                "managerDecision", outcome, "managerReviewer", reviewer, "managerReason", reason)));
    }

    private Task withApplication(Task task) {
        Map<String, Object> response = post("/v2/user-tasks/" + task.key() + "/effective-variables/search",
                Map.of("filter", Map.of("name", "applicationId"), "page", Map.of("limit", 10)));
        var variables = items(response);
        if (variables.size() != 1 || Boolean.TRUE.equals(variables.getFirst().get("isTruncated")))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The task does not have an unambiguous application identity.");
        var variable = variables.getFirst();
        if (!task.processInstanceKey().equals(String.valueOf(variable.get("processInstanceKey"))))
            throw new ResponseStatusException(HttpStatus.CONFLICT, "The task application identity belongs to another process.");
        try {
            String value = text(variable, "value");
            if (!value.matches("\"[0-9a-fA-F-]{36}\"")) throw new IllegalArgumentException();
            return new Task(task.key(), task.processInstanceKey(), task.elementId(), task.processDefinitionId(), task.processDefinitionVersion(), task.state(), task.assignee(), UUID.fromString(value.substring(1, value.length() - 1)));
        } catch (IllegalArgumentException failure) { throw new ResponseStatusException(HttpStatus.CONFLICT, "The task application identity is invalid."); }
    }
    private Task map(Map<String, Object> item) {
        return new Task(text(item, "userTaskKey"), text(item, "processInstanceKey"), text(item, "elementId"), text(item, "processDefinitionId"), integer(item, "processDefinitionVersion"), text(item, "state"), item.get("assignee") instanceof String value ? value : null, null);
    }
    private String text(Map<String, Object> map, String key) {
        if (map.get(key) instanceof String value) return value;
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Camunda returned an incompatible task response.");
    }
    private int integer(Map<String, Object> map, String key) { return map.get(key) instanceof Number value ? value.intValue() : 0; }
    @SuppressWarnings("unchecked")
    private List<Map<String, Object>> items(Map<String, Object> map) {
        if (map.get("items") instanceof List<?> values) return (List<Map<String, Object>>) values;
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Camunda returned an incompatible search response.");
    }
    @SuppressWarnings("unchecked")
    private Map<String, Object> get(String path) {
        try { return rest.get().uri(path).retrieve().body(Map.class); }
        catch (RestClientResponseException failure) { throw serviceFailure(failure); }
        catch (org.springframework.web.client.RestClientException failure) { throw unavailable(); }
    }
    @SuppressWarnings("unchecked")
    private Map<String, Object> post(String path, Object body) {
        try {
            Map<String, Object> response = rest.post().uri(path).body(body).retrieve().body(Map.class);
            return response == null ? Map.of() : response;
        } catch (RestClientResponseException failure) { throw serviceFailure(failure); }
        catch (org.springframework.web.client.RestClientException failure) { throw unavailable(); }
    }
    private ResponseStatusException serviceFailure(RestClientResponseException failure) {
        int code = failure.getStatusCode().value();
        if (List.of(400, 404, 409).contains(code)) return new ResponseStatusException(HttpStatus.CONFLICT, "The manager task changed or has already been completed. Refresh the record.");
        return unavailable();
    }
    private ResponseStatusException unavailable() { return new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "Camunda is unavailable or could not confirm the task request. Refresh to check persisted results."); }
}
