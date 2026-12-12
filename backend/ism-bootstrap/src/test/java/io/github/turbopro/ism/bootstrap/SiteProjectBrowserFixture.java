package io.github.turbopro.ism.bootstrap;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import java.nio.file.*;
import java.time.Duration;
import static org.assertj.core.api.Assertions.*;
class SiteProjectBrowserFixture extends SiteProjectSupport {
    @LocalServerPort int port;
    @Test void serveProjectWorkspaceAndAssertFinalSiteOwnership()throws Exception{
        Path control=Path.of(System.getProperty("ism.browser.fixture-dir")).toRealPath();var f=fixture();long supplier=f.tenant()+90000;
        jdbc.update("INSERT INTO sup_supplier(id,tenant_id,organization_id,supplier_code,supplier_name,supplier_type,status,created_by,updated_by) VALUES(?,?,?,'SITE-SUP','场站供应商','SERVICE_PROVIDER','ACTIVE',?,?)",supplier,f.tenant(),f.headquarters(),f.admin(),f.admin());
        jdbc.update("""
                INSERT INTO prj_project(id,tenant_id,organization_id,supplier_id,project_code,project_name,project_type,
                    planned_start_date,planned_end_date,manager_id,created_by,updated_by)
                VALUES(?,?,?,?,'SECOND-HISTORY','第二工厂历史项目','MAINTENANCE','2026-01-01','2026-12-31',?,?,?)
                """,supplier+1,f.tenant(),f.second(),supplier,f.admin(),f.admin(),f.admin());
        Files.writeString(control.resolve("fixture.json"),"{\"code\":\""+f.code()+"\",\"first\":\""+f.first()+"\",\"second\":\""+f.second()+"\"}");Files.writeString(control.resolve("ready"),"http://127.0.0.1:"+port);
        long deadline=System.nanoTime()+Duration.ofMinutes(6).toNanos();while(!Files.exists(control.resolve("finish"))&&System.nanoTime()<deadline){assertThat(Files.exists(control.resolve("abort"))).isFalse();Thread.sleep(100);}
        assertThat(Files.exists(control.resolve("finish"))).isTrue();assertThat(count("prj_project",f.tenant())).isEqualTo(2);
        var row=jdbc.queryForMap("SELECT organization_id,project_name,status,version FROM prj_project WHERE tenant_id=? AND project_code='BROWSER-SITE'",f.tenant());assertThat(((Number)row.get("organization_id")).longValue()).isEqualTo(f.first());assertThat(row.get("project_name")).isEqualTo("浏览器检修更新");assertThat(row.get("status")).isEqualTo("ACTIVE");assertThat(((Number)row.get("version")).intValue()).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT organization_id FROM prj_project WHERE tenant_id=? AND project_code='SECOND-HISTORY'",
                Long.class,f.tenant())).isEqualTo(f.second());
        assertThat(jdbc.queryForObject("""
                SELECT parent_id FROM iam_organization
                WHERE tenant_id=? AND organization_code='BROWSER-SITE-NEW'
                  AND organization_type='SITE' AND status='ACTIVE'
                  AND organization_name='浏览器场站更新' AND sort_order=5 AND version=1
                """, Long.class, f.tenant())).isEqualTo(f.headquarters());
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sys_audit_event WHERE tenant_id=? AND action='ORGANIZATION_CREATE'
                """, Integer.class, f.tenant())).isEqualTo(2);
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM iam_organization child JOIN iam_organization parent
                  ON child.tenant_id=parent.tenant_id AND child.parent_id=parent.id
                WHERE child.tenant_id=? AND child.organization_code='BROWSER-QC'
                  AND child.organization_type='DEPARTMENT' AND child.status='DISABLED' AND child.version=2
                  AND child.organization_name='浏览器质检部门更新' AND child.sort_order=2
                  AND parent.organization_code='BROWSER-SITE-NEW'
                """, Integer.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sys_audit_event a JOIN iam_organization o
                  ON o.tenant_id=a.tenant_id AND o.id=a.object_id
                WHERE a.tenant_id=? AND a.action='ORGANIZATION_DISABLE' AND o.organization_code='BROWSER-QC'
                """, Integer.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("SELECT status FROM iam_organization WHERE tenant_id=? AND id=?",
                String.class,f.tenant(),f.second())).isEqualTo("DISABLED");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM sys_audit_event WHERE tenant_id=? AND object_id=? AND action='ORGANIZATION_DISABLE'",
                Integer.class,f.tenant(),f.second())).isOne();
        assertThat(jdbc.queryForObject("SELECT organization_id FROM sup_supplier WHERE id=?",Long.class,supplier)).isEqualTo(f.headquarters());assertThat(jdbc.queryForObject("SELECT preferred_site_id FROM iam_user_site_preference WHERE tenant_id=?",
                Long.class, f.tenant())).isNull();
        assertThat(jdbc.queryForObject("SELECT version FROM iam_user_site_preference WHERE tenant_id=?",
                Integer.class, f.tenant())).isEqualTo(2);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM sys_audit_event WHERE tenant_id=? AND action IN ('PROJECT_CREATE','PROJECT_STATUS')",Integer.class,f.tenant())).isEqualTo(2);
    }
}
