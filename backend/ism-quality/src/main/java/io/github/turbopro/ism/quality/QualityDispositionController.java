package io.github.turbopro.ism.quality;

import io.github.turbopro.ism.common.api.ApiResponse;
import io.github.turbopro.ism.common.infrastructure.authorization.RequiresPermission;
import io.github.turbopro.ism.common.infrastructure.web.ApiResponseFactory;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

import java.math.BigDecimal;
import java.time.LocalDate;

@Validated
@RestController
@RequestMapping("/api/quality/nonconformances/{ncrId}/dispositions")
public class QualityDispositionController {
    public enum Type { RETURN, REPLACE, REWORK, REPAIR, DOWNGRADE, CONCESSION, SCRAP, SERVICE, CLAIM, RECORD }
    public enum Decision { APPROVED, REJECTED }
    public record Propose(@NotNull Type type,
                          @NotNull @DecimalMin("0.001") @Digits(integer = 15, fraction = 3) BigDecimal quantity,
                          @NotBlank @Size(max = 1000) String reason,
                          @Pattern(regexp = "[1-9][0-9]{0,18}") String evidenceFileId, LocalDate validUntil) {}
    public record Review(@NotNull Decision decision, @NotBlank @Size(max = 1000) String note) {}

    private final QualityDispositionService service;
    private final ApiResponseFactory responses;

    public QualityDispositionController(QualityDispositionService service, ApiResponseFactory responses) {
        this.service = service;
        this.responses = responses;
    }

    @GetMapping
    @RequiresPermission("quality:ncr:view")
    public ApiResponse<QualityDispositionService.Page> list(@PathVariable @Positive long ncrId,
                                                            @RequestParam(defaultValue = "0") @Min(0) int page) {
        return responses.success(service.list(ncrId, page));
    }

    @PostMapping
    @RequiresPermission("quality:disposition:propose")
    public ApiResponse<QualityDispositionService.View> propose(@PathVariable @Positive long ncrId,
                                                              @RequestBody @Valid Propose command) {
        return responses.success(service.propose(ncrId, command));
    }

    @PostMapping("/{id}/review")
    @RequiresPermission("quality:disposition:review")
    public ApiResponse<QualityDispositionService.View> review(@PathVariable @Positive long ncrId,
                                                             @PathVariable @Positive long id,
                                                             @RequestBody @Valid Review command) {
        return responses.success(service.review(ncrId, id, command));
    }
}
