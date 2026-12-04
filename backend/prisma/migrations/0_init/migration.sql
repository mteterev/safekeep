-- CreateTable
CREATE TABLE "ssh_connections" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "settings" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "users" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "login" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "sessions" (
    "token_hash" TEXT NOT NULL PRIMARY KEY,
    "user_id" INTEGER NOT NULL,
    "expires_at" DATETIME NOT NULL,
    CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "nodes" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "scheme" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "remote_id" TEXT,
    "last_info" JSONB,
    "last_seen" DATETIME,
    "last_error" TEXT
);

-- CreateTable
CREATE TABLE "backup_jobs" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "s3_name" TEXT NOT NULL DEFAULT '',
    "node_id" TEXT,
    "source" TEXT NOT NULL,
    "cron" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "next_at" DATETIME,
    "deletion_mode" TEXT,
    CONSTRAINT "backup_jobs_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "nodes" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "backup_runs" (
    "seq" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "id" TEXT NOT NULL,
    "job_id" TEXT NOT NULL,
    "slot_key" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "scheduled_at" DATETIME,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "s3_path" TEXT,
    "error" TEXT,
    "manifest" JSONB,
    CONSTRAINT "backup_runs_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "backup_jobs" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "s3_storages" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "deletion_mode" TEXT
);

-- CreateTable
CREATE TABLE "job_storage" (
    "job_id" TEXT NOT NULL PRIMARY KEY,
    "revision" INTEGER NOT NULL,
    "policy" JSONB NOT NULL,
    CONSTRAINT "job_storage_job_id_fkey" FOREIGN KEY ("job_id") REFERENCES "backup_jobs" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "execution" (
    "seq" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "id" TEXT NOT NULL,
    "run_id" TEXT NOT NULL,
    "node_id" TEXT,
    "kind" TEXT NOT NULL,
    "storage_id" TEXT,
    "state" TEXT NOT NULL DEFAULT 'pending',
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "started_at" DATETIME,
    "finished_at" DATETIME,
    "error" TEXT,
    CONSTRAINT "execution_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "backup_runs" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "execution_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "nodes" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "execution_storage_id_fkey" FOREIGN KEY ("storage_id") REFERENCES "s3_storages" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "archive_catalog" (
    "run_id" TEXT NOT NULL PRIMARY KEY,
    "local_days" INTEGER NOT NULL DEFAULT 0,
    "created_at" DATETIME,
    "local_deleted" DATETIME,
    "local_error" TEXT,
    "had_upload" BOOLEAN NOT NULL DEFAULT false,
    "local_only" BOOLEAN NOT NULL DEFAULT false,
    "panel_days" INTEGER,
    "panel_copied_at" DATETIME,
    "panel_deleted_at" DATETIME,
    "panel_error" TEXT,
    CONSTRAINT "archive_catalog_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "backup_runs" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "cloud_catalog" (
    "run_id" TEXT NOT NULL,
    "storage_id" TEXT NOT NULL,
    "days" INTEGER NOT NULL DEFAULT 0,
    "uploaded_at" DATETIME,
    "expired_at" DATETIME,
    "retention_error" TEXT,

    PRIMARY KEY ("run_id", "storage_id"),
    CONSTRAINT "cloud_catalog_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "archive_catalog" ("run_id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "cloud_catalog_storage_id_fkey" FOREIGN KEY ("storage_id") REFERENCES "s3_storages" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "upload_retries" (
    "run_id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,

    PRIMARY KEY ("run_id", "request_id"),
    CONSTRAINT "upload_retries_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "archive_catalog" ("run_id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "telegram_config" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "bot_id" BIGINT NOT NULL,
    "username" TEXT NOT NULL,
    "token" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "telegram_links" (
    "user_id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "bot_id" BIGINT NOT NULL,
    "chat_id" BIGINT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'warnings',
    CONSTRAINT "telegram_links_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "telegram_codes" (
    "hash" TEXT NOT NULL PRIMARY KEY,
    "user_id" INTEGER NOT NULL,
    "bot_id" BIGINT NOT NULL,
    "expires_at" DATETIME NOT NULL,
    CONSTRAINT "telegram_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "telegram_delivery" (
    "event_id" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "bot_id" BIGINT NOT NULL,
    "chat_id" BIGINT NOT NULL,
    "text" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_at" DATETIME NOT NULL,
    "finished_at" DATETIME,

    PRIMARY KEY ("event_id", "user_id"),
    CONSTRAINT "telegram_delivery_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "monitoring_limits" (
    "kind" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "limit_bytes" BIGINT NOT NULL,
    "node_id" TEXT,

    PRIMARY KEY ("kind", "id"),
    CONSTRAINT "monitoring_limits_node_id_fkey" FOREIGN KEY ("node_id") REFERENCES "nodes" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "monitoring_state" (
    "kind" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "issue" BOOLEAN NOT NULL,

    PRIMARY KEY ("kind", "id")
);

-- CreateTable
CREATE TABLE "monitoring_usage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "value" JSONB NOT NULL,
    "measured_at" DATETIME NOT NULL,
    CONSTRAINT "monitoring_usage_id_fkey" FOREIGN KEY ("id") REFERENCES "s3_storages" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "users_login_key" ON "users"("login");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "nodes_host_port_scheme_key" ON "nodes"("host", "port", "scheme");

-- CreateIndex
CREATE INDEX "backup_jobs_enabled_next_at_idx" ON "backup_jobs"("enabled", "next_at");

-- CreateIndex
CREATE UNIQUE INDEX "backup_runs_id_key" ON "backup_runs"("id");

-- CreateIndex
CREATE INDEX "backup_runs_job_id_seq_idx" ON "backup_runs"("job_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "backup_runs_job_id_slot_key_key" ON "backup_runs"("job_id", "slot_key");

-- CreateIndex
CREATE UNIQUE INDEX "execution_id_key" ON "execution"("id");

-- CreateIndex
CREATE INDEX "execution_state_node_id_seq_idx" ON "execution"("state", "node_id", "seq");

-- CreateIndex
CREATE INDEX "execution_run_id_kind_storage_id_seq_idx" ON "execution"("run_id", "kind", "storage_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_links_bot_id_chat_id_key" ON "telegram_links"("bot_id", "chat_id");

-- CreateIndex
CREATE UNIQUE INDEX "telegram_codes_user_id_key" ON "telegram_codes"("user_id");

-- CreateIndex
CREATE INDEX "telegram_delivery_bot_id_finished_at_next_at_idx" ON "telegram_delivery"("bot_id", "finished_at", "next_at");
