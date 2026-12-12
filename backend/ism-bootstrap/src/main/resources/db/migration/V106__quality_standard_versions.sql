CREATE TABLE qua_standard_version (
    id BIGINT NOT NULL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    code VARCHAR(64) NOT NULL,
    edition INT NOT NULL,
    name VARCHAR(120) NOT NULL,
    category VARCHAR(120) NOT NULL,
    requirements VARCHAR(4000) NOT NULL,
    version INT NOT NULL DEFAULT 0,
    published_at DATETIME(3) NULL,
    UNIQUE KEY uk_qua_standard_edition (tenant_id, code, edition),
    CONSTRAINT fk_qua_standard_tenant FOREIGN KEY (tenant_id) REFERENCES iam_tenant(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO sys_permission(id,permission_code,permission_name,permission_type,status,module_code) VALUES
    (6610,'quality:standard:view','查看质量标准','ACTION','ACTIVE','QUALITY'),
    (6611,'quality:standard:manage','维护质量标准','ACTION','ACTIVE','QUALITY');

INSERT INTO sys_menu(id,parent_id,module_code,menu_code,menu_name,route_path,component_key,icon,sort_order,status)
VALUES (6610,6600,'QUALITY','QUALITY_STANDARD','质量标准','/quality/standards','QualityStandardPage','document',5,'ACTIVE');

INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
SELECT r.tenant_id,r.id,p.id FROM iam_role r CROSS JOIN sys_permission p
WHERE r.role_code='TENANT_ADMIN' AND r.built_in=1 AND p.id IN (6610,6611);

INSERT INTO iam_role_menu(tenant_id,role_id,menu_id)
SELECT tenant_id,id,6610 FROM iam_role WHERE role_code='TENANT_ADMIN' AND built_in=1;
