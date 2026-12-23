-- 本地 / OSS 双存储扩展（需求文档 v0.6 第 5 章）
-- 现有 files / upload_sessions 记录通过列默认值自动归属 LOCAL，无需重写数据。

-- AlterTable
ALTER TABLE `files` ADD COLUMN `storage_type` ENUM('LOCAL', 'OSS') NOT NULL DEFAULT 'LOCAL';

-- AlterTable
ALTER TABLE `upload_chunks` ADD COLUMN `etag` VARCHAR(128) NULL;

-- AlterTable
ALTER TABLE `upload_sessions` ADD COLUMN `file_crc64` VARCHAR(20) NULL,
    ADD COLUMN `oss_bucket` VARCHAR(64) NULL,
    ADD COLUMN `oss_object_key` VARCHAR(512) NULL,
    ADD COLUMN `oss_upload_id` VARCHAR(255) NULL,
    ADD COLUMN `storage_type` ENUM('LOCAL', 'OSS') NOT NULL DEFAULT 'LOCAL';

-- CreateTable
CREATE TABLE `system_settings` (
    `key` VARCHAR(64) NOT NULL,
    `value` VARCHAR(255) NOT NULL,
    `updated_by` BIGINT UNSIGNED NULL,
    `updated_at` DATETIME(3) NOT NULL,

    PRIMARY KEY (`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

-- CreateTable
CREATE TABLE `storage_deletion_tasks` (
    `id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    `storage_type` ENUM('LOCAL', 'OSS') NOT NULL,
    `storage_key` VARCHAR(512) NOT NULL,
    `attempts` INTEGER NOT NULL DEFAULT 0,
    `last_error` VARCHAR(512) NULL,
    `next_retry_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    INDEX `storage_deletion_tasks_next_retry_at_idx`(`next_retry_at`),
    UNIQUE INDEX `storage_deletion_tasks_storage_type_storage_key_key`(`storage_type`, `storage_key`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

-- CreateIndex
CREATE INDEX `files_storage_type_uploaded_at_id_idx` ON `files`(`storage_type`, `uploaded_at`, `id`);

-- CreateIndex
CREATE INDEX `upload_sessions_storage_type_status_expires_at_idx` ON `upload_sessions`(`storage_type`, `status`, `expires_at`);

-- AddForeignKey
ALTER TABLE `system_settings` ADD CONSTRAINT `system_settings_updated_by_fkey` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
