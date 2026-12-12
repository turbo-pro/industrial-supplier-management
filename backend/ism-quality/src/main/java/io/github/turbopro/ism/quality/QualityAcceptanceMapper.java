package io.github.turbopro.ism.quality;

import io.github.turbopro.ism.common.infrastructure.tenant.TenantScopedMapper;
import org.apache.ibatis.annotations.*;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Set;

@Mapper
public interface QualityAcceptanceMapper extends TenantScopedMapper {
    record Project(long organizationId, long supplierId, long managerId, long createdBy) {}
    record Row(long id, String acceptanceNo, long projectId, String projectName, String supplierName,
               long standardVersionId, String standardCode, String standardName, int standardEdition,
               String batchNo, BigDecimal inspectedQuantity, String result, String inspectedItems, String ncrNo, BigDecimal defectiveQuantity,
               long createdBy, LocalDateTime createdAt, String conditionDeviation, String conditionAction,
               BigDecimal conditionQuantity, LocalDate conditionDeadline, Long conditionApprovedBy,
               String conditionApproverName, LocalDateTime conditionApprovedAt) {}

    String SELECT_RECORD = """
        SELECT a.id,a.acceptance_no,a.project_id,p.project_name,s.supplier_name,
               a.standard_version_id,v.code standard_code,v.name standard_name,v.edition standard_edition,
               a.batch_no,a.inspected_quantity,a.result,a.inspected_items,n.ncr_no,n.defective_quantity,
               a.created_by,a.created_at,a.condition_deviation,a.condition_action,a.condition_quantity,
               a.condition_deadline,a.condition_approved_by,u.display_name condition_approver_name,a.condition_approved_at
        FROM qua_acceptance a
        JOIN prj_project p ON p.tenant_id=a.tenant_id AND p.id=a.project_id
        JOIN sup_supplier s ON s.tenant_id=a.tenant_id AND s.id=a.supplier_id
        JOIN qua_standard_version v ON v.tenant_id=a.tenant_id AND v.id=a.standard_version_id
        LEFT JOIN qua_nonconformance n ON n.tenant_id=a.tenant_id AND n.id=a.ncr_id
        LEFT JOIN iam_user u ON u.tenant_id=a.tenant_id AND u.id=a.condition_approved_by
        WHERE a.tenant_id=#{tenantId}
        """;

    @Select("""
        SELECT p.organization_id,p.supplier_id,p.manager_id,p.created_by
        FROM prj_project p JOIN sup_supplier s ON s.tenant_id=p.tenant_id AND s.id=p.supplier_id
        WHERE p.tenant_id=#{tenantId} AND p.id=#{projectId} AND p.status='ACTIVE'
          AND s.status='ACTIVE' AND s.deleted=0 FOR UPDATE
        """)
    Project activeProject(long tenantId, long projectId);

    @Select("""
        SELECT COUNT(*) FROM res_file_object
        WHERE tenant_id=#{tenantId} AND id=#{fileId} AND owner_id=#{actorId} AND status='ACTIVE'
        """)
    int ownedFile(long tenantId, long actorId, long fileId);

    @Insert("""
        INSERT INTO qua_acceptance(id,tenant_id,acceptance_no,project_id,supplier_id,standard_version_id,
                                   batch_no,inspected_quantity,result,inspected_items,created_by)
        VALUES(#{id},#{tenantId},#{acceptanceNo},#{projectId},#{supplierId},#{standardVersionId},
               #{batchNo},#{inspectedQuantity},#{result},#{inspectedItems},#{actorId})
        """)
    void insert(long id, long tenantId, String acceptanceNo, long projectId, long supplierId, long standardVersionId,
                String batchNo, BigDecimal inspectedQuantity, String result, String inspectedItems, long actorId);

    @Update("UPDATE qua_acceptance SET ncr_id=#{ncrId} WHERE tenant_id=#{tenantId} AND id=#{id} AND ncr_id IS NULL")
    int linkNonconformance(long tenantId, long id, long ncrId);

    @Select(SELECT_RECORD + " AND a.id=#{id}")
    Row inserted(long tenantId, long id);

    @Update("""
        UPDATE qua_acceptance
        SET result='CONDITIONAL_PASS',condition_deviation=#{deviation},condition_action=#{followUpAction},
            condition_quantity=#{allowedQuantity},condition_deadline=#{deadline},condition_approved_by=#{actorId},
            condition_approved_at=CURRENT_TIMESTAMP(3)
        WHERE tenant_id=#{tenantId} AND id=#{id} AND result='FAIL' AND ncr_id IS NOT NULL AND created_by != #{actorId}
        """)
    int approveConditional(long tenantId, long id, long actorId, String deviation, String followUpAction,
                           BigDecimal allowedQuantity, LocalDate deadline);

    @Select("<script>" + SELECT_RECORD + """
        <if test="id != null">AND a.id=#{id}</if>
        <if test="siteId != null">AND p.organization_id=#{siteId}</if>
        <choose>
          <when test="scopeType == 'TENANT_ALL'"></when>
          <when test="scopeType == 'ORGANIZATION_SET' and !organizationIds.isEmpty()">
            AND p.organization_id IN <foreach collection="organizationIds" item="org" open="(" separator="," close=")">#{org}</foreach>
          </when>
          <when test="scopeType == 'PROJECT_SET' and !projectIds.isEmpty()">
            AND p.id IN <foreach collection="projectIds" item="project" open="(" separator="," close=")">#{project}</foreach>
          </when>
          <when test="scopeType == 'OWNED'">AND p.manager_id=#{actorId}</when>
          <when test="scopeType == 'CREATED'">AND p.created_by=#{actorId}</when>
          <otherwise>AND 1=0</otherwise>
        </choose>
        ORDER BY a.id DESC LIMIT #{limit} OFFSET #{offset}
        </script>
        """)
    List<Row> list(long tenantId, long actorId, Long id, Long siteId, String scopeType, Set<Long> organizationIds,
                   Set<Long> projectIds, long offset, int limit);
}
