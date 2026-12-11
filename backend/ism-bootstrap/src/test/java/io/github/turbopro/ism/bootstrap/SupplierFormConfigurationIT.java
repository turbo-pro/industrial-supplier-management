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
        var fields = List.of(Map.of("code", "ext_region", "label", "服务区域", "required", true),
                Map.of("code", "ext_note", "label", "测量值", "required", false, "type", "DECIMAL"),
                Map.of("code", "ext_date", "label", "复核日期", "required", false, "type", "DATE"));
        var draft = Map.of("version", 0, "fields", fields);
        assertThat(ok(request("PUT", route + "/draft", admin, "draft", draft)).path("version").asInt()).isOne();
        var duplicate = Map.of("version", 1, "fields", List.of(fields.get(0), fields.get(0)));
        assertThat(request("PUT", route + "/draft", admin, "duplicate", duplicate).getStatusCode())
                .isEqualTo(HttpStatus.BAD_REQUEST);
        var intactDraft = ok(request("GET", route, admin, null, null));
        assertThat(intactDraft.path("version").asInt()).isOne();
        assertThat(intactDraft.path("fields").size()).isEqualTo(3);
        var beforePublish = ok(request("GET", "/api/suppliers/creation-fields", admin, null, null));
        assertThat(beforePublish.path("revisionId").isNull()).isTrue();
        assertThat(beforePublish.path("fields").isEmpty()).isTrue();
        var command = Map.of("version", 1);
        var published = ok(request("POST", route + "/publish", admin, "publish", command));
        String revision = published.path("publishedRevisionId").asText();
        assertThat(revision).matches("[0-9]+");
        assertThat(ok(request("POST", route + "/publish", admin, "publish", command))).isEqualTo(published);
        assertThat(request("POST", route + "/publish", admin, "stale", command).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        jdbc.update("""
                UPDATE plt_package_module pm JOIN plt_tenant t ON t.package_version_id=pm.package_version_id
                JOIN plt_module m ON m.id=pm.module_id
                SET pm.quota_json=JSON_OBJECT('SUPPLIER_COUNT',10)
                WHERE t.id=? AND m.module_code='SUPPLIER'
                """, tenant.tenant());
        var publishedFields = ok(request("GET", "/api/suppliers/creation-fields", admin, null, null));
        assertThat(publishedFields.path("revisionId").asText()).isEqualTo(revision);
        var supplierBody = Map.of("code", "EXT-CREATE", "name", "扩展字段建档",
                "type", "MANUFACTURER", "riskLevel", "LOW", "organizationId",
                Long.toString(tenant.headquarters()), "version", 0);
        String createRoute = "/api/suppliers/with-custom-fields";
        var missing = request("POST", createRoute, admin, null, Map.of("supplier", supplierBody,
                "customFields", Map.of("version", 0, "revisionId", revision, "values", Map.of())));
        assertThat(missing.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM sup_supplier WHERE tenant_id=? AND supplier_code='EXT-CREATE'",
                Integer.class, tenant.tenant())).isZero();
        for (var invalid : List.of(Map.of("ext_note", "1.1234567"), Map.of("ext_note", "1e6"),
                Map.of("ext_date", "2026-02-29"))) {
            var typedValues = new java.util.HashMap<>(invalid);
            typedValues.put("ext_region", "华南");
            assertThat(request("POST", createRoute, admin, null, Map.of("supplier", supplierBody,
                    "customFields", Map.of("version", 0, "revisionId", revision, "values", typedValues)))
                    .getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        }
        assertThat(jdbc.queryForObject("SELECT COUNT(*) FROM sup_supplier WHERE tenant_id=? AND supplier_code='EXT-CREATE'",
                Integer.class, tenant.tenant())).isZero();
        var created = ok(request("POST", createRoute, admin, null, Map.of("supplier", supplierBody,
                "customFields", Map.of("version", 0, "revisionId", revision, "values", Map.of("ext_region", "华南")))));
        assertThat(ok(request("GET", "/api/suppliers/" + created.path("id").asText() + "/custom-fields",
                admin, null, null)).path("values").path("ext_region").asText()).isEqualTo("华南");
        String recordRoute = "/api/suppliers/" + supplier(tenant) + "/custom-fields";
        assertThat(request("GET", recordRoute, reader, null, null).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(request("GET", route + "/history/" + revision, reader, null, null).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        var before = ok(request("GET", recordRoute, admin, null, null));
        assertThat(before.path("revisionId").asText()).isEqualTo(revision);
        var values = Map.of("version", 0, "revisionId", revision, "values", Map.of("ext_region", "华东"));
        var saved = ok(request("PUT", recordRoute, admin, null, values));
        assertThat(saved.path("canEdit").asBoolean()).isTrue();
        jdbc.update("""
                INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
                SELECT r.tenant_id,r.id,p.id FROM iam_role r CROSS JOIN sys_permission p
                WHERE r.tenant_id=? AND r.role_code='PREF_READER' AND p.permission_code='supplier:master:view'
                """, tenant.tenant());
        jdbc.update("""
                INSERT INTO iam_role_data_scope(tenant_id,role_id,resource_code,scope_type)
                SELECT tenant_id,id,'supplier:master','TENANT_ALL' FROM iam_role
                WHERE tenant_id=? AND role_code='PREF_READER'
                """, tenant.tenant());
        var readOnly = ok(request("GET", recordRoute, reader, null, null));
        assertThat(readOnly.path("canEdit").asBoolean()).isFalse();
        assertThat(readOnly.path("values").path("ext_region").asText()).isEqualTo("华东");
        assertThat(request("PUT", recordRoute, reader, null, values).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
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
        var staleSupplier = new java.util.HashMap<>(supplierBody);
        staleSupplier.put("code", "EXT-STALE");
        assertThat(request("POST", createRoute, admin, null, Map.of("supplier", staleSupplier,
                "customFields", Map.of("version", 0, "revisionId", revision,
                        "values", Map.of("ext_region", "华南")))).getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(jdbc.queryForObject(
                "SELECT COUNT(*) FROM sup_supplier WHERE tenant_id=? AND supplier_code='EXT-STALE'",
                Integer.class, tenant.tenant())).isZero();
        var history = ok(request("GET", route + "/history?page=0", admin, null, null));
        assertThat(history.path("revisionIds").size()).isEqualTo(2);
        assertThat(ok(request("GET", route + "/history/" + revision, admin, null, null))
                .path("fields").get(0).path("code").asText()).isEqualTo("ext_region");
        var restore = Map.of("version", 4, "revisionId", revision);
        var restored = ok(request("POST", route + "/restore", admin, "restore-old", restore));
        assertThat(restored.path("version").asInt()).isEqualTo(5);
        assertThat(restored.path("publishedRevisionId").asText()).isEqualTo(revision);
        assertThat(restored.path("fields").isEmpty()).isTrue();
        assertThat(ok(request("POST", route + "/restore", admin, "restore-old", restore))).isEqualTo(restored);
        assertThat(request("POST", route + "/restore", admin, "stale-restore", restore)
                .getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(ok(request("GET", "/api/suppliers/creation-fields", admin, null, null))
                .path("revisionId").asText()).isEqualTo(revision);
        assertThat(ok(request("GET", recordRoute, admin, null, null))).isEqualTo(saved);
        String other = tenantLogin(fixture(), "pref-admin");
        assertThat(request("GET", recordRoute, other, null, null).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(request("PUT", recordRoute, other, null,
                Map.of("version", 1, "revisionId", revision, "values", Map.of("ext_region", "越权写入")))
                .getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(ok(request("GET", recordRoute, admin, null, null))).isEqualTo(saved);
        assertThat(ok(request("GET", route, other, null, null)).path("version").asInt()).isZero();
        assertThat(request("GET", route + "/history/" + revision, other, null, null)
                .getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(request("POST", route + "/restore", other, "foreign-restore",
                Map.of("version", 0, "revisionId", revision)).getStatusCode()).isEqualTo(HttpStatus.NOT_FOUND);
        String accessRoute = route + "/field-access";
        String adminRole = jdbc.queryForObject("""
                SELECT CAST(id AS CHAR) FROM iam_role WHERE tenant_id=? AND role_code='TENANT_ADMIN'
                """, String.class, tenant.tenant());
        var limited = Map.of("version", 5, "code", "ext_region", "restricted", true, "roleIds", List.of(adminRole));
        assertThat(request("PUT", accessRoute, reader, "reader-policy", limited).getStatusCode())
                .isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(ok(request("PUT", accessRoute, admin, "restrict-region", limited)).path("version").asInt())
                .isEqualTo(6);
        assertThat(ok(request("GET", accessRoute, admin, null, null)).path("restrictions")
                .path("ext_region").get(0).asText()).isEqualTo(adminRole);
        var hidden = ok(request("GET", recordRoute, reader, null, null));
        assertThat(hidden.path("fields").findValuesAsText("code")).containsExactly("ext_note", "ext_date");
        assertThat(hidden.path("values").isEmpty()).isTrue();
        assertThat(hidden.path("canEdit").asBoolean()).isFalse();
        assertThat(ok(request("GET", recordRoute, admin, null, null))).isEqualTo(saved);
        jdbc.update("""
                INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
                SELECT r.tenant_id,r.id,p.id FROM iam_role r CROSS JOIN sys_permission p
                WHERE r.tenant_id=? AND r.role_code='PREF_READER' AND p.permission_code='supplier:master:update'
                """, tenant.tenant());
        assertThat(request("PUT", recordRoute, reader, null, Map.of("version", 1, "revisionId", revision,
                "values", Map.of("ext_region", "无权修改"))).getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
        var limitedSave = ok(request("PUT", recordRoute, reader, null, Map.of("version", 1, "revisionId", revision,
                "values", Map.of("ext_note", "-999999999999999999.123456"))));
        assertThat(limitedSave.path("values").has("ext_region")).isFalse();
        var preserved = ok(request("GET", recordRoute, admin, null, null));
        assertThat(preserved.path("values").path("ext_region").asText()).isEqualTo("华东");
        assertThat(preserved.path("values").path("ext_note").asText()).isEqualTo("-999999999999999999.123456");
        assertThat(request("PUT", accessRoute, admin, "stale-policy", limited).getStatusCode())
                .isEqualTo(HttpStatus.CONFLICT);
        var unrestricted = Map.of("version", 6, "code", "ext_region", "restricted", false, "roleIds", List.of());
        ok(request("PUT", accessRoute, admin, "unrestrict-region", unrestricted));
        assertThat(ok(request("GET", recordRoute, reader, null, null)).path("values")).isEqualTo(preserved.path("values"));
        assertThat(jdbc.update("UPDATE sup_supplier SET status='EXITED' WHERE tenant_id=? AND id=?",
                tenant.tenant(), Long.parseLong(created.path("id").asText()))).isOne();
        String exitedRoute = "/api/suppliers/" + created.path("id").asText() + "/custom-fields";
        var exited = ok(request("GET", exitedRoute, admin, null, null));
        assertThat(exited.path("canEdit").asBoolean()).isFalse();
        var rejected = request("PUT", exitedRoute, admin, null, Map.of(
                "version", exited.path("version").asInt(), "revisionId", revision, "values", Map.of()));
        assertThat(rejected.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
        assertThat(rejected.getBody().path("error").path("message").asText()).contains("已退出");
        assertThat(ok(request("GET", exitedRoute, admin, null, null))).isEqualTo(exited);
        ok(request("POST", route + "/publish", admin, "remove-current-fields", Map.of("version", 7)));
        var historicalPolicy = Map.of("version", 8, "code", "ext_region", "restricted", true,
                "roleIds", List.of(adminRole));
        ok(request("PUT", accessRoute, admin, "restrict-historical-region", historicalPolicy));
        var historicalRecord = ok(request("GET", recordRoute, reader, null, null));
        assertThat(historicalRecord.path("fields").findValuesAsText("code")).containsExactly("ext_note", "ext_date");
        assertThat(historicalRecord.path("values").has("ext_region")).isFalse();
        assertThat(ok(request("GET", recordRoute, admin, null, null)).path("values")
                .path("ext_region").asText()).isEqualTo("华东");
        ok(request("PUT", accessRoute, admin, "restrict-note", Map.of("version", 9,
                "code", "ext_note", "restricted", true, "roleIds", List.of(adminRole))));
        ok(request("PUT", accessRoute, admin, "restrict-date", Map.of("version", 10,
                "code", "ext_date", "restricted", true, "roleIds", List.of(adminRole))));
        var noEditableFields = ok(request("GET", recordRoute, reader, null, null));
        assertThat(noEditableFields.path("canEdit").asBoolean()).isFalse();
        assertThat(request("PUT", recordRoute, reader, null, Map.of(
                "version", noEditableFields.path("version").asInt(), "revisionId", revision,
                "values", Map.of())).getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(ok(request("GET", recordRoute, admin, null, null))).isEqualTo(preserved);
    }
}
