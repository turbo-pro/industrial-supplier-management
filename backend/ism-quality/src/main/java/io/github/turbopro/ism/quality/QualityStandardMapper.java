package io.github.turbopro.ism.quality;

import io.github.turbopro.ism.common.infrastructure.tenant.TenantScopedMapper;
import org.apache.ibatis.annotations.*;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface QualityStandardMapper extends TenantScopedMapper {
    record Row(long id, String code, int edition, String name, String category, String requirements,
               int version, LocalDateTime publishedAt, String inspectionItems) {}

    String FIELDS = "id,code,edition,name,category,requirements,version,published_at,inspection_items";

    @Select("SELECT " + FIELDS + " FROM qua_standard_version WHERE tenant_id=#{tenantId} ORDER BY id DESC LIMIT #{limit} OFFSET #{offset}")
    List<Row> list(long tenantId, long offset, int limit);

    @Select("SELECT " + FIELDS + """
         FROM qua_standard_version q
         WHERE q.tenant_id=#{tenantId} AND q.category=#{category} AND q.published_at IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM qua_standard_version later
             WHERE later.tenant_id=#{tenantId} AND later.code=q.code
               AND later.edition>q.edition AND later.published_at IS NOT NULL
           )
         ORDER BY q.code LIMIT #{limit} OFFSET #{offset}
        """)
    List<Row> match(long tenantId, String category, long offset, int limit);

    @Select("SELECT " + FIELDS + " FROM qua_standard_version WHERE tenant_id=#{tenantId} AND id=#{id}")
    Row get(long tenantId, long id);

    @Select("SELECT " + FIELDS + " FROM qua_standard_version WHERE tenant_id=#{tenantId} AND code=#{code} ORDER BY edition DESC LIMIT 1")
    Row latest(long tenantId, String code);

    @Select("""
        SELECT id FROM qua_standard_version WHERE tenant_id=#{tenantId} AND code=#{code} AND published_at IS NOT NULL
        ORDER BY edition DESC LIMIT 1
        """)
    Long latestPublishedId(long tenantId, String code);

    @Insert("""
        INSERT INTO qua_standard_version(id,tenant_id,code,edition,name,category,requirements,inspection_items)
        VALUES(#{id},#{tenantId},#{code},#{edition},#{name},#{category},#{requirements},#{inspectionItems})
        """)
    void insert(long id, long tenantId, String code, int edition, String name, String category, String requirements, String inspectionItems);

    @Update("""
        UPDATE qua_standard_version SET name=#{name},category=#{category},requirements=#{requirements},
          inspection_items=COALESCE(#{inspectionItems},inspection_items),version=version+1
        WHERE tenant_id=#{tenantId} AND id=#{id} AND published_at IS NULL AND version=#{version}
        """)
    int edit(long tenantId, long id, String name, String category, String requirements, String inspectionItems, int version);

    @Update("""
        UPDATE qua_standard_version SET published_at=CURRENT_TIMESTAMP(3),version=version+1
        WHERE tenant_id=#{tenantId} AND id=#{id} AND published_at IS NULL AND version=#{version}
        """)
    int publish(long tenantId, long id, int version);
}
