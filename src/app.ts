import './styles.css';
import { Router } from './ui/Router';

const router = new Router();
router.start();

// 全局兜底：WebGL2 不可用时给出可读提示
window.addEventListener('error', (e) => {
  if (e.message?.includes('WebGL2')) {
    const app = document.getElementById('app');
    if (app) app.innerHTML = '<div class="fatal">当前浏览器/设备不支持 WebGL2，请更换现代浏览器后重试。</div>';
  }
});
