// 花样动作识别与打分：根据物理引擎的实时状态判断动作完成质量
import { DiaboloPhysics } from './engine';
import { TrickId, TRICKS } from './specs';
import { clamp, clamp01, sub, len, dot, v3 } from './vec';

export interface TrickEvent {
  trickId: TrickId;
  name: string;
  success: boolean;
  score: number;
  detail: string;
  at: number;
}

const TILT_10DEG = 0.1745;
const TILT_35DEG = 0.611;

export class TrickTracker {
  events: TrickEvent[] = [];
  totalScore = 0;
  stabilitySum = 0;
  stabilitySamples = 0;

  private airborne = false;
  private launchY = 0;
  private maxAirY = 0;
  private airSpinAtLaunch = 0;
  private stringSweptDown = false;

  private antActive = false;
  private antStartY = 0;
  private antMaxClimb = 0;

  private behindTime = 0;
  private behindQualified = false;
  private behindFailed = false;

  private legDipping = false;
  private legMinTilt = 1;
  private legCooldown = 0;

  reset(): void {
    this.events.length = 0;
    this.totalScore = 0;
    this.stabilitySum = 0;
    this.stabilitySamples = 0;
    this.airborne = false;
    this.antActive = false;
    this.antStartY = 0;
    this.antMaxClimb = 0;
    this.behindTime = 0;
    this.behindQualified = false;
    this.behindFailed = false;
    this.legDipping = false;
    this.legMinTilt = 1;
    this.legCooldown = 0;
    this.stringSweptDown = false;
  }

  private emit(e: Omit<TrickEvent, 'at'>, t: number): void {
    const ev: TrickEvent = { ...e, at: t };
    this.events.unshift(ev);
    if (this.events.length > 40) this.events.pop();
    if (ev.success) this.totalScore += ev.score;
  }

  private trickName(id: TrickId): string {
    return TRICKS.find((x) => x.id === id)?.name ?? id;
  }

  update(ph: DiaboloPhysics, dt: number, elapsed: number): void {
    const s = ph.state;
    this.legCooldown = Math.max(0, this.legCooldown - dt);
    this.stabilitySum += ph.stability();
    this.stabilitySamples++;

    // ---------- 抛接类：抛高接 / 跳绳式 ----------
    if (!s.onString && !this.airborne) {
      this.airborne = true;
      this.launchY = s.pos.y;
      this.maxAirY = s.pos.y;
      this.airSpinAtLaunch = s.spin;
      this.stringSweptDown = false;
    }
    if (this.airborne) {
      this.maxAirY = Math.max(this.maxAirY, s.pos.y);
      const stringMid = scale2(add2(ph.left.pos, ph.right.pos), 0.5);
      if (stringMid.y < 0.55) this.stringSweptDown = true;

      if (s.onString) {
        const gain = this.maxAirY - this.launchY;
        const speed = s.lastCatchSpeed;
        // 抛高接
        if (gain > 0.8) {
          const heightBonus = Math.floor(gain / 2) * 80;
          const speedBonus = Math.round(100 * clamp01(1 - speed / 3));
          const tiltBonus = Math.round(60 * clamp01(1 - ph.tiltAngle() / 0.7));
          const score = 260 + heightBonus + speedBonus + tiltBonus;
          this.emit(
            {
              trickId: 'high-toss',
              name: this.trickName('high-toss'),
              success: true,
              score,
              detail: `高度 +${gain.toFixed(2)}m，落线速度 ${speed.toFixed(1)}m/s`,
            },
            elapsed,
          );
          // 跳绳式：要求高度 2.5m 且线绕身一周
          if (gain >= 2.5 && this.stringSweptDown) {
            this.emit(
              {
                trickId: 'string-skip',
                name: this.trickName('string-skip'),
                success: true,
                score: 500,
                detail: `抛高 ${gain.toFixed(2)}m，绕绳一周一次接住`,
              },
              elapsed,
            );
          }
        }
        this.airborne = false;
      }
    }

    // ---------- 蚂蚁上树 ----------
    const tangent = ph.tangent();
    const verticality = Math.abs(dot(tangent, v3(0, 1, 0)));
    const wandGap = len(sub(ph.right.pos, ph.left.pos));
    if (s.onString && verticality > 0.75 && wandGap < 0.18) {
      if (!this.antActive) {
        this.antActive = true;
        this.antStartY = s.pos.y;
        this.antMaxClimb = 0;
      }
      this.antMaxClimb = Math.max(this.antMaxClimb, s.pos.y - this.antStartY);
    } else if (this.antActive && verticality < 0.35) {
      const ratio = clamp01(this.antMaxClimb / Math.max(wandGap, 0.4));
      const climb = clamp01(this.antMaxClimb / 0.8);
      const stability = ph.stability();
      const score = Math.round(180 + 120 * climb + 80 * stability * ratio);
      this.emit(
        {
          trickId: 'ant-climb',
          name: this.trickName('ant-climb'),
          success: this.antMaxClimb > 0.2,
          score: this.antMaxClimb > 0.2 ? score : 0,
          detail: `爬升 ${this.antMaxClimb.toFixed(2)}m，稳定度 ${(stability * 100) | 0}%`,
        },
        elapsed,
      );
      this.antActive = false;
    }

    // ---------- 背剑 ----------
    const behind = ph.left.pos.z < -0.1 && ph.right.pos.z < -0.1;
    if (s.onString && behind) {
      if (ph.tiltAngle() > TILT_35DEG) this.behindFailed = true;
      this.behindTime += dt;
      if (this.behindTime >= 3) this.behindQualified = true;
    } else if (this.behindTime > 0) {
      if (this.behindQualified && !this.behindFailed) {
        const score = Math.round(360 + 60 * this.behindTime);
        this.emit(
          {
            trickId: 'behind-back',
            name: this.trickName('behind-back'),
            success: true,
            score,
            detail: `身后稳定 ${this.behindTime.toFixed(1)}s`,
          },
          elapsed,
        );
      } else if (this.behindFailed) {
        this.emit(
          {
            trickId: 'behind-back',
            name: this.trickName('behind-back'),
            success: false,
            score: 0,
            detail: '身后倾斜超过 35°，动作失败',
          },
          elapsed,
        );
      }
      this.behindTime = 0;
      this.behindQualified = false;
      this.behindFailed = false;
    }

    // ---------- 过腿 ----------
    const stringMid = scale2(add2(ph.left.pos, ph.right.pos), 0.5);
    if (s.onString && stringMid.y < 0.75 && !this.legDipping && this.legCooldown === 0) {
      this.legDipping = true;
      this.legMinTilt = ph.tiltAngle();
    }
    if (this.legDipping) {
      this.legMinTilt = Math.min(this.legMinTilt, ph.tiltAngle());
      if (stringMid.y > 0.95) {
        const success = this.legMinTilt < 0.7;
        const tiltBonus = Math.round(20 * clamp(1 - this.legMinTilt / TILT_10DEG, 0, 5));
        const spinPenalty = this.airSpinAtLaunch === 0 && s.spin < 60 ? -40 : 0;
        this.emit(
          {
            trickId: 'leg-over',
            name: this.trickName('leg-over'),
            success,
            score: success ? Math.max(40, 100 + tiltBonus + spinPenalty) : 0,
            detail: `最小倾斜 ${(this.legMinTilt * 180 / Math.PI).toFixed(0)}°，转速 ${s.spin.toFixed(0)}rad/s`,
          },
          elapsed,
        );
        this.legDipping = false;
        this.legCooldown = 1.2;
      }
    }
  }

  avgStability(): number {
    return this.stabilitySamples ? this.stabilitySum / this.stabilitySamples : 0;
  }
}

// 局部小工具，避免与 vec 命名混淆
function add2(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}
function scale2(a: { x: number; y: number; z: number }, s: number) {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}
