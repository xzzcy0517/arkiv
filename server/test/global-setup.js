// Jest 全局准备：把迁移应用到独立测试库 arkiv_test，避免测试污染开发库。
const { execFileSync } = require('node:child_process');
const path = require('node:path');

module.exports = async () => {
  const testDatabaseUrl =
    process.env.TEST_DATABASE_URL ||
    'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test';
  const prismaCli = path.resolve(__dirname, '../../node_modules/prisma/build/index.js');
  const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma');
  execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy', '--schema', schemaPath], {
    env: { ...process.env, DATABASE_URL: testDatabaseUrl },
    stdio: 'inherit',
  });
};
