package io.github.turbopro.ism.quality;

import io.github.turbopro.ism.common.api.error.ApiException;
import io.github.turbopro.ism.common.api.error.CommonErrorCode;
import io.github.turbopro.ism.common.infrastructure.authorization.AuthorizationContext;
import io.github.turbopro.ism.common.infrastructure.tenant.TenantContext;
import io.github.turbopro.ism.common.infrastructure.tenant.SiteContext;
import io.github.turbopro.ism.operation.AuditService;
import io.github.turbopro.ism.operation.OperationIdGenerator;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Service
public class QualityDispositionService {
    public record View(String id, String type, BigDecimal quantity, String reason, String evidenceFileId, LocalDate validUntil,
                       String status, String proposedBy, String proposerName, LocalDateTime proposedAt, String reviewedBy,
                       String reviewerName, LocalDateTime reviewedAt, String reviewNote, boolean canReview) {}
    public record Page(List<View> items, boolean hasNext, boolean canPropose, BigDecimal defectiveQuantity, String unit) {}

    private static final int PAGE_SIZE = 20;
    private static final String PROPOSE = "quality:disposition:propose";
    private static final String REVIEW = "quality:disposition:review";
    private final QualityDispositionMapper mapper;
    private final QualityNcrService ncrs;
    private final QualityAcceptanceMapper files;
    private final OperationIdGenerator ids;
    private final AuditService audit;

    public QualityDispositionService(QualityDispositionMapper mapper, QualityNcrService ncrs,
                                     QualityAcceptanceMapper files, OperationIdGenerator ids, AuditService audit) {
        this.mapper = mapper;
        this.ncrs = ncrs;
        this.files = files;
        this.ids = ids;
        this.audit = audit;
    }

    public Page list(long ncrId, int page) {
        var ncr = requireNcr(ncrId);
        var rows = mapper.list(TenantContext.require().tenantId(), ncrId, (long) page * PAGE_SIZE, PAGE_SIZE + 1);
        boolean open = !ncr.status().equals("CLOSED");
        return new Page(rows.stream().limit(PAGE_SIZE).map(row -> view(row, open)).toList(), rows.size() > PAGE_SIZE,
                open && AuthorizationContext.require().hasAction(PROPOSE), ncr.defectiveQuantity(), ncr.unit());
    }

    @Transactional
    public View propose(long ncrId, QualityDispositionController.Propose command) {
        var identity = TenantContext.require();
        var ncr = lockOpenNcr(ncrId);
        if (command.quantity().compareTo(ncr.defectiveQuantity()) > 0) throw invalid("处置数量不能超过缺陷数量");
        Long file = command.evidenceFileId() == null ? null : parseFile(command.evidenceFileId());
        if (file != null && files.ownedFile(identity.tenantId(), identity.actorId(), file) == 0) {
            throw invalid("处置证据不是当前账号可用文件");
        }
        if (command.validUntil() != null && command.validUntil().isBefore(LocalDate.now())) throw invalid("有效期不能早于今天");
        if (command.type() == QualityDispositionController.Type.CONCESSION) {
            validateConcession(ncrId, command.quantity(), command.validUntil());
        }
        long id = ids.nextId();
        mapper.insert(identity.tenantId(), ncrId, id, command.type().name(), command.quantity(), command.reason().strip(),
                file, command.validUntil(), identity.actorId());
        record("QUALITY_DISPOSITION_PROPOSE", ncrId, id, "PENDING");
        return view(mapper.get(identity.tenantId(), ncrId, id), true);
    }

    @Transactional
    public View review(long ncrId, long id, QualityDispositionController.Review command) {
        var identity = TenantContext.require();
        lockOpenNcr(ncrId);
        var row = mapper.get(identity.tenantId(), ncrId, id);
        if (row == null) throw new ApiException(CommonErrorCode.NOT_FOUND);
        if (row.proposedBy() == identity.actorId()) throw new ApiException(CommonErrorCode.FORBIDDEN, "提交人不能评审本方案");
        if (!row.status().equals("PENDING")) throw new ApiException(CommonErrorCode.CONFLICT, "方案已评审");
        if (command.decision() == QualityDispositionController.Decision.APPROVED) {
            if (row.validUntil() != null && row.validUntil().isBefore(LocalDate.now())) throw invalid("方案已超过有效期");
            if (row.dispositionType().equals("CONCESSION")) validateConcession(ncrId, row.quantity(), row.validUntil());
        }
        String state = command.decision().name();
        if (mapper.review(identity.tenantId(), ncrId, id, state, command.note().strip(), identity.actorId()) != 1) {
            throw new ApiException(CommonErrorCode.CONFLICT, "方案已变更，请刷新后核对");
        }
        record("QUALITY_DISPOSITION_REVIEW", ncrId, id, state);
        return view(mapper.get(identity.tenantId(), ncrId, id), true);
    }

    private void validateConcession(long ncrId, BigDecimal quantity, LocalDate validUntil) {
        long tenantId = TenantContext.require().tenantId();
        var allowance = mapper.concession(tenantId, ncrId);
        if (allowance == null) throw invalid("让步接收须关联已批准有条件通过的验收");
        if (validUntil == null || validUntil.isBefore(LocalDate.now()) || validUntil.isAfter(allowance.deadline())) {
            throw invalid("让步有效期须在验收批准期限内");
        }
        var used = mapper.grantedConcessions(tenantId, ncrId).stream().reduce(BigDecimal.ZERO, BigDecimal::add);
        if (used.add(quantity).compareTo(allowance.quantity()) > 0) throw invalid("让步数量超过剩余批准范围");
    }

    private QualityNcrModels.Row requireNcr(long ncrId) {
        if (!AuthorizationContext.require().hasAction("quality:ncr:view")) throw new ApiException(CommonErrorCode.FORBIDDEN);
        var ncr = ncrs.require(ncrId);
        var site = SiteContext.current();
        if (site.isPresent() && site.get().siteId() != ncr.organizationId()) {
            throw new ApiException(CommonErrorCode.NOT_FOUND);
        }
        return ncr;
    }

    private QualityNcrModels.Row lockOpenNcr(long ncrId) {
        if (mapper.lockNcr(TenantContext.require().tenantId(), ncrId) == null) throw new ApiException(CommonErrorCode.NOT_FOUND);
        var ncr = requireNcr(ncrId);
        if (ncr.status().equals("CLOSED")) throw new ApiException(CommonErrorCode.CONFLICT, "不符合项已关闭");
        return ncr;
    }

    private long parseFile(String id) {
        try { return Long.parseLong(id); }
        catch (NumberFormatException exception) { throw invalid("证据文件 ID 无效"); }
    }

    private void record(String action, long ncrId, long id, String status) {
        audit.append(new AuditService.AuditCommand(action, "QUALITY_DISPOSITION", id, null,
                Map.of(), Map.of("ncrId", Long.toString(ncrId), "status", status), null, null));
    }

    private View view(QualityDispositionMapper.Row row, boolean open) {
        boolean canReview = open && row.status().equals("PENDING") && row.proposedBy() != TenantContext.require().actorId()
                && AuthorizationContext.require().hasAction(REVIEW);
        return new View(Long.toString(row.id()), row.dispositionType(), row.quantity(), row.reason(),
                row.evidenceFileId() == null ? null : row.evidenceFileId().toString(), row.validUntil(), row.status(),
                Long.toString(row.proposedBy()), row.proposerName(), row.proposedAt(),
                row.reviewedBy() == null ? null : row.reviewedBy().toString(), row.reviewerName(), row.reviewedAt(),
                row.reviewNote(), canReview);
    }

    private ApiException invalid(String message) { return new ApiException(CommonErrorCode.VALIDATION_FAILED, message); }
}
