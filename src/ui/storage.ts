// localStorage 持久化（选中的空竹、最高分）
const KEY_DIABOLO = 'diabolo.selected';
const KEY_BEST = 'diabolo.bestScore';

export function loadSelectedDiabolo(): string | null {
  try {
    return localStorage.getItem(KEY_DIABOLO);
  } catch {
    return null;
  }
}

export function saveSelectedDiabolo(id: string): void {
  try {
    localStorage.setItem(KEY_DIABOLO, id);
  } catch {
    /* 忽略隐私模式 */
  }
}

export function loadBestScore(): number {
  try {
    return Number(localStorage.getItem(KEY_BEST) ?? 0) || 0;
  } catch {
    return 0;
  }
}

export function saveBestScore(score: number): void {
  try {
    const prev = loadBestScore();
    if (score > prev) localStorage.setItem(KEY_BEST, String(score));
  } catch {
    /* 忽略 */
  }
}
