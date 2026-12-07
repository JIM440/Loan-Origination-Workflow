package com.loanorigination.api;

import com.loanorigination.security.StaffPrincipal;
import java.util.List;
import java.util.UUID;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class StaffReadController {
    private final LoanReadService reads;
    public StaffReadController(LoanReadService reads) { this.reads = reads; }
    @GetMapping("/branches")
    public List<String> branches(@AuthenticationPrincipal Jwt jwt) { return reads.branches(StaffPrincipal.from(jwt)); }
    @GetMapping("/loan-applications")
    public LoanModels.Page<LoanModels.Application> list(@AuthenticationPrincipal Jwt jwt,
            @RequestParam(defaultValue = "") String search, @RequestParam(defaultValue = "") String status,
            @RequestParam(defaultValue = "") String branch, @RequestParam(defaultValue = "") String from,
            @RequestParam(defaultValue = "") String to, @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "10") int pageSize) {
        return reads.applications(StaffPrincipal.from(jwt), search, status, branch, from, to, page, pageSize);
    }
    @GetMapping("/loan-applications/{id}/assessment")
    public LoanModels.Assessment assessment(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) { return reads.detail(id, StaffPrincipal.from(jwt)).application().assessment(); }
    @GetMapping("/loan-applications/{id}/audit")
    public List<LoanModels.AuditEvent> audit(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) { return reads.detail(id, StaffPrincipal.from(jwt)).auditHistory(); }
    @GetMapping("/disbursements")
    public List<LoanModels.Disbursement> payouts(@AuthenticationPrincipal Jwt jwt) { return reads.disbursements(StaffPrincipal.from(jwt)); }
    @GetMapping("/overview")
    public LoanModels.Overview overview(@AuthenticationPrincipal Jwt jwt, @RequestParam(defaultValue = "") String from,
            @RequestParam(defaultValue = "") String to, @RequestParam(defaultValue = "") String branch) {
        return reads.overview(StaffPrincipal.from(jwt), from, to, branch);
    }
}
