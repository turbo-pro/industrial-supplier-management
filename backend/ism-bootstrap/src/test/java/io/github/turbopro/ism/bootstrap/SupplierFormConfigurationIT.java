package io.github.turbopro.ism.bootstrap;

import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import static org.assertj.core.api.Assertions.assertThat;

class SupplierFormConfigurationIT extends SiteProjectIT {
    @Test
    void publishesSnapshotAndKeepsTenantDraftsSeparate() {
        var tenant = fixture();
        String admin = tenantLogin(tenant, "pref-admin");
        assertThat(ok(request("GET", "/api/navigation/menus", admin, null, null)).findValuesAsText("route"))
                .contains("/system/supplier-form");
        String reader = tenantLogin(tenant, "pref-reader");
        String route = "/api/supplier-form-configuration";
        assertThat(request("GET", route, reader, null, null).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(ok(request("GET", route, admin, null, null)).path("version").asInt()).isZero();
        var fields = List.of(Map.of("code", "ext_region", "label", "服务区域", "required", true));
        var draft = Map.of("version", 0, "fields", fields);
        assertThat(ok(request("PUT", route + "/draft", admin, "draft", draft)).path("version").asInt()).isOne();
        var command = Map.of("version", 1);
        var published = ok(request("POST", route + "/publish", admin, "publish", command));
        String revision = published.path("publishedRevisionId").asText();
        assertThat(revision).matches("[0-9]+");
        assertThat(ok(request("POST", route + "/publish", admin, "publish", command))).isEqualTo(published);
        assertThat(request("POST", route + "/publish", admin, "stale", command).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        String recordRoute = "/api/suppliers/" + supplier(tenant) + "/custom-fields";
        var before = ok(request("GET", recordRoute, admin, null, null));
        assertThat(before.path("revisionId").asText()).isEqualTo(revision);
        var values = Map.of("version", 0, "revisionId", revision, "values", Map.of("ext_region", "华东"));
        var saved = ok(request("PUT", recordRoute, admin, null, values));
        assertThat(saved.path("version").asInt()).isOne();
        assertThat(saved.path("values").path("ext_region").asText()).isEqualTo("华东");
        assertThat(request("PUT", recordRoute, admin, null, values).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        ok(request("PUT", route + "/draft", admin, "empty-draft", Map.of("version", 2, "fields", List.of())));
        assertThat(jdbc.queryForObject("SELECT definition FROM sup_custom_form_revision WHERE tenant_id=? AND id=?",
                String.class, tenant.tenant(), revision)).contains("ext_region");
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM sup_custom_form_revision WHERE tenant_id=?",
                Integer.class, tenant.tenant())).isOne();
        ok(request("POST", route + "/publish", admin, "publish-empty", Map.of("version", 3)));
        assertThat(ok(request("GET", recordRoute, admin, null, null))).isEqualTo(saved);
        String other = tenantLogin(fixture(), "pref-admin");
        assertThat(ok(request("GET", route, other, null, null)).path("version").asInt()).isZero();
    }
}
