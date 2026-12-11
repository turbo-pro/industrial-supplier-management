package io.github.turbopro.ism.supplier;

import io.github.turbopro.ism.common.api.ApiResponse;
import io.github.turbopro.ism.common.infrastructure.authorization.RequiresPermission;
import io.github.turbopro.ism.common.infrastructure.web.ApiResponseFactory;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;

@Validated @RestController @RequestMapping("/api/suppliers")
public class SupplierController {
    private final SupplierFormService forms;
    private final SupplierService service;private final ApiResponseFactory responses;
    public SupplierController(SupplierService service,SupplierFormService forms,ApiResponseFactory responses){this.forms=forms;this.service=service;this.responses=responses;}
    @GetMapping @RequiresPermission("supplier:master:view") ApiResponse<SupplierModels.SupplierPage> list(@RequestParam(defaultValue="") @Size(max=100) String keyword,@RequestParam(defaultValue="") String status,@RequestParam(required=false) Long organizationId,@RequestParam(required=false) SupplierModels.Type type,@RequestParam(required=false) SupplierModels.RiskLevel riskLevel,@RequestParam(required=false) @Positive Long categoryId,@RequestParam(defaultValue="0") @Min(0) @Max(10000) int page,@RequestParam(defaultValue="20") @Min(1) @Max(100) int size){return responses.success(service.list(keyword,status,organizationId,type,riskLevel,categoryId,page,size));}
    @GetMapping("/{id}") @RequiresPermission("supplier:master:view") ApiResponse<SupplierModels.SupplierView> get(@PathVariable long id){return responses.success(service.get(id));}
    @GetMapping("/{id}/exit-readiness") @RequiresPermission("supplier:master:status")
    ApiResponse<SupplierModels.ExitReadiness> exitReadiness(@PathVariable long id){return responses.success(service.exitReadiness(id));}
    @PostMapping @RequiresPermission("supplier:master:create") ApiResponse<SupplierModels.SupplierView> create(@Valid @RequestBody SupplierModels.SaveSupplier command){return responses.success(service.create(command));}
    @PutMapping("/{id}") @RequiresPermission("supplier:master:update") ApiResponse<SupplierModels.SupplierView> update(@PathVariable long id,@Valid @RequestBody SupplierModels.SaveSupplier command){return responses.success(service.update(id,command));}
    @PostMapping("/{id}/status") @RequiresPermission("supplier:master:status") ApiResponse<SupplierModels.SupplierView> status(@PathVariable long id,@Valid @RequestBody SupplierModels.ChangeStatus command){return responses.success(service.changeStatus(id,command));}
    @GetMapping("/{id}/custom-fields")
    @RequiresPermission("supplier:master:view")
    ApiResponse<SupplierFormService.RecordFields> customFields(@PathVariable long id) {
        return responses.success(forms.fields(id));
    }

    @PutMapping("/{id}/custom-fields")
    @RequiresPermission("supplier:master:update")
    ApiResponse<SupplierFormService.RecordFields> saveCustomFields(@PathVariable long id,
            @Valid @RequestBody SupplierFormService.SaveValues command) {
        return responses.success(forms.saveValues(id, command));
    }
    @GetMapping("/core-labels")
    @RequiresPermission("supplier:master:view")
    ApiResponse<java.util.Map<String, String>> currentCoreLabels() {
        return responses.success(forms.currentCoreLabels());
    }

    @GetMapping("/creation-fields")
    @RequiresPermission("supplier:master:create")
    ApiResponse<SupplierFormService.RecordFields> creationFields() {
        return responses.success(forms.publishedFields());
    }

    @PostMapping("/with-custom-fields")
    @RequiresPermission("supplier:master:create")
    ApiResponse<SupplierModels.SupplierView> createWithFields(
            @Valid @RequestBody SupplierFormService.CreateWithFields command) {
        return responses.success(forms.createWithFields(command));
    }
}
