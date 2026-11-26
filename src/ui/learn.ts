import { TRICKS } from '../game/data';

export function renderLearn(root: HTMLElement): () => void {
  root.innerHTML = `
  <div class="page learn-page">
    <section class="hero-card">
      <div>
        <p class="eyebrow">PHYSICS FIRST, TRICKS SECOND</p>
        <h1>花样教学：先懂陀螺，再练手</h1>
        <p class="hero-text">
          公园里的老师傅说得对：空竹不是“粘在线上的鼠标”。它有角动量 <b>L = Iω</b>，
          重力对支撑点产生力矩 <b>τ = r × mg</b>，转轴歪斜后按 <b>dL/dt = τ</b> 缓慢进动。
          转速越高，L 越大，同样力矩造成的轴向转动越慢。
        </p>
        <div class="hero-actions">
          <a class="primary-button" href="#/practice">进入练习场</a>
          <a class="secondary-button" href="#/show">去表演打分</a>
        </div>
      </div>
      <div class="formula-panel">
        <div><span>陀螺进动</span><b>Ω<sub>p</sub> ≈ m g d sinθ / (I<sub>spin</sub> ω)</b></div>
        <div><span>拉线摩擦</span><b>F<sub>f</sub> = μN tanh(v<sub>slip</sub>/v₀)</b></div>
        <div><span>摩擦扭矩</span><b>τ<sub>spin</sub> = r<sub>axle</sub> F<sub>f</sub></b></div>
        <div><span>抛体飞行</span><b>r(t)=r₀+v₀t+½gt²</b></div>
        <div><span>落线条件</span><b>θ≤θ<sub>max</sub> 且 |v<sub>rel</sub>·n|≤v<sub>max</sub></b></div>
      </div>
    </section>

    <section class="lesson-grid">
      <article class="lesson-card">
        <span class="lesson-number">01</span>
        <h2>先拉转速</h2>
        <p>快速来回移动鼠标，让右竿头的线速度超过轴面线速度 <b>ωr</b>。线—轴滑差越大、线张力越高，摩擦扭矩越大；但滑动磨耗也按 <b>F<sub>f</sub>v<sub>slip</sub></b> 累积。</p>
        <p>μ 高的软胶空竹起速快，轴承空竹 μ 低、起速慢但转速衰减慢。</p>
      </article>
      <article class="lesson-card">
        <span class="lesson-number">02</span>
        <h2>看歪斜，打提前量</h2>
        <p>理想轴线应与两竿连线垂直。单头空竹质心偏离轴中点，重力矩更大；低转速时 <b>Ωp=τ/L</b> 会明显变快。</p>
        <p>用 <kbd>Q</kbd>/<kbd>E</kbd> 移左竿前后、滚轮移右竿前后，让线方向提前斜到正确位置。陀螺响应会慢半拍，不能等歪到底才动手。</p>
      </article>
      <article class="lesson-card">
        <span class="lesson-number">03</span>
        <h2>抛起后对轴，落线时顺冲</h2>
        <p>空中重力通过质心，对质心的力矩为零，所以轴方向近似保持不变，只有空气阻力让转速缓慢衰减。</p>
        <p>下落前把两竿连线调到与轴垂直；接触瞬间快速向下顺手，降低线与轴的法向相对速度。角度或速度超阈值都会按冲量反弹。</p>
      </article>
    </section>

    <div class="section-heading">
      <h2>六种自编花样</h2>
      <p>每张卡片都可把动作要领带到练习场。数字键 1–6 与卡片顺序一致。</p>
    </div>
    <section class="trick-lesson-grid">
      ${TRICKS.map(
        (trick, index) => `
        <article class="trick-lesson-card" data-trick-card="${trick.id}">
          <header>
            <span class="trick-index">${index + 1}</span>
            <div>
              <p class="trick-category">${trick.category} · 最低 ${trick.minSpin} rad/s</p>
              <h3>${trick.name} <small>${trick.english}</small></h3>
            </div>
            <span class="big-stars">${'★'.repeat(trick.stars)}${'☆'.repeat(3 - trick.stars)}</span>
          </header>
          <p class="tagline">${trick.tagline}</p>
          <ol>${trick.steps.map((step) => `<li>${step}</li>`).join('')}</ol>
          <div class="physics-note"><b>计算点</b><span>${trick.physics}</span></div>
          <button class="primary-button small" data-practice-trick="${trick.id}" type="button">带着要领去练习</button>
        </article>`,
      ).join('')}
    </section>
  </div>`;

  const onClick = (event: Event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-practice-trick]');
    if (!button) return;
    sessionStorage.setItem('kj_focus_trick', button.dataset.practiceTrick!);
    window.location.hash = '#/practice';
  };
  root.addEventListener('click', onClick);
  return () => root.removeEventListener('click', onClick);
}
