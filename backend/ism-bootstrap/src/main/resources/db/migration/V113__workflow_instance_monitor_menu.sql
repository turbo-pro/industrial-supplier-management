INSERT INTO sys_permission(id,permission_code,permission_name,permission_type,status,module_code)
VALUES (5506,'workflow:instance:monitor','查看租户流程监控','ACTION','ACTIVE','WORKFLOW');

INSERT INTO sys_menu(id,parent_id,module_code,menu_code,menu_name,route_path,component_key,icon,sort_order,status)
VALUES (5503,5500,'WORKFLOW','WORKFLOW_INSTANCE_MONITOR','流程监控','/workflow/monitor','WorkflowMonitorPage','view',30,'ACTIVE');

INSERT INTO iam_role_permission(tenant_id,role_id,permission_id)
SELECT tenant_id,id,5506 FROM iam_role WHERE role_code='TENANT_ADMIN' AND built_in=1;

INSERT INTO iam_role_menu(tenant_id,role_id,menu_id)
SELECT tenant_id,id,5503 FROM iam_role WHERE role_code='TENANT_ADMIN' AND built_in=1;
