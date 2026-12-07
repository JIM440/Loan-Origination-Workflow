package com.loanorigination.security;

import java.util.Collection;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.server.ResponseStatusException;

public record StaffPrincipal(String subject, String name, String username, String branch, Set<String> roles) {
    public static StaffPrincipal from(Jwt jwt) {
        Set<String> roles = new HashSet<>();
        Object realm = jwt.getClaims().get("realm_access");
        if (realm instanceof Map<?, ?> access && access.get("roles") instanceof Collection<?> values) {
            values.forEach(value -> roles.add(String.valueOf(value)));
        }
        Object resource = jwt.getClaims().get("resource_access");
        if (resource instanceof Map<?, ?> clients && clients.get("loan-origination-frontend") instanceof Map<?, ?> client
                && client.get("roles") instanceof Collection<?> values) values.forEach(value -> roles.add(String.valueOf(value)));
        String username = jwt.getClaimAsString("preferred_username");
        String name = jwt.getClaimAsString("name");
        if (name == null || name.isBlank()) name = username == null ? jwt.getSubject() : username;
        if (jwt.getSubject() == null || jwt.getSubject().length() > 160 || name.length() > 160) forbidden("Staff identity is missing or invalid.");
        if (roles.stream().noneMatch(Set.of("LOAN_OFFICER", "BRANCH_MANAGER", "AUDITOR")::contains)) forbidden("No staff application role is assigned.");
        return new StaffPrincipal(jwt.getSubject(), name, username, jwt.getClaimAsString("branch"), Set.copyOf(roles));
    }
    public boolean auditor() { return roles.contains("AUDITOR"); }
    public void requireOfficer() { if (auditor() || !roles.contains("LOAN_OFFICER")) forbidden("Only a Loan Officer may submit an application."); }
    public void requireManager() { if (auditor() || !roles.contains("BRANCH_MANAGER")) forbidden("Only an authorized Branch Manager may decide a review."); }
    public void requireBranch(String value) {
        if (!auditor() && (branch == null || !branch.equals(value))) forbidden("This branch is outside your authorized scope.");
    }
    public static void forbidden(String message) { throw new ResponseStatusException(HttpStatus.FORBIDDEN, message); }
}
