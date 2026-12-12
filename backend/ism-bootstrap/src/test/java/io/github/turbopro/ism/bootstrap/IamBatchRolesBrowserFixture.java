package io.github.turbopro.ism.bootstrap;

import com.fasterxml.jackson.databind.ObjectMapper;
import io.github.turbopro.ism.common.infrastructure.tenant.TenantContext;
import io.github.turbopro.ism.iam.access.AccessModels;
import io.github.turbopro.ism.iam.access.AccessService;
import io.github.turbopro.ism.platform.tenant.TenantService;
import io.github.turbopro.ism.platform.packageplan.PackagePlanService;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.*;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import static org.assertj.core.api.Assertions.*;

/** Explicitly selected by the browser runner, never part of the ordinary *IT suite. */
@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT,properties={"ism.print.worker-enabled=false","ism.subscription-reminders.enabled=false","server.address=127.0.0.1"})
@Testcontainers @DirtiesContext(classMode=DirtiesContext.ClassMode.AFTER_CLASS)
class IamBatchRolesBrowserFixture {
    @Container static final MySQLContainer<?> MYSQL=new MySQLContainer<>("mysql:8.0").withDatabaseName("batch_roles_browser").withUsername("ism").withPassword("ism");
    static final Path STORAGE=Path.of(System.getProperty("java.io.tmpdir"),"ism-batch-browser-"+UUID.randomUUID());
    @DynamicPropertySource static void properties(DynamicPropertyRegistry r){r.add("spring.datasource.url",MYSQL::getJdbcUrl);r.add("spring.datasource.username",MYSQL::getUsername);r.add("spring.datasource.password",MYSQL::getPassword);r.add("ism.storage.local-root",STORAGE::toString);}
    @AfterAll static void cleanup()throws Exception{if(Files.exists(STORAGE))try(var paths=Files.walk(STORAGE)){for(var p:paths.sorted(Comparator.reverseOrder()).toList())Files.delete(p);}}
    @Autowired JdbcTemplate jdbc;@Autowired TenantService tenants;@Autowired PackagePlanService plans;@Autowired AccessService access;@LocalServerPort int port;
    @Test void realBrowserWorkflowAndFinalDatabaseAssertions()throws Exception{
        Path control=Path.of(Objects.requireNonNull(System.getProperty("ism.browser.fixture-dir"))).toRealPath();
        var f=IamBatchRoleData.seed(jdbc,tenants,plans,access);
        long organization = jdbc.queryForObject(
                "SELECT id FROM iam_organization WHERE tenant_id=? AND parent_id IS NULL", Long.class, f.tenant());
        String approverId;
        try (var context = TenantContext.open(f.tenant(), f.admin())) {
            var role = access.createRole(new AccessModels.CreateRole("QUALITY_APPROVER", "质量批准角色"));
            access.grantRole(Long.parseLong(role.id()), new AccessModels.GrantRole(role.version(),
                    Set.of("iam:menu:view", "iam:organization:view", "quality:acceptance:view",
                            "quality:acceptance:approve-conditional", "quality:ncr:view", "quality:disposition:review",
                            "workflow:instance:start"),
                    Set.of("QUALITY_ACCEPTANCE", "QUALITY_NCR"),
                    List.of(new AccessModels.DataScopeGrant("project", "TENANT_ALL", Set.of()),
                            new AccessModels.DataScopeGrant("quality:ncr", "TENANT_ALL", Set.of()))));
            approverId = access.createUser(new AccessModels.CreateUser("quality-approver", "质量批准员",
                    IamBatchRoleData.PASSWORD, Long.toString(organization), Set.of(role.id()))).id();
        }
        jdbc.update("UPDATE iam_user SET force_password_change=0 WHERE tenant_id=? AND id=?", f.tenant(), Long.parseLong(approverId));
        jdbc.update("""
                INSERT INTO sup_supplier(id,tenant_id,organization_id,supplier_code,supplier_name,supplier_type,status,created_by,updated_by)
                VALUES(90001,?,?,'PERSON-FIXTURE','人员验收供应商','SERVICE_PROVIDER','ACTIVE',?,?)
                """, f.tenant(), organization, f.admin(), f.admin());
        jdbc.update("""
                INSERT INTO res_supplier_person(id,tenant_id,organization_id,supplier_id,person_code,person_name,id_type,
                    id_number_hash,id_number_masked,job_title,created_by,updated_by)
                VALUES(90002,?,?,90001,'PERSON-DETAIL','人员详情验收','NATIONAL_ID',REPEAT('a',64),'**************1234','巡检员',?,?)
                """, f.tenant(), organization, f.admin(), f.admin());
        jdbc.update("""
                INSERT INTO res_supplier_asset(id,tenant_id,organization_id,supplier_id,asset_code,asset_name,asset_type,
                    status,inspection_expiry_date,created_by,updated_by)
                VALUES(90004,?,?,90001,'ASSET-DETAIL','交接验收设备','EQUIPMENT','AVAILABLE','2027-01-31',?,?)
                """, f.tenant(), organization, f.admin(), f.admin());
        jdbc.update("""
                INSERT INTO prj_project(id,tenant_id,organization_id,supplier_id,project_code,project_name,project_type,
                    planned_start_date,planned_end_date,manager_id,created_by,updated_by)
                VALUES(90005,?,?,90001,'ASSET-PROJECT','设备归属验收项目','MAINTENANCE','2026-01-01','2026-12-31',?,?,?)
                """, f.tenant(), organization, f.admin(), f.admin(), f.admin());
        jdbc.update("UPDATE prj_project SET status='ACTIVE' WHERE tenant_id=? AND id=90005", f.tenant());
        jdbc.update("UPDATE res_supplier_person SET project_id=90005 WHERE tenant_id=? AND id=90002", f.tenant());
        jdbc.update("""
                INSERT INTO saf_issue(id,tenant_id,organization_id,project_id,supplier_id,issue_no,title,category,severity,
                    description,discovered_at,deadline,responsible_user_id,created_by,updated_by)
                VALUES(90006,?,?,90005,90001,'ISSUE-PROOF','整改证据验收','EQUIPMENT','MEDIUM','检查记录',
                    CURRENT_TIMESTAMP,CURRENT_DATE + INTERVAL 1 DAY,?,?,?)
                """, f.tenant(), organization, f.admin(), f.admin(), f.admin());
        for (int n = 1; n <= 20; n++) {
            jdbc.update("""
                    INSERT INTO saf_issue(id,tenant_id,organization_id,project_id,supplier_id,issue_no,title,category,severity,
                        description,discovered_at,deadline,responsible_user_id,created_by,updated_by,updated_at)
                    VALUES(?,?,?,90005,90001,?,'历史隐患','EQUIPMENT','MEDIUM','验收记录',
                        '2025-01-01','2025-01-02',?,?,?,'2025-01-01')
                    """, 91000 + n, f.tenant(), organization, "PAGED-" + n, f.admin(), f.admin(), f.admin());
        }
        Files.writeString(control.resolve("fixture.json"),new ObjectMapper().writeValueAsString(Map.of("code",f.code(),"first",f.first(),"second",f.second(),"unchanged",f.unchanged(),"baseRole",f.baseRole())));
        Files.writeString(control.resolve("ready"),"http://127.0.0.1:"+port);
        long deadline=System.nanoTime()+Duration.ofMinutes(5).toNanos();
        while(!Files.exists(control.resolve("finish"))&&System.nanoTime()<deadline){assertThat(Files.exists(control.resolve("abort"))).isFalse();Thread.sleep(100);}
        assertThat(Files.exists(control.resolve("finish"))).isTrue();
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM wf_business_instance i
                JOIN ACT_HI_COMMENT c ON c.PROC_INST_ID_=i.process_instance_id AND c.TYPE_='ISM_WITHDRAW'
                WHERE i.tenant_id=? AND i.business_id='WF-WITHDRAW' AND i.starter_id=?
                  AND i.status='CANCELLED' AND i.result='CANCELLED' AND i.finished_at IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM ACT_RU_TASK t WHERE t.PROC_INST_ID_=i.process_instance_id)
                """, Long.class, f.tenant(), f.admin())).isOne();

        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM wf_business_instance
                WHERE tenant_id=? AND business_id='WF-MONITOR-OTHER'
                  AND starter_id=? AND definition_version=2 AND status='RUNNING'
                """, Long.class, f.tenant(), Long.parseLong(approverId))).isOne();

        assertThat(jdbc.queryForList("""
                SELECT c.TYPE_ FROM ACT_HI_COMMENT c JOIN wf_business_instance i ON i.process_instance_id=c.PROC_INST_ID_
                WHERE i.tenant_id=? AND i.business_id='WF-DEMO-2' AND c.TYPE_ IN ('ISM_APPROVE','ISM_REJECT')
                """, String.class, f.tenant())).containsExactlyInAnyOrder("ISM_APPROVE", "ISM_REJECT");

        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM wf_definition d
                JOIN wf_definition_version first ON first.tenant_id=d.tenant_id AND first.definition_id=d.id
                JOIN wf_definition_version latest ON latest.tenant_id=d.tenant_id AND latest.definition_id=d.id
                WHERE d.tenant_id=? AND d.definition_code='supplier_review' AND d.status='DRAFT' AND d.current_version=2
                  AND first.definition_version=1 AND latest.definition_version=2
                  AND d.draft_bpmn=first.bpmn_xml AND latest.bpmn_xml LIKE '%材料初审%'
                """, Long.class, f.tenant())).isOne();

        assertThat(jdbc.queryForList("""
                SELECT CONCAT(definition_version, ':', status, ':', result) FROM wf_business_instance
                WHERE tenant_id=? AND business_id IN ('WF-DEMO-1','WF-DEMO-2') ORDER BY business_id
                """, String.class, f.tenant())).containsExactly("1:COMPLETED:APPROVED", "2:COMPLETED:REJECTED");

        assertThat(jdbc.queryForList("""
                SELECT CONCAT(d.reason, '=', d.status) FROM qua_disposition d JOIN qua_acceptance a
                  ON a.tenant_id=d.tenant_id AND a.ncr_id=d.ncr_id
                WHERE d.tenant_id=? AND a.acceptance_no='QA-FAIL'
                  AND d.disposition_type='CONCESSION' AND d.quantity=0.4 AND d.reviewed_by=?
                """, String.class, f.tenant(), Long.parseLong(approverId)))
                .containsExactlyInAnyOrder("首批限定用途接收=APPROVED", "第二批限定用途接收=REJECTED");

        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM qua_acceptance a
                JOIN qua_nonconformance n ON n.tenant_id=a.tenant_id AND n.id=a.ncr_id
                JOIN res_file_object f ON f.tenant_id=n.tenant_id AND f.id=n.evidence_file_id
                WHERE a.tenant_id=? AND a.acceptance_no='QA-FAIL' AND n.status='OPEN'
                  AND n.project_id=a.project_id AND n.supplier_id=a.supplier_id
                  AND n.responsible_user_id=a.created_by AND f.original_name='acceptance-failure.pdf'
                  AND n.description LIKE '%板材厚度超过验收上限%'
                """, Long.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM qua_nonconformance WHERE tenant_id=?
                  AND description LIKE '验收编号 QA-FAIL；%'
                """, Long.class, f.tenant())).isOne();

        assertThat(jdbc.queryForList("""
                SELECT a.result FROM qua_acceptance a JOIN qua_standard_version v
                  ON v.id=a.standard_version_id AND v.tenant_id=a.tenant_id
                WHERE a.tenant_id=? AND a.project_id=90005 AND a.supplier_id=90001
                  AND a.batch_no='BATCH-QA' AND v.edition=2
                  AND JSON_UNQUOTE(JSON_EXTRACT(a.inspected_items, '$[0].item.name'))='板材厚度'
                  AND (a.acceptance_no='QA-PASS' OR a.acceptance_no='QA-FAIL')
                ORDER BY a.acceptance_no
                """, String.class, f.tenant())).containsExactly("CONDITIONAL_PASS", "PASS");

        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM qua_acceptance WHERE tenant_id=? AND acceptance_no='QA-FAIL'
                  AND result='CONDITIONAL_PASS' AND condition_approved_by=? AND condition_quantity=0.5
                  AND condition_deadline='2099-02-03' AND condition_action='余量隔离并复检'
                  AND JSON_UNQUOTE(JSON_EXTRACT(inspected_items, '$[0].passed'))='false'
                """, Long.class, f.tenant(), Long.parseLong(approverId))).isOne();
        assertThat(jdbc.queryForList("""
                SELECT CAST(JSON_UNQUOTE(JSON_EXTRACT(inspection_items, '$[0].maxValue')) AS DECIMAL(18,6))
                FROM qua_standard_version WHERE tenant_id=? AND code='STANDARD-E2E'
                  AND JSON_UNQUOTE(JSON_EXTRACT(inspection_items, '$[0].name'))='板材厚度'
                  AND JSON_UNQUOTE(JSON_EXTRACT(inspection_items, '$[0].sampleSize'))='3'
                ORDER BY edition
                """, java.math.BigDecimal.class, f.tenant()))
                .containsExactly(new java.math.BigDecimal("12.000000"), new java.math.BigDecimal("15.000000"));
        assertThat(jdbc.queryForList("""
                SELECT requirements FROM qua_standard_version WHERE tenant_id=? AND code='STANDARD-E2E' ORDER BY edition
                """, String.class, f.tenant())).containsExactly("首版检查外观", "新版增加尺寸检查");
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM qua_standard_version
                WHERE tenant_id=? AND code='STANDARD-E2E'
                  AND ((edition=1 AND published_at IS NOT NULL AND version=1)
                    OR (edition=2 AND published_at IS NOT NULL AND version=2 AND category='精密板材'))
                """, Long.class, f.tenant())).isEqualTo(2);

        assertThat(jdbc.queryForObject("""
                SELECT responsible_user_id FROM qua_nonconformance WHERE tenant_id=? AND ncr_no='NCR-UPLOAD'
                """, Long.class, f.tenant())).isEqualTo(Long.parseLong(f.first()));
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM qua_nonconformance q JOIN res_file_object f
                  ON f.id=q.action_file_id AND f.tenant_id=q.tenant_id
                WHERE q.tenant_id=? AND q.ncr_no='NCR-UPLOAD' AND q.status='CLOSED'
                  AND q.verification_comment='复测数据合格' AND f.status='ACTIVE'
                  AND q.inspected_quantity=1 AND q.defective_quantity=1 AND q.evidence_file_id<>q.action_file_id
                  AND q.version=4 AND q.correction='重新校正工装并复测'
                  AND EXISTS (SELECT 1 FROM qua_ncr_event e WHERE e.tenant_id=q.tenant_id AND e.ncr_id=q.id
                    AND e.action='VERIFY_REJECT' AND e.note='请补充工装复测记录')
                """, Long.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT responsible_user_id FROM saf_issue WHERE tenant_id=? AND issue_no='ISSUE-NEW-LOCATION'
                """, Long.class, f.tenant())).isEqualTo(Long.parseLong(f.first()));
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM saf_issue WHERE tenant_id=? AND issue_no='ISSUE-INVALID-ASSIGNEE'
                """, Long.class, f.tenant())).isZero();
        assertThat(jdbc.queryForObject("""
                SELECT location FROM saf_issue WHERE tenant_id=? AND issue_no='ISSUE-NEW-LOCATION'
                    AND project_id=90005 AND status='OPEN' AND version=0
                """, String.class, f.tenant())).isEqualTo("东侧巡检通道");
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM saf_issue i JOIN res_file_object f
                  ON f.tenant_id=i.tenant_id AND f.id=i.rectification_file_id
                WHERE i.tenant_id=? AND i.id=90006 AND i.status='CLOSED'
                  AND i.version=4 AND i.rectification_note='已安装防护罩并复核紧固件' AND f.status='ACTIVE'
                """, Long.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM saf_site_attendance WHERE tenant_id=? AND person_id=90002
                  AND project_id=90005 AND site_name='验收作业区' AND check_out_at IS NOT NULL AND version=1
                """, Long.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM saf_person_credential c
                JOIN res_file_object f ON f.tenant_id=c.tenant_id AND f.id=c.file_id
                WHERE c.tenant_id=? AND c.person_id=90002 AND c.credential_no='TRAINING-PROOF'
                  AND c.status='VERIFIED' AND c.version=1 AND f.status='ACTIVE'
                """, Long.class, f.tenant())).isOne();
        assertThat(jdbc.queryForMap("""
                SELECT job_title, version, id_number_hash, id_number_masked
                FROM res_supplier_person WHERE tenant_id=? AND id=90002
                """, f.tenant())).containsEntry("job_title", "安全巡检员").containsEntry("version", 2)
                .containsEntry("id_number_hash", "a".repeat(64)).containsEntry("id_number_masked", "**************1234");
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sys_audit_event WHERE tenant_id=? AND action='PERSON_PROFILE_UPDATE' AND object_id=90002
                """, Long.class, f.tenant())).isOne();
        assertThat(jdbc.queryForMap("""
                SELECT status, version, model, project_id, handover_recipient, handover_note
                FROM res_supplier_asset WHERE tenant_id=? AND id=90004
                """, f.tenant())).containsEntry("status", "AVAILABLE")
                .containsEntry("version", 3)
                .containsEntry("model", "验收型号 V2")
                .containsEntry("project_id", 90005L)
                .containsEntry("handover_recipient", "验收接收组")
                .containsEntry("handover_note", "设备与检验资料已交接");
        assertThat(jdbc.queryForList("""
                SELECT p.permission_code
                FROM iam_role r JOIN iam_role_permission rp ON rp.tenant_id=r.tenant_id AND rp.role_id=r.id
                JOIN sys_permission p ON p.id=rp.permission_id
                WHERE r.tenant_id=? AND r.role_code='FIELD_REVIEWER'
                """, String.class, f.tenant())).containsExactlyInAnyOrder("iam:role:view", "resource:person:id:view");
        assertThat(jdbc.queryForObject("SELECT version FROM iam_user WHERE id=?",Integer.class,Long.parseLong(f.first()))).isOne();
        assertThat(jdbc.queryForObject("SELECT version FROM iam_user WHERE id=?",Integer.class,Long.parseLong(f.second()))).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT version FROM iam_user WHERE id=?",Integer.class,Long.parseLong(f.unchanged()))).isZero();
        assertThat(jdbc.queryForObject("SELECT token_version FROM iam_user WHERE id=?",Integer.class,Long.parseLong(f.second()))).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM sys_audit_event WHERE tenant_id=? AND action='USER_BATCH_ROLE_ASSIGN'",Long.class,f.tenant())).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM sys_idempotency_record WHERE tenant_id=? AND operation_code='USER_BATCH_ROLE_ASSIGN'",Long.class,f.tenant())).isOne();
        for(String user:List.of(f.first(),f.second(),f.unchanged()))assertThat(jdbc.queryForObject("SELECT role_id FROM iam_user_role WHERE tenant_id=? AND user_id=?",Long.class,f.tenant(),Long.parseLong(user))).isEqualTo(Long.parseLong(f.targetRole()));
    }
}
