import { DIABOLOS } from '../game/data';
import { loadSelectedDiabolo, saveSelectedDiabolo } from '../game/storage';
import { createDiaboloPreview, type DiaboloPreview } from '../three/preview';

function statBar(label: string, value: number, display: string, tone = ''): string {
  return `
    <div class="stat-bar ${tone}">
      <span>${label}</span>
      <div><i style="width:${Math.round(value * 100)}%"></i></div>
      <b>${display}</b>
    </div>`;
}

export function renderDiabolos(root: HTMLElement): () => void {
  let selectedId = loadSelectedDiabolo();
  const selected = DIABOLOS.find((d) => d.id === selectedId) ?? DIABOLOS[0];

  root.innerHTML = `
  <div class="page select-page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">CHOOSE YOUR GYROSCOPE</p>
        <h1>空竹选择</h1>
        <p>双头稳、单头贼、巨轮沉、轴承续航长。转动惯量、质心偏心和线轴摩擦都会进入同一套物理计算。</p>
      </div>
      <a class="primary-button" href="#/practice">用它去练习</a>
    </div>

    <div class="select-layout">
      <section class="preview-card panel-card">
        <div class="preview-stage" data-preview></div>
        <div class="preview-info">
          <p class="eyebrow">LIVE 3D PREVIEW · WEBGL2</p>
          <h2 data-preview-name>${selected.name}</h2>
          <p data-preview-subtitle>${selected.subtitle}</p>
          <p data-preview-description>${selected.description}</p>
          <div class="physics-callout" data-preview-note>${selected.physicsNote}</div>
          <a class="primary-button" href="#/practice">选择并进入练习场</a>
        </div>
      </section>

      <section class="diabolo-grid">
        ${DIABOLOS.map((d) => {
          const spinGain = Math.max(0.12, Math.min(1, 0.026 / d.spinInertia));
          const stability = Math.max(0.18, Math.min(1, d.spinInertia / 0.052));
          const friction = d.friction / 0.52;
          const endurance = 1 - d.spinDecay / 0.09;
          return `
          <article class="diabolo-card ${d.id === selectedId ? 'selected' : ''}" data-diabolo="${d.id}" tabindex="0" role="button" aria-pressed="${d.id === selectedId}">
            <div class="diabolo-color" style="--c1:#${d.primary.toString(16).padStart(6, '0')};--c2:#${d.secondary.toString(16).padStart(6, '0')}">
              <span class="kind-pill">${d.kind === 'single' ? '单头' : d.kind === 'bearing' ? '轴承' : d.kind === 'giant' ? '大号双头' : '双头'}</span>
              <div class="mini-diabolo-icon"></div>
            </div>
            <div class="diabolo-card-body">
              <h3>${d.name}</h3>
              <p>${d.subtitle}</p>
              <div class="difficulty">${'★'.repeat(d.difficulty)}${'☆'.repeat(5 - d.difficulty)}</div>
              ${statBar('拉线起速', spinGain, `I=${d.spinInertia.toFixed(3)}`)}
              ${statBar('陀螺稳定', stability, `I⊥=${d.transverseInertia.toFixed(3)}`)}
              ${statBar('咬线摩擦', friction, `μ=${d.friction.toFixed(2)}`, 'warm')}
              ${statBar('转速续航', endurance, `${d.spinDecay.toFixed(3)}/s`, 'cool')}
            </div>
          </article>`;
        }).join('')}
      </section>
    </div>
  </div>`;

  const previewHost = root.querySelector('[data-preview]') as HTMLElement;
  let preview: DiaboloPreview | null = null;
  try {
    preview = createDiaboloPreview(previewHost, selected);
  } catch {
    previewHost.innerHTML = '<div class="preview-fallback">WebGL2 预览不可用，但仍可选择空竹。</div>';
  }

  const select = (id: string) => {
    const config = DIABOLOS.find((d) => d.id === id);
    if (!config) return;
    selectedId = id;
    saveSelectedDiabolo(id);
    root.querySelectorAll('.diabolo-card').forEach((card) => {
      const active = card.getAttribute('data-diabolo') === id;
      card.classList.toggle('selected', active);
      card.setAttribute('aria-pressed', active.toString());
    });
    const name = root.querySelector('[data-preview-name]');
    const subtitle = root.querySelector('[data-preview-subtitle]');
    const description = root.querySelector('[data-preview-description]');
    const note = root.querySelector('[data-preview-note]');
    if (name) name.textContent = config.name;
    if (subtitle) subtitle.textContent = config.subtitle;
    if (description) description.textContent = config.description;
    if (note) note.textContent = config.physicsNote;
    preview?.setConfig(config);
  };

  const onClick = (event: MouseEvent) => {
    const card = (event.target as HTMLElement).closest<HTMLElement>('[data-diabolo]');
    if (card?.dataset.diabolo) select(card.dataset.diabolo);
  };
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const card = (event.target as HTMLElement).closest<HTMLElement>('[data-diabolo]');
    if (card?.dataset.diabolo) {
      event.preventDefault();
      select(card.dataset.diabolo);
    }
  };
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);

  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKey);
    preview?.destroy();
  };
}
