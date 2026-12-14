#!/usr/bin/env bash
# 检查本机 MySQL 是否可用应用账号连接 arkiv 数据库
set -euo pipefail

DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
DB_USER="${DB_USER:-arkiv}"
DB_PASSWORD="${DB_PASSWORD:-arkiv_dev_password}"
DB_NAME="${DB_NAME:-arkiv}"

if ! mysqladmin ping -h "${DB_HOST}" -P "${DB_PORT}" --silent >/dev/null 2>&1; then
  echo "MySQL 未运行或无法连通（${DB_HOST}:${DB_PORT}），请先启动本机 MySQL 8.0。" >&2
  exit 1
fi

MYSQL_PWD="${DB_PASSWORD}" mysql -h "${DB_HOST}" -P "${DB_PORT}" -u "${DB_USER}" -e "SELECT 1" "${DB_NAME}" >/dev/null
echo "OK: MySQL 可用，数据库 ${DB_NAME} 可访问（${DB_HOST}:${DB_PORT}）"
