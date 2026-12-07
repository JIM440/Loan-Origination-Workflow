package com.loanorigination.intake;

import com.loanorigination.api.LoanModels.Detail;
import com.loanorigination.api.LoanReadService;
import com.loanorigination.security.StaffPrincipal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.net.URI;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/loan-applications")
public class LoanIntakeController {
    private final JdbcClient jdbc;
    private final LoanReadService reads;
    public LoanIntakeController(JdbcClient jdbc, LoanReadService reads) { this.jdbc = jdbc; this.reads = reads; }

    @PostMapping
    @Transactional
    public ResponseEntity<Detail> submit(@Valid @RequestBody Submission request,
            @RequestHeader(value = "Idempotency-Key", required = false) String requestKey, @AuthenticationPrincipal Jwt jwt) {
        StaffPrincipal staff = StaffPrincipal.from(jwt);
        staff.requireOfficer(); staff.requireBranch(request.branch().strip());
        String fingerprint = fingerprint(request);
        if (requestKey != null) {
            if (!requestKey.matches("[A-Za-z0-9._:-]{1,128}")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid Idempotency-Key header.");
            // Serialize same-subject/key intakes without creating a lending record twice.
            jdbc.sql("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))").param("key", staff.subject() + ":" + requestKey).query((row, index) -> true).single();
            var existing = jdbc.sql("SELECT application_id, request_hash FROM loan_intake_requests WHERE staff_subject = :subject AND request_key = :key")
                    .param("subject", staff.subject()).param("key", requestKey)
                    .query((row, index) -> new Existing(row.getObject("application_id", UUID.class), row.getString("request_hash"))).optional();
            if (existing.isPresent()) {
                if (!existing.get().hash().equals(fingerprint)) throw new ResponseStatusException(HttpStatus.CONFLICT, "This intake key was already used with different application details.");
                return ResponseEntity.ok(reads.detail(existing.get().id(), staff));
            }
        }
        UUID id = UUID.randomUUID();
        String reference = "LN-" + id.toString().replace("-", "");
        jdbc.sql("""
            INSERT INTO loan_applications(id, application_reference, applicant_name, branch, amount_xaf,
                repayment_term_months, purpose, income_documentation_complete, submitted_by_subject, submitted_by_name)
            VALUES(:id, :reference, :name, :branch, :amount, :term, :purpose, :complete, :subject, :actor)
            """).param("id", id).param("reference", reference).param("name", request.applicantName().strip())
                .param("branch", request.branch().strip()).param("amount", request.amountXaf()).param("term", request.repaymentTermMonths())
                .param("purpose", request.purpose().strip()).param("complete", request.incomeDocumentationComplete())
                .param("subject", staff.subject()).param("actor", staff.name()).update();
        jdbc.sql("""
            INSERT INTO loan_audit_events(application_id, event_type, actor, details)
            VALUES(:id, 'APPLICATION_RECEIVED', :actor, :details)
            """).param("id", id).param("actor", staff.name()).param("details", "Registered by a loan officer on the applicant's behalf at " + request.branch().strip() + ".").update();
        // The intake, audit and pending start commit together. Only the dispatcher starts Camunda.
        jdbc.sql("INSERT INTO loan_workflow_starts(application_id) VALUES(:id)").param("id", id).update();
        if (requestKey != null) jdbc.sql("INSERT INTO loan_intake_requests(staff_subject, request_key, request_hash, application_id) VALUES(:subject, :key, :hash, :id)")
                .param("subject", staff.subject()).param("key", requestKey).param("hash", fingerprint).param("id", id).update();
        return ResponseEntity.created(URI.create("/api/loan-applications/" + id)).body(reads.detail(id, staff));
    }
    @GetMapping("/{id}")
    public Detail get(@PathVariable UUID id, @AuthenticationPrincipal Jwt jwt) { return reads.detail(id, StaffPrincipal.from(jwt)); }
    private record Existing(UUID id, String hash) {}
    private String fingerprint(Submission request) {
        try {
            var bytes = new ByteArrayOutputStream();
            try (var output = new DataOutputStream(bytes)) {
                output.writeUTF(request.applicantName().strip()); output.writeUTF(request.branch().strip());
                output.writeLong(request.amountXaf()); output.writeInt(request.repaymentTermMonths());
                output.writeUTF(request.purpose().strip()); output.writeBoolean(request.incomeDocumentationComplete());
            }
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes.toByteArray()));
        } catch (java.io.IOException | java.security.NoSuchAlgorithmException error) { throw new IllegalStateException("Could not validate intake identity.", error); }
    }
    public record Submission(
            @NotBlank @Size(max = 150) String applicantName,
            @NotBlank @Size(max = 100) String branch,
            @NotNull @Positive @Max(9007199254740991L) Long amountXaf,
            @NotNull @Positive @Max(120) Integer repaymentTermMonths,
            @NotBlank @Size(max = 500) String purpose,
            @NotNull Boolean incomeDocumentationComplete) {}
}
