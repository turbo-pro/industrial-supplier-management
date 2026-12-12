CREATE TABLE qua_disposition (
    id BIGINT NOT NULL PRIMARY KEY,
    tenant_id BIGINT NOT NULL,
    ncr_id BIGINT NOT NULL,
    disposition_type VARCHAR(24) NOT NULL,
    quantity DECIMAL(18,3) NOT NULL,
    reason VARCHAR(1000) NOT NULL,
    evidence_file_id BIGINT NULL,
    valid_until DATE NULL,
    status VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    proposed_by BIGINT NOT NULL,
    proposed_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    reviewed_by BIGINT NULL,
    reviewed_at DATETIME(3) NULL,
    review_note VARCHAR(1000) NULL,
    KEY idx_qua_disposition_ncr (tenant_id, ncr_id, id),
    CONSTRAINT fk_qua_disposition_tenant FOREIGN KEY (tenant_id) REFERENCES iam_tenant(id),
    CONSTRAINT fk_qua_disposition_ncr FOREIGN KEY (ncr_id) REFERENCES qua_nonconformance(id),
    CONSTRAINT fk_qua_disposition_file FOREIGN KEY (evidence_file_id) REFERENCES res_file_object(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO sys_permission(id,permission_code,permission_name,permission_type,status,module_code) VALUES
    (6615,'quality:disposition:propose','提交质量处置方案','ACTION','ACTIVE','QUALITY'),
    (6616,'quality:disposition:review','评审质量处置方案','ACTION','ACTIVE','QUALITY');

INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
SELECT r.tenant_id,r.id,p.id FROM iam_role r CROSS JOIN sys_permission p
WHERE r.role_code='TENANT_ADMIN' AND r.built_in=1 AND p.id IN (6615,6616);
