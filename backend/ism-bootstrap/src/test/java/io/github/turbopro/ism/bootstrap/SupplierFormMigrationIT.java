package io.github.turbopro.ism.bootstrap;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.containers.MySQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import static org.assertj.core.api.Assertions.assertThat;

@Testcontainers
class SupplierFormMigrationIT {
    @Container
    static final MySQLContainer<?> MYSQL = new MySQLContainer<>("mysql:8.0")
            .withDatabaseName("supplier_form_upgrade").withUsername("ism").withPassword("ism");

    @Test
    void upgradesExistingSupplierWithoutChangingItsData() {
        var ds = new DriverManagerDataSource(MYSQL.getJdbcUrl(), MYSQL.getUsername(), MYSQL.getPassword());
        var jdbc = new JdbcTemplate(ds);
        Flyway.configure().dataSource(ds).locations("classpath:db/migration").target("100").load().migrate();
        jdbc.update("""
                INSERT INTO iam_tenant(id,tenant_code,tenant_name,status)
                VALUES(90101,'FORM-OLD','原租户','ACTIVE')
                """);
        jdbc.update("""
                INSERT INTO iam_organization(id,tenant_id,organization_code,organization_name,organization_type,status)
                VALUES(90102,90101,'HQ','原总部','HEADQUARTERS','ACTIVE')
                """);
        jdbc.update("""
                INSERT INTO sup_supplier(id,tenant_id,organization_id,supplier_code,supplier_name,supplier_type,created_by,updated_by,version)
                VALUES(90103,90101,90102,'FORM-OLD','原供应商','MANUFACTURER',1,1,3)
                """);
        String originalColumns = """
                SELECT tenant_id,organization_id,supplier_code,supplier_name,supplier_type,status,version,updated_at
                FROM sup_supplier WHERE id=90103
                """;
        var before = jdbc.queryForMap(originalColumns);
        var flyway = Flyway.configure().dataSource(ds).locations("classpath:db/migration").target("102").load();
        assertThat(flyway.migrate().migrationsExecuted).isEqualTo(2);
        flyway.validate();
        assertThat(jdbc.queryForMap(originalColumns)).isEqualTo(before);
        assertThat(jdbc.queryForObject("""
                SELECT COUNT(*) FROM sup_supplier WHERE id=90103
                AND custom_form_revision_id IS NULL AND custom_field_values IS NULL
                """, Integer.class)).isOne();
        assertThat(jdbc.queryForObject("""
                SELECT route_path FROM sys_menu WHERE menu_code='SUPPLIER_FORM_CONFIGURATION'
                """, String.class)).isEqualTo("/system/supplier-form");
        assertThat(jdbc.queryForObject("SELECT checksum FROM flyway_schema_history WHERE version='25'",
                Integer.class)).isEqualTo(1394665689);
        assertThat(flyway.migrate().migrationsExecuted).isZero();
    }
}
