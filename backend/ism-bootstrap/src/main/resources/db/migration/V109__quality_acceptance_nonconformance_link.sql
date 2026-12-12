ALTER TABLE qua_acceptance
    ADD COLUMN ncr_id BIGINT NULL,
    ADD UNIQUE KEY uk_qua_acceptance_ncr (tenant_id, ncr_id),
    ADD CONSTRAINT fk_qua_acceptance_ncr FOREIGN KEY (ncr_id) REFERENCES qua_nonconformance(id);
