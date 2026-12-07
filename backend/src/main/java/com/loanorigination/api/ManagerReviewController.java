package com.loanorigination.api;

import com.loanorigination.security.StaffPrincipal;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/manager-tasks")
public class ManagerReviewController {
    private final ManagerReviewService reviews;
    public ManagerReviewController(ManagerReviewService reviews) { this.reviews = reviews; }
    @GetMapping
    public List<LoanModels.ReviewTask> tasks(@AuthenticationPrincipal Jwt jwt) { return reviews.tasks(StaffPrincipal.from(jwt)); }
    @PostMapping("/{taskKey}/decision")
    public ResponseEntity<LoanModels.Detail> decide(@PathVariable String taskKey, @Valid @RequestBody DecisionInput input,
            @RequestHeader("If-Match") String ifMatch, @AuthenticationPrincipal Jwt jwt) {
        if (!ifMatch.matches("[0-9]{1,18}")) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "If-Match must contain the saved application version.");
        return ResponseEntity.accepted().body(reviews.decide(taskKey, input.outcome(), input.reason(), Long.parseLong(ifMatch), StaffPrincipal.from(jwt)));
    }
    public record DecisionInput(@NotBlank @Pattern(regexp = "APPROVED|REJECTED") String outcome,
                                @NotBlank @Size(max = 1000) String reason) {}
}
