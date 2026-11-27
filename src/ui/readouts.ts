// HUD 文本/迷你仪表格式化
import { clamp01 } from '../physics/vec';

export function spinLabel(rad: number): string {
  const rpm = (rad * 60) / (2 * Math.PI);
  return `${rad.toFixed(0)} rad/s · ${rpm.toFixed(0)} rpm`;
}

export function tiltLabel(rad: number): string {
  return `${(rad * 180 / Math.PI).toFixed(0)}°`;
}

export function scoreLabel(score: number): string {
  return String(score);
}

/** 稳定度迷你条 */
export function radialLabel(x: number): string {
  const v = clamp01(x);
  const blocks = 10;
  const filled = Math.round(v * blocks);
  const bar = '█'.repeat(filled) + '░'.repeat(blocks - filled);
  return `<span class="mini-bar" data-v="${(v * 100) | 0}%">${bar}</span> ${(v * 100) | 0}%`;
}
