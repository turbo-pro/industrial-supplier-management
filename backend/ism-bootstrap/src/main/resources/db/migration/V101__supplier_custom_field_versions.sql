CREATE TABLE sup_custom_form_revision (
    tenant_id BIGINT NOT NULL,
    id BIGINT NOT NULL,
    definition JSON NOT NULL,
    published_by BIGINT NOT NULL,
    published_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (tenant_id, id),
    CONSTRAINT fk_sup_form_revision_tenant FOREIGN KEY (tenant_id) REFERENCES iam_tenant(id),
    CONSTRAINT ck_sup_form_revision_definition CHECK (JSON_TYPE(definition) = 'ARRAY')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE sup_custom_form_config (
    tenant_id BIGINT NOT NULL,
    draft_definition JSON NOT NULL,
    version INT NOT NULL DEFAULT 0,
    published_revision_id BIGINT NULL,
    PRIMARY KEY (tenant_id),
    CONSTRAINT fk_sup_form_config_tenant FOREIGN KEY (tenant_id) REFERENCES iam_tenant(id),
    CONSTRAINT fk_sup_form_current_revision FOREIGN KEY (tenant_id, published_revision_id)
        REFERENCES sup_custom_form_revision(tenant_id, id),
    CONSTRAINT ck_sup_form_config_draft CHECK (JSON_TYPE(draft_definition) = 'ARRAY')
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

ALTER TABLE sup_supplier
    ADD COLUMN custom_form_revision_id BIGINT NULL,
    ADD COLUMN custom_field_values JSON NULL,
    ADD CONSTRAINT fk_sup_supplier_form_revision FOREIGN KEY (tenant_id, custom_form_revision_id)
        REFERENCES sup_custom_form_revision(tenant_id, id),
    ADD CONSTRAINT ck_sup_supplier_form_values CHECK (
        (custom_form_revision_id IS NULL AND custom_field_values IS NULL)
        OR (custom_form_revision_id IS NOT NULL AND custom_field_values IS NOT NULL
            AND JSON_TYPE(custom_field_values) = 'OBJECT')
    );
