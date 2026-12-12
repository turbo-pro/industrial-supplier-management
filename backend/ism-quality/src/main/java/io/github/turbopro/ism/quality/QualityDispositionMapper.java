package io.github.turbopro.ism.quality;

import io.github.turbopro.ism.common.infrastructure.tenant.TenantScopedMapper;
import org.apache.ibatis.annotations.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface QualityDispositionMapper extends TenantScopedMapper {
    record Row(long id, String dispositionType, BigDecimal quantity, String reason, Long evidenceFileId,
               LocalDate validUntil, String status, long proposedBy, String proposerName, LocalDateTime proposedAt,
               Long reviewedBy, String reviewerName, LocalDateTime reviewedAt, String reviewNote) {}
    record Concession(BigDecimal quantity, LocalDate deadline) {}

    String QUERY = """
        SELECT d.id,d.disposition_type,d.quantity,d.reason,d.evidence_file_id,d.valid_until,d.status,
               d.proposed_by,u.display_name proposer_name,d.proposed_at,
               d.reviewed_by,r.display_name reviewer_name,d.reviewed_at,d.review_note
        FROM qua_disposition d
        LEFT JOIN iam_user u ON u.tenant_id=d.tenant_id AND u.id=d.proposed_by
        LEFT JOIN iam_user r ON r.tenant_id=d.tenant_id AND r.id=d.reviewed_by
        WHERE d.tenant_id=#{tenantId} AND d.ncr_id=#{ncrId}
        """;

    @Select("SELECT id FROM qua_nonconformance WHERE tenant_id=#{tenantId} AND id=#{ncrId} FOR UPDATE")
    Long lockNcr(long tenantId, long ncrId);

    @Select(QUERY + " ORDER BY d.id DESC LIMIT #{limit} OFFSET #{offset}")
    List<Row> list(long tenantId, long ncrId, long offset, int limit);

    @Select(QUERY + " AND d.id=#{id}")
    Row get(long tenantId, long ncrId, long id);

    @Insert("""
        INSERT INTO qua_disposition(id,tenant_id,ncr_id,disposition_type,quantity,reason,evidence_file_id,valid_until,proposed_by)
        VALUES(#{id},#{tenantId},#{ncrId},#{type},#{quantity},#{reason},#{fileId},#{validUntil},#{actorId})
        """)
    void insert(long tenantId, long ncrId, long id, String type, BigDecimal quantity, String reason,
                Long fileId, LocalDate validUntil, long actorId);

    @Update("""
        UPDATE qua_disposition SET status=#{decision},reviewed_by=#{actorId},review_note=#{note},reviewed_at=CURRENT_TIMESTAMP(3)
        WHERE tenant_id=#{tenantId} AND ncr_id=#{ncrId} AND id=#{id} AND status='PENDING' AND proposed_by != #{actorId}
        """)
    int review(long tenantId, long ncrId, long id, String decision, String note, long actorId);

    @Select("""
        SELECT condition_quantity quantity,condition_deadline deadline FROM qua_acceptance
        WHERE tenant_id=#{tenantId} AND ncr_id=#{ncrId} AND result='CONDITIONAL_PASS' FOR UPDATE
        """)
    Concession concession(long tenantId, long ncrId);

    @Select("""
        SELECT quantity FROM qua_disposition WHERE tenant_id=#{tenantId} AND ncr_id=#{ncrId}
          AND disposition_type='CONCESSION' AND status='APPROVED' FOR UPDATE
        """)
    List<BigDecimal> grantedConcessions(long tenantId, long ncrId);
}
