CREATE TABLE qua_acceptance (
    id BIGINT NOT NULL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    acceptance_no VARCHAR(64) NOT NULL,
    project_id BIGINT NOT NULL,
    supplier_id BIGINT NOT NULL,
    standard_version_id BIGINT NOT NULL,
    batch_no VARCHAR(120) NULL,
    inspected_quantity DECIMAL(18,3) NOT NULL,
    result VARCHAR(16) NOT NULL,
    inspected_items JSON NOT NULL,
    created_by BIGINT NOT NULL,
    created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    UNIQUE KEY uk_qua_acceptance_no (tenant_id, acceptance_no),
    KEY idx_qua_acceptance_project (tenant_id, project_id, id),
    CONSTRAINT fk_qua_acceptance_tenant FOREIGN KEY (tenant_id) REFERENCES iam_tenant(id),
    CONSTRAINT fk_qua_acceptance_project FOREIGN KEY (project_id) REFERENCES prj_project(id),
    CONSTRAINT fk_qua_acceptance_supplier FOREIGN KEY (supplier_id) REFERENCES sup_supplier(id),
    CONSTRAINT fk_qua_acceptance_standard FOREIGN KEY (standard_version_id) REFERENCES qua_standard_version(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO sys_permission(id,permission_code,permission_name,permission_type,status,module_code) VALUES
    (6612,'quality:acceptance:view','查看质量验收','ACTION','ACTIVE','QUALITY'),
    (6613,'quality:acceptance:create','登记质量验收','ACTION','ACTIVE','QUALITY');

INSERT INTO sys_menu(id,parent_id,module_code,menu_code,menu_name,route_path,component_key,icon,sort_order,status)
VALUES (6612,6600,'QUALITY','QUALITY_ACCEPTANCE','质量验收','/quality/acceptances','QualityAcceptancePage','document',7,'ACTIVE');

INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
SELECT r.tenant_id,r.id,p.id FROM iam_role r CROSS JOIN sys_permission p
WHERE r.role_code='TENANT_ADMIN' AND r.built_in=1 AND p.id IN (6612,6613);

INSERT INTO iam_role_menu(tenant_id,role_id,menu_id)
SELECT tenant_id,id,6612 FROM iam_role WHERE role_code='TENANT_ADMIN' AND built_in=1;
