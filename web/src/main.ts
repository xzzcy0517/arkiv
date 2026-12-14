import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import './assets/styles.css';
import App from './App.vue';
import router from './router';
import { setUnauthorizedHandler } from './api/http';
import { useUserStore } from './stores/user';
import { useConfigStore } from './stores/config';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
app.use(router);
app.use(ElementPlus, { locale: zhCn });

// 401 统一处理：清除用户状态并跳转登录页（携带当前路径作为回跳参数）
setUnauthorizedHandler(() => {
  useUserStore(pinia).reset();
  const current = router.currentRoute.value;
  if (current.path !== '/login' && current.path !== '/setup') {
    const redirect = current.fullPath && current.fullPath !== '/' ? current.fullPath : undefined;
    void router.replace({
      path: '/login',
      query: redirect ? { redirect } : undefined,
    });
  }
});

// 启动时预加载公共配置（失败不阻塞页面，后续访问页面时会重试）
void useConfigStore(pinia)
  .load()
  .catch(() => undefined);

app.mount('#app');
