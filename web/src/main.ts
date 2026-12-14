import { createApp } from 'vue';
import { createPinia } from 'pinia';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import './assets/styles.css';
import App from './App.vue';
import { setUnauthorizedHandler } from './api/http';
import { useUserStore } from './stores/user';
import { useConfigStore } from './stores/config';

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
app.use(ElementPlus, { locale: zhCn });

// 401 统一处理：清除用户状态并跳转登录页（4.3 接入路由后改为 router 导航）
setUnauthorizedHandler(() => {
  useUserStore(pinia).reset();
  const { pathname, search } = window.location;
  if (pathname !== '/login' && pathname !== '/setup') {
    const redirect = encodeURIComponent(`${pathname}${search}`);
    window.location.assign(`/login?redirect=${redirect}`);
  }
});

// 启动时预加载公共配置（失败不阻塞页面，后续访问页面时会重试）
void useConfigStore(pinia)
  .load()
  .catch(() => undefined);

app.mount('#app');
