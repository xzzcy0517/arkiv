import { createRouter, createWebHistory } from 'vue-router';
import { installRouteGuards, routes } from './guards';

/** 创建应用路由器（浏览器 history）。 */
export function createAppRouter(): ReturnType<typeof createRouter> {
  const router = createRouter({
    history: createWebHistory(),
    routes,
  });
  installRouteGuards(router);
  return router;
}

const router = createAppRouter();

export default router;
