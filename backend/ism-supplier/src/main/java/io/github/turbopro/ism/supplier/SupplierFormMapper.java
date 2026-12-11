package io.github.turbopro.ism.supplier;

import io.github.turbopro.ism.common.infrastructure.tenant.TenantScopedMapper;
import org.apache.ibatis.annotations.*;

@Mapper
interface SupplierFormMapper extends TenantScopedMapper {
    record Config(int version, String draftDefinition, String publishedRevisionId, String fieldAccess, String draftCoreLabels) {}

    @Select("""
            SELECT version, draft_definition, CAST(published_revision_id AS CHAR) AS published_revision_id, field_access, draft_core_labels
            FROM sup_custom_form_config WHERE tenant_id=#{tenantId}
            """)
    Config find(long tenantId);

    @Select("SELECT field_access FROM sup_custom_form_config WHERE tenant_id=#{tenantId}")
    String fieldAccess(long tenantId);

    @Select("SELECT field_access FROM sup_custom_form_config WHERE tenant_id=#{tenantId} FOR UPDATE")
    String lockFieldAccess(long tenantId);

    @Select("SELECT CAST(id AS CHAR) AS id, role_name AS name FROM iam_role WHERE tenant_id=#{tenantId} AND status='ACTIVE' ORDER BY role_name,id")
    java.util.List<SupplierFormService.FieldRole> fieldRoles(long tenantId);

    @Update("""
            UPDATE sup_custom_form_config SET field_access=#{access},version=version+1
            WHERE tenant_id=#{tenantId}
            """)
    int saveFieldAccess(long tenantId, String access);

    @Select("""
            SELECT EXISTS(SELECT 1 FROM sup_custom_form_revision WHERE tenant_id=#{tenantId}
                AND JSON_CONTAINS(definition, JSON_OBJECT('code', #{code})))
            """)
    boolean hasPublishedField(long tenantId, String code);

    @Insert("""
            INSERT INTO sup_custom_form_config(tenant_id,draft_definition)
            VALUES(#{tenantId},JSON_ARRAY()) ON DUPLICATE KEY UPDATE version=version
            """)
    int ensure(long tenantId);

    @Select("""
            SELECT version, draft_definition, CAST(published_revision_id AS CHAR) AS published_revision_id, field_access, draft_core_labels
            FROM sup_custom_form_config WHERE tenant_id=#{tenantId} FOR UPDATE
            """)
    Config lock(long tenantId);

    @Update("""
            UPDATE sup_custom_form_config SET draft_definition=#{definition},version=version+1
            WHERE tenant_id=#{tenantId}
            """)
    int save(long tenantId, String definition);

    @Update("""
            UPDATE sup_custom_form_config SET draft_core_labels=#{labels},version=version+1
            WHERE tenant_id=#{tenantId}
            """)
    int saveCoreLabels(long tenantId, String labels);

    @Select("SELECT core_labels FROM sup_custom_form_revision WHERE tenant_id=#{tenantId} AND id=#{revisionId}")
    String revisionCoreLabels(long tenantId, String revisionId);

    @Insert("""
            INSERT INTO sup_custom_form_revision(tenant_id,id,definition,published_by,core_labels)
            VALUES(#{tenantId},#{id},#{definition},#{actorId},#{coreLabels})
            """)
    int addRevision(long tenantId, long id, String definition, long actorId, String coreLabels);

    @Update("""
            UPDATE sup_custom_form_config SET published_revision_id=#{revisionId},version=version+1
            WHERE tenant_id=#{tenantId}
            """)
    int publish(long tenantId, long revisionId);

    record SupplierFields(long id, String revisionId, String fieldValues) {}

    @Select("""
            SELECT id, CAST(custom_form_revision_id AS CHAR) AS revision_id, custom_field_values AS field_values
            FROM sup_supplier WHERE tenant_id=#{tenantId} AND id=#{id} AND deleted=0
            """)
    SupplierFields supplierFields(long tenantId, long id);

    @Select("SELECT definition FROM sup_custom_form_revision WHERE tenant_id=#{tenantId} AND id=#{id}")
    String revision(long tenantId, String id);

    @Update("""
            UPDATE sup_supplier SET custom_form_revision_id=#{revisionId},custom_field_values=#{values},
                version=version+1,updated_by=#{actorId}
            WHERE tenant_id=#{tenantId} AND id=#{id} AND version=#{version} AND deleted=0 AND status <> 'EXITED'
            """)
    int saveValues(long tenantId, long id, int version, String revisionId, String values, long actorId);
    @Select("""
            SELECT CAST(id AS CHAR) FROM sup_custom_form_revision WHERE tenant_id=#{tenantId}
            ORDER BY published_at DESC,id DESC LIMIT 21 OFFSET #{offset}
            """)
    java.util.List<String> history(long tenantId, int offset);
}
