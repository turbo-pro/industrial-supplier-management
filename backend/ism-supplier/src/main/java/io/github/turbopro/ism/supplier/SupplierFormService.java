package io.github.turbopro.ism.supplier;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.github.turbopro.ism.common.api.error.ApiException;
import io.github.turbopro.ism.common.api.error.CommonErrorCode;
import io.github.turbopro.ism.common.infrastructure.tenant.TenantContext;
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

    private final SupplierFormMapper mapper;
    private final ObjectMapper json;
    private final OperationIdGenerator ids;
    private final AuditService audit;

    public SupplierFormService(SupplierFormMapper mapper, ObjectMapper json, OperationIdGenerator ids,
                               AuditService audit) {
        this.mapper = mapper;
        this.json = json;
        this.ids = ids;
        this.audit = audit;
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

    private String encode(List<Field> fields) {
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
