package io.github.turbopro.ism.supplier;

import io.github.turbopro.ism.common.infrastructure.tenant.TenantScopedMapper;
import org.apache.ibatis.annotations.*;

@Mapper
interface SupplierFormMapper extends TenantScopedMapper {
    record Config(int version, String draftDefinition, String publishedRevisionId) {}

    @Select("""
            SELECT version, draft_definition, CAST(published_revision_id AS CHAR) AS published_revision_id
            FROM sup_custom_form_config WHERE tenant_id=#{tenantId}
            """)
    Config find(long tenantId);

    @Insert("""
            INSERT INTO sup_custom_form_config(tenant_id,draft_definition)
            VALUES(#{tenantId},JSON_ARRAY()) ON DUPLICATE KEY UPDATE version=version
            """)
    int ensure(long tenantId);

    @Select("""
            SELECT version, draft_definition, CAST(published_revision_id AS CHAR) AS published_revision_id
            FROM sup_custom_form_config WHERE tenant_id=#{tenantId} FOR UPDATE
            """)
    Config lock(long tenantId);

    @Update("""
            UPDATE sup_custom_form_config SET draft_definition=#{definition},version=version+1
            WHERE tenant_id=#{tenantId}
            """)
    int save(long tenantId, String definition);

    @Insert("""
            INSERT INTO sup_custom_form_revision(tenant_id,id,definition,published_by)
            VALUES(#{tenantId},#{id},#{definition},#{actorId})
            """)
    int addRevision(long tenantId, long id, String definition, long actorId);

    @Update("""
            UPDATE sup_custom_form_config SET published_revision_id=#{revisionId},version=version+1
            WHERE tenant_id=#{tenantId}
            """)
    int publish(long tenantId, long revisionId);
}
