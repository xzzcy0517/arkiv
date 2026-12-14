-- arkiv 本地 MySQL 8.0 初始化脚本（不使用 Docker）
-- 用法（需要本机 MySQL root 权限）：
--   mysql -uroot -p < scripts/init-mysql.sql
-- 如修改应用账号密码，请同步修改根目录 .env 中的 DATABASE_URL。

CREATE DATABASE IF NOT EXISTS `arkiv`
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_0900_ai_ci;

CREATE USER IF NOT EXISTS 'arkiv'@'localhost' IDENTIFIED BY 'arkiv_dev_password';
CREATE USER IF NOT EXISTS 'arkiv'@'127.0.0.1' IDENTIFIED BY 'arkiv_dev_password';

ALTER USER 'arkiv'@'localhost' IDENTIFIED BY 'arkiv_dev_password';
ALTER USER 'arkiv'@'127.0.0.1' IDENTIFIED BY 'arkiv_dev_password';

GRANT ALL PRIVILEGES ON `arkiv`.* TO 'arkiv'@'localhost';
GRANT ALL PRIVILEGES ON `arkiv`.* TO 'arkiv'@'127.0.0.1';

FLUSH PRIVILEGES;
