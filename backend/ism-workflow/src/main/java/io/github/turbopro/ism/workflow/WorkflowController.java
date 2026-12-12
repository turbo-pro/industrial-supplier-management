package io.github.turbopro.ism.workflow;

import io.github.turbopro.ism.common.api.ApiResponse;
import io.github.turbopro.ism.common.infrastructure.authorization.RequiresPermission;
import io.github.turbopro.ism.common.infrastructure.web.ApiResponseFactory;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.Size;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.*;
import java.util.List;

@Validated
@RestController @RequestMapping("/api/workflows")
public class WorkflowController {
    private final WorkflowService service;private final ApiResponseFactory responses;
    public WorkflowController(WorkflowService service,ApiResponseFactory responses){this.service=service;this.responses=responses;}
    @GetMapping("/definitions") @RequiresPermission("workflow:definition:view") ApiResponse<List<WorkflowModels.DefinitionView>> definitions(){return responses.success(service.definitions());}
    @GetMapping("/definitions/{id}") @RequiresPermission("workflow:definition:view") ApiResponse<WorkflowModels.DefinitionView> definition(@PathVariable long id){return responses.success(service.definition(id));}
    @GetMapping("/definitions/{id}/versions")
    @RequiresPermission("workflow:definition:view")
    public ApiResponse<WorkflowModels.PublishedPage> publishedVersions(
            @PathVariable @Positive long id, @RequestParam(defaultValue = "0") @Min(0) int page) {
        return responses.success(service.publishedVersions(id, page));
    }

    @GetMapping("/definitions/{id}/versions/{version}")
    @RequiresPermission("workflow:definition:view")
    public ApiResponse<WorkflowModels.PublishedSnapshot> publishedVersion(
            @PathVariable @Positive long id, @PathVariable @Positive int version) {
        return responses.success(service.publishedVersion(id, version));
    }

    @PostMapping("/definitions") @RequiresPermission("workflow:definition:manage") ApiResponse<WorkflowModels.DefinitionView> create(@Valid @RequestBody WorkflowModels.SaveDefinition command){return responses.success(service.create(command));}
    @PutMapping("/definitions/{id}") @RequiresPermission("workflow:definition:manage") ApiResponse<WorkflowModels.DefinitionView> update(@PathVariable long id,@Valid @RequestBody WorkflowModels.SaveDefinition command){return responses.success(service.update(id,command));}
    @PostMapping("/definitions/{id}/publish") @RequiresPermission("workflow:definition:manage") ApiResponse<WorkflowModels.DefinitionView> publish(@PathVariable long id,@RequestParam int version){return responses.success(service.publish(id,version));}
    @PostMapping("/instances") @RequiresPermission("workflow:instance:start") ApiResponse<WorkflowModels.InstanceView> start(@Valid @RequestBody WorkflowModels.StartInstance command){return responses.success(service.start(command));}
    @GetMapping("/instances/my")
    @RequiresPermission("workflow:instance:start")
    ApiResponse<List<WorkflowModels.InstanceView>> myInstances() {
        return responses.success(service.myInstances());
    }

    @GetMapping("/instances/my/{id}/timeline")
    @RequiresPermission("workflow:instance:start")
    public ApiResponse<WorkflowModels.InstanceTimeline> myInstanceTimeline(@PathVariable @Positive long id) {
        return responses.success(service.myInstanceTimeline(id));
    }

    @PostMapping("/instances/my/{id}/withdraw")
    @RequiresPermission("workflow:instance:start")
    public ApiResponse<WorkflowModels.InstanceView> withdrawMyInstance(
            @PathVariable @Positive long id, @RequestBody @Valid WorkflowModels.WithdrawInstance command) {
        return responses.success(service.withdrawMyInstance(id, command));
    }

    @GetMapping("/instances/monitor")
    @RequiresPermission("workflow:instance:monitor")
    public ApiResponse<WorkflowModels.MonitorPage> monitorInstances(
            @RequestParam(required = false) @Size(max = 128) String keyword,
            @RequestParam(required = false) WorkflowModels.InstanceStatus status,
            @RequestParam(required = false) WorkflowModels.InstanceResult result,
            @RequestParam(defaultValue = "0") @Min(0) int page) {
        return responses.success(service.monitorInstances(keyword, status, result, page));
    }

    @GetMapping("/instances/monitor/{id}/timeline")
    @RequiresPermission("workflow:instance:monitor")
    public ApiResponse<WorkflowModels.InstanceTimeline> monitorTimeline(@PathVariable @Positive long id) {
        return responses.success(service.monitorTimeline(id));
    }

    @GetMapping("/tasks/my") @RequiresPermission("workflow:task:view") ApiResponse<List<WorkflowModels.TaskView>> myTasks(){return responses.success(service.myTasks());}
    @PostMapping("/tasks/{taskId}/claim") @RequiresPermission("workflow:task:operate") ApiResponse<WorkflowModels.TaskView> claim(@PathVariable String taskId){return responses.success(service.claim(taskId));}
    @PostMapping("/tasks/{taskId}/complete") @RequiresPermission("workflow:task:operate") ApiResponse<Void> complete(@PathVariable String taskId,@Valid @RequestBody WorkflowModels.CompleteTask command){service.complete(taskId,command);return responses.success(null);}
}
