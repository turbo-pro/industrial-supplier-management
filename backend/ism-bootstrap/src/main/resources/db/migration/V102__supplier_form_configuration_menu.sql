INSERT INTO sys_menu(id,parent_id,module_code,menu_code,menu_name,route_path,component_key,icon,sort_order,status)
VALUES (3141,3100,'SYSTEM','SUPPLIER_FORM_CONFIGURATION','字段与表单','/system/supplier-form','SupplierFormConfigurationPage','setting',66,'ACTIVE');

INSERT INTO iam_role_menu(tenant_id,role_id,menu_id)
SELECT tenant_id,id,3141 FROM iam_role WHERE role_code='TENANT_ADMIN' AND built_in=1;
