package io.github.turbopro.ism.quality;

import io.github.turbopro.ism.common.api.error.ApiException;
import io.github.turbopro.ism.common.api.error.CommonErrorCode;
import io.github.turbopro.ism.common.infrastructure.tenant.TenantContext;
import io.github.turbopro.ism.operation.AuditService;
import io.github.turbopro.ism.operation.OperationIdGenerator;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Map;

@Service
public class QualityStandardService {
    public record View(String id, String code, int edition, String name, String category, String requirements,
                       int version, LocalDateTime publishedAt) {}
    public record Page(List<View> items, boolean hasNext) {}

    private static final int PAGE_SIZE = 20;
    private final QualityStandardMapper mapper;
    private final OperationIdGenerator ids;
    private final AuditService audit;

    public QualityStandardService(QualityStandardMapper mapper, OperationIdGenerator ids, AuditService audit) {
        this.mapper = mapper;
        this.ids = ids;
        this.audit = audit;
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
                new QualityStandardController.Content(source.name(), source.category(), source.requirements()));
    }

    @Transactional
    public View edit(long id, QualityStandardController.Edit command) {
        long tenantId = TenantContext.require().tenantId();
        require(tenantId, id);
        var content = command.content();
        if (mapper.edit(tenantId, id, content.name().strip(), content.category().strip(),
                content.requirements().strip(), command.version()) != 1) {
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
                    content.requirements().strip());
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

    private View view(QualityStandardMapper.Row row) {
        return new View(Long.toString(row.id()), row.code(), row.edition(), row.name(), row.category(),
                row.requirements(), row.version(), row.publishedAt());
    }
}
