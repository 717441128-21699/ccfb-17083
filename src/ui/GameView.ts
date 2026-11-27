// 游戏主视图：3D 画布 + 实时 HUD，供练习场 / 教学 / 表演打分页共用
import { DiaboloPhysics, CATCH_MAX_NORMAL_SPEED, CATCH_MIN_SPIN } from '../physics/engine';
import { DiaboloSpec, TrickId, TRICKS } from '../physics/specs';
import { TrickTracker, TrickEvent } from '../physics/tricks';
import { Scene3d } from '../render/Scene3d';
import { InputController } from '../render/input';
import { h, mount } from './dom';
import { radialLabel, spinLabel, tiltLabel, scoreLabel } from './readouts';

export type GameMode = 'practice' | 'teaching' | 'performance';

export interface GameOptions {
  mode: GameMode;
  spec: DiaboloSpec;
  focusTrick?: TrickId;
  initialSpin?: number;
  onExit: () => void;
}

export class GameView {
  private ph: DiaboloPhysics;
  private scene: Scene3d;
  private input: InputController;
  private tracker = new TrickTracker();
  private root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private raf = 0;
  private last = performance.now();
  private elapsed = 0;
  private running = true;
  private toastTimer = 0;
  private opts: GameOptions;
  private perfSeconds = 90;
  private perfOver = false;

  // HUD 元素
  private spinEl!: HTMLElement;
  private tiltEl!: HTMLElement;
  private precessEl!: HTMLElement;
  private stabilityEl!: HTMLElement;
  private stateEl!: HTMLElement;
  private scoreEl!: HTMLElement;
  private timerEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private feedEl!: HTMLElement;
  private teachEl: HTMLElement | null = null;
  private perfEndEl!: HTMLElement;
  constructor(opts: GameOptions) {
    this.opts = opts;
    this.ph = new DiaboloPhysics(opts.spec);
    this.ph.reset(opts.initialSpin ?? 40);
    this.ph.onCatchResult = (r) => this.flashCatch(r);
    this.ph.onDeath = () => this.handleDeath();

    this.canvas = h('canvas', { class: 'game-canvas' });
    this.scene = new Scene3d(this.canvas, opts.spec);
    this.input = new InputController(this.canvas);
    this.input.onReset = () => this.reset();

    this.root = h('div', { class: `game-wrap mode-${opts.mode}` }, this.buildHud(), this.canvas, this.buildPanel());
    mount(this.root);
    requestAnimationFrame(() => this.scene.resize());
    window.addEventListener('resize', this.handleResize);
    this.loop(this.last);
  }

  private buildHud(): HTMLElement {
    const bar = h('div', { class: 'hud' });
    this.spinEl = h('span', {});
    this.tiltEl = h('span', {});
    this.precessEl = h('span', {});
    this.stabilityEl = h('span', {});
    this.stateEl = h('span', { class: 'hud-state' });
    this.scoreEl = h('span', {});
    this.timerEl = h('span', {});
    bar.append(
      h('div', { class: 'hud-cell', 'data-k': '转速' }, this.spinEl),
      h('div', { class: 'hud-cell', 'data-k': '倾斜' }, this.tiltEl),
      h('div', { class: 'hud-cell', 'data-k': '进动' }, this.precessEl),
      h('div', { class: 'hud-cell', 'data-k': '稳定度' }, this.stabilityEl),
      h('div', { class: 'hud-cell', 'data-k': '状态' }, this.stateEl),
    );
    if (this.opts.mode === 'performance') {
      bar.append(
        h('div', { class: 'hud-cell hud-score', 'data-k': '总分' }, this.scoreEl),
        h('div', { class: 'hud-cell', 'data-k': '剩余' }, this.timerEl),
      );
    }
    this.toastEl = h('div', { class: 'toast', hidden: true });
    return h('div', { class: 'hud-layer' }, bar, this.toastEl);
  }

  private buildPanel(): HTMLElement {
    const exit = h('button', { class: 'btn', onclick: () => this.dispose(this.opts.onExit) }, '返回');
    const reset = h('button', { class: 'btn', onclick: () => this.reset() }, '重置 (R)');
    const toss = h('button', { class: 'btn btn-primary', onclick: () => this.ph.toss() }, '抛起 (空格)');

    const controls = h('div', { class: 'controls-help' },
      h('h4', {}, '操作'),
      h('p', {}, '左手 W/A/S/D 上下左右，Q/E 前后；右手 I/J/K/L，U/O 前后'),
      h('p', {}, '按住 D/J 或 Shift 绷紧线（摩擦加速）；空格抛起；鼠标拖拽整体移动双手；触屏左右半区分别控制；滚轮调张力'),
    );

    const feedTitle = h('h4', {}, this.opts.mode === 'performance' ? '动作流水' : '动作检测');
    this.feedEl = h('div', { class: 'feed' });

    const panel = h('div', { class: 'side-panel' },
      h('div', { class: 'panel-btns' }, exit, reset, toss),
      this.opts.focusTrick ? this.buildTeaching() : h('div', {}),
      this.opts.mode === 'performance' ? this.buildPerfEnd() : h('div', {}),
      controls,
      feedTitle,
      this.feedEl,
    );
    return panel;
  }

  private buildTeaching(): HTMLElement {
    const trick = TRICKS.find((x) => x.id === this.opts.focusTrick)!;
    const stars = '★'.repeat(trick.difficulty) + '☆'.repeat(5 - trick.difficulty);
    this.teachEl = h('div', { class: 'teach-box', 'data-live': '' });
    return h('div', { class: 'teach' },
      h('h3', {}, `教学：${trick.name}`),
      h('p', { class: 'stars' }, stars),
      h('p', { class: 'req' }, trick.requirement),
      h('p', { class: 'score-rule' }, trick.scoring),
      h('p', { class: 'teach-live-label' }, '实时要领：'),
      this.teachEl,
    );
  }

  private buildPerfEnd(): HTMLElement {
    this.perfEndEl = h('div', { class: 'perf-end', hidden: true });
    return this.perfEndEl;
  }

  private flashCatch(r: { success: boolean; reason: string; impactSpeed: number }): void {
    this.toastEl.hidden = false;
    this.toastEl.className = `toast ${r.success ? 'toast-ok' : 'toast-bad'}`;
    this.toastEl.textContent = r.success
      ? `接住了！落线速度 ${r.impactSpeed.toFixed(1)} m/s`
      : `弹飞：${r.reason}（${r.impactSpeed.toFixed(1)} m/s）`;
    this.toastTimer = 1.8;
  }

  private handleDeath(): void {
    this.toastEl.hidden = false;
    this.toastEl.className = 'toast toast-bad';
    this.toastEl.textContent = '空竹落地了！按 R 或点击重置重来';
    this.toastTimer = 99;
  }

  private reset(): void {
    this.ph.reset(this.opts.initialSpin ?? 40);
    this.input.resetHands();
    this.tracker.reset();
    this.perfOver = false;
    this.perfEndEl.hidden = true;
    this.toastEl.hidden = true;
    this.feedEl.replaceChildren();
  }

  private handleResize = () => this.scene.resize();

  private loop = (now: number) => {
    if (!this.running) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    if (!this.perfOver) this.elapsed += dt;

    const snap = this.input.update(dt);
    this.ph.setWands(snap.left, snap.right, dt);
    this.ph.tension = snap.tension;
    if (snap.tossQueued) this.ph.toss();

    this.ph.step(dt);
    this.tracker.update(this.ph, dt, this.elapsed);
    this.scene.update(this.ph, now);
    this.updateHud(dt);
  };

  private updateHud(dt: number): void {
    const s = this.ph.state;
    this.spinEl.textContent = spinLabel(s.spin);
    this.tiltEl.textContent = tiltLabel(this.ph.tiltAngle());
    this.precessEl.textContent = `${this.ph.precessionRate().toFixed(1)} rad/s`;
    this.stabilityEl.innerHTML = radialLabel(this.ph.stability());
    this.stateEl.textContent = s.dead ? '已落地' : s.onString ? '线上' : '空中';
    this.stateEl.className = `hud-state ${s.dead ? 'st-dead' : s.onString ? 'st-string' : 'st-air'}`;

    if (this.opts.mode === 'performance') {
      this.scoreEl.textContent = scoreLabel(this.tracker.totalScore);
      const left = Math.max(0, this.perfSeconds - this.elapsed);
      this.timerEl.textContent = `${left.toFixed(0)} s`;
      if (left <= 0 && !this.perfOver) this.finishPerformance();
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toastEl.hidden = true;
    }

    this.renderFeed();
    if (this.teachEl) this.updateTeaching();
  }

  private renderFeed(): void {
    const existing = new Set<string>();
    for (const ev of this.tracker.events) existing.add(feedKey(ev));
    const current = new Set([...this.feedEl.children].map((c) => (c as HTMLElement).dataset.key));
    if (existing.size === current.size && [...existing].every((k) => current.has(k))) return;
    this.feedEl.replaceChildren(
      ...this.tracker.events.map((ev) =>
        h('div', { class: `feed-item ${ev.success ? 'ok' : 'bad'}`, 'data-key': feedKey(ev) },
          h('span', { class: 'feed-name' }, ev.name),
          h('span', { class: 'feed-detail' }, ev.detail),
          h('span', { class: 'feed-score' }, ev.success ? `+${ev.score}` : '失败'),
        ),
      ),
    );
  }

  private updateTeaching(): void {
    const ph = this.ph;
    const id = this.opts.focusTrick;
    let live = '';
    switch (id) {
      case 'leg-over':
        live = `把任意一只手下压，让线低于 0.75m 再抬回。当前线高 ${midY(ph).toFixed(2)}m，倾斜 ${(ph.tiltAngle() * 180 / Math.PI).toFixed(0)}°`;
        break;
      case 'ant-climb':
        live = `双手并拢（间距 <0.18m）再同时竖杆。当前杆距 ${gap(ph).toFixed(2)}m，线竖直度 ${(Math.abs(ph.tangent().y) * 100) | 0}%`;
        break;
      case 'high-toss': {
        const tip = ph.state.onString
          ? `转速 ${ph.state.spin.toFixed(0)} rad/s 后按空格抛起（需 ≥${CATCH_MIN_SPIN} 才能接住），落线速度超过 ${CATCH_MAX_NORMAL_SPEED}m/s 会弹飞`
          : '空中！移动双手让线对准空竹下方';
        live = tip;
        break;
      }
      case 'behind-back':
        live = `双手移到 z<−0.1 的身后区域并保持 3 秒，倾斜不能超过 35°。当前 z=(${ph.left.pos.z.toFixed(2)}, ${ph.right.pos.z.toFixed(2)})`;
        break;
      case 'string-skip':
        live = '先抛高 ≥2.5m，趁空竹在空中把双杆压低（线中点 <0.55m）绕身一圈，再接住';
        break;
    }
    if (this.teachEl && this.teachEl.textContent !== live) this.teachEl.textContent = live;
  }

  private finishPerformance(): void {
    this.perfOver = true;
    const t = this.tracker;
    const avg = t.avgStability();
    const stabilityBonus = Math.round(avg * 300);
    const finalScore = t.totalScore + stabilityBonus;
    const grade = finalScore >= 2200 ? 'S' : finalScore >= 1600 ? 'A' : finalScore >= 1000 ? 'B' : finalScore >= 500 ? 'C' : 'D';
    this.perfEndEl.hidden = false;
    this.perfEndEl.replaceChildren(
      h('h3', {}, '表演结束'),
      h('p', {}, `动作总分 ${t.totalScore}，稳定度加成 +${stabilityBonus}（平均稳定度 ${(avg * 100) | 0}%）`),
      h('p', { class: `grade grade-${grade}` }, `评级 ${grade}`),
      h('p', {}, `最终得分 ${finalScore}`),
      h('div', { class: 'panel-btns' },
        h('button', { class: 'btn', onclick: () => this.dispose(this.opts.onExit) }, '返回主页'),
        h('button', { class: 'btn btn-primary', onclick: () => this.reset() }, '再来一场'),
      ),
    );
    // 让外层可以保存最高分
    window.dispatchEvent(new CustomEvent('diabolo:perf', { detail: { score: finalScore } }));
  }

  dispose(nav?: () => void): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.scene.dispose();
    nav?.();
  }
}

function feedKey(ev: TrickEvent): string {
  return `${ev.at.toFixed(2)}-${ev.trickId}`;
}

function midY(ph: DiaboloPhysics): number {
  return (ph.left.pos.y + ph.right.pos.y) * 0.5;
}

function gap(ph: DiaboloPhysics): number {
  return Math.hypot(
    ph.right.pos.x - ph.left.pos.x,
    ph.right.pos.y - ph.left.pos.y,
    ph.right.pos.z - ph.left.pos.z,
  );
}
