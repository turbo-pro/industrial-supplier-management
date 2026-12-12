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
import java.util.List;

@Validated
@RestController
@RequestMapping("/api/quality/acceptances")
public class QualityAcceptanceController {
    public record Reading(@NotNull @Min(0) @Max(49) Integer itemIndex,
                          @NotBlank @Size(max = 2000) String value, Boolean passed) {}

    public record FailureDetails(@NotBlank @Size(max = 1000) String description,
                                 @NotNull @DecimalMin("0.001") @Digits(integer = 15, fraction = 3) BigDecimal defectiveQuantity,
                                 @NotBlank @Size(max = 32) String unit,
                                 @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String evidenceFileId,
                                 @NotNull LocalDate deadline, @NotNull QualityNcrModels.Category category,
                                 @NotNull QualityNcrModels.Severity severity) {}

    public record Submit(@NotBlank @Pattern(regexp = "[A-Z0-9][A-Z0-9_-]{1,63}") String acceptanceNo,
                         @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String projectId,
                         @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String standardVersionId,
                         @Size(max = 120) String batchNo,
                         @NotNull @DecimalMin("0.001") @Digits(integer = 15, fraction = 3) BigDecimal inspectedQuantity,
                         @NotNull @Size(max = 50) List<@NotNull @Valid Reading> readings, @Valid FailureDetails failure) {}

    public record ApproveConditional(@NotBlank @Size(max = 1000) String deviation,
                                     @NotBlank @Size(max = 1000) String followUpAction,
                                     @NotNull @DecimalMin("0.001") @Digits(integer = 15, fraction = 3) BigDecimal allowedQuantity,
                                     @NotNull LocalDate deadline) {}

    private final QualityAcceptanceService service;
    private final ApiResponseFactory responses;

    public QualityAcceptanceController(QualityAcceptanceService service, ApiResponseFactory responses) {
        this.service = service;
        this.responses = responses;
    }

    @GetMapping
    @RequiresPermission("quality:acceptance:view")
    public ApiResponse<QualityAcceptanceService.Page> list(@RequestParam(defaultValue = "0") @Min(0) int page) {
        return responses.success(service.list(page));
    }

    @PostMapping("/{id}/conditional-approval")
    @RequiresPermission("quality:acceptance:approve-conditional")
    public ApiResponse<QualityAcceptanceService.View> approveConditional(
            @PathVariable @Positive long id, @RequestBody @Valid ApproveConditional command) {
        return responses.success(service.approveConditional(id, command));
    }

    @PostMapping
    @RequiresPermission("quality:acceptance:create")
    public ApiResponse<QualityAcceptanceService.View> submit(@RequestBody @Valid Submit command) {
        return responses.success(service.submit(command));
    }
}
