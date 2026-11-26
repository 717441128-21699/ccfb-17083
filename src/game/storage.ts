export interface BestRecord {
  score: number;
  rank: string;
  date: string;
}

const SELECTED_KEY = 'kongzhu.selectedDiabolo';
const BEST_KEY = 'kongzhu.bestScores.v1';

export function loadSelectedDiabolo(): string {
  try {
    return localStorage.getItem(SELECTED_KEY) || 'qinglong-double';
  } catch {
    return 'qinglong-double';
  }
}

export function saveSelectedDiabolo(id: string): void {
  try {
    localStorage.setItem(SELECTED_KEY, id);
  } catch {
    // Private mode or blocked storage is non-fatal.
  }
}

export function loadBestScores(): Record<string, BestRecord> {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    return raw ? (JSON.parse(raw) as Record<string, BestRecord>) : {};
  } catch {
    return {};
  }
}

export function saveBestScore(diaboloId: string, record: BestRecord): Record<string, BestRecord> {
  const all = loadBestScores();
  if (!all[diaboloId] || record.score > all[diaboloId].score) {
    all[diaboloId] = record;
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify(all));
    } catch {
      // Ignore storage failures.
    }
  }
  return all;
}
