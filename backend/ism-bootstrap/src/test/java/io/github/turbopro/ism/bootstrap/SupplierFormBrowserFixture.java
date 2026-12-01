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
                """, String.class, f.tenant())).isEqualTo("华东");
        assertThat(count("sup_supplier", f.tenant())).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sys_audit_event
                WHERE tenant_id=? AND action IN ('SUPPLIER_FORM_PUBLISH','SUPPLIER_CUSTOM_FIELDS_UPDATE')
                """, Integer.class, f.tenant())).isEqualTo(2);
    }
}
