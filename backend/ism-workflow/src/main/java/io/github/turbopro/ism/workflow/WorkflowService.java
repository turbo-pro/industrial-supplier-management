package io.github.turbopro.ism.workflow;

import io.github.turbopro.ism.common.api.error.*;
import io.github.turbopro.ism.common.infrastructure.tenant.TenantContext;
import io.github.turbopro.ism.operation.OperationIdGenerator;
import org.flowable.common.engine.api.FlowableObjectNotFoundException;
import org.flowable.engine.*;
import org.flowable.engine.task.Comment;
import org.flowable.task.api.history.HistoricTaskInstance;
import java.time.LocalDateTime;
import java.time.ZoneId;
import org.flowable.task.api.Task;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.util.*;

@Service
public class WorkflowService {
    private static final Set<String> RESERVED_VARIABLES=Set.of("_ismTenantId","_ismStarterId","_ismBusinessType","_ismBusinessId");
    private final WorkflowMapper mapper;private final OperationIdGenerator ids;private final BpmnPolicyValidator validator;private final RepositoryService repository;private final RuntimeService runtime;private final TaskService tasks;
    private final HistoryService history;
    public WorkflowService(WorkflowMapper mapper,OperationIdGenerator ids,BpmnPolicyValidator validator,RepositoryService repository,RuntimeService runtime,TaskService tasks,HistoryService history){this.mapper=mapper;this.ids=ids;this.validator=validator;this.repository=repository;this.runtime=runtime;this.tasks=tasks;this.history=history;}
    public List<WorkflowModels.DefinitionView> definitions(){return mapper.definitions(TenantContext.require().tenantId()).stream().map(this::view).toList();}
    public List<WorkflowModels.InstanceView> myInstances() {
        var identity = TenantContext.require();
        return mapper.instancesStartedBy(identity.tenantId(), identity.actorId()).stream().map(this::instance).toList();
    }

    public WorkflowModels.InstanceTimeline myInstanceTimeline(long id) {
        var identity = TenantContext.require();
        var row = mapper.instanceStartedBy(identity.tenantId(), identity.actorId(), id);
        return timeline(row, identity.tenantId());
    }

    public WorkflowModels.MonitorPage monitorInstances(String keyword, WorkflowModels.InstanceStatus status,
                                                         WorkflowModels.InstanceResult result, int page) {
        int size = 20;
        String search = keyword == null || keyword.isBlank() ? null
                : "%" + keyword.strip().replace("=", "==").replace("%", "=%").replace("_", "=_") + "%";
        var rows = mapper.monitorInstances(TenantContext.require().tenantId(), search,
                status == null ? null : status.name(), result == null ? null : result.name(), (long) page * size, size + 1);
        return new WorkflowModels.MonitorPage(rows.stream().limit(size).toList(), rows.size() > size);
    }

    public WorkflowModels.InstanceTimeline monitorTimeline(long id) {
        long tenantId = TenantContext.require().tenantId();
        return timeline(mapper.instanceById(tenantId, id), tenantId);
    }

    @Transactional
    public WorkflowModels.InstanceView withdrawMyInstance(long id, WorkflowModels.WithdrawInstance command) {
        var identity = TenantContext.require();
        var row = mapper.lockInstanceStartedBy(identity.tenantId(), identity.actorId(), id);
        if (row == null) throw new ApiException(CommonErrorCode.NOT_FOUND);
        if (!"RUNNING".equals(row.status())) throw new ApiException(CommonErrorCode.CONFLICT, "只可撤回审批中的流程");
        String processId = row.processInstanceId();
        try {
            tasks.addComment(null, processId, "ISM_WITHDRAW", command.reason().strip());
            runtime.deleteProcessInstance(processId, "CANCELLED");
        } catch (FlowableObjectNotFoundException exception) {
            throw new ApiException(CommonErrorCode.CONFLICT, "流程已结束，请刷新查阅结果");
        }
        if (mapper.finishInstance(identity.tenantId(), processId, "CANCELLED", "CANCELLED") != 1) {
            throw new ApiException(CommonErrorCode.CONFLICT, "流程状态已变更，请刷新后核对");
        }
        return instance(mapper.instanceById(identity.tenantId(), id));
    }

    private WorkflowModels.InstanceTimeline timeline(WorkflowModels.InstanceRow row, long tenantId) {
        if (row == null) throw new ApiException(CommonErrorCode.NOT_FOUND);
        int limit = 200;
        var historyRows = history.createHistoricTaskInstanceQuery()
                .taskTenantId(Long.toString(tenantId)).processInstanceId(row.processInstanceId())
                .orderByHistoricTaskInstanceStartTime().desc().orderByTaskId().desc().listPage(0, limit + 1);
        String withdrawalReason = "CANCELLED".equals(row.status())
                ? tasks.getProcessInstanceComments(row.processInstanceId(), "ISM_WITHDRAW").stream()
                    .max(Comparator.comparing(Comment::getTime)).map(Comment::getFullMessage).orElse(null)
                : null;
        if (historyRows.isEmpty()) {
            return new WorkflowModels.InstanceTimeline(instance(row), List.of(), false, withdrawalReason);
        }

        var actors = historyRows.stream().limit(limit).map(HistoricTaskInstance::getAssignee)
                .filter(Objects::nonNull).filter(value -> value.matches("[1-9][0-9]{0,18}")
                        && (value.length() < 19 || value.compareTo(Long.toString(Long.MAX_VALUE)) <= 0))
                .map(Long::parseLong).distinct().toList();
        var names = new HashMap<String, String>();
        if (!actors.isEmpty()) mapper.actorNames(tenantId, actors)
                .forEach(actor -> names.put(actor.id(), actor.displayName()));

        var comments = new HashMap<String, Comment>();
        for (var comment : tasks.getProcessInstanceComments(row.processInstanceId())) {
            if (comment.getTaskId() == null) continue;
            comments.merge(comment.getTaskId(), comment, (previous, incoming) ->
                    incoming.getTime().after(previous.getTime()) ? incoming : previous);
        }
        var nodes = historyRows.stream().limit(limit).map(task -> timelineNode(task, comments.get(task.getId()), names)).toList();
        var chronologicalNodes = new ArrayList<>(nodes);
        Collections.reverse(chronologicalNodes);
        return new WorkflowModels.InstanceTimeline(instance(row), chronologicalNodes, historyRows.size() > limit, withdrawalReason);
    }

    private WorkflowModels.TimelineNode timelineNode(HistoricTaskInstance task, Comment comment, Map<String, String> names) {
        WorkflowModels.Decision decision = comment == null ? null : switch (Objects.toString(comment.getType(), "")) {
            case "ISM_APPROVE" -> WorkflowModels.Decision.APPROVE;
            case "ISM_REJECT" -> WorkflowModels.Decision.REJECT;
            default -> null;
        };
        String status;
        if (task.getEndTime() == null) status = task.getAssignee() == null ? "WAITING" : "ASSIGNED";
        else if (task.getDeleteReason() != null && !"completed".equalsIgnoreCase(task.getDeleteReason()) && decision == null) status = "CANCELLED";
        else status = "ENDED";
        return new WorkflowModels.TimelineNode(task.getId(), task.getName(), task.getAssignee(),
                names.get(task.getAssignee()), status, decision, comment == null ? null : comment.getFullMessage(),
                localTime(task.getStartTime()), localTime(task.getEndTime()));
    }

    private LocalDateTime localTime(Date time) {
        return time == null ? null : time.toInstant().atZone(ZoneId.systemDefault()).toLocalDateTime();
    }

    public WorkflowModels.DefinitionView definition(long id){return view(require(id));}
    public WorkflowModels.PublishedPage publishedVersions(long id, int page) {
        var definition = require(id);
        int pageSize = 20;
        var rows = mapper.publishedVersions(definition.tenantId(), id, pageSize + 1, (long) page * pageSize);
        return new WorkflowModels.PublishedPage(rows.stream().limit(pageSize).toList(), rows.size() > pageSize);
    }

    public WorkflowModels.PublishedSnapshot publishedVersion(long id, int version) {
        var definition = require(id);
        var snapshot = mapper.definitionVersion(definition.tenantId(), id, version);
        if (snapshot == null) throw new ApiException(CommonErrorCode.NOT_FOUND);
        return new WorkflowModels.PublishedSnapshot(snapshot.definitionVersion(), snapshot.bpmnXml());
    }

    @Transactional public WorkflowModels.DefinitionView create(WorkflowModels.SaveDefinition command){if(command.version()!=0)throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"新建流程的 version 必须为 0");validator.validate(command.bpmnXml(),command.code());var i=TenantContext.require();long id=ids.nextId();try{mapper.insertDefinition(id,i.tenantId(),i.actorId(),command.code(),command.name().trim(),command.businessType(),command.bpmnXml());}catch(DuplicateKeyException e){throw new ApiException(CommonErrorCode.CONFLICT,"流程编码已存在");}return view(require(id));}
    @Transactional public WorkflowModels.DefinitionView update(long id,WorkflowModels.SaveDefinition command){var row=require(id);if(!row.definitionCode().equals(command.code()))throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"流程编码创建后不可修改");if(row.currentVersion()>0&&!row.businessType().equals(command.businessType()))throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"已有发布版本的流程不能修改业务类型");validator.validate(command.bpmnXml(),command.code());var i=TenantContext.require();if(mapper.updateDefinition(i.tenantId(),i.actorId(),id,command.name().trim(),command.businessType(),command.bpmnXml(),Objects.requireNonNull(command.version()))!=1)throw new ApiException(CommonErrorCode.CONFLICT);return view(require(id));}
    @Transactional public WorkflowModels.DefinitionView publish(long id,int version){var row=require(id);if(row.version()!=version)throw new ApiException(CommonErrorCode.CONFLICT);validator.validate(row.draftBpmn(),row.definitionCode());var i=TenantContext.require();int next=row.currentVersion()+1;try{var deployment=repository.createDeployment().tenantId(Long.toString(i.tenantId())).name(row.definitionName()+" v"+next).addString(row.definitionCode()+".bpmn20.xml",row.draftBpmn()).deploy();var process=repository.createProcessDefinitionQuery().deploymentId(deployment.getId()).singleResult();if(process==null)throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"部署后未找到流程定义");mapper.insertVersion(ids.nextId(),i.tenantId(),i.actorId(),id,next,row.draftBpmn(),deployment.getId(),process.getId());if(mapper.markPublished(i.tenantId(),i.actorId(),id,next,version)!=1)throw new ApiException(CommonErrorCode.CONFLICT);}catch(org.flowable.common.engine.api.FlowableException e){throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"BPMN 部署校验失败: "+e.getMessage());}return view(require(id));}
    @Transactional public WorkflowModels.InstanceView start(WorkflowModels.StartInstance command){var i=TenantContext.require();var definition=mapper.definitionByCode(i.tenantId(),command.definitionCode());if(definition==null||definition.currentVersion()<1)throw new ApiException(CommonErrorCode.NOT_FOUND,"流程定义不存在或尚未发布");var published=mapper.definitionVersion(i.tenantId(),definition.id(),definition.currentVersion());if(published==null)throw new ApiException(CommonErrorCode.NOT_FOUND,"找不到已发布版本");validator.validate(published.bpmnXml(),definition.definitionCode());Map<String,Object> variables=safeVariables(command.variables());variables.put("_ismTenantId",i.tenantId());variables.put("_ismStarterId",i.actorId());variables.put("_ismBusinessType",definition.businessType());variables.put("_ismBusinessId",command.businessId());var process=runtime.startProcessInstanceById(published.processDefinitionId(),command.businessId(),variables);long id=ids.nextId();mapper.insertInstance(id,i.tenantId(),definition.id(),published.definitionVersion(),process.getId(),i.actorId(),definition.businessType(),command.businessId());if(process.isEnded())mapper.finishInstance(i.tenantId(),process.getId(),"COMPLETED",null);return instance(mapper.instanceByProcess(i.tenantId(),process.getId()));}
    public List<WorkflowModels.TaskView> myTasks() {
        var identity = TenantContext.require();
        var active = tasks.createTaskQuery().taskTenantId(Long.toString(identity.tenantId()))
                .taskCandidateOrAssigned(Long.toString(identity.actorId())).active().orderByTaskCreateTime().desc().listPage(0, 200);
        if (active.isEmpty()) return List.of();
        var processIds = active.stream().map(Task::getProcessInstanceId).distinct().toList();
        var byProcess = new HashMap<String, WorkflowModels.InstanceRow>();
        mapper.instancesByProcessIds(identity.tenantId(), processIds)
                .forEach(row -> byProcess.put(row.processInstanceId(), row));
        return active.stream().map(task -> task(task, byProcess.get(task.getProcessInstanceId()))).toList();
    }
    @Transactional public WorkflowModels.TaskView claim(String taskId){var i=TenantContext.require();Task task=requireTask(taskId,i.tenantId());if(task.getAssignee()!=null&&!task.getAssignee().equals(Long.toString(i.actorId())))throw new ApiException(CommonErrorCode.FORBIDDEN,"待办已由其他用户认领");if(task.getAssignee()==null){long candidates=tasks.createTaskQuery().taskId(taskId).taskCandidateUser(Long.toString(i.actorId())).count();if(candidates!=1)throw new ApiException(CommonErrorCode.FORBIDDEN,"当前用户不是该待办候选人");tasks.claim(taskId,Long.toString(i.actorId()));}return task(requireTask(taskId,i.tenantId()),mapper.instanceByProcess(i.tenantId(),task.getProcessInstanceId()));}
    @Transactional
    public void complete(String taskId, WorkflowModels.CompleteTask command) {
        var identity = TenantContext.require();
        String processId = requireTask(taskId, identity.tenantId()).getProcessInstanceId();
        String status = mapper.lockInstanceStatus(identity.tenantId(), processId);
        if (status != null && !"RUNNING".equals(status)) {
            throw new ApiException(CommonErrorCode.CONFLICT, "流程已结束，请刷新待办");
        }
        Task task = requireTask(taskId, identity.tenantId());
        if (!Long.toString(identity.actorId()).equals(task.getAssignee())) {
            throw new ApiException(CommonErrorCode.FORBIDDEN, "请先认领待办");
        }
        String remark = Objects.toString(command.comment(), "").trim();
        tasks.addComment(taskId, processId, "ISM_" + command.decision().name(), remark);
        if (command.decision() == WorkflowModels.Decision.REJECT) {
            runtime.deleteProcessInstance(processId, "REJECTED");
            mapper.finishInstance(identity.tenantId(), processId, "COMPLETED", "REJECTED");
            return;
        }
        tasks.complete(taskId, Map.of("decision", "APPROVE"));
        if (runtime.createProcessInstanceQuery().processInstanceId(processId).count() == 0) {
            mapper.finishInstance(identity.tenantId(), processId, "COMPLETED", "APPROVED");
        }
    }

    private Task requireTask(String taskId,long tenantId){Task task=tasks.createTaskQuery().taskId(taskId).taskTenantId(Long.toString(tenantId)).active().singleResult();if(task==null)throw new ApiException(CommonErrorCode.NOT_FOUND);return task;}
    private Map<String,Object> safeVariables(Map<String,Object> input){Map<String,Object> result=new HashMap<>();if(input==null)return result;if(input.size()>50)throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"流程变量不能超过 50 个");for(var e:input.entrySet()){if(RESERVED_VARIABLES.contains(e.getKey())||!e.getKey().matches("[A-Za-z][A-Za-z0-9_]{0,63}"))throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"流程变量名无效");Object value=e.getValue();if(value!=null&&!(value instanceof String||value instanceof Number||value instanceof Boolean))throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"流程变量只支持字符串、数字和布尔值");if(value instanceof String s&&s.length()>1000)throw new ApiException(CommonErrorCode.VALIDATION_FAILED,"流程变量值过长");result.put(e.getKey(),value);}return result;}
    private WorkflowModels.DefinitionRow require(long id){var row=mapper.definition(TenantContext.require().tenantId(),id);if(row==null)throw new ApiException(CommonErrorCode.NOT_FOUND);return row;}
    private WorkflowModels.DefinitionView view(WorkflowModels.DefinitionRow row){return new WorkflowModels.DefinitionView(Long.toString(row.id()),row.definitionCode(),row.definitionName(),row.businessType(),row.draftBpmn(),row.status(),row.currentVersion(),row.version(),row.updatedAt());}
    private WorkflowModels.InstanceView instance(WorkflowModels.InstanceRow row){return new WorkflowModels.InstanceView(Long.toString(row.id()),Long.toString(row.definitionId()),row.definitionVersion(),row.processInstanceId(),row.businessType(),row.businessId(),row.status(),row.result(),row.startedAt(),row.finishedAt());}
    private WorkflowModels.TaskView task(Task task, WorkflowModels.InstanceRow instance) {
        return new WorkflowModels.TaskView(task.getId(), task.getProcessInstanceId(), task.getTaskDefinitionKey(),
                task.getName(), task.getAssignee(), task.getCreateTime().toInstant().atZone(java.time.ZoneId.systemDefault()).toLocalDateTime(),
                instance == null ? null : instance.businessType(), instance == null ? null : instance.businessId());
    }
}
