ALTER TABLE qua_standard_version
    ADD COLUMN inspection_items JSON NULL,
    ADD CONSTRAINT ck_qua_standard_inspection_items
        CHECK (inspection_items IS NULL OR JSON_TYPE(inspection_items) = 'ARRAY');
