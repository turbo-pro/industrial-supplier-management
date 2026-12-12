CREATE TABLE saf_issue_history (
    tenant_id BIGINT NOT NULL,
    issue_id BIGINT NOT NULL,
    version INT NOT NULL,
    status VARCHAR(24) NOT NULL,
    actor_id BIGINT NOT NULL,
    rectification_note VARCHAR(2000),
    rectification_file_id BIGINT,
    verification_comment VARCHAR(1000),
    recorded_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (tenant_id, issue_id, version)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
