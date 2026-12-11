ALTER TABLE sup_custom_form_config
    ADD COLUMN draft_core_labels JSON NULL,
    ADD CONSTRAINT ck_sup_form_core_labels CHECK (draft_core_labels IS NULL OR JSON_TYPE(draft_core_labels) = 'OBJECT');

ALTER TABLE sup_custom_form_revision
    ADD COLUMN core_labels JSON NULL,
    ADD CONSTRAINT ck_sup_form_revision_core_labels CHECK (core_labels IS NULL OR JSON_TYPE(core_labels) = 'OBJECT');
