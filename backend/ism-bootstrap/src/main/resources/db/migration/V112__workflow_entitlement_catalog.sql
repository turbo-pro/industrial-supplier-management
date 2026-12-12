INSERT INTO plt_module(id,module_code,module_name,status,sort_order)
VALUES (2010,'WORKFLOW','审批工作流','ACTIVE',100);

INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
SELECT r.tenant_id,r.id,p.id FROM iam_role r
JOIN sys_permission p ON p.id BETWEEN 5501 AND 5505
WHERE r.role_code='TENANT_ADMIN' AND r.built_in=1
  AND NOT EXISTS (SELECT 1 FROM iam_role_permission g
                  WHERE g.tenant_id=r.tenant_id AND g.role_id=r.id AND g.permission_id=p.id);

INSERT INTO iam_role_menu(tenant_id,role_id,menu_id)
SELECT r.tenant_id,r.id,m.id FROM iam_role r
JOIN sys_menu m ON m.id BETWEEN 5500 AND 5502
WHERE r.role_code='TENANT_ADMIN' AND r.built_in=1
  AND NOT EXISTS (SELECT 1 FROM iam_role_menu g
                  WHERE g.tenant_id=r.tenant_id AND g.role_id=r.id AND g.menu_id=m.id);
