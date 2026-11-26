import './styles.css';
import { renderDiabolos } from './ui/select';
import { renderLearn } from './ui/learn';
import { renderPractice } from './ui/practice';
import { renderShow } from './ui/show';

const appElement = document.querySelector<HTMLDivElement>('#app');
if (!appElement) throw new Error('Missing #app root');
const app: HTMLDivElement = appElement;

let cleanup: (() => void) | undefined;

const NAV_ITEMS = [
  ['#/practice', '练习场', 'Practice'],
  ['#/learn', '花样教学', 'Lessons'],
  ['#/diabolos', '空竹选择', 'Diabolos'],
  ['#/show', '表演打分', 'Show'],
] as const;

function renderShell(route: string): HTMLElement {
  app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <a class="brand" href="#/practice" aria-label="空竹陀螺实验室首页">
          <span class="brand-mark">抖</span>
          <span class="brand-text">
            <strong>空竹陀螺实验室</strong>
            <small>Angular momentum · precession · catch physics</small>
          </span>
        </a>
        <nav class="main-nav" aria-label="主导航">
          ${NAV_ITEMS.map(
            ([href, label, english]) => `
            <a href="${href}" class="nav-link ${route.startsWith(href) ? 'active' : ''}">
              <span>${label}</span><small>${english}</small>
            </a>`,
          ).join('')}
        </nav>
      </header>
      <main id="view" class="view"></main>
      <footer class="footer">
        <span>Three.js + WebGL2 渲染 · TypeScript 物理与界面</span>
        <span>提示：鼠标控右竿，A/W/Q 与 D/S/E 控左竿，空格蓄力抛接，数字键 1–6 出花样</span>
      </footer>
    </div>`;
  return app.querySelector<HTMLElement>('#view')!;
}

function route(): void {
  cleanup?.();
  cleanup = undefined;

  const hash = window.location.hash || '#/practice';
  if (!['#/practice', '#/learn', '#/diabolos', '#/show'].some((routeName) => hash.startsWith(routeName))) {
    window.location.hash = '#/practice';
    return;
  }

  const view = renderShell(hash);
  if (hash.startsWith('#/learn')) {
    cleanup = renderLearn(view);
  } else if (hash.startsWith('#/diabolos')) {
    cleanup = renderDiabolos(view);
  } else if (hash.startsWith('#/show')) {
    cleanup = renderShow(view);
  } else {
    cleanup = renderPractice(view);
  }
}

window.addEventListener('hashchange', route);
route();
