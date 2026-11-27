// 双手持杆输入：键盘微调、鼠标拖拽移动杆、触屏左右半区分别控制
import { Vec3, v3, clamp, add, scale, sub, lerp } from '../physics/vec';

const LEFT_REST: Vec3 = v3(-0.42, 1.0, 0.28);
const RIGHT_REST: Vec3 = v3(0.42, 1.0, 0.28);
const BOUNDS = { x: 1.35, yMin: 0.55, yMax: 1.65, zMin: -0.75, zMax: 0.85 };

export interface InputSnapshot {
  left: Vec3;
  right: Vec3;
  tension: number;
  tossQueued: boolean;
}

export class InputController {
  private targetL: Vec3 = { ...LEFT_REST };
  private targetR: Vec3 = { ...RIGHT_REST };
  private smoothL: Vec3 = { ...LEFT_REST };
  private smoothR: Vec3 = { ...RIGHT_REST };
  private keys = new Set<string>();
  private dragging = false;
  private dragPointer = -1;
  private lastPointer = { x: 0, y: 0 };
  private touchL: { id: number; x: number; y: number } | null = null;
  private touchR: { id: number; x: number; y: number } | null = null;
  private tensionTarget = 0.5;
  private tension = 0.5;
  tossQueued = false;
  onReset: (() => void) | null = null;

  constructor(private el: HTMLElement) {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    el.addEventListener('pointerdown', this.handleDown);
    window.addEventListener('pointermove', this.handleMove);
    window.addEventListener('pointerup', this.handleUp);
    el.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.el.removeEventListener('pointerdown', this.handleDown);
    window.removeEventListener('pointermove', this.handleMove);
    window.removeEventListener('pointerup', this.handleUp);
    this.el.removeEventListener('wheel', this.handleWheel);
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.repeat) return;
    this.keys.add(e.code);
    if (e.code === 'Space') {
      this.tossQueued = true;
      e.preventDefault();
    }
    if (e.code === 'KeyR') this.onReset?.();
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.tensionTarget = clamp(this.tensionTarget - Math.sign(e.deltaY) * 0.08, 0.05, 1);
  };

  private pointerXY(e: PointerEvent) {
    const rect = this.el.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) / rect.width,
      y: (e.clientY - rect.top) / rect.height,
    };
  }

  private handleDown = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      const { x } = this.pointerXY(e);
      if (x < 0.5 && !this.touchL) {
        this.touchL = { id: e.pointerId, x: e.clientX, y: e.clientY };
      } else if (x >= 0.5 && !this.touchR) {
        this.touchR = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }
      return;
    }
    this.dragging = true;
    this.dragPointer = e.pointerId;
    this.lastPointer = { x: e.clientX, y: e.clientY };
  };

  private handleMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      const apply = (slot: { id: number; x: number; y: number }, side: 'l' | 'r') => {
        const dx = (e.clientX - slot.x) / this.el.clientWidth * 2.6;
        const dy = (e.clientY - slot.y) / this.el.clientHeight * 2.2;
        const rest = side === 'l' ? LEFT_REST : RIGHT_REST;
        const tgt = side === 'l' ? this.targetL : this.targetR;
        tgt.x = clamp(rest.x + dx * (side === 'r' ? 1 : 1), BOUNDS.x * -1, BOUNDS.x);
        tgt.y = clamp(rest.y - dy, BOUNDS.yMin, BOUNDS.yMax);
        slot.x = e.clientX;
        slot.y = e.clientY;
      };
      if (this.touchL?.id === e.pointerId) apply(this.touchL, 'l');
      if (this.touchR?.id === e.pointerId) apply(this.touchR, 'r');
      return;
    }
    if (!this.dragging || e.pointerId !== this.dragPointer) return;
    const dx = (e.clientX - this.lastPointer.x) / this.el.clientWidth * 2.6;
    const dy = (e.clientY - this.lastPointer.y) / this.el.clientHeight * 2.2;
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.targetL.x = clamp(this.targetL.x + dx, -BOUNDS.x, BOUNDS.x);
    this.targetR.x = clamp(this.targetR.x + dx, -BOUNDS.x, BOUNDS.x);
    this.targetL.y = clamp(this.targetL.y - dy, BOUNDS.yMin, BOUNDS.yMax);
    this.targetR.y = clamp(this.targetR.y - dy, BOUNDS.yMin, BOUNDS.yMax);
  };

  private handleUp = (e: PointerEvent) => {
    if (e.pointerType === 'touch') {
      if (this.touchL?.id === e.pointerId) this.touchL = null;
      if (this.touchR?.id === e.pointerId) this.touchR = null;
      return;
    }
    if (e.pointerId === this.dragPointer) {
      this.dragging = false;
      this.dragPointer = -1;
    }
  };

  update(dt: number): InputSnapshot {
    const k = this.keys;
    const moveSpeed = 0.85 * dt;

    // 左手：W/S 上下，A/D 左右（D 同时是"拉线"泵动），Q/E 前后
    if (k.has('KeyW')) this.targetL.y += moveSpeed;
    if (k.has('KeyS')) this.targetL.y -= moveSpeed;
    if (k.has('KeyA')) this.targetL.x -= moveSpeed;
    if (k.has('KeyD')) this.targetL.x += moveSpeed;
    if (k.has('KeyQ')) this.targetL.z -= moveSpeed;
    if (k.has('KeyE')) this.targetL.z += moveSpeed;

    // 右手：I/K 上下，J/L 左右，U/O 前后
    if (k.has('KeyI')) this.targetR.y += moveSpeed;
    if (k.has('KeyK')) this.targetR.y -= moveSpeed;
    if (k.has('KeyJ')) this.targetR.x -= moveSpeed;
    if (k.has('KeyL')) this.targetR.x += moveSpeed;
    if (k.has('KeyU')) this.targetR.z -= moveSpeed;
    if (k.has('KeyO')) this.targetR.z += moveSpeed;

    // 泵动节奏：J/D 右杆外拉时自动绷紧，松开回弹
    const pumping = k.has('KeyJ') || k.has('KeyD');
    this.tensionTarget = pumping ? 1 : 0.45;
    if (k.has('ShiftLeft') || k.has('ShiftRight')) this.tensionTarget = 1;

    // 没有按键/触摸时缓慢回到休息位
    const autoHome = !this.dragging && !this.touchL && !this.touchR && this.keys.size === 0;
    if (autoHome) {
      this.targetL = lerp(this.targetL, LEFT_REST, clamp(dt * 1.4, 0, 1));
      this.targetR = lerp(this.targetR, RIGHT_REST, clamp(dt * 1.4, 0, 1));
    }

    this.targetL = clampVec(this.targetL);
    this.targetR = clampVec(this.targetR);
    const a = 1 - Math.exp(-dt * 12);
    this.smoothL = lerp(this.smoothL, this.targetL, a);
    this.smoothR = lerp(this.smoothR, this.targetR, a);
    this.tension += (this.tensionTarget - this.tension) * (1 - Math.exp(-dt * 10));

    const snap: InputSnapshot = {
      left: { ...this.smoothL },
      right: { ...this.smoothR },
      tension: this.tension,
      tossQueued: this.tossQueued,
    };
    this.tossQueued = false;
    return snap;
  }

  resetHands(): void {
    this.targetL = { ...LEFT_REST };
    this.targetR = { ...RIGHT_REST };
    this.smoothL = { ...LEFT_REST };
    this.smoothR = { ...RIGHT_REST };
    this.tensionTarget = 0.5;
    this.tension = 0.5;
  }

  /** 教学提示用：当前主要操作描述 */
  hintState(): string {
    if (this.dragging) return '鼠标拖拽移动双手';
    if (this.touchL || this.touchR) return '触屏分区控制中';
    if (this.keys.size) return [...this.keys].join(' ');
    return '待机（杆位自动回中）';
  }
}

function clampVec(v: Vec3): Vec3 {
  return v3(
    clamp(v.x, -BOUNDS.x, BOUNDS.x),
    clamp(v.y, BOUNDS.yMin, BOUNDS.yMax),
    clamp(v.z, BOUNDS.zMin, BOUNDS.zMax),
  );
}

// 供测试/UI 复用的静态常量
export const WAND_BOUNDS = BOUNDS;
export const WAND_REST = { LEFT: LEFT_REST, RIGHT: RIGHT_REST };
void add;
void sub;
void scale;
