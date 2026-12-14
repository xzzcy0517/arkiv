-- CreateTable
CREATE TABLE `setup_state` (
    `id` INTEGER NOT NULL,

    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;

-- 初始化并发锁固定行
INSERT INTO `setup_state` (`id`) VALUES (1);
