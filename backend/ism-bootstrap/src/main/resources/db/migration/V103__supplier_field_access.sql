ALTER TABLE sup_custom_form_config
    ADD COLUMN field_access JSON NULL,
    ADD CONSTRAINT ck_sup_form_field_access CHECK (field_access IS NULL OR JSON_TYPE(field_access) = 'OBJECT');
