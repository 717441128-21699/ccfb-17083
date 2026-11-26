import { TRICKS, getDiabolo, getTrick } from '../game/data';
import { loadSelectedDiabolo } from '../game/storage';
import type { SimEvent } from '../game/types';
import { GameScene } from '../three/GameScene';

function trickButtons(): string {
  return TRICKS.map(
    (trick, index) => `
    <button class="trick-button" data-trick="${trick.id}" type="button" title="${trick.physics}">
      <span class="trick-key">${index + 1}</span>
      <span class="trick-name">${trick.name}</span>
      <span class="trick-stars">${'★'.repeat(trick.stars)}${'☆'.repeat(3 - trick.stars)}</span>
    </button>`,
  ).join('');
}

function virtualPad(): string {
  const buttons: Array<[string, string, string]> = [
    ['KeyW', '竿升', 'W'],
    ['KeyS', '竿降', 'S'],
    ['KeyA', '左移', 'A'],
    ['KeyD', '右移', 'D'],
    ['KeyQ', '向后', 'Q'],
    ['KeyE', '向前', 'E'],
  ];
  return `
    <div class="virtual-pad">
      ${buttons
        .map(
          ([code, label, key]) => `
        <button type="button" class="pad-key" data-key="${code}" aria-label="${label}">
          <b>${key}</b><span>${label}</span>
        </button>`,
        )
        .join('')}
    </div>
    <p class="control-hint">鼠标移动：右竿 X/Y · 滚轮：右竿前后 Z · 方向键也可控制右竿。</p>
  `;
}

export function renderPractice(root: HTMLElement): () => void {
  const config = getDiabolo(loadSelectedDiabolo());
  root.innerHTML = `
    <div class="page game-page">
      <div class="page-heading compact">
        <div>
          <p class="eyebrow">PRACTICE FIELD</p>
          <h1>练习场</h1>
        </div>
        <div class="heading-actions">
          <a class="secondary-button" href="#/diabolos">更换空竹</a>
          <a class="secondary-button" href="#/learn">花样教学</a>
        </div>
      </div>
      <div class="game-layout">
        <section class="stage-card">
          <div class="canvas-host"></div>
          <div class="hud-grid">
            <div class="hud-chip"><span>转速</span><strong data-rpm>0</strong><em>RPM</em></div>
            <div class="hud-chip"><span>角速度</span><strong data-spin>0</strong><em>rad/s</em></div>
            <div class="hud-chip"><span>歪斜</span><strong data-tilt>0°</strong><em data-state>在线</em></div>
            <div class="hud-chip"><span>稳定</span><strong data-stability-num>0</strong><em>/100</em></div>
          </div>
          <div class="stability-track"><i data-stability-bar></i></div>
          <div class="toast" data-toast aria-live="polite"></div>
          <div class="stage-dock">
            <div class="charge-row">
              <button class="primary-button charge-button" data-action="charge" type="button">按住蓄力 · 松开抛</button>
              <button class="icon-button" data-action="reset" type="button">重置 R</button>
              <button class="icon-button" data-action="string" type="button">换线</button>
            </div>
            <div class="charge-track"><i data-charge-bar></i></div>
            <div class="trick-dock">${trickButtons()}</div>
          </div>
        </section>

        <aside class="side-panel">
          <section class="panel-card diabolo-summary">
            <p class="eyebrow">当前器械</p>
            <h2>${config.name}</h2>
            <p>${config.subtitle}</p>
            <div class="mini-stats">
              <span>Iω <b>${config.spinInertia.toFixed(3)}</b></span>
              <span>μ <b>${config.friction.toFixed(2)}</b></span>
              <span>偏心 <b>${(config.comOffset * 100).toFixed(1)}cm</b></span>
            </div>
          </section>

          <section class="panel-card telemetry-card">
            <h3>陀螺与线绳遥测</h3>
            <dl class="telemetry-list">
              <div><dt>进动角速度</dt><dd data-precession>0 °/s</dd></div>
              <div><dt>线张力</dt><dd data-tension>0 N</dd></div>
              <div><dt>抽线速度</dt><dd data-haul>0 m/s</dd></div>
              <div><dt>轴—线滑差</dt><dd data-slip>0 m/s</dd></div>
              <div><dt>摩擦扭矩</dt><dd data-torque>0 N·m</dd></div>
              <div><dt>空中高度增量</dt><dd data-height>0 m</dd></div>
              <div><dt>轴线向量</dt><dd class="mono" data-axis>0,0,1</dd></div>
            </dl>
            <label class="wear-label">线绳磨损 <b data-wear-num>0%</b>
              <span class="wear-track"><i data-wear-bar></i></span>
            </label>
          </section>

          <section class="panel-card coach-card" data-coach>
            <h3>教练提示</h3>
            <p data-coach-text>${config.physicsNote}</p>
            <ul data-coach-steps></ul>
            <button class="primary-button small" data-coach-start type="button" hidden>开始这个花样</button>
          </section>

          <section class="panel-card controls-card">
            <h3>双手控制</h3>
            ${virtualPad()}
          </section>

          <section class="panel-card log-card">
            <h3>现场记录</h3>
            <div class="event-log" data-log></div>
          </section>
        </aside>
      </div>
    </div>`;

  const host = root.querySelector('.canvas-host') as HTMLElement;
  let scene: GameScene | null = null;
  try {
    scene = new GameScene(host, config);
  } catch (error) {
    host.innerHTML = `<div class="webgl-error"><h2>无法启动 WebGL2</h2><p>${error instanceof Error ? error.message : '未知图形错误'}</p><p>请使用最新版 Chrome / Edge，并确认硬件加速已开启。</p></div>`;
    return () => undefined;
  }

  const activeScene = scene;
  const sim = activeScene.sim;
  const logElement = root.querySelector('[data-log]') as HTMLElement;
  const toast = root.querySelector('[data-toast]') as HTMLElement;

  type LogTone = 'info' | 'good' | 'warn' | 'bad' | 'score';
  const addLog = (text: string, tone: LogTone = 'info') => {
    const item = document.createElement('div');
    item.className = `log-item ${tone}`;
    item.textContent = text;
    logElement.prepend(item);
    while (logElement.children.length > 24) logElement.lastElementChild?.remove();
  };

  sim.onEvent = (event: SimEvent) => {
    if (event.type === 'message') {
      toast.textContent = event.text;
      toast.dataset.tone = event.tone;
      addLog(event.text, event.tone);
    } else if (event.type === 'score') {
      addLog(`✦ ${event.score.trick} +${event.score.total}（稳定 ${(event.score.stabilityFactor * 100).toFixed(0)}%）`, 'good');
    } else if (event.type === 'reset') {
      // Reset is already visible in telemetry.
    }
  };

  const $ = <T extends Element>(selector: string): T => root.querySelector(selector) as T;

  const updateHud = () => {
    const t = sim.getTelemetry();
    $('[data-rpm]').textContent = Math.round(t.rpm).toString();
    $('[data-spin]').textContent = t.spin.toFixed(0);
    $('[data-tilt]').textContent = `${t.tiltDeg.toFixed(0)}°`;
    $('[data-stability-num]').textContent = Math.round(t.stability).toString();
    const bar = $('[data-stability-bar]') as HTMLElement;
    bar.style.width = `${t.stability}%`;
    bar.dataset.tone = t.stability > 65 ? 'good' : t.stability > 35 ? 'warn' : 'bad';
    const state = $('[data-state]');
    state.textContent = t.state === 'seat' ? '在线' : t.state === 'air' ? '空中' : '落地';
    $('[data-precession]').textContent = `${(t.precessionRate * 180 / Math.PI).toFixed(1)} °/s`;
    $('[data-tension]').textContent = `${t.tension.toFixed(1)} N`;
    $('[data-haul]').textContent = `${t.haulSpeed.toFixed(1)} m/s`;
    $('[data-slip]').textContent = `${t.slip.toFixed(2)} m/s`;
    $('[data-torque]').textContent = `${t.frictionTorque.toFixed(3)} N·m`;
    $('[data-height]').textContent = `${Math.max(0, t.maxHeightGain).toFixed(2)} m`;
    $('[data-axis]').textContent = `${t.axisX.toFixed(2)}, ${t.axisY.toFixed(2)}, ${t.axisZ.toFixed(2)}`;
    $('[data-wear-num]').textContent = `${Math.round(t.wear)}%`;
    ($('[data-wear-bar]') as HTMLElement).style.width = `${t.wear}%`;
    ($('[data-charge-bar]') as HTMLElement).style.width = `${t.charge * 100}%`;
  };
  const hudTimer = window.setInterval(updateHud, 100);
  updateHud();

  root.querySelectorAll<HTMLButtonElement>('[data-trick]').forEach((button) => {
    button.addEventListener('click', () => {
      const id = button.dataset.trick!;
      showCoach(id);
      activeScene.triggerTrick(id);
    });
  });

  const chargeButton = $('[data-action="charge"]') as HTMLButtonElement;
  const chargeDown = (event: PointerEvent) => {
    event.preventDefault();
    chargeButton.setPointerCapture?.(event.pointerId);
    sim.startCharge();
  };
  const chargeUp = () => sim.releaseCharge();
  chargeButton.addEventListener('pointerdown', chargeDown);
  chargeButton.addEventListener('pointerup', chargeUp);
  chargeButton.addEventListener('pointercancel', chargeUp);
  chargeButton.addEventListener('pointerleave', chargeUp);

  $('[data-action="reset"]').addEventListener('click', () => activeScene.reset());
  $('[data-action="string"]').addEventListener('click', () => sim.replaceString());

  root.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((button) => {
    const code = button.dataset.key!;
    const press = (event: PointerEvent) => {
      event.preventDefault();
      button.classList.add('active');
      activeScene.setVirtualKey(code, true);
    };
    const release = () => {
      button.classList.remove('active');
      activeScene.setVirtualKey(code, false);
    };
    button.addEventListener('pointerdown', press);
    button.addEventListener('pointerup', release);
    button.addEventListener('pointercancel', release);
    button.addEventListener('pointerleave', release);
  });

  let coachTrickId: string | null = null;
  function showCoach(id: string | null) {
    coachTrickId = id;
    const text = $('[data-coach-text]');
    const steps = $('[data-coach-steps]');
    const startButton = $('[data-coach-start]') as HTMLButtonElement;
    if (!id) {
      text.textContent = config.physicsNote;
      steps.innerHTML = '';
      startButton.hidden = true;
      return;
    }
    const trick = getTrick(id);
    text.textContent = `${trick.tagline} 物理条件：${trick.physics}`;
    steps.innerHTML = trick.steps.map((step) => `<li>${step}</li>`).join('');
    startButton.hidden = false;
    startButton.textContent = `开始「${trick.name}」`;
    root.querySelectorAll('.trick-button').forEach((b) => b.classList.toggle('focus', b.getAttribute('data-trick') === id));
  }
  ($('[data-coach-start]') as HTMLButtonElement).addEventListener('click', () => {
    if (coachTrickId) activeScene.triggerTrick(coachTrickId);
  });

  const focusTrick = sessionStorage.getItem('kj_focus_trick');
  if (focusTrick && TRICKS.some((t) => t.id === focusTrick)) {
    showCoach(focusTrick);
    root.querySelector(`[data-trick="${focusTrick}"]`)?.classList.add('focus');
    sessionStorage.removeItem('kj_focus_trick');
  }

  return () => {
    window.clearInterval(hudTimer);
    activeScene.destroy();
  };
}
