package io.github.turbopro.ism.quality;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.github.turbopro.ism.common.api.error.ApiException;
import io.github.turbopro.ism.common.api.error.CommonErrorCode;
import io.github.turbopro.ism.common.infrastructure.authorization.AuthorizationContext;
import io.github.turbopro.ism.common.infrastructure.authorization.DataTarget;
import io.github.turbopro.ism.common.infrastructure.tenant.SiteContext;
import io.github.turbopro.ism.common.infrastructure.tenant.TenantContext;
import io.github.turbopro.ism.operation.AuditService;
import io.github.turbopro.ism.operation.OperationIdGenerator;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

@Service
public class QualityAcceptanceService {
    public record Finding(QualityStandardController.InspectionItem item, String value, Boolean passed) {}
    public record ConditionalApproval(String deviation, String followUpAction, BigDecimal allowedQuantity,
                                      LocalDate deadline, String approverId, String approverName, LocalDateTime approvedAt) {}
    public record View(String id, String acceptanceNo, String projectId, String projectName, String supplierName,
                       String standardVersionId, String standardCode, String standardName, int standardEdition,
                       String batchNo, BigDecimal inspectedQuantity, String result, List<Finding> findings, String ncrNo, boolean canApproveConditional, ConditionalApproval conditionalApproval,
                       LocalDateTime createdAt) {}
    public record Page(List<View> items, boolean hasNext) {}

    private static final int PAGE_SIZE = 20;
    private static final String CONDITIONAL_PERMISSION = "quality:acceptance:approve-conditional";
    private final QualityAcceptanceMapper mapper;
    private final QualityStandardMapper standards;
    private final QualityStandardService standardService;
    private final OperationIdGenerator ids;
    private final AuditService audit;
    private final ObjectMapper json;
    private final QualityNcrService nonconformances;

    public QualityAcceptanceService(QualityAcceptanceMapper mapper, QualityStandardMapper standards,
                                    QualityStandardService standardService, OperationIdGenerator ids,
                                    AuditService audit, ObjectMapper json, QualityNcrService nonconformances) {
        this.mapper = mapper;
        this.standards = standards;
        this.standardService = standardService;
        this.ids = ids;
        this.audit = audit;
        this.json = json;
        this.nonconformances = nonconformances;
    }

    public Page list(int page) {
        var rows = visibleRows(null, (long) page * PAGE_SIZE, PAGE_SIZE + 1);
        return new Page(rows.stream().limit(PAGE_SIZE).map(this::view).toList(), rows.size() > PAGE_SIZE);
    }

    private List<QualityAcceptanceMapper.Row> visibleRows(Long id, long offset, int limit) {
        var identity = TenantContext.require();
        var scope = AuthorizationContext.require().dataScope("project");
        return mapper.list(identity.tenantId(), identity.actorId(), id, siteId(), scope.type().name(),
                scope.organizationIds(), scope.projectIds(), offset, limit);
    }

    @Transactional
    public View approveConditional(long id, QualityAcceptanceController.ApproveConditional command) {
        var identity = TenantContext.require();
        if (!AuthorizationContext.require().hasAction("quality:acceptance:view")) {
            throw new ApiException(CommonErrorCode.FORBIDDEN);
        }
        var row = visibleRows(id, 0, 1).stream().findFirst()
                .orElseThrow(() -> new ApiException(CommonErrorCode.NOT_FOUND));
        if (row.createdBy() == identity.actorId()) {
            throw new ApiException(CommonErrorCode.FORBIDDEN, "登记人不能批准本单");
        }
        if (!row.result().equals("FAIL") || row.ncrNo() == null) {
            throw new ApiException(CommonErrorCode.CONFLICT, "仅关联不符合项的不通过验收可批准，请刷新后核对");
        }
        if (command.deadline().isBefore(LocalDate.now())) throw invalid("批准期限不能早于今天");
        if (command.allowedQuantity().compareTo(row.defectiveQuantity()) > 0) throw invalid("批准数量不能超过缺陷数量");
        int changed = mapper.approveConditional(identity.tenantId(), id, identity.actorId(), command.deviation().strip(),
                command.followUpAction().strip(), command.allowedQuantity(), command.deadline());
        if (changed != 1) throw new ApiException(CommonErrorCode.CONFLICT, "验收结果已更新，请刷新后核对");
        audit.append(new AuditService.AuditCommand("QUALITY_ACCEPTANCE_CONDITIONAL_APPROVE", "QUALITY_ACCEPTANCE",
                id, null, Map.of("result", "FAIL"), Map.of("result", "CONDITIONAL_PASS",
                "allowedQuantity", command.allowedQuantity(), "deadline", command.deadline().toString()), null, null));
        return view(mapper.inserted(identity.tenantId(), id));
    }

    @Transactional
    public View submit(QualityAcceptanceController.Submit command) {
        var identity = TenantContext.require();
        long projectId = parseId(command.projectId());
        var project = mapper.activeProject(identity.tenantId(), projectId);
        var scope = AuthorizationContext.require().dataScope("project");
        Long site = siteId();
        if (project == null || (site != null && site != project.organizationId())
                || !scope.allows(new DataTarget(project.organizationId(), projectId, project.managerId(),
                        project.createdBy()), identity.actorId())) {
            throw new ApiException(CommonErrorCode.NOT_FOUND, "进行中的项目不存在或无权访问");
        }
        long standardId = parseId(command.standardVersionId());
        var standard = standards.get(identity.tenantId(), standardId);
        if (standard == null || standard.publishedAt() == null) throw invalid("请选择已发布的质量标准");
        if (!Objects.equals(standards.latestPublishedId(identity.tenantId(), standard.code()), standardId)) {
            throw new ApiException(CommonErrorCode.CONFLICT, "该标准已发布新版，请重新匹配后提交");
        }
        var items = standardService.items(standard);
        if (items.isEmpty()) throw invalid("所选标准尚未配置检验项");
        var readings = new HashMap<Integer, QualityAcceptanceController.Reading>();
        for (var reading : command.readings()) {
            if (reading.itemIndex() >= items.size() || readings.putIfAbsent(reading.itemIndex(), reading) != null) {
                throw invalid("检验项索引重复或无效");
            }
        }
        var findings = new ArrayList<Finding>();
        for (int index = 0; index < items.size(); index++) {
            var item = items.get(index);
            var reading = readings.get(index);
            if (reading == null) {
                if (item.required()) throw invalid("必检项缺少结果：" + item.name());
                findings.add(new Finding(item, null, null));
                continue;
            }
            String value = reading.value().strip();
            boolean passed = evaluate(item, value, reading.passed(), identity);
            findings.add(new Finding(item, value, passed));
        }
        if (readings.isEmpty()) throw invalid("至少需要填写一项检验结果");
        String result = findings.stream().anyMatch(finding -> Boolean.FALSE.equals(finding.passed())) ? "FAIL" : "PASS";
        var failure = command.failure();
        if (result.equals("FAIL") && failure == null) throw invalid("不通过的验收须补充不符合项信息");
        long id = ids.nextId();
        try {
            mapper.insert(id, identity.tenantId(), command.acceptanceNo(), projectId, project.supplierId(), standardId,
                    command.batchNo() == null || command.batchNo().isBlank() ? null : command.batchNo().strip(),
                    command.inspectedQuantity(), result, encode(findings), identity.actorId());
        } catch (DuplicateKeyException exception) {
            throw new ApiException(CommonErrorCode.CONFLICT, "验收编号已存在，请核对台账");
        }
        if (result.equals("FAIL")) {
            var today = LocalDate.now();
            if (mapper.ownedFile(identity.tenantId(), identity.actorId(), parseId(failure.evidenceFileId())) == 0) {
                throw invalid("请上传当前账号可用的不符合项证据");
            }
            String summary = "验收编号 " + command.acceptanceNo() + "；" + failure.description().strip();
            var ncr = new QualityNcrModels.Create("QA-" + id, command.projectId(), "验收不通过 " + command.acceptanceNo(),
                    failure.category(), failure.severity(), summary, today, command.inspectedQuantity(),
                    failure.defectiveQuantity(), failure.unit(), failure.evidenceFileId(), failure.deadline(),
                    Long.toString(identity.actorId()));
            long ncrId = nonconformances.createFromAcceptance(ncr, projectId, project.organizationId(), project.supplierId());
            if (mapper.linkNonconformance(identity.tenantId(), id, ncrId) != 1) {
                throw new ApiException(CommonErrorCode.CONFLICT, "不符合项关联失败，请核对验收台账");
            }
        }
        audit.append(new AuditService.AuditCommand("QUALITY_ACCEPTANCE_SUBMIT", "QUALITY_ACCEPTANCE", id, null,
                Map.of(), Map.of("acceptanceNo", command.acceptanceNo(), "result", result), null, null));
        return view(mapper.inserted(identity.tenantId(), id));
    }

    private boolean evaluate(QualityStandardController.InspectionItem item, String value, Boolean passed,
                             TenantContext.Identity identity) {
        switch (item.type()) {
            case NUMBER -> {
                if (!value.matches("-?[0-9]{1,12}(\\.[0-9]{1,6})?")) throw invalid(item.name() + "：请输入有效数值");
                var number = new BigDecimal(value);
                return number.compareTo(item.minValue()) >= 0 && number.compareTo(item.maxValue()) <= 0;
            }
            case ENUM -> {
                if (!item.options().contains(value)) throw invalid(item.name() + "：请选择标准中的选项");
            }
            case ATTACHMENT, THIRD_PARTY_REPORT -> {
                if (mapper.ownedFile(identity.tenantId(), identity.actorId(), parseId(value)) == 0) {
                    throw invalid(item.name() + "：请上传可用的附件或报告");
                }
            }
            case TEXT -> { }
        }
        if (passed == null) throw invalid(item.name() + "：请选择检验判定");
        return passed;
    }

    private long parseId(String value) {
        try {
            long id = Long.parseLong(value);
            if (id > 0) return id;
        } catch (NumberFormatException ignored) { }
        throw invalid("记录 ID 无效");
    }

    private String encode(List<Finding> findings) {
        try { return json.writeValueAsString(findings); }
        catch (JsonProcessingException exception) { throw new IllegalStateException("Cannot encode quality findings", exception); }
    }

    private View view(QualityAcceptanceMapper.Row row) {
        try {
            List<Finding> findings = json.readValue(row.inspectedItems(), new TypeReference<>() {});
            boolean canApprove = row.result().equals("FAIL") && row.ncrNo() != null
                    && row.createdBy() != TenantContext.require().actorId()
                    && AuthorizationContext.require().hasAction(CONDITIONAL_PERMISSION);
            var approval = row.conditionApprovedBy() == null ? null : new ConditionalApproval(row.conditionDeviation(),
                    row.conditionAction(), row.conditionQuantity(), row.conditionDeadline(),
                    Long.toString(row.conditionApprovedBy()), row.conditionApproverName(), row.conditionApprovedAt());
            return new View(Long.toString(row.id()), row.acceptanceNo(), Long.toString(row.projectId()), row.projectName(),
                    row.supplierName(), Long.toString(row.standardVersionId()), row.standardCode(), row.standardName(),
                    row.standardEdition(), row.batchNo(), row.inspectedQuantity(), row.result(), findings, row.ncrNo(), canApprove, approval, row.createdAt());
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Cannot decode quality findings", exception);
        }
    }

    private Long siteId() { return SiteContext.current().map(SiteContext.Identity::siteId).orElse(null); }
    private ApiException invalid(String message) { return new ApiException(CommonErrorCode.VALIDATION_FAILED, message); }
}
