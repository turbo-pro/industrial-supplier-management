package io.github.turbopro.ism.supplier;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.github.turbopro.ism.common.api.ApiResponse;
import io.github.turbopro.ism.common.infrastructure.authorization.RequiresPermission;
import io.github.turbopro.ism.common.infrastructure.web.ApiResponseFactory;
import io.github.turbopro.ism.operation.IdempotencyService;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.time.Duration;
import java.util.function.Supplier;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/supplier-form-configuration")
public class SupplierFormController {
    private final SupplierFormService service;
    private final ApiResponseFactory responses;
    private final IdempotencyService idempotency;
    private final ObjectMapper json;

    public SupplierFormController(SupplierFormService service, ApiResponseFactory responses,
                                  IdempotencyService idempotency, ObjectMapper json) {
        this.service = service;
        this.responses = responses;
        this.idempotency = idempotency;
        this.json = json;
    }

    @GetMapping
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.Configuration> get() {
        return responses.success(service.get());
    }

    @GetMapping("/core-fields")
    @RequiresPermission("system:setting:manage")
    ApiResponse<java.util.List<SupplierFormService.CoreField>> coreFields() {
        return responses.success(service.coreFields());
    }

    @GetMapping("/core-labels")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.CoreLabels> draftCoreLabels() {
        return responses.success(service.draftCoreLabels());
    }

    @PutMapping("/core-labels")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.Configuration> saveCoreLabels(@RequestHeader("Idempotency-Key") String key,
            @Valid @RequestBody SupplierFormService.UpdateCoreLabels command) {
        return responses.success(once("SUPPLIER_FORM_CORE_LABELS_SAVE", key, command,
                () -> service.saveCoreLabels(command)));
    }

    @GetMapping("/field-access")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.FieldAccess> getFieldAccess() {
        return responses.success(service.getFieldAccess());
    }

    @PutMapping("/field-access")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.Configuration> updateFieldAccess(@RequestHeader("Idempotency-Key") String key,
            @Valid @RequestBody SupplierFormService.UpdateFieldAccess command) {
        return responses.success(once("SUPPLIER_FORM_FIELD_ACCESS_UPDATE", key, command,
                () -> service.updateFieldAccess(command)));
    }

    @PutMapping("/draft")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.Configuration> save(@RequestHeader("Idempotency-Key") String key,
                                                        @Valid @RequestBody SupplierFormService.Draft command) {
        return responses.success(once("SUPPLIER_FORM_DRAFT_SAVE", key, command, () -> service.save(command)));
    }

    @PostMapping("/publish")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.Configuration> publish(@RequestHeader("Idempotency-Key") String key,
                                                           @Valid @RequestBody SupplierFormService.Publish command) {
        return responses.success(once("SUPPLIER_FORM_PUBLISH", key, command, () -> service.publish(command)));
    }

    @GetMapping("/history")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.History> history(@RequestParam(defaultValue = "0") @Min(0) @Max(1000) int page) {
        return responses.success(service.history(page));
    }

    @GetMapping("/history/{id}")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.Revision> revision(@PathVariable @Pattern(regexp = "[1-9][0-9]{0,18}") String id) {
        return responses.success(service.revision(id));
    }

    @PostMapping("/restore")
    @RequiresPermission("system:setting:manage")
    ApiResponse<SupplierFormService.Configuration> restore(@RequestHeader("Idempotency-Key") String key,
                                                           @Valid @RequestBody SupplierFormService.Restore command) {
        return responses.success(once("SUPPLIER_FORM_RESTORE", key, command, () -> service.restore(command)));
    }

    private SupplierFormService.Configuration once(String operation, String key, Object command,
                                                    Supplier<SupplierFormService.Configuration> action) {
        String result = idempotency.execute(operation, key, write(command), Duration.ofHours(24),
                () -> write(action.get()));
        try {
            return json.readValue(result, SupplierFormService.Configuration.class);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot deserialize supplier form result", e);
        }
    }

    private String write(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot serialize supplier form request", e);
        }
    }
}
