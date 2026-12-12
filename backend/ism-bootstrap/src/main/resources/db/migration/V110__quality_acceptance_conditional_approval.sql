ALTER TABLE qua_acceptance
    ADD COLUMN condition_deviation VARCHAR(1000) NULL,
    ADD COLUMN condition_action VARCHAR(1000) NULL,
    ADD COLUMN condition_quantity DECIMAL(18,3) NULL,
    ADD COLUMN condition_deadline DATE NULL,
    ADD COLUMN condition_approved_by BIGINT NULL,
    ADD COLUMN condition_approved_at DATETIME(3) NULL;

INSERT INTO sys_permission(id,permission_code,permission_name,permission_type,status,module_code)
VALUES (6614,'quality:acceptance:approve-conditional','批准质量验收有条件通过','ACTION','ACTIVE','QUALITY');

INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
SELECT tenant_id,id,6614 FROM iam_role WHERE role_code='TENANT_ADMIN' AND built_in=1;
