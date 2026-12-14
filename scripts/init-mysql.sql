-- arkiv 本地 MySQL 8.0 初始化脚本（不使用 Docker）
-- 用法（需要本机 MySQL root 权限）：
--   mysql -uroot -p < scripts/init-mysql.sql
-- 如修改应用账号密码，请同步修改根目录 .env 中的 DATABASE_URL。

-- 统一使用 UTC，避免 MySQL 默认 CURRENT_TIMESTAMP 受本机时区影响
SET PERSIST time_zone = '+00:00';

CREATE DATABASE IF NOT EXISTS `arkiv`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS 'arkiv'@'localhost' IDENTIFIED BY 'arkiv_dev_password';
CREATE USER IF NOT EXISTS 'arkiv'@'127.0.0.1' IDENTIFIED BY 'arkiv_dev_password';

ALTER USER 'arkiv'@'localhost' IDENTIFIED BY 'arkiv_dev_password';
ALTER USER 'arkiv'@'127.0.0.1' IDENTIFIED BY 'arkiv_dev_password';

CREATE DATABASE IF NOT EXISTS `arkiv_test`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

GRANT ALL PRIVILEGES ON `arkiv`.* TO 'arkiv'@'localhost';
GRANT ALL PRIVILEGES ON `arkiv_test`.* TO 'arkiv'@'localhost';
-- 仅本地开发需要：prisma migrate dev 会创建并修改临时 shadow database
GRANT ALL PRIVILEGES ON *.* TO 'arkiv'@'localhost';
GRANT ALL PRIVILEGES ON `arkiv`.* TO 'arkiv'@'127.0.0.1';
GRANT ALL PRIVILEGES ON `arkiv_test`.* TO 'arkiv'@'127.0.0.1';
GRANT ALL PRIVILEGES ON *.* TO 'arkiv'@'127.0.0.1';

FLUSH PRIVILEGES;
