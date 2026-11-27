// 空竹、花样动作的数据规格与全局物理常量
import type { Vec3 } from './vec';

/** 空竹类型：双头 / 单头 */
export type DiaboloKind = 'double' | 'single';

export interface DiaboloSpec {
  id: string;
  name: string;
  kind: DiaboloKind;
  /** 质量 kg */
  mass: number;
  /** 自转轴（本体 x 轴）转动惯量 kg·m² */
  Ispin: number;
  /** 横向转动惯量（绕质心、垂直于自转轴）kg·m² */
  Itrans: number;
  /** 单头空竹：质心相对轴中心沿自转轴的偏移 m（偏向大头一侧） */
  cgOffset: number;
  /** 轴颈（线缠绕处）半径 m */
  axleRadius: number;
  /** 碗口半径，仅用于渲染与外形说明 */
  cupRadius: number;
  /** 线与轴之间的库仑摩擦系数 μ：决定拉线加速效率与磨耗 */
  friction: number;
  /** 空中自转的空气阻力时间常数 s（越大衰减越慢） */
  airDragTau: number;
  /** 线上轴承摩擦导致的自转衰减时间常数 s */
  bearingTau: number;
  color: number;
  accent: number;
  blurb: string;
}

/**
 * 物理量量级说明：游戏中空竹为真实尺寸（轴颈 ~8mm，碗 ~65mm），
 * 转速以 rad/s 计；为了手感，重力取真实 9.81。
 */
export const GRAVITY = 9.81;

export const DIABOLOS: DiaboloSpec[] = [
  {
    id: 'double-bamboo',
    name: '竹制双头空竹',
    kind: 'double',
    mass: 0.22,
    Ispin: 5.2e-4,
    Itrans: 3.4e-4,
    cgOffset: 0,
    axleRadius: 0.008,
    cupRadius: 0.06,
    friction: 0.32,
    airDragTau: 26,
    bearingTau: 40,
    color: 0xd9a05b,
    accent: 0x7c4a1e,
    blurb: '公园里最常见的双头款。两头对称、重心在轴正中，最稳，新手练手感的第一只。',
  },
  {
    id: 'double-rubber',
    name: '橡胶轴承双头',
    kind: 'double',
    mass: 0.28,
    Ispin: 8.6e-4,
    Itrans: 5.5e-4,
    cgOffset: 0,
    axleRadius: 0.007,
    cupRadius: 0.065,
    friction: 0.46,
    airDragTau: 34,
    bearingTau: 60,
    color: 0x3f7fbf,
    accent: 0x1d3d63,
    blurb: '单向轴承配高摩擦线，一拉就窜转速，存速也好，适合练抛高接。',
  },
  {
    id: 'single-carbon',
    name: '碳纤维单头空竹',
    kind: 'single',
    mass: 0.19,
    Ispin: 2.4e-4,
    Itrans: 4.7e-4,
    cgOffset: 0.028,
    axleRadius: 0.0075,
    cupRadius: 0.07,
    friction: 0.42,
    airDragTau: 20,
    bearingTau: 36,
    color: 0x2e2e33,
    accent: 0xc0392b,
    blurb: '只有一头大碗，重心偏在碗侧。自转惯量小，同样拉线转速涨得快，但重力矩大、低速极易歪，高手向。',
  },
  {
    id: 'single-lumbar',
    name: '细腰单头空竹',
    kind: 'single',
    mass: 0.16,
    Ispin: 1.5e-4,
    Itrans: 3.8e-4,
    cgOffset: 0.034,
    axleRadius: 0.006,
    cupRadius: 0.062,
    friction: 0.36,
    airDragTau: 17,
    bearingTau: 30,
    color: 0x8e44ad,
    accent: 0xf1c40f,
    blurb: '惯量最小、响应最贼，轻轻一拉杆就飞转，手一偏立刻歪给你看，花样赛专用。',
  },
];

export function getDiabolo(id: string): DiaboloSpec {
  return DIABOLOS.find((d) => d.id === id) ?? DIABOLOS[0];
}

/** 空竹当前的运动状态 */
export interface DiaboloState {
  /** 质心位置 m */
  pos: Vec3;
  /** 上一子步质心位置，用于扫掠连续碰撞检测 */
  prevPos: Vec3;
  /** 质心线速度 m/s */
  vel: Vec3;
  /** 轴姿态四元数（不含快速自旋，仅描述自转轴朝向） */
  quat: { x: number; y: number; z: number; w: number };
  /** 自转轴的缓慢姿态角速度（进动/倾斜）rad/s，世界系 */
  axisOmega: Vec3;
  /** 自转标量转速 rad/s（绕自转轴的快速自旋，与姿态解耦） */
  spin: number;
  /** 是否在线上 */
  onString: boolean;
  /** 接触点相对质心的位置（世界系），空中时为 null */
  contactOffset: Vec3 | null;
  /** 最近一次落线相对速度 m/s，用于判定与计分 */
  lastCatchSpeed: number;
  /** 累计成功抛接次数 */
  catches: number;
  /** 是否已失控/落地 */
  dead: boolean;
}

export type TrickId = 'leg-over' | 'ant-climb' | 'high-toss' | 'behind-back' | 'string-skip';

export interface TrickSpec {
  id: TrickId;
  name: string;
  difficulty: number; // 1..5
  requirement: string;
  scoring: string;
}

export const TRICKS: TrickSpec[] = [
  {
    id: 'leg-over',
    name: '过腿',
    difficulty: 1,
    requirement: '空竹在线稳定自转时，将一根杆从腿下绕过，让线跨过小腿后回到身前，空竹不脱落。',
    scoring: '基础分 100；完成时倾斜角每小于 10° 加 20 分，转速低于 60 rad/s 减分。',
  },
  {
    id: 'ant-climb',
    name: '蚂蚁上树',
    difficulty: 2,
    requirement: '把两根杆竖直并拢，让空竹沿绷紧的线一路爬到杆顶，再缓缓放线让它滑回。',
    scoring: '基础分 180；爬升高度占比 ×120；滑落速度越稳（无弹跳）加分越多。',
  },
  {
    id: 'high-toss',
    name: '抛高接',
    difficulty: 3,
    requirement: '把空竹向上抛高，空中保持自转，落回时用水平的线在低位接住，相对速度过大或角度不对会弹飞。',
    scoring: '基础分 260；最高点每超过 2m 加 80 分；落线相对速度越接近 0、倾斜越小加分越多。',
  },
  {
    id: 'behind-back',
    name: '背剑',
    difficulty: 4,
    requirement: '双手在背后持杆，空竹在身后的线上稳定自转 3 秒，再绕回身前。',
    scoring: '基础分 360；身后稳定时间每秒 +60；期间倾斜角超过 35° 直接失败。',
  },
  {
    id: 'string-skip',
    name: '跳绳式抛接',
    difficulty: 5,
    requirement: '抛起空竹后让线从脚下绕身一周（模拟摇绳），再接住落下的空竹。',
    scoring: '基础分 500；要求抛高 ≥2.5m 且落线一次成功，任何一次弹飞计 0 分。',
  },
];
