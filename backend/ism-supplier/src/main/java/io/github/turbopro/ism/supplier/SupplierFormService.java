package io.github.turbopro.ism.supplier;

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
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class SupplierFormService {
    public record Field(@NotBlank @Pattern(regexp = "ext_[a-z][a-z0-9_]{0,59}") String code,
                        @NotBlank @Size(max = 80) String label, boolean required) {}
    public record Draft(@Min(0) int version, @NotNull @Size(max = 30) List<@NotNull @Valid Field> fields) {}
    public record Publish(@Min(0) int version) {}
    public record Configuration(int version, List<Field> fields, String publishedRevisionId) {}

    public record RecordFields(String revisionId, int version, List<Field> fields, Map<String, String> values, boolean canEdit) {}
    public record SaveValues(@NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String revisionId,
                             @Min(0) int version, @NotNull @Size(max = 30) Map<String, @NotNull @Size(max = 500) String> values) {}

    public record CreateWithFields(@NotNull @Valid SupplierModels.SaveSupplier supplier,
                                   @NotNull @Valid SaveValues customFields) {}

    public RecordFields publishedFields() {
        long tenantId = TenantContext.require().tenantId();
        var config = mapper.find(tenantId);
        String revision = config == null ? null : config.publishedRevisionId();
        return new RecordFields(revision, 0, revision == null ? List.of() : definition(tenantId, revision), Map.of(), false);
    }

    @Transactional
    public SupplierModels.SupplierView createWithFields(CreateWithFields command) {
        var actor = TenantContext.require();
        var config = mapper.lock(actor.tenantId());
        var fields = command.customFields();
        if (fields.version() != 0 || config == null || !fields.revisionId().equals(config.publishedRevisionId())) {
            throw new ApiException(CommonErrorCode.CONFLICT, "已发布字段版本发生变化，请重新加载扩展字段");
        }
        validateValues(definition(actor.tenantId(), fields.revisionId()), fields.values());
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
        mapper.addRevision(actor.tenantId(), revision, draft.draftDefinition(), actor.actorId());
        mapper.publish(actor.tenantId(), revision);
        append("SUPPLIER_FORM_PUBLISH", actor.tenantId(),
                Map.of("revisionId", Long.toString(revision), "version", command.version() + 1));
        return get();
    }

    public record Revision(String id, List<Field> fields) {}
    public record History(List<String> revisionIds, boolean hasNext) {}
    public record Restore(@Min(0) int version,
                          @NotBlank @Pattern(regexp = "[1-9][0-9]{0,18}") String revisionId) {}

    public History history(int page) {
        var ids = mapper.history(TenantContext.require().tenantId(), page * 20);
        return new History(ids.stream().limit(20).toList(), ids.size() > 20);
    }

    public Revision revision(String id) {
        return new Revision(id, definition(TenantContext.require().tenantId(), id));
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
        return fields(supplierId, supplier.version(), false, canEdit(supplier));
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
        validateValues(current.fields(), command.values());
        if (mapper.saveValues(actor.tenantId(), supplierId, command.version(), command.revisionId(),
                encode(command.values()), actor.actorId()) != 1) {
            throw new ApiException(CommonErrorCode.CONFLICT);
        }
        audit.append(new AuditService.AuditCommand("SUPPLIER_CUSTOM_FIELDS_UPDATE", "SUPPLIER", supplierId,
                null, Map.of(), Map.of("revisionId", command.revisionId()), null, null));
        return new RecordFields(current.revisionId(), current.version() + 1, current.fields(), command.values(), current.canEdit());
    }

    private void validateValues(List<Field> definition, Map<String, String> values) {
        var known = new HashSet<String>();
        for (Field field : definition) {
            known.add(field.code());
            if (field.required() && values.getOrDefault(field.code(), "").isBlank()) {
                throw new ApiException(CommonErrorCode.VALIDATION_FAILED, "请填写：" + field.label());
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
        if (config == null) return new Configuration(0, List.of(), null);
        try {
            return new Configuration(config.version(), json.readValue(config.draftDefinition(), new TypeReference<List<Field>>() {}),
                    config.publishedRevisionId());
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
