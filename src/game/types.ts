export type DiaboloKind = 'double' | 'single' | 'giant' | 'bearing';

export interface DiaboloConfig {
  id: string;
  name: string;
  subtitle: string;
  kind: DiaboloKind;
  difficulty: 1 | 2 | 3 | 4 | 5;
  /** kg */
  mass: number;
  /** 竹轮/风轮半径，m */
  headRadius: number;
  /** 轴半径，m；越小同样线速产生的扭矩越小，但转速换算更敏感 */
  axleRadius: number;
  /** 轴长度，m */
  axleLength: number;
  /** 绕自转轴转动惯量 kg·m² */
  spinInertia: number;
  /** 绕横轴转动惯量 kg·m²，用于歪斜响应与碰撞晃动 */
  transverseInertia: number;
  /** 质心相对轴中点沿自转轴的偏移，m。双头近似 0，单头明显偏心 */
  comOffset: number;
  /** 线—轴动/静摩擦系数 */
  friction: number;
  /** 空气与轴承造成的转速指数衰减系数（1/s） */
  spinDecay: number;
  /** 轴承恒定阻力 rad/s² */
  bearingDrag: number;
  /** 允许落线的轴线—理想线垂线夹角 rad */
  catchAngleLimit: number;
  /** 允许落线的最大法向相对速度 m/s */
  catchSpeedLimit: number;
  /** 稳定系数：越大，线绳纠正力矩越强 */
  controlAuthority: number;
  /** 颜色 */
  primary: number;
  secondary: number;
  axleColor: number;
  description: string;
  physicsNote: string;
}

export interface TrickDef {
  id: string;
  name: string;
  english: string;
  stars: number;
  category: '拉线' | '平衡' | '抛接' | '穿绕';
  baseScore: number;
  minSpin: number;
  duration: number;
  tagline: string;
  steps: string[];
  physics: string;
}

export type SimMode = 'practice' | 'show';
export type DiaboloState = 'seat' | 'air' | 'down';

export interface HandTelemetry {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export interface Telemetry {
  state: DiaboloState;
  spin: number;
  rpm: number;
  axisX: number;
  axisY: number;
  axisZ: number;
  tiltDeg: number;
  yawDeg: number;
  stability: number;
  tension: number;
  haulSpeed: number;
  slip: number;
  frictionTorque: number;
  precessionRate: number;
  wear: number;
  airTime: number;
  maxHeightGain: number;
  charge: number;
  travel: number;
  left: HandTelemetry;
  right: HandTelemetry;
  activeTrickId: string | null;
  message: string;
}

export interface ScoreBreakdown {
  trick: string;
  trickId: string;
  base: number;
  difficulty: number;
  stabilityFactor: number;
  catchFactor: number;
  total: number;
  time: number;
}

export type SimEvent =
  | { type: 'message'; tone: 'info' | 'good' | 'warn' | 'bad'; text: string }
  | { type: 'score'; score: ScoreBreakdown }
  | { type: 'catch'; quality: number; impact: number; angleDeg: number }
  | { type: 'bounce'; reason: 'speed' | 'angle' | 'ground'; impact?: number; angleDeg?: number }
  | { type: 'fall' }
  | { type: 'reset' }
  | { type: 'trick-start'; trickId: string }
  | { type: 'trick-end'; trickId: string; success: boolean; reason?: string };
