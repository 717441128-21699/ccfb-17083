// 纯 TypeScript 三维向量与四元数运算，物理层不依赖渲染库

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const v3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const clone = (a: Vec3): Vec3 => ({ x: a.x, y: a.y, z: a.z });

export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const len = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
export const dist = (a: Vec3, b: Vec3): number => len(sub(a, b));

export function norm(a: Vec3): Vec3 {
  const l = len(a);
  return l > 1e-12 ? scale(a, 1 / l) : v3(0, 0, 0);
}

export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
});

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** 平滑库仑摩擦：根据相对滑动速度求摩擦力比例（-1..1） */
export function tanhFriction(slip: number, smooth: number): number {
  return Math.tanh(slip / smooth);
}

// ---------- 四元数（body -> world） ----------

export const qIdentity = (): Quat => ({ x: 0, y: 0, z: 0, w: 1 });

export function qNormalize(q: Quat): Quat {
  const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}

/** 四元数乘法 a ⊗ b */
export function qMultiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** 用四元数旋转向量 */
export function qRotate(q: Quat, v: Vec3): Vec3 {
  // q v q* 展开
  const qv = v3(q.x, q.y, q.z);
  const t = scale(cross(qv, v), 2);
  return add(add(v, scale(t, q.w)), cross(qv, t));
}

/** 由世界系角速度求四元数导数 dq/dt = 0.5 q ⊗ (0,ω) */
export function qDerivative(q: Quat, omegaWorld: Vec3): Quat {
  const p: Quat = { x: omegaWorld.x, y: omegaWorld.y, z: omegaWorld.z, w: 0 };
  const d = qMultiply(q, p);
  return scaleQ(d, 0.5);
}

export function qIntegrate(q: Quat, omegaWorld: Vec3, dt: number): Quat {
  const d = qDerivative(q, omegaWorld);
  return qNormalize({
    x: q.x + d.x * dt,
    y: q.y + d.y * dt,
    z: q.z + d.z * dt,
    w: q.w + d.w * dt,
  });
}

function scaleQ(q: Quat, s: number): Quat {
  return { x: q.x * s, y: q.y * s, z: q.z * s, w: q.w * s };
}

/** 绕任意轴旋转的四元数 */
export function qFromAxisAngle(axis: Vec3, angle: number): Quat {
  const n = norm(axis);
  const h = angle * 0.5;
  const s = Math.sin(h);
  return { x: n.x * s, y: n.y * s, z: n.z * s, w: Math.cos(h) };
}
