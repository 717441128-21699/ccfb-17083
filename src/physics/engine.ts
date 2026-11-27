// 空竹物理引擎：快速自旋（标量）与轴姿态（进动/倾斜）解耦
// - 自旋 spin：绕自转轴的高速转动，摩擦力矩直接驱动，轴承/空气按时间常数衰减
// - 轴姿态：自转轴是单位向量，受重力矩按陀螺进动方程 dL/dt=τ 缓慢转向
// - 高转速 => 角动量大 => 同样重力矩下进动越慢（老人的经验：转得越快越稳）
import {
  Vec3, v3, add, sub, scale, cross, dot, norm, len, clamp, clamp01, lerp,
  Quat, qNormalize, qRotate, qIntegrate, qFromAxisAngle,
} from './vec';
import { DiaboloSpec, DiaboloState, GRAVITY } from './specs';

/** 接绳判定阈值 */
export const CATCH_MAX_NORMAL_SPEED = 3.0; // m/s，超过即弹飞
export const CATCH_MAX_AXIS_COS = 0.62;    // 转轴与线切线夹角偏差阈值
export const CATCH_MIN_SPIN = 22;          // rad/s，转速太低接不住
const GROUND_Y = 0.12;
const GROOVE_HALF_WIDTH = 0.018;           // 轴槽半宽，歪斜时接触点沿轴滑移
const FIXED_DT = 1 / 240;                  // 固定子步，保证数值稳定
const MAX_SPIN = 420;

export interface WandState {
  pos: Vec3;
  prev: Vec3;
  vel: Vec3;
}

export interface CatchResult {
  success: boolean;
  reason: string;
  impactSpeed: number;
}

export class DiaboloPhysics {
  spec: DiaboloSpec;
  state: DiaboloState;
  left: WandState;
  right: WandState;
  /** 玩家给线的张力 0(松)..1(绷紧) */
  tension = 0.5;
  private tiltTimer = 0;
  private catchCooldown = 0;
  onCatchResult: ((r: CatchResult) => void) | null = null;
  onDeath: (() => void) | null = null;

  constructor(spec: DiaboloSpec) {
    this.spec = spec;
    this.left = { pos: v3(-0.42, 1.0, 0.28), prev: v3(-0.42, 1.0, 0.28), vel: v3() };
    this.right = { pos: v3(0.42, 1.0, 0.28), prev: v3(0.42, 1.0, 0.28), vel: v3() };
    this.state = this.freshState(40);
  }

  private freshState(initialSpin: number): DiaboloState {
    // 自转轴本体 x 轴，初始精确沿世界 z 轴（线沿 x，轴与线垂直、完全水平）
    const q: Quat = qFromAxisAngle(v3(0, 1, 0), Math.PI / 2);
    return {
      pos: v3(0, 1.02, 0.28),
      prevPos: v3(0, 1.02, 0.28),
      vel: v3(),
      quat: q,
      axisOmega: v3(),
      spin: initialSpin,
      onString: true,
      contactOffset: null,
      lastCatchSpeed: 0,
      catches: 0,
      dead: false,
    };
  }

  reset(initialSpin = 40): void {
    this.state = this.freshState(initialSpin);
    this.tiltTimer = 0;
    this.catchCooldown = 0;
    this.tension = 0.5;
  }

  setSpec(spec: DiaboloSpec): void {
    this.spec = spec;
    this.reset(40);
  }

  setWands(left: Vec3, right: Vec3, dt: number): void {
    this.left.prev = this.left.pos;
    this.right.prev = this.right.pos;
    this.left.pos = left;
    this.right.pos = right;
    const d = Math.max(dt, 1e-4);
    this.left.vel = scale(sub(left, this.left.prev), 1 / d);
    this.right.vel = scale(sub(right, this.right.prev), 1 / d);
  }

  // ---------- 几何 ----------

  tangent(): Vec3 {
    const t = sub(this.right.pos, this.left.pos);
    return len(t) > 1e-6 ? norm(t) : v3(1, 0, 0);
  }

  normal(): Vec3 {
    const t = this.tangent();
    const up = v3(0, 1, 0);
    const n = sub(up, scale(t, dot(up, t)));
    return len(n) > 1e-6 ? norm(n) : v3(0, 0, 1);
  }

  spinAxis(): Vec3 {
    return norm(qRotate(this.state.quat, v3(1, 0, 0)));
  }

  /** 轴相对水平面的倾斜角（弧度，0 = 水平） */
  tiltAngle(): number {
    return Math.abs(Math.asin(clamp(this.spinAxis().y, -1, 1)));
  }

  /** 进动角速度估算 rad/s：|τ| / |L|，转速越高进动越慢 */
  precessionRate(): number {
    const L = this.spec.Ispin * Math.abs(this.state.spin);
    if (L < 1e-9) return 0;
    return len(this.gravityTorque()) / L;
  }

  nearestOnString(p: Vec3): { point: Vec3; u: number } {
    const a = this.left.pos;
    const ab = sub(this.right.pos, a);
    const segLen2 = dot(ab, ab);
    const u = segLen2 > 1e-9 ? clamp01(dot(sub(p, a), ab) / segLen2) : 0.5;
    return { point: add(a, scale(ab, u)), u };
  }

  /** 接触点相对质心的偏移：轴槽接触点 + 单头重心偏移 */
  private contactOffset(): Vec3 {
    const n = this.normal();
    const axis = this.spinAxis();
    const tilt = clamp(axis.y, -1, 1);
    const along = this.spec.cgOffset + GROOVE_HALF_WIDTH * tilt;
    return add(scale(n, -this.spec.axleRadius), scale(axis, -along));
  }

  /** 重力经接触点产生的力矩（绕质心）：单头空竹即使水平也有重力矩 */
  private gravityTorque(): Vec3 {
    if (!this.state.onString) return v3();
    const cOff = this.contactOffset();
    const n = this.normal();
    const up = v3(0, 1, 0);
    const nUp = Math.max(dot(n, up), 0.25);
    const N = (this.spec.mass * GRAVITY) / nUp;
    return cross(cOff, scale(n, N));
  }

  /** 抛起：给质心向上的初速度（叠加杆的上挥速度） */
  toss(power = 5.2): void {
    const s = this.state;
    if (!s.onString || s.dead) return;
    const wandUp = (this.left.vel.y + this.right.vel.y) * 0.5;
    s.vel = add(s.vel, v3(0, power + Math.max(0, wandUp), 0));
    s.onString = false;
    s.contactOffset = null;
    this.catchCooldown = 0.18;
  }

  // ---------- 主步进 ----------

  step(frameDt: number): void {
    if (this.state.dead) return;
    let remaining = Math.min(frameDt, 0.05);
    while (remaining > 1e-9) {
      const dt = Math.min(FIXED_DT, remaining);
      remaining -= dt;
      this.subStep(dt);
    }
  }

  private subStep(dt: number): void {
    const s = this.state;
    this.catchCooldown = Math.max(0, this.catchCooldown - dt);

    if (s.onString) this.stepOnString(dt);
    else this.stepFlight(dt);

    // 落地即死
    if (s.pos.y <= GROUND_Y) {
      s.pos.y = GROUND_Y;
      s.dead = true;
      this.onDeath?.();
    }
  }

  /** 线上：摩擦加速（自旋）+ 重力矩进动（轴姿态）+ 绳约束（质心） */
  private stepOnString(dt: number): void {
    const s = this.state;
    const spec = this.spec;
    s.prevPos = { ...s.pos };
    const t = this.tangent();
    const n = this.normal();
    const axis = this.spinAxis();
    const cOff = this.contactOffset();
    s.contactOffset = cOff;

    const vString = scale(add(this.left.vel, this.right.vel), 0.5);
    // 轴表面相对绳的切向速度：质心平动 + 自旋滚动速度，减去绳速
    const surfaceRoll = scale(t, s.spin * spec.axleRadius);
    const axleSlip = dot(sub(add(s.vel, surfaceRoll), vString), t);

    const nUp = Math.max(dot(n, v3(0, 1, 0)), 0.25);
    // 法向力直接随张力变化：松线（tension→0）时几乎无夹持，摩擦趋近于零
    const taut = 0.08 + 0.92 * this.tension;
    const N = ((spec.mass * GRAVITY) / nUp) * taut;

    // 库仑摩擦（平滑化）：摩擦力阻碍轴相对绳的滑动；μ 越大加速越强、磨耗越大
    const fMag = -spec.friction * N * Math.tanh(axleSlip / 0.06);
    const fFric = scale(t, fMag);
    // 摩擦力作用在轴表面接触点 r = -rₐ·n；绕自转轴的力矩 (r×f)·axis
    const contactR = scale(n, -spec.axleRadius);
    const rawTorque = dot(cross(contactR, fFric), axis);
    // 单向轴承（棘轮）：仅当摩擦力矩顺着当前自转方向（能带动加速）时才传递，
    // 反向冲程轴承空转，只保留轴承自身损耗
    const spinTorque = rawTorque * s.spin > 0 ? rawTorque : 0;
    s.spin = clamp(s.spin + (spinTorque / spec.Ispin) * dt, -MAX_SPIN, MAX_SPIN);
    // 轴承损耗
    s.spin *= Math.exp(-dt / spec.bearingTau);

    // ---- 轴姿态：重力矩进动 + 轴槽弱对正 + 横向阻尼 ----
    const gTorque = this.gravityTorque();
    const misalign = dot(axis, t);
    const kAlign = spec.Itrans * 1400 * (0.4 + 0.6 * taut);
    const alignTorque = scale(cross(axis, t), -kAlign * misalign);
    const cDamp = 1.6 * Math.sqrt(spec.Itrans * kAlign);
    const dampTorque = scale(s.axisOmega, -cDamp);
    const netTorque = add(add(gTorque, alignTorque), dampTorque);

    // 角动量方程：自转角动量 L=Ispin·spin·axis，其变化率等于净力矩
    // d(axis)/dt = (τ - Ispin·spin·(daxis 已有投影处理)) / (Ispin·spin)
    const Lmag = spec.Ispin * s.spin;
    if (Math.abs(Lmag) > 1e-7) {
      let dAxis = scale(netTorque, 1 / Lmag);
      // 去掉沿轴分量，保持单位长度
      dAxis = sub(dAxis, scale(axis, dot(dAxis, axis)));
      const newAxis = norm(add(axis, scale(dAxis, dt)));
      s.quat = this.alignQuat(s.quat, newAxis);
      // 姿态角速度（用于阻尼与读取）
      s.axisOmega = scale(cross(axis, newAxis), 1 / Math.max(dt, 1e-6));
    }

    // ---- 质心：法向软支撑（托住不脱离绳）+ 切向纯摩擦（允许自由滚动）----
    const contact = add(s.pos, cOff);
    const nearest = this.nearestOnString(contact);
    const penVec = sub(nearest.point, contact);      // 从接触点指向绳
    const pen = dot(penVec, n);                        // 法向穿透（>0 表示绳在接触点上方）
    const kNorm = 260 * (0.35 + 0.65 * this.tension);
    const cNorm = 14;
    const vRel = sub(s.vel, vString);
    const normalAcc = scale(n, (kNorm * pen - cNorm * dot(vRel, n)) / spec.mass);
    // 切向：库仑摩擦力直接作为平动加速度（与驱动自旋的摩擦力是同一个力）
    const tangentAcc = scale(t, fMag / spec.mass);
    const accel = add(add(normalAcc, tangentAcc), v3(0, -GRAVITY, 0));
    s.vel = add(s.vel, scale(accel, dt));
    s.pos = add(s.pos, scale(s.vel, dt));
    // 沿绳方向软定位，防止空竹无限滑到杆外（很弱，不影响滚动加速）
    const along = dot(sub(s.pos, nearest.point), t);
    s.pos = add(s.pos, scale(t, -along * 0.02));

    // 竖线（蚂蚁上树）：自转通过滚动转化为沿绳位移
    const verticality = Math.abs(dot(t, v3(0, 1, 0)));
    if (verticality > 0.55) {
      const roll = scale(t, s.spin * spec.axleRadius * (verticality - 0.55) * 2.2);
      s.pos = add(s.pos, scale(roll, dt));
    }

    // 倾斜失控计时
    if (this.tiltAngle() > 1.25) {
      this.tiltTimer += dt;
      if (this.tiltTimer > 1.4) {
        s.onString = false;
        s.contactOffset = null;
      }
    } else {
      this.tiltTimer = Math.max(0, this.tiltTimer - dt * 2);
    }
  }

  /** 在保持自转轴为 x 轴的前提下，把姿态四元数的 x 轴对齐到新方向 */
  private alignQuat(q: Quat, newAxis: Vec3): Quat {
    const oldAxis = norm(qRotate(q, v3(1, 0, 0)));
    const d = clamp(dot(oldAxis, newAxis), -1, 1);
    if (d > 0.999999) return q;
    const angle = Math.acos(d);
    const ax = norm(cross(oldAxis, newAxis));
    const dq = qFromAxisAngle(ax, angle);
    return qNormalize(qMultiplyLocal(dq, q));
  }

  /** 空中：抛物线 + 自旋衰减 + 无力矩进动（角动量守恒，轴方向保持） */
  private stepFlight(dt: number): void {
    const s = this.state;
    s.prevPos = { ...s.pos };
    s.vel = add(s.vel, scale(v3(0, -GRAVITY, 0), dt));
    s.pos = add(s.pos, scale(s.vel, dt));

    // 空中无外力矩：自转轴方向保持，仅空气使自旋衰减
    s.spin *= Math.exp(-dt / this.spec.airDragTau);
    s.axisOmega = scale(s.axisOmega, Math.exp(-dt / 8));
    s.quat = qNormalize(qIntegrate(s.quat, s.axisOmega, dt));
    // 重新正交化，保证 x 轴单位化
    const axis = this.spinAxis();
    s.quat = this.alignQuat(s.quat, axis);

    if (this.catchCooldown > 0) return;

    const touchDist = this.spec.axleRadius + 0.09;
    const t = this.tangent();
    const n = this.normal();

    // 扫掠连续碰撞检测：在本帧运动线段上采样，找首次进入接触球的点，避免高速穿透
    const travel = len(sub(s.pos, s.prevPos));
    const samples = Math.max(2, Math.ceil(travel / (touchDist * 0.5)));
    let hitPoint: Vec3 | null = null;
    let hitAt = 0;
    for (let k = 0; k <= samples; k++) {
      const a = k / samples;
      const p = lerp(s.prevPos, s.pos, a);
      const near = this.nearestOnString(p);
      if (len(sub(p, near.point)) <= touchDist) {
        hitPoint = near.point;
        hitAt = a;
        break;
      }
    }
    if (!hitPoint) return;

    const vString = scale(add(this.left.vel, this.right.vel), 0.5);
    const vRel = sub(s.vel, vString);
    // 接近速度：朝 -n（绳上方压向绳）为正
    const approach = -dot(vRel, n);
    const axisErr = Math.abs(dot(this.spinAxis(), t));
    s.lastCatchSpeed = len(vRel);

    // 命中点相对绳的法向侧别：从绳上方压来应为正
    const sideSign = dot(sub(lerp(s.prevPos, s.pos, hitAt), hitPoint), n);
    const approachingFromAbove = sideSign > -0.02 && approach > 0.05;

    const reasons: string[] = [];
    if (approach > CATCH_MAX_NORMAL_SPEED) reasons.push('相对速度过快');
    if (axisErr > CATCH_MAX_AXIS_COS) reasons.push('接线角度不对');
    if (s.spin < CATCH_MIN_SPIN) reasons.push('转速不足');

    if (reasons.length === 0 && approachingFromAbove) {
      s.onString = true;
      s.catches += 1;
      // 消去法向相对速度，保留切向速度
      s.vel = add(vString, sub(vRel, scale(n, dot(vRel, n))));
      this.tiltTimer = 0;
      this.onCatchResult?.({ success: true, reason: '接住了', impactSpeed: s.lastCatchSpeed });
    } else {
      // 弹飞：沿 +n 反弹，叠加角度偏差的侧向扰动
      const kick = scale(n, approach * 1.45);
      const side = scale(cross(n, t), (axisErr - 0.3) * 2.0);
      s.vel = add(add(s.vel, kick), side);
      s.pos = add(hitPoint, scale(n, touchDist + 0.02));
      this.catchCooldown = 0.22;
      this.onCatchResult?.({
        success: false,
        reason: reasons.length ? reasons.join('、') : '接触异常',
        impactSpeed: s.lastCatchSpeed,
      });
    }
  }

  /** 稳定度 0..1：倾斜越小、转速越高越稳 */
  stability(): number {
    const tilt = clamp01(1 - this.tiltAngle() / 1.1);
    const spin = clamp01((this.state.spin - 15) / 90);
    return clamp01(tilt * 0.6 + spin * 0.4);
  }
}

/** 局部四元数乘法（世界系增量 dq 左乘当前姿态 q） */
function qMultiplyLocal(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}
