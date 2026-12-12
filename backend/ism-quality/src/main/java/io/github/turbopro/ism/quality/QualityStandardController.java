package io.github.turbopro.ism.quality;

import io.github.turbopro.ism.common.api.ApiResponse;
import io.github.turbopro.ism.common.infrastructure.authorization.RequiresPermission;
import io.github.turbopro.ism.common.infrastructure.web.ApiResponseFactory;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

@Validated
@RestController
@RequestMapping("/api/quality/standards")
public class QualityStandardController {
    public record Content(@NotBlank @Size(max = 120) String name, @NotBlank @Size(max = 120) String category,
                          @NotBlank @Size(max = 4000) String requirements) {}
    public record Create(@NotBlank @Pattern(regexp = "[A-Za-z0-9_-]{1,64}") String code,
                         @NotNull @Valid Content content) {}
    public record Edit(@NotNull @Valid Content content, @NotNull @Min(0) Integer version) {}
    public record Revision(@NotNull @Min(0) Integer version) {}

    private final QualityStandardService service;
    private final ApiResponseFactory responses;

    public QualityStandardController(QualityStandardService service, ApiResponseFactory responses) {
        this.service = service;
        this.responses = responses;
    }

    @GetMapping
    @RequiresPermission("quality:standard:view")
    public ApiResponse<QualityStandardService.Page> list(@RequestParam(defaultValue = "0") @Min(0) int page) {
        return responses.success(service.list(page));
    }

    @GetMapping("/matches")
    @RequiresPermission("quality:standard:view")
    public ApiResponse<QualityStandardService.Page> match(
            @RequestParam @NotBlank @Size(max = 120) String category,
            @RequestParam(defaultValue = "0") @Min(0) int page) {
        return responses.success(service.match(category, page));
    }

    @PostMapping
    @RequiresPermission("quality:standard:manage")
    public ApiResponse<QualityStandardService.View> create(@Valid @RequestBody Create body) {
        return responses.success(service.create(body));
    }

    @PutMapping("/{id}")
    @RequiresPermission("quality:standard:manage")
    public ApiResponse<QualityStandardService.View> edit(@PathVariable long id, @Valid @RequestBody Edit body) {
        return responses.success(service.edit(id, body));
    }

    @PostMapping("/{id}/publish")
    @RequiresPermission("quality:standard:manage")
    public ApiResponse<QualityStandardService.View> publish(@PathVariable long id, @Valid @RequestBody Revision body) {
        return responses.success(service.publish(id, body.version()));
    }

    @PostMapping("/{id}/revisions")
    @RequiresPermission("quality:standard:manage")
    public ApiResponse<QualityStandardService.View> revise(@PathVariable long id) {
        return responses.success(service.revise(id));
    }
}
