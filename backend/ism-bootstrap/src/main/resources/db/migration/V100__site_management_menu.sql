INSERT INTO sys_menu(id,parent_id,module_code,menu_code,menu_name,route_path,component_key,icon,sort_order,status)
VALUES (3140,3100,'SYSTEM','SITE_MANAGEMENT','场站管理','/system/sites','SiteManagementPage','setting',65,'ACTIVE');

INSERT INTO iam_role_menu(tenant_id,role_id,menu_id)
SELECT tenant_id,id,3140 FROM iam_role WHERE role_code='TENANT_ADMIN' AND built_in=1;
