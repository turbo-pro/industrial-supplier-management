package io.github.turbopro.ism.bootstrap;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import org.junit.jupiter.api.Test;
import org.springframework.boot.test.web.server.LocalServerPort;
import static org.assertj.core.api.Assertions.assertThat;

class SupplierFormBrowserFixture extends SiteProjectSupport {
    @LocalServerPort int port;

    @Test void publishAndCreateSupplier() throws Exception {
        var f = fixture();
        jdbc.update("""
                UPDATE plt_package_module pm JOIN plt_tenant t ON t.package_version_id=pm.package_version_id
                JOIN plt_module m ON m.id=pm.module_id
                SET pm.quota_json=JSON_OBJECT('SUPPLIER_COUNT',10)
                WHERE t.id=? AND m.module_code='SUPPLIER'
                """, f.tenant());
        jdbc.update("""
                INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
                SELECT r.tenant_id,r.id,p.id FROM iam_role r CROSS JOIN sys_permission p
                WHERE r.tenant_id=? AND r.role_code='PREF_READER' AND p.permission_code='supplier:master:view'
                """, f.tenant());
        jdbc.update("""
                INSERT INTO iam_role_data_scope(tenant_id,role_id,resource_code,scope_type)
                SELECT tenant_id,id,'supplier:master','TENANT_ALL' FROM iam_role
                WHERE tenant_id=? AND role_code='PREF_READER'
                """, f.tenant());
        Path control = Path.of(System.getProperty("ism.browser.fixture-dir")).toRealPath();
        Files.writeString(control.resolve("fixture.json"), "{\"code\":\"" + f.code() + "\"}");
        Files.writeString(control.resolve("ready"), "http://127.0.0.1:" + port);
        long deadline = System.nanoTime() + Duration.ofMinutes(6).toNanos();
        while (!Files.exists(control.resolve("finish")) && System.nanoTime() < deadline) {
            assertThat(Files.exists(control.resolve("abort"))).isFalse();
            Thread.sleep(100);
        }
        assertThat(Files.exists(control.resolve("finish"))).isTrue();
        assertThat(jdbc.queryForObject("""
                SELECT JSON_UNQUOTE(JSON_EXTRACT(s.custom_field_values,'$.ext_region'))
                FROM sup_supplier s JOIN sup_custom_form_revision r
                ON s.tenant_id=r.tenant_id AND s.custom_form_revision_id=r.id
                WHERE s.tenant_id=? AND s.supplier_code='FORM-BROWSER'
                """, String.class, f.tenant())).isEqualTo("华北");
        assertThat(jdbc.queryForObject("""
                SELECT JSON_UNQUOTE(JSON_EXTRACT(s.custom_field_values,'$.ext_region'))
                FROM sup_supplier s JOIN sup_custom_form_config c
                ON s.tenant_id=c.tenant_id AND s.custom_form_revision_id<>c.published_revision_id
                WHERE s.tenant_id=? AND s.supplier_code='FORM-STALE'
                """, String.class, f.tenant())).isEqualTo("华南");
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sup_supplier s JOIN sup_custom_form_config c
                ON s.tenant_id=c.tenant_id AND s.custom_form_revision_id<>c.published_revision_id
                WHERE s.tenant_id=? AND s.supplier_code='FORM-BROWSER'
                """, Integer.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sys_audit_event WHERE tenant_id=? AND action='SUPPLIER_FORM_RESTORE'
                """, Integer.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT JSON_LENGTH(JSON_EXTRACT(field_access,'$.ext_region'))
                FROM sup_custom_form_config WHERE tenant_id=?
                """, Integer.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sys_audit_event WHERE tenant_id=? AND action='SUPPLIER_FORM_FIELD_ACCESS_UPDATE'
                """, Integer.class, f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT JSON_UNQUOTE(JSON_EXTRACT(custom_field_values,'$.ext_review_date'))
                FROM sup_supplier WHERE tenant_id=? AND supplier_code='FORM-BROWSER'
                """, String.class, f.tenant())).isEqualTo("2026-12-09");
        assertThat(jdbc.queryForObject("""
                SELECT JSON_UNQUOTE(JSON_EXTRACT(r.core_labels,'$.name'))
                FROM sup_custom_form_config c JOIN sup_custom_form_revision r
                ON c.tenant_id=r.tenant_id AND c.published_revision_id=r.id
                WHERE c.tenant_id=?
                """, String.class, f.tenant())).isEqualTo("合作单位名称");
        assertThat(count("sup_supplier", f.tenant())).isEqualTo(2);
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sys_audit_event
                WHERE tenant_id=? AND action IN ('SUPPLIER_FORM_PUBLISH','SUPPLIER_CUSTOM_FIELDS_UPDATE')
                """, Integer.class, f.tenant())).isEqualTo(6);
    }
}
