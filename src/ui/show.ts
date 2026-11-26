import { TRICKS, getDiabolo } from '../game/data';
import { loadBestScores, loadSelectedDiabolo, saveBestScore } from '../game/storage';
import type { ScoreBreakdown, SimEvent } from '../game/types';
import { GameScene } from '../three/GameScene';

interface RoutineState {
  active: boolean;
  duration: number;
  remaining: number;
  stabilitySum: number;
  stabilitySamples: number;
  catchQualitySum: number;
  catchSamples: number;
  scores: ScoreBreakdown[];
}

function rankFor(score: number): { rank: string; note: string } {
  if (score >= 90) return { rank: 'S', note: '公园二十年功力，围观人群已经开始鼓掌。' };
  if (score >= 80) return { rank: 'A', note: '稳、准、花活完整，只剩细节节奏。' };
  if (score >= 65) return { rank: 'B', note: '动作能成，落线缓冲和轴线提前量还可更细。' };
  if (score >= 50) return { rank: 'C', note: '转速储备不足，先在练习场把抽线练成本能。' };
  return { rank: 'D', note: '别灰心，陀螺不骗人：先拉转速，再谈花样。' };
}

export function renderShow(root: HTMLElement): () => void {
  const config = getDiabolo(loadSelectedDiabolo());
  const best = loadBestScores()[config.id];

  root.innerHTML = `
  <div class="page game-page show-page">
    <div class="page-heading compact">
      <div>
        <p class="eyebrow">PERFORMANCE & JUDGING</p>
        <h1>表演打分场</h1>
      </div>
      <div class="heading-actions">
        <a class="secondary-button" href="#/practice">去练习</a>
        <a class="secondary-button" href="#/diabolos">换空竹</a>
      </div>
    </div>

    <div class="game-layout show-layout">
      <section class="stage-card">
        <div class="canvas-host"></div>
        <div class="hud-grid">
          <div class="hud-chip"><span>RPM</span><strong data-rpm>0</strong><em>转速</em></div>
          <div class="hud-chip"><span>稳定</span><strong data-stability>0</strong><em>/100</em></div>
          <div class="hud-chip"><span>歪斜</span><strong data-tilt>0°</strong><em data-state>在线</em></div>
          <div class="hud-chip score-chip"><span>套路积分</span><strong data-total>0</strong><em>分</em></div>
        </div>
        <div class="stability-track"><i data-stability-bar></i></div>
        <div class="toast" data-toast aria-live="polite"></div>
        <div class="stage-dock">
          <div class="charge-row">
            <button class="primary-button charge-button" data-action="charge" type="button">按住蓄力 · 松开抛</button>
            <button class="icon-button" data-action="reset" type="button">重置器械</button>
          </div>
          <div class="charge-track"><i data-charge-bar></i></div>
          <div class="trick-dock">
            ${TRICKS.map(
              (t, i) => `<button class="trick-button" data-trick="${t.id}" type="button">
                <span class="trick-key">${i + 1}</span>
                <span class="trick-name">${t.name}</span>
                <span class="trick-stars">${'★'.repeat(t.stars)}</span>
              </button>`,
            ).join('')}
          </div>
        </div>
      </section>

      <aside class="side-panel judge-panel">
        <section class="panel-card routine-card">
          <p class="eyebrow">裁判席</p>
          <h2>${config.name}</h2>
          <div class="routine-setup">
            <label>套路时长
              <select data-duration>
                <option value="45">45 秒</option>
                <option value="60" selected>60 秒</option>
                <option value="90">90 秒</option>
              </select>
            </label>
            <button class="primary-button" data-start-routine type="button">开始套路并清零</button>
            <button class="secondary-button" data-finish-routine type="button" disabled>提前结算</button>
          </div>
          <div class="routine-clock">
            <span data-clock>待开始</span>
            <div class="clock-track"><i data-clock-bar></i></div>
          </div>
          <p class="best-line">本器械历史最佳：<b data-best>${best ? `${best.score} · ${best.rank}` : '暂无记录'}</b></p>
        </section>

        <section class="panel-card judge-bars">
          <h3>裁判分项（套路中实时采样）</h3>
          <div class="judge-row"><span>难度完成 40</span><div><i data-judge-difficulty></i></div><b data-mark-difficulty>0</b></div>
          <div class="judge-row"><span>稳定控制 30</span><div><i data-judge-stability></i></div><b data-mark-stability>0</b></div>
          <div class="judge-row"><span>落线接准 20</span><div><i data-judge-catch></i></div><b data-mark-catch>0</b></div>
          <div class="judge-row"><span>流畅零失误 10</span><div><i data-judge-flow></i></div><b data-mark-flow>10</b></div>
        </section>

        <section class="panel-card result-card" data-result hidden>
          <div class="rank-badge" data-rank>S</div>
          <h3 data-result-title>表演得分</h3>
          <div class="final-score"><strong data-final-score>0</strong><span>/100</span></div>
          <p data-result-note></p>
          <div class="result-details" data-result-details></div>
        </section>

        <section class="panel-card score-log-card">
          <h3>得分动作</h3>
          <div class="score-log" data-score-log>
            <p class="empty-hint">开始套路后，成功动作会按难度和稳定度记录在这里。</p>
          </div>
        </section>

        <details class="panel-card controls-details">
          <summary>操作与触屏备用键</summary>
          <p class="control-hint">鼠标移动控制右竿 X/Y，滚轮控制右竿前后；A/D、W/S、Q/E 控制左竿。空格蓄力抛，数字键 1–6 出花样，R 重置。</p>
          <div class="virtual-pad compact">
            ${['KeyW:W升', 'KeyS:S降', 'KeyA:A左', 'KeyD:D右', 'KeyQ:Q后', 'KeyE:E前']
              .map((item) => {
                const [code, label] = item.split(':');
                return `<button type="button" class="pad-key" data-key="${code}"><b>${label[0]}</b><span>${label.slice(1)}</span></button>`;
              })
              .join('')}
          </div>
        </details>
      </aside>
    </div>
  </div>`;

  const host = root.querySelector('.canvas-host') as HTMLElement;
  let scene: GameScene;
  try {
    scene = new GameScene(host, config);
  } catch (error) {
    host.innerHTML = `<div class="webgl-error"><h2>无法启动 WebGL2</h2><p>${error instanceof Error ? error.message : '未知图形错误'}</p></div>`;
    return () => undefined;
  }

  const sim = scene.sim;
  let routine: RoutineState | null = null;
  let timer = 0;

  const $ = <T extends Element>(selector: string): T => root.querySelector(selector) as T;

  sim.onEvent = (event: SimEvent) => {
    if (event.type === 'score' && routine?.active) {
      routine.scores.push(event.score);
      const log = $('[data-score-log]') as HTMLElement;
      const empty = log.querySelector('.empty-hint');
      empty?.remove();
      const row = document.createElement('div');
      row.className = 'score-row';
      row.innerHTML = `<b>${event.score.trick}</b><span>+${event.score.total}</span><small>难度${event.score.difficulty} · 稳定×${event.score.stabilityFactor.toFixed(2)}</small>`;
      log.prepend(row);
    }
    if (event.type === 'catch' && routine?.active) {
      routine.catchQualitySum += event.quality;
      routine.catchSamples++;
    }
    if (event.type === 'bounce' && routine?.active) {
      // Bounce count is read from sim at judging time.
    }
    if (event.type === 'message') {
      const toast = $<HTMLElement>('[data-toast]');
      toast.textContent = event.text;
      toast.dataset.tone = event.tone;
    }
  };

  root.querySelectorAll<HTMLButtonElement>('[data-trick]').forEach((button) => {
    button.addEventListener('click', () => scene.triggerTrick(button.dataset.trick!));
  });

  const chargeButton = $('[data-action="charge"]') as HTMLButtonElement;
  chargeButton.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    chargeButton.setPointerCapture?.(event.pointerId);
    sim.startCharge();
  });
  chargeButton.addEventListener('pointerup', () => sim.releaseCharge());
  chargeButton.addEventListener('pointercancel', () => sim.releaseCharge());
  chargeButton.addEventListener('pointerleave', () => sim.releaseCharge());
  $('[data-action="reset"]').addEventListener('click', () => scene.reset());

  root.querySelectorAll<HTMLButtonElement>('[data-key]').forEach((button) => {
    const code = button.dataset.key!;
    const on = (event: PointerEvent) => {
      event.preventDefault();
      button.classList.add('active');
      scene.setVirtualKey(code, true);
    };
    const off = () => {
      button.classList.remove('active');
      scene.setVirtualKey(code, false);
    };
    button.addEventListener('pointerdown', on);
    button.addEventListener('pointerup', off);
    button.addEventListener('pointercancel', off);
    button.addEventListener('pointerleave', off);
  });

  function startRoutine() {
    const duration = Number(($('[data-duration]') as HTMLSelectElement).value);
    sim.reset(true);
    routine = {
      active: true,
      duration,
      remaining: duration,
      stabilitySum: 0,
      stabilitySamples: 0,
      catchQualitySum: 0,
      catchSamples: 0,
      scores: [],
    };
    ($('[data-start-routine]') as HTMLButtonElement).textContent = '套路进行中…';
    ($('[data-start-routine]') as HTMLButtonElement).disabled = true;
    ($('[data-finish-routine]') as HTMLButtonElement).disabled = false;
    ($('[data-result]') as HTMLElement).hidden = true;
    $('[data-score-log]').innerHTML = '<p class="empty-hint">套路已开始：先抽线到绿色转速，再按 1–6 完成动作。</p>';
  }

  function finishRoutine() {
    if (!routine || !routine.active) return;
    routine.active = false;
    window.clearInterval(timer);

    const avgStability = routine.stabilitySamples ? routine.stabilitySum / routine.stabilitySamples : sim.stability;
    const catchAccuracy = routine.catchSamples ? routine.catchQualitySum / routine.catchSamples : 0.72;
    const difficultyMark = Math.min(40, routine.scores.reduce((sum, s) => sum + s.difficulty * 3.2 + s.total / 115, 0));
    const stabilityMark = (avgStability / 100) * 30;
    const catchMark = routine.catchSamples ? catchAccuracy * 20 : 13;
    const flowMark = Math.max(0, 10 - sim.bounceCount * 1.4 - sim.fallCount * 3.2);
    const finalScore = Math.round(MathUtilsClamp(difficultyMark + stabilityMark + catchMark + flowMark, 0, 100));
    const ranking = rankFor(finalScore);

    ($('[data-result]') as HTMLElement).hidden = false;
    $('[data-rank]').textContent = ranking.rank;
    $('[data-final-score]').textContent = finalScore.toString();
    $('[data-result-note]').textContent = ranking.note;
    $('[data-result-details]').innerHTML = `
      <div><span>难度</span><b>${difficultyMark.toFixed(1)} / 40</b></div>
      <div><span>稳定均值</span><b>${stabilityMark.toFixed(1)} / 30</b></div>
      <div><span>接准</span><b>${catchMark.toFixed(1)} / 20</b></div>
      <div><span>流畅</span><b>${flowMark.toFixed(1)} / 10</b></div>
      <div><span>成功动作</span><b>${routine.scores.length} 个</b></div>
      <div><span>弹飞 / 落地</span><b>${sim.bounceCount} / ${sim.fallCount}</b></div>`;

    const allBest = saveBestScore(config.id, { score: finalScore, rank: ranking.rank, date: new Date().toISOString() });
    const record = allBest[config.id];
    $('[data-best]').textContent = `${record.score} · ${record.rank}`;
    ($('[data-start-routine]') as HTMLButtonElement).textContent = '重新开始套路';
    ($('[data-start-routine]') as HTMLButtonElement).disabled = false;
    ($('[data-finish-routine]') as HTMLButtonElement).disabled = true;
    $('[data-clock]').textContent = '已结算';
  }

  $('[data-start-routine]').addEventListener('click', startRoutine);
  $('[data-finish-routine]').addEventListener('click', finishRoutine);

  const update = () => {
    const t = sim.getTelemetry();
    $('[data-rpm]').textContent = Math.round(t.rpm).toString();
    $('[data-stability]').textContent = Math.round(t.stability).toString();
    $('[data-tilt]').textContent = `${t.tiltDeg.toFixed(0)}°`;
    $('[data-state]').textContent = t.state === 'seat' ? '在线' : t.state === 'air' ? '空中' : '落地';
    ($('[data-stability-bar]') as HTMLElement).style.width = `${t.stability}%`;
    $('[data-total]').textContent = sim.totalScore.toString();
    ($('[data-charge-bar]') as HTMLElement).style.width = `${t.charge * 100}%`;

    if (routine?.active) {
      routine.remaining = Math.max(0, routine.remaining - 0.1);
      routine.stabilitySum += t.stability;
      routine.stabilitySamples++;
      $('[data-clock]').textContent = `${Math.ceil(routine.remaining)} 秒`;
      ($('[data-clock-bar]') as HTMLElement).style.width = `${(routine.remaining / routine.duration) * 100}%`;

      const elapsed = routine.duration - routine.remaining;
      const projectedDifficulty = Math.min(40, routine.scores.reduce((sum, s) => sum + s.difficulty * 3.2 + s.total / 115, 0));
      const projectedStability = (routine.stabilitySum / routine.stabilitySamples / 100) * 30;
      const projectedCatch = routine.catchSamples ? (routine.catchQualitySum / routine.catchSamples) * 20 : 13;
      const projectedFlow = Math.max(0, 10 - sim.bounceCount * 1.4 - sim.fallCount * 3.2);
      setJudgeBars(projectedDifficulty, projectedStability, projectedCatch, projectedFlow);
      if (routine.remaining <= 0 && elapsed > 0) finishRoutine();
    }
  };
  timer = window.setInterval(update, 100);

  function setJudgeBars(d: number, s: number, c: number, f: number) {
    ($('[data-judge-difficulty]') as HTMLElement).style.width = `${(d / 40) * 100}%`;
    ($('[data-judge-stability]') as HTMLElement).style.width = `${(s / 30) * 100}%`;
    ($('[data-judge-catch]') as HTMLElement).style.width = `${(c / 20) * 100}%`;
    ($('[data-judge-flow]') as HTMLElement).style.width = `${(f / 10) * 100}%`;
    $('[data-mark-difficulty]').textContent = d.toFixed(0);
    $('[data-mark-stability]').textContent = s.toFixed(0);
    $('[data-mark-catch]').textContent = c.toFixed(0);
    $('[data-mark-flow]').textContent = f.toFixed(0);
  }

  return () => {
    window.clearInterval(timer);
    scene.destroy();
  };
}

function MathUtilsClamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
