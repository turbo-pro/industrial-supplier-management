package io.github.turbopro.ism.workflow;

import io.github.turbopro.ism.common.infrastructure.tenant.TenantScopedMapper;
import org.apache.ibatis.annotations.*;
import java.util.List;

@Mapper
public interface WorkflowMapper extends TenantScopedMapper {
    @Select("SELECT id,tenant_id,definition_code,definition_name,business_type,draft_bpmn,status,current_version,version,updated_at FROM wf_definition WHERE tenant_id=#{tenantId} ORDER BY updated_at DESC,id DESC")
    List<WorkflowModels.DefinitionRow> definitions(long tenantId);
    @Select("SELECT id,tenant_id,definition_code,definition_name,business_type,draft_bpmn,status,current_version,version,updated_at FROM wf_definition WHERE tenant_id=#{tenantId} AND id=#{id}")
    WorkflowModels.DefinitionRow definition(long tenantId,long id);
    @Select("SELECT id,tenant_id,definition_code,definition_name,business_type,draft_bpmn,status,current_version,version,updated_at FROM wf_definition WHERE tenant_id=#{tenantId} AND definition_code=#{code}")
    WorkflowModels.DefinitionRow definitionByCode(long tenantId,String code);
    @Insert("INSERT INTO wf_definition(id,tenant_id,definition_code,definition_name,business_type,draft_bpmn,created_by,updated_by) VALUES(#{id},#{tenantId},#{code},#{name},#{businessType},#{bpmnXml},#{actorId},#{actorId})")
    int insertDefinition(long id,long tenantId,long actorId,String code,String name,String businessType,String bpmnXml);
    @Update("UPDATE wf_definition SET definition_name=#{name},business_type=#{businessType},draft_bpmn=#{bpmnXml},status='DRAFT',updated_by=#{actorId},version=version+1 WHERE tenant_id=#{tenantId} AND id=#{id} AND version=#{version}")
    int updateDefinition(long tenantId,long actorId,long id,String name,String businessType,String bpmnXml,int version);
    @Insert("INSERT INTO wf_definition_version(id,tenant_id,definition_id,definition_version,bpmn_xml,deployment_id,process_definition_id,published_by) VALUES(#{id},#{tenantId},#{definitionId},#{definitionVersion},#{bpmnXml},#{deploymentId},#{processDefinitionId},#{actorId})")
    int insertVersion(long id,long tenantId,long actorId,long definitionId,int definitionVersion,String bpmnXml,String deploymentId,String processDefinitionId);
    @Update("UPDATE wf_definition SET status='PUBLISHED',current_version=#{definitionVersion},updated_by=#{actorId},version=version+1 WHERE tenant_id=#{tenantId} AND id=#{id} AND version=#{version}")
    int markPublished(long tenantId,long actorId,long id,int definitionVersion,int version);
    @Select("SELECT id,definition_id,definition_version,process_definition_id,bpmn_xml FROM wf_definition_version WHERE tenant_id=#{tenantId} AND definition_id=#{definitionId} AND definition_version=#{definitionVersion}")
    WorkflowModels.DefinitionVersionRow definitionVersion(long tenantId,long definitionId,int definitionVersion);
    @Select("""
        SELECT v.definition_version,CAST(v.published_by AS CHAR) publisher_id,
               u.display_name publisher_name,v.published_at
        FROM wf_definition_version v
        LEFT JOIN iam_user u ON u.tenant_id=v.tenant_id AND u.id=v.published_by
        WHERE v.tenant_id=#{tenantId} AND v.definition_id=#{id}
        ORDER BY v.definition_version DESC LIMIT #{size} OFFSET #{offset}
        """)
    List<WorkflowModels.PublishedSummary> publishedVersions(long tenantId, long id, int size, long offset);

    @Insert("INSERT INTO wf_business_instance(id,tenant_id,definition_id,definition_version,process_instance_id,starter_id,business_type,business_id) VALUES(#{id},#{tenantId},#{definitionId},#{definitionVersion},#{processInstanceId},#{starterId},#{businessType},#{businessId})")
    int insertInstance(long id,long tenantId,long definitionId,int definitionVersion,String processInstanceId,long starterId,String businessType,String businessId);
    @Select("SELECT id,definition_id,definition_version,process_instance_id,starter_id,business_type,business_id,status,result,started_at,finished_at FROM wf_business_instance WHERE tenant_id=#{tenantId} AND process_instance_id=#{processInstanceId}")
    WorkflowModels.InstanceRow instanceByProcess(long tenantId,String processInstanceId);
    @Select("""
        <script>
        SELECT id,definition_id,definition_version,process_instance_id,starter_id,business_type,business_id,
               status,result,started_at,finished_at FROM wf_business_instance
        WHERE tenant_id=#{tenantId} AND process_instance_id IN
          <foreach collection="processIds" item="processId" open="(" separator="," close=")">#{processId}</foreach>
        </script>
        """)
    List<WorkflowModels.InstanceRow> instancesByProcessIds(long tenantId, List<String> processIds);

    @Select("""
        SELECT id,definition_id,definition_version,process_instance_id,starter_id,business_type,business_id,
               status,result,started_at,finished_at FROM wf_business_instance
        WHERE tenant_id=#{tenantId} AND starter_id=#{actorId}
        ORDER BY started_at DESC,id DESC LIMIT 200
        """)
    List<WorkflowModels.InstanceRow> instancesStartedBy(long tenantId,long actorId);

    @Select("""
        SELECT id,definition_id,definition_version,process_instance_id,starter_id,business_type,business_id,
               status,result,started_at,finished_at FROM wf_business_instance
        WHERE tenant_id=#{tenantId} AND starter_id=#{actorId} AND id=#{id}
        """)
    WorkflowModels.InstanceRow instanceStartedBy(long tenantId, long actorId, long id);

    @Select("""
        <script>
        SELECT CAST(i.id AS CHAR) id,d.definition_name,i.definition_version,CAST(i.starter_id AS CHAR) starter_id,
               u.display_name starter_name,i.business_type,i.business_id,i.status,i.result,i.started_at,i.finished_at
        FROM wf_business_instance i
        JOIN wf_definition d ON d.tenant_id=i.tenant_id AND d.id=i.definition_id
        LEFT JOIN iam_user u ON u.tenant_id=i.tenant_id AND u.id=i.starter_id
        WHERE i.tenant_id=#{tenantId}
        <if test="keyword != null">AND (i.business_id LIKE #{keyword} ESCAPE '=' OR d.definition_name LIKE #{keyword} ESCAPE '=')</if>
        <if test="status != null">AND i.status=#{status}</if>
        <if test="result != null">AND i.result=#{result}</if>
        ORDER BY i.started_at DESC,i.id DESC LIMIT #{limit} OFFSET #{offset}
        </script>
        """)
    List<WorkflowModels.MonitorRow> monitorInstances(long tenantId, String keyword, String status, String result,
                                                       long offset, int limit);

    @Select("""
        SELECT id,definition_id,definition_version,process_instance_id,starter_id,business_type,business_id,
               status,result,started_at,finished_at FROM wf_business_instance WHERE tenant_id=#{tenantId} AND id=#{id}
        """)
    WorkflowModels.InstanceRow instanceById(long tenantId, long id);

    @Select("""
        SELECT id,definition_id,definition_version,process_instance_id,starter_id,business_type,business_id,
               status,result,started_at,finished_at FROM wf_business_instance
        WHERE tenant_id=#{tenantId} AND starter_id=#{actorId} AND id=#{id} FOR UPDATE
        """)
    WorkflowModels.InstanceRow lockInstanceStartedBy(long tenantId, long actorId, long id);

    @Select("SELECT status FROM wf_business_instance WHERE tenant_id=#{tenantId} AND process_instance_id=#{processId} FOR UPDATE")
    String lockInstanceStatus(long tenantId, String processId);

    record ActorName(String id, String displayName) {}
    @Select("""
        <script>
        SELECT CAST(id AS CHAR) id,display_name FROM iam_user WHERE tenant_id=#{tenantId} AND id IN
        <foreach collection="userIds" item="userId" open="(" separator="," close=")">#{userId}</foreach>
        </script>
        """)
    List<ActorName> actorNames(long tenantId, List<Long> userIds);

    @Update("UPDATE wf_business_instance SET status=#{status},result=#{result},finished_at=CURRENT_TIMESTAMP(3) WHERE tenant_id=#{tenantId} AND process_instance_id=#{processInstanceId} AND status='RUNNING'")
    int finishInstance(long tenantId,String processInstanceId,String status,String result);
}
