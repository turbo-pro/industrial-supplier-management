package io.github.turbopro.ism.supplier;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.github.turbopro.ism.common.api.error.ApiException;
import io.github.turbopro.ism.common.api.error.CommonErrorCode;
import io.github.turbopro.ism.common.infrastructure.tenant.TenantContext;
import io.github.turbopro.ism.common.infrastructure.authorization.AuthorizationContext;
import io.github.turbopro.ism.operation.AuditService;
import io.github.turbopro.ism.operation.OperationIdGenerator;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SupplierFormService {
    public record CoreField(String code, String label, String behavior) {}

    private static final List<CoreField> CORE_FIELDS = List.of(
            new CoreField("code", "供应商编码", "建档必填，保存后不可修改"),
            new CoreField("name", "供应商名称", "建档及编辑必填"),
            new CoreField("type", "供应商类型", "必填，采用供应商类型枚举"),
            new CoreField("organizationId", "归属组织", "必填，受租户和组织权限约束"),
            new CoreField("unifiedSocialCreditCode", "统一社会信用代码", "选填，填写时校验格式和唯一性"),
            new CoreField("riskLevel", "风险等级", "必填，采用风险等级枚举"),
            new CoreField("status", "档案状态", "由业务状态操作维护"),
            new CoreField("version", "档案版本", "由系统管理，用于并发校验"));

    public List<CoreField> coreFields() {
        return CORE_FIELDS;
    }

    public record CoreLabels(Map<String, String> labels, int version) {}
    public record UpdateCoreLabels(@Min(0) int version,
            @NotNull @Size(max = 6) Map<@NotBlank String, @NotBlank @Size(max = 80) String> labels) {}

    public CoreLabels draftCoreLabels() {
        var config = mapper.find(TenantContext.require().tenantId());
        return new CoreLabels(config == null ? Map.of() : decodeLabels(config.draftCoreLabels()),
                config == null ? 0 : config.version());
    }

    @Transactional
    public Configuration saveCoreLabels(UpdateCoreLabels command) {
        long tenantId = TenantContext.require().tenantId();
        lock(tenantId, command.version());
        var labels = new HashMap<String, String>();
        for (var entry : command.labels().entrySet()) {
            boolean configurable = CORE_FIELDS.stream().anyMatch(field -> field.code().equals(entry.getKey())
                    && !Set.of("status", "version").contains(field.code()));
            if (!configurable) throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "该核心字段名称不可配置");
            labels.put(entry.getKey(), entry.getValue().strip());
        }
        mapper.saveCoreLabels(tenantId, encode(labels));
        append("SUPPLIER_FORM_CORE_LABELS_SAVE", tenantId, Map.of("codes", labels.keySet(), "version", command.version() + 1));
        return get();
    }

    private Map<String, String> decodeLabels(String value) {
        if (value == null) return Map.of();
        try {
            return json.readValue(value, new TypeReference<>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Invalid supplier core field labels", e);
        }
    }

    public Map<String, String> currentCoreLabels() {
        long tenantId = TenantContext.require().tenantId();
        var config = mapper.find(tenantId);
        return config == null || config.publishedRevisionId() == null ? Map.of()
                : decodeLabels(mapper.revisionCoreLabels(tenantId, config.publishedRevisionId()));
    }

    public enum FieldType { TEXT, DECIMAL, DATE }

    public record Field(@NotBlank @Pattern(regexp = "ext_[a-z][a-z0-9_]{0,59}") String code,
                        @NotBlank @Size(max = 80) String label, boolean required,
                        @JsonInclude(JsonInclude.Include.NON_NULL) @Size(max = 80) String group,
                        @JsonInclude(JsonInclude.Include.NON_NULL) FieldType type) {
        public Field {
            group = group == null || group.isBlank() ? null : group.trim();
        }
    }
    public record Draft(@Min(0) int version, @NotNull @Size(max = 30) List<@NotNull @Valid Field> fields) {}
    public record Publish(@Min(0) int version) {}
    public record Configuration(int version, List<Field> fields, String publishedRevisionId, Map<String, String> coreLabels) {}

    public record RecordFields(String revisionId, int version, List<Field> fields, Map<String, String> values, boolean canEdit) {}
    public record SaveValues(@NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String revisionId,
                             @Min(0) int version, @NotNull @Size(max = 30) Map<String, @NotNull @Size(max = 500) String> values) {}

    public record CreateWithFields(@NotNull @Valid SupplierModels.SaveSupplier supplier,
                                   @NotNull @Valid SaveValues customFields) {}

    public RecordFields publishedFields() {
        long tenantId = TenantContext.require().tenantId();
        var config = mapper.find(tenantId);
        String revision = config == null ? null : config.publishedRevisionId();
        return visibleFields(new RecordFields(revision, 0, revision == null ? List.of() : definition(tenantId, revision), Map.of(), false), decodeFieldAccess(mapper.fieldAccess(tenantId)));
    }

    @Transactional
    public SupplierModels.SupplierView createWithFields(CreateWithFields command) {
        var actor = TenantContext.require();
        var config = mapper.lock(actor.tenantId());
        var fields = command.customFields();
        if (fields.version() != 0 || config == null || !fields.revisionId().equals(config.publishedRevisionId())) {
            throw new ApiException(CommonErrorCode.CONFLICT, "已发布字段版本发生变化，请重新加载扩展字段");
        }
        var definition = definition(actor.tenantId(), fields.revisionId());
        var allowed = visibleFields(new RecordFields(fields.revisionId(), 0, definition, Map.of(), false),
                decodeFieldAccess(mapper.lockFieldAccess(actor.tenantId())));
        requireWritableFields(allowed, fields.values());
        if (definition.stream().anyMatch(field -> field.required() && !allowed.fields().contains(field))) {
            throw new ApiException(CommonErrorCode.FORBIDDEN, "当前权限无法完成供应商扩展字段建档");
        }
        validateValues(definition, fields.values());
        var supplier = suppliers.create(command.supplier());
        long supplierId = Long.parseLong(supplier.id());
        if (mapper.saveValues(actor.tenantId(), supplierId, supplier.version(), fields.revisionId(),
                encode(fields.values()), actor.actorId()) != 1) {
            throw new ApiException(CommonErrorCode.CONFLICT);
        }
        audit.append(new AuditService.AuditCommand("SUPPLIER_CUSTOM_FIELDS_UPDATE", "SUPPLIER", supplierId,
                null, Map.of(), Map.of("revisionId", fields.revisionId()), null, null));
        return suppliers.get(supplierId);
    }

    private final SupplierService suppliers;
    private final SupplierFormMapper mapper;
    private final ObjectMapper json;
    private final OperationIdGenerator ids;
    private final AuditService audit;

    public SupplierFormService(SupplierFormMapper mapper, ObjectMapper json, OperationIdGenerator ids,
                               AuditService audit, SupplierService suppliers) {
        this.mapper = mapper;
        this.json = json;
        this.ids = ids;
        this.audit = audit;
        this.suppliers = suppliers;
    }

    public Configuration get() {
        return view(mapper.find(TenantContext.require().tenantId()));
    }

    public record FieldRole(String id, String name) {}
    public record FieldAccess(int version, Map<String, Set<String>> restrictions, List<FieldRole> roles) {}
    public record UpdateFieldAccess(@Min(0) int version,
            @NotBlank @Pattern(regexp = "ext_[a-z][a-z0-9_]{0,59}") String code,
            boolean restricted,
            @NotNull @Size(max = 100) Set<@NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String> roleIds) {}

    public FieldAccess getFieldAccess() {
        long tenantId = TenantContext.require().tenantId();
        var config = mapper.find(tenantId);
        var restrictions = new HashMap<String, Set<String>>();
        if (config != null) {
            decodeFieldAccess(config.fieldAccess()).forEach((code, ids) -> restrictions.put(code,
                    ids.stream().map(String::valueOf).collect(java.util.stream.Collectors.toUnmodifiableSet())));
        }
        return new FieldAccess(config == null ? 0 : config.version(), restrictions, mapper.fieldRoles(tenantId));
    }

    @Transactional
    public Configuration updateFieldAccess(UpdateFieldAccess command) {
        long tenantId = TenantContext.require().tenantId();
        var config = lock(tenantId, command.version());
        var restrictions = new HashMap<>(decodeFieldAccess(config.fieldAccess()));
        boolean known = view(config).fields().stream().anyMatch(field -> field.code().equals(command.code()))
                || restrictions.containsKey(command.code())
                || mapper.hasPublishedField(tenantId, command.code());
        if (!known) throw new ApiException(CommonErrorCode.NOT_FOUND);
        if (command.restricted()) {
            var validIds = mapper.fieldRoles(tenantId).stream().map(FieldRole::id)
                    .collect(java.util.stream.Collectors.toSet());
            if (command.roleIds().isEmpty() || !validIds.containsAll(command.roleIds())) {
                throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "请选择本租户有效角色");
            }
            restrictions.put(command.code(), command.roleIds().stream().map(Long::parseLong)
                    .collect(java.util.stream.Collectors.toUnmodifiableSet()));
        } else {
            restrictions.remove(command.code());
        }
        mapper.saveFieldAccess(tenantId, encode(restrictions));
        append("SUPPLIER_FORM_FIELD_ACCESS_UPDATE", tenantId,
                Map.of("code", command.code(), "restricted", command.restricted(), "roleIds", command.roleIds()));
        return get();
    }

    @Transactional
    public Configuration save(Draft draft) {
        var actor = TenantContext.require();
        lock(actor.tenantId(), draft.version());
        var codes = new HashSet<String>();
        for (Field field : draft.fields()) {
            if (!codes.add(field.code())) {
                throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "扩展字段编码不能重复");
            }
        }
        mapper.save(actor.tenantId(), encode(draft.fields()));
        append("SUPPLIER_FORM_DRAFT_SAVE", actor.tenantId(), Map.of("version", draft.version() + 1));
        return get();
    }

    @Transactional
    public Configuration publish(Publish command) {
        var actor = TenantContext.require();
        var draft = lock(actor.tenantId(), command.version());
        long revision = ids.nextId();
        mapper.addRevision(actor.tenantId(), revision, draft.draftDefinition(), actor.actorId(), draft.draftCoreLabels());
        mapper.publish(actor.tenantId(), revision);
        append("SUPPLIER_FORM_PUBLISH", actor.tenantId(),
                Map.of("revisionId", Long.toString(revision), "version", command.version() + 1));
        return get();
    }

    public record Revision(String id, List<Field> fields, Map<String, String> coreLabels) {}
    public record History(List<String> revisionIds, boolean hasNext) {}
    public record Restore(@Min(0) int version,
                          @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String revisionId) {}

    public History history(int page) {
        var ids = mapper.history(TenantContext.require().tenantId(), page * 20);
        return new History(ids.stream().limit(20).toList(), ids.size() > 20);
    }

    public Revision revision(String id) {
        long tenantId = TenantContext.require().tenantId();
        return new Revision(id, definition(tenantId, id), decodeLabels(mapper.revisionCoreLabels(tenantId, id)));
    }

    @Transactional
    public Configuration restore(Restore command) {
        var actor = TenantContext.require();
        var current = lock(actor.tenantId(), command.version());
        if (mapper.revision(actor.tenantId(), command.revisionId()) == null) {
            throw new ApiException(CommonErrorCode.NOT_FOUND);
        }
        if (!command.revisionId().equals(current.publishedRevisionId())) {
            mapper.publish(actor.tenantId(), Long.parseLong(command.revisionId()));
            append("SUPPLIER_FORM_RESTORE", actor.tenantId(),
                    Map.of("revisionId", command.revisionId(), "version", command.version() + 1));
        }
        return get();
    }

    @Transactional(readOnly = true)
    public RecordFields fields(long supplierId) {
        var supplier = suppliers.get(supplierId);
        return visibleFields(fields(supplierId, supplier.version(), false, canEdit(supplier)), decodeFieldAccess(mapper.fieldAccess(TenantContext.require().tenantId())));
    }

    @Transactional
    public RecordFields saveValues(long supplierId, SaveValues command) {
        var actor = TenantContext.require();
        var supplier = suppliers.get(supplierId);
        if (supplier.status() == SupplierModels.Status.EXITED) {
            throw new ApiException(CommonErrorCode.CONFLICT, "已退出的供应商档案不可修改扩展字段");
        }
        var current = fields(supplierId, supplier.version(), true, canEdit(supplier));
        if (current.version() != command.version() || !command.revisionId().equals(current.revisionId())) {
            throw new ApiException(CommonErrorCode.CONFLICT, "档案或字段版本已更新，请重新打开详情");
        }
        var access = decodeFieldAccess(mapper.lockFieldAccess(actor.tenantId()));
        var visible = visibleFields(current, access);
        if (!visible.canEdit() && !current.fields().isEmpty()) {
            throw new ApiException(CommonErrorCode.FORBIDDEN, "没有可编辑的供应商扩展字段");
        }
        requireWritableFields(visible, command.values());
        var merged = new HashMap<>(current.values());
        visible.fields().forEach(field -> merged.remove(field.code()));
        merged.putAll(command.values());
        if (current.fields().stream().anyMatch(field -> field.required() && !visible.fields().contains(field)
                && merged.getOrDefault(field.code(), "").isBlank())) {
            throw new ApiException(CommonErrorCode.FORBIDDEN, "当前权限无法完成供应商扩展字段保存");
        }
        validateValues(current.fields(), merged);
        if (mapper.saveValues(actor.tenantId(), supplierId, command.version(), command.revisionId(),
                encode(merged), actor.actorId()) != 1) {
            throw new ApiException(CommonErrorCode.CONFLICT);
        }
        audit.append(new AuditService.AuditCommand("SUPPLIER_CUSTOM_FIELDS_UPDATE", "SUPPLIER", supplierId,
                null, Map.of(), Map.of("revisionId", command.revisionId()), null, null));
        return visibleFields(new RecordFields(current.revisionId(), current.version() + 1, current.fields(), merged, current.canEdit()), access);
    }

    private Map<String, Set<Long>> decodeFieldAccess(String policy) {
        if (policy == null) return Map.of();
        try {
            return json.readValue(policy, new TypeReference<>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Invalid supplier field access policy", e);
        }
    }

    private RecordFields visibleFields(RecordFields record, Map<String, Set<Long>> access) {
        if (access.isEmpty()) return record;
        var roles = AuthorizationContext.require().activeTenantRoleIds();
        var allowed = record.fields().stream().filter(field -> !access.containsKey(field.code())
                || access.get(field.code()).stream().anyMatch(roles::contains)).toList();
        var values = new HashMap<String, String>();
        for (Field field : allowed) {
            if (record.values().containsKey(field.code())) values.put(field.code(), record.values().get(field.code()));
        }
        return new RecordFields(record.revisionId(), record.version(), allowed, values, record.canEdit() && !allowed.isEmpty());
    }

    private void requireWritableFields(RecordFields allowed, Map<String, String> values) {
        var codes = new HashSet<String>();
        allowed.fields().forEach(field -> codes.add(field.code()));
        if (!codes.containsAll(values.keySet())) {
            throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "存在不可写入或未定义的扩展字段");
        }
    }

    private void validateValues(List<Field> definition, Map<String, String> values) {
        var known = new HashSet<String>();
        for (Field field : definition) {
            known.add(field.code());
            if (field.required() && values.getOrDefault(field.code(), "").isBlank()) {
                throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "请填写：" + field.label());
            }
            String value = values.get(field.code());
            if (value == null || value.isBlank() || field.type() == null) continue;
            if (field.type() == FieldType.DECIMAL && !value.matches("-?[0-9]{1,18}(\\.[0-9]{1,6})?")) {
                throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "请输入有效数值：" + field.label());
            }
            if (field.type() == FieldType.DATE) {
                try {
                    if (!value.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")) {
                        throw new java.time.format.DateTimeParseException("Invalid date format", value, 0);
                    }
                    java.time.LocalDate.parse(value);
                } catch (java.time.format.DateTimeParseException e) {
                    throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "请输入有效日期：" + field.label());
                }
            }
        }
        if (!known.containsAll(values.keySet())) {
            throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "存在未定义的扩展字段");
        }
    }

    private List<Field> definition(long tenantId, String revision) {
        try {
            String value = mapper.revision(tenantId, revision);
            if (value == null) throw new ApiException(CommonErrorCode.NOT_FOUND);
            return json.readValue(value, new TypeReference<>() {});
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Invalid supplier field definition", e);
        }
    }

    private boolean canEdit(SupplierModels.SupplierView supplier) {
        return supplier.status() != SupplierModels.Status.EXITED
                && AuthorizationContext.require().hasAction("supplier:master:update");
    }

    private RecordFields fields(long supplierId, int version, boolean lockCurrent, boolean canEdit) {
        long tenantId = TenantContext.require().tenantId();
        var stored = mapper.supplierFields(tenantId, supplierId);
        if (stored == null) throw new ApiException(CommonErrorCode.NOT_FOUND);
        String revision = stored.revisionId();
        if (revision == null) {
            var config = lockCurrent ? mapper.lock(tenantId) : mapper.find(tenantId);
            revision = config == null ? null : config.publishedRevisionId();
        }
        if (revision == null) return new RecordFields(null, version, List.of(), Map.of(), false);
        try {
            List<Field> definition = definition(tenantId, revision);
            Map<String, String> values = stored.fieldValues() == null ? Map.of()
                    : json.readValue(stored.fieldValues(), new TypeReference<>() {});
            return new RecordFields(revision, version, definition, values, canEdit && !definition.isEmpty());
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Invalid supplier field snapshot", e);
        }
    }

    private SupplierFormMapper.Config lock(long tenantId, int version) {
        mapper.ensure(tenantId);
        var config = mapper.lock(tenantId);
        if (config.version() != version) {
            throw new ApiException(CommonErrorCode.CONFLICT, "表单配置已更新，请刷新后重试");
        }
        return config;
    }

    private Configuration view(SupplierFormMapper.Config config) {
        if (config == null) return new Configuration(0, List.of(), null, Map.of());
        try {
            return new Configuration(config.version(), json.readValue(config.draftDefinition(), new TypeReference<List<Field>>() {}),
                    config.publishedRevisionId(), decodeLabels(config.draftCoreLabels()));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Invalid supplier form definition", e);
        }
    }

    private String encode(Object fields) {
        try {
            return json.writeValueAsString(fields);
        } catch (JsonProcessingException e) {
            throw new IllegalStateException("Cannot serialize supplier form fields", e);
        }
    }

    private void append(String action, long tenantId, Map<String, Object> summary) {
        audit.append(new AuditService.AuditCommand(action, "SUPPLIER_FORM", tenantId, null,
                Map.of(), summary, null, null));
    }
}
