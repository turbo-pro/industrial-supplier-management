package io.github.turbopro.ism.quality;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.github.turbopro.ism.common.api.error.ApiException;
import io.github.turbopro.ism.common.api.error.CommonErrorCode;
import io.github.turbopro.ism.common.infrastructure.tenant.TenantContext;
import io.github.turbopro.ism.operation.AuditService;
import io.github.turbopro.ism.operation.OperationIdGenerator;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
public class QualityStandardService {
    public record View(String id, String code, int edition, String name, String category, String requirements,
                       int version, LocalDateTime publishedAt, List<QualityStandardController.InspectionItem> inspectionItems) {}
    public record Page(List<View> items, boolean hasNext) {}

    private static final int PAGE_SIZE = 20;
    private final QualityStandardMapper mapper;
    private final OperationIdGenerator ids;
    private final AuditService audit;
    private final ObjectMapper json;

    public QualityStandardService(QualityStandardMapper mapper, OperationIdGenerator ids, AuditService audit, ObjectMapper json) {
        this.mapper = mapper;
        this.ids = ids;
        this.audit = audit;
        this.json = json;
    }

    public Page list(int page) {
        var rows = mapper.list(TenantContext.require().tenantId(), (long) page * PAGE_SIZE, PAGE_SIZE + 1);
        return page(rows);
    }

    public Page match(String category, int page) {
        return page(mapper.match(TenantContext.require().tenantId(), category.strip(),
                (long) page * PAGE_SIZE, PAGE_SIZE + 1));
    }

    private Page page(List<QualityStandardMapper.Row> rows) {
        return new Page(rows.stream().limit(PAGE_SIZE).map(this::view).toList(), rows.size() > PAGE_SIZE);
    }

    @Transactional
    public View create(QualityStandardController.Create command) {
        return insert(TenantContext.require().tenantId(), command.code().toUpperCase(Locale.ROOT), 1, command.content());
    }

    @Transactional
    public View revise(long id) {
        long tenantId = TenantContext.require().tenantId();
        var source = require(tenantId, id);
        var latest = mapper.latest(tenantId, source.code());
        if (source.publishedAt() == null || latest.id() != source.id()) {
            throw new ApiException(CommonErrorCode.CONFLICT, "仅最新已发布版本可创建下一版草稿");
        }
        return insert(tenantId, source.code(), source.edition() + 1,
                new QualityStandardController.Content(source.name(), source.category(), source.requirements(), items(source)));
    }

    @Transactional
    public View edit(long id, QualityStandardController.Edit command) {
        long tenantId = TenantContext.require().tenantId();
        require(tenantId, id);
        var content = command.content();
        if (mapper.edit(tenantId, id, content.name().strip(), content.category().strip(),
                content.requirements().strip(), serializeItems(content.inspectionItems()), command.version()) != 1) {
            throw new ApiException(CommonErrorCode.CONFLICT, "版本已变更或已发布，请刷新后核对");
        }
        return view(require(tenantId, id));
    }

    @Transactional
    public View publish(long id, int version) {
        long tenantId = TenantContext.require().tenantId();
        require(tenantId, id);
        if (mapper.publish(tenantId, id, version) != 1) {
            throw new ApiException(CommonErrorCode.CONFLICT, "版本已变更或已发布，请刷新后核对");
        }
        var row = require(tenantId, id);
        record("QUALITY_STANDARD_PUBLISH", row);
        return view(row);
    }

    private View insert(long tenantId, String code, int edition, QualityStandardController.Content content) {
        long id = ids.nextId();
        try {
            mapper.insert(id, tenantId, code, edition, content.name().strip(), content.category().strip(),
                    content.requirements().strip(), serializeItems(content.inspectionItems()));
        } catch (DuplicateKeyException exception) {
            throw new ApiException(CommonErrorCode.CONFLICT, "此编码的版本已存在，请刷新后核对");
        }
        var row = require(tenantId, id);
        record("QUALITY_STANDARD_DRAFT_CREATE", row);
        return view(row);
    }

    private QualityStandardMapper.Row require(long tenantId, long id) {
        var row = mapper.get(tenantId, id);
        if (row == null) throw new ApiException(CommonErrorCode.NOT_FOUND);
        return row;
    }

    private void record(String action, QualityStandardMapper.Row row) {
        audit.append(new AuditService.AuditCommand(action, "QUALITY_STANDARD_VERSION", row.id(), null,
                Map.of(), Map.of("code", row.code(), "edition", row.edition()), null, null));
    }

    private String serializeItems(List<QualityStandardController.InspectionItem> items) {
        if (items == null) return null;
        var names = new HashSet<String>();
        for (var item : items) {
            String name = item.name().strip();
            if (!names.add(name.toLowerCase(Locale.ROOT))) throw invalidItem(name, "检验项名称重复");
            boolean hasRange = item.minValue() != null || item.maxValue() != null;
            if (item.type() == QualityStandardController.ItemType.NUMBER) {
                if (item.minValue() == null || item.maxValue() == null || item.minValue().compareTo(item.maxValue()) > 0) {
                    throw invalidItem(name, "请填写有效的数值上下限");
                }
            } else if (hasRange) {
                throw invalidItem(name, "只有数值检验项可以配置上下限");
            }
            var options = item.options();
            if (item.type() == QualityStandardController.ItemType.ENUM) {
                if (options == null || options.size() < 2 || options.stream().map(String::strip).distinct().count() != options.size()) {
                    throw invalidItem(name, "请填写至少两个不同的枚举选项");
                }
            } else if (options != null && !options.isEmpty()) {
                throw invalidItem(name, "只有枚举检验项可以配置选项");
            }
        }
        try {
            return json.writeValueAsString(items.stream().map(item -> new QualityStandardController.InspectionItem(
                    item.name().strip(), item.type(), item.required(), item.sampleSize(), item.minValue(), item.maxValue(),
                    item.options() == null ? null : item.options().stream().map(String::strip).toList())).toList());
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Cannot encode quality inspection items", exception);
        }
    }

    private List<QualityStandardController.InspectionItem> items(QualityStandardMapper.Row row) {
        if (row.inspectionItems() == null) return List.of();
        try {
            return json.readValue(row.inspectionItems(), new TypeReference<>() {});
        } catch (JsonProcessingException exception) {
            throw new IllegalStateException("Cannot decode quality inspection items", exception);
        }
    }

    private ApiException invalidItem(String name, String reason) {
        return new ApiException(CommonErrorCode.VALIDATION_FAILED, name + "：" + reason);
    }

    private View view(QualityStandardMapper.Row row) {
        return new View(Long.toString(row.id()), row.code(), row.edition(), row.name(), row.category(),
                row.requirements(), row.version(), row.publishedAt(), items(row));
    }
}
