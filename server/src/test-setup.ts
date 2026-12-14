// 所有 Jest 测试使用独立测试库（由 global-setup 执行迁移）
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL || 'mysql://arkiv:arkiv_dev_password@127.0.0.1:3306/arkiv_test';
