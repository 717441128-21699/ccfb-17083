// 四个页面与路由
import { DIABOLOS, TRICKS, getDiabolo } from '../physics/specs';
import { GameView, GameMode } from './GameView';
import { h, clear, mount } from './dom';
import { loadSelectedDiabolo, saveSelectedDiabolo, loadBestScore, saveBestScore } from './storage';
import { SelectionPreview } from './SelectionPreview';

type Route = 'home' | 'practice' | 'teach' | 'select' | 'perform';

const NAV: { id: Route; label: string; desc: string }[] = [
  { id: 'practice', label: '练习场', desc: '自由练习加速、纠偏与抛接' },
  { id: 'teach', label: '花样教学', desc: '五种动作分步要领与实时提示' },
  { id: 'select', label: '空竹选择', desc: '四只参数不同的空竹试转对比' },
  { id: 'perform', label: '表演打分', desc: '90 秒自由表演，按难度与稳定度评分' },
];

export class Router {
  private current: (() => void) | null = null;

  start(): void {
    window.addEventListener('hashchange', () => this.route());
    window.addEventListener('diabolo:perf', ((e: CustomEvent) => {
      saveBestScore(e.detail.score);
    }) as EventListener);
    this.route();
  }

  private route(): void {
    const hash = (location.hash.replace('#/', '') || 'home') as Route;
    this.current?.();
    clear(document.getElementById('app')!);
    switch (hash) {
      case 'practice': this.practice(); break;
      case 'teach': this.teachList(); break;
      case 'select': this.select(); break;
      case 'perform': this.perform(); break;
      default: this.home();
    }
  }

  private go(hash: Route): void {
    location.hash = `#/${hash}`;
  }

  private header(): HTMLElement {
    return h('header', { class: 'topbar' },
      h('div', { class: 'brand', onclick: () => this.go('home') }, '空竹功夫 · Diabolo Master'),
      h('nav', {}, ...NAV.map((n) =>
        h('button', { class: 'nav-btn', onclick: () => this.go(n.id) }, n.label),
      )),
    );
  }

  home(): void {
    const best = loadBestScore();
    const sel = getDiabolo(loadSelectedDiabolo() ?? DIABOLOS[0].id);
    const card = (n: (typeof NAV)[number]) =>
      h('button', { class: `nav-card nav-card-${n.id}`, onclick: () => this.go(n.id) },
        h('span', { class: 'nav-card-title' }, n.label),
        h('span', { class: 'nav-card-desc' }, n.desc),
      );
    const el = h('div', { class: 'page page-home' },
      this.header(),
      h('main', { class: 'home-main' },
        h('h1', {}, '抖空竹，全靠转速'),
        h('p', { class: 'lede' },
          '真实陀螺动力学：角动量决定进动快慢，线与轴的摩擦决定每次拉线的加速与磨耗，抛起后转速衰减，落线相对速度过大就弹飞。'),
        h('div', { class: 'nav-grid' }, ...NAV.map(card)),
        h('div', { class: 'home-meta' },
          h('p', {}, `当前空竹：${sel.name}（${sel.kind === 'double' ? '双头' : '单头'}）`),
          h('p', {}, `表演最高分：${best}`),
        ),
      ),
    );
    mount(el);
    this.current = null;
  }

  practice(): void {
    const spec = getDiabolo(loadSelectedDiabolo() ?? DIABOLOS[0].id);
    const el = h('div', { class: 'page' }, this.header());
    mount(el);
    const view = new GameView({
      mode: 'practice' as GameMode,
      spec,
      initialSpin: 40,
      onExit: () => this.go('home'),
    });
    this.current = () => view.dispose();
  }

  teachList(): void {
    const spec = getDiabolo(loadSelectedDiabolo() ?? DIABOLOS[0].id);
    const el = h('div', { class: 'page' },
      this.header(),
      h('main', { class: 'page-body' },
        h('h2', {}, '花样教学'),
        h('p', { class: 'sub' }, `当前用竹：${spec.name}。选择一个动作进入带实时要领提示的练习。`),
        h('div', { class: 'trick-grid' },
          ...TRICKS.map((t) =>
            h('button', { class: 'trick-card', onclick: () => this.teachRun(t.id) },
              h('span', { class: 'trick-name' }, t.name),
              h('span', { class: 'trick-stars' }, '★'.repeat(t.difficulty) + '☆'.repeat(5 - t.difficulty)),
              h('span', { class: 'trick-req' }, t.requirement),
            ),
          ),
        ),
      ),
    );
    mount(el);
    this.current = null;
  }

  private teachRun(trickId: (typeof TRICKS)[number]['id']): void {
    const spec = getDiabolo(loadSelectedDiabolo() ?? DIABOLOS[0].id);
    const el = h('div', { class: 'page' }, this.header());
    mount(el);
    const view = new GameView({
      mode: 'teaching',
      spec,
      focusTrick: trickId,
      initialSpin: 70,
      onExit: () => this.go('teach'),
    });
    this.current = () => view.dispose();
  }

  select(): void {
    let selectedId = loadSelectedDiabolo() ?? DIABOLOS[0].id;
    const canvas = h('canvas', { class: 'preview-canvas' });
    const preview = new SelectionPreview(canvas, getDiabolo(selectedId));
    const detail = h('div', { class: 'select-detail' });

    const renderDetail = () => {
      const d = getDiabolo(selectedId);
      clear(detail);
      detail.append(
        h('h3', {}, d.name),
        h('p', { class: 'kind-tag' }, d.kind === 'double' ? '双头 · 对称重心' : '单头 · 偏心重心'),
        h('p', { class: 'blurb' }, d.blurb),
        paramTable(d),
        h('button', {
          class: 'btn btn-primary',
          onclick: () => {
            saveSelectedDiabolo(d.id);
            this.go('practice');
          },
        }, '选它，去练习场'),
      );
      preview.setSpec(d);
    };

    const list = h('div', { class: 'diabolo-list' },
      ...DIABOLOS.map((d) => {
        const btn = h('button', { class: 'diabolo-item', onclick: () => { selectedId = d.id; renderDetail(); syncActive(); } },
          h('span', { class: 'dot', style: `background:#${d.color.toString(16).padStart(6, '0')}` }),
          h('span', {}, d.name),
          h('span', { class: 'muted' }, d.kind === 'double' ? '双头' : '单头'),
        );
        btn.dataset.id = d.id;
        return btn;
      }),
    );
    const syncActive = () => {
      list.querySelectorAll<HTMLElement>('.diabolo-item').forEach((b) =>
        b.classList.toggle('active', b.dataset.id === selectedId));
    };

    const el = h('div', { class: 'page' },
      this.header(),
      h('main', { class: 'page-body select-layout' },
        h('div', { class: 'select-left' }, list, detail),
        h('div', { class: 'select-right' }, canvas),
      ),
    );
    mount(el);
    renderDetail();
    syncActive();
    this.current = () => preview.dispose();
  }

  perform(): void {
    const spec = getDiabolo(loadSelectedDiabolo() ?? DIABOLOS[0].id);
    const el = h('div', { class: 'page' }, this.header());
    mount(el);
    const view = new GameView({
      mode: 'performance',
      spec,
      initialSpin: 80,
      onExit: () => this.go('home'),
    });
    this.current = () => view.dispose();
  }
}

function paramTable(d: (typeof DIABOLOS)[number]): HTMLElement {
  const row = (k: string, v: string) => h('div', { class: 'param-row' }, h('span', {}, k), h('span', {}, v));
  return h('div', { class: 'param-table' },
    row('质量', `${d.mass.toFixed(2)} kg`),
    row('自转惯量 Ispin', d.Ispin.toExponential(2)),
    row('横向惯量 Itrans', d.Itrans.toExponential(2)),
    row('重心偏移', d.cgOffset === 0 ? '无（对称）' : `${d.cgOffset * 1000} mm 偏向碗侧`),
    row('轴颈半径', `${d.axleRadius * 1000} mm`),
    row('线轴摩擦 μ', d.friction.toFixed(2)),
    row('空中存速 τ', `${d.airDragTau} s`),
  );
}
