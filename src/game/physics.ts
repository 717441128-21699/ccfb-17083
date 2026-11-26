import { MathUtils, Vector3 } from 'three';
import { getTrick } from './data';
import type {
  DiaboloConfig,
  ScoreBreakdown,
  SimEvent,
  Telemetry,
  TrickDef,
} from './types';

const G = 9.81;
const FIXED_STEP = 1 / 120;
const STRING_LENGTH = 1.38;
const UP = new Vector3(0, 1, 0);

interface Hand {
  side: -1 | 1;
  pos: Vector3;
  vel: Vector3;
  input: Vector3;
  assist: Vector3;
  assistBlend: number;
}

interface ActiveTrick {
  def: TrickDef;
  elapsed: number;
  stroke: number;
  maxTilt: number;
  gatePassed: boolean;
  gateFailed: boolean;
  maxHeightGain: number;
  hadBounce: boolean;
  phase: number;
  nextPulseAt: number;
  pulseIndex: number;
  pulseArmed: boolean;
}

function clampVectorToHandBounds(v: Vector3): void {
  v.x = MathUtils.clamp(v.x, -0.98, 0.98);
  v.y = MathUtils.clamp(v.y, 0.58, 2.28);
  v.z = MathUtils.clamp(v.z, -0.52, 0.52);
}

function angleBetweenAxisAndIdeal(axis: Vector3, ideal: Vector3): number {
  const dot = MathUtils.clamp(Math.abs(axis.dot(ideal)), 0, 1);
  return Math.acos(dot);
}

export class DiaboloSimulation {
  readonly config: DiaboloConfig;
  onEvent?: (event: SimEvent) => void;

  state: 'seat' | 'air' | 'down' = 'seat';
  position = new Vector3(0, 1.02, 0);
  velocity = new Vector3();
  /** Angular momentum vector: its direction is the spin axis, magnitude is Iω. */
  angularMomentum = new Vector3(0, 0, 1);
  spinAngle = 0;

  left: Hand = {
    side: -1,
    pos: new Vector3(-0.55, 1.42, 0.02),
    vel: new Vector3(),
    input: new Vector3(-0.55, 1.42, 0.02),
    assist: new Vector3(-0.55, 1.42, 0.02),
    assistBlend: 0,
  };

  right: Hand = {
    side: 1,
    pos: new Vector3(0.55, 1.42, -0.02),
    vel: new Vector3(),
    input: new Vector3(0.55, 1.42, -0.02),
    assist: new Vector3(0.55, 1.42, -0.02),
    assistBlend: 0,
  };

  support = new Vector3();
  private previousSupport = new Vector3();
  supportVelocity = new Vector3();
  idealAxis = new Vector3(0, 0, 1);

  elapsed = 0;
  stability = 78;
  tension = 5;
  haulSpeed = 0;
  slip = 0;
  frictionTorque = 0;
  precessionRate = 0.02;
  wearEnergy = 0;
  wear = 0;

  charge = 0;
  charging = false;
  travel = 0.5;
  private travelTarget = 0.5;

  airTime = 0;
  throwStartY = 1.02;
  maxHeightGain = 0;
  catchCooldown = 0;
  downTimer = 0;
  dangerTime = 0;

  catchCount = 0;
  bounceCount = 0;
  fallCount = 0;
  totalScore = 0;
  lastCatchQuality = 1;
  lastImpact = 0;
  lastCatchAngle = 0;

  activeTrick: ActiveTrick | null = null;
  gatePosition = new Vector3();
  gateActive = false;
  legRaise = 0;
  legSide: -1 | 1 = 1;

  message = '移动鼠标控制右竿，A/D、W/S、Q/E 控制左竿；快速抽线加速。';
  private messageTimer = 6;
  private accumulator = 0;
  private tmpA = new Vector3();
  private tmpB = new Vector3();
  private tmpC = new Vector3();

  constructor(config: DiaboloConfig) {
    this.config = config;
    this.reset(true);
  }

  private emit(event: SimEvent): void {
    this.onEvent?.(event);
  }

  setMessage(text: string, seconds = 3.5): void {
    this.message = text;
    this.messageTimer = seconds;
    this.emit({ type: 'message', tone: 'info', text });
  }

  reset(full = false): void {
    this.state = 'seat';
    this.position.set(0, 1.03, 0);
    this.velocity.set(0, 0, 0);
    this.idealAxis.set(0, 0, 1);

    this.left.pos.set(-0.55, 1.42, 0.02);
    this.right.pos.set(0.55, 1.42, -0.02);
    this.left.input.copy(this.left.pos);
    this.right.input.copy(this.right.pos);
    this.left.vel.set(0, 0, 0);
    this.right.vel.set(0, 0, 0);
    this.left.assistBlend = 0;
    this.right.assistBlend = 0;

    const initialSpin = full ? 42 : Math.max(22, this.getSpin() * 0.45);
    this.angularMomentum.set(0, 0, this.config.spinInertia * initialSpin);
    this.spinAngle = 0;
    this.stability = 78;
    this.tension = 5;
    this.airTime = 0;
    this.maxHeightGain = 0;
    this.catchCooldown = 0;
    this.downTimer = 0;
    this.dangerTime = 0;
    this.charge = 0;
    this.charging = false;
    this.travel = 0.5;
    this.travelTarget = 0.5;
    this.activeTrick = null;
    this.gateActive = false;
    this.legRaise = 0;
    this.messageTimer = 4;
    if (full) {
      this.wearEnergy = 0;
      this.wear = 0;
      this.catchCount = 0;
      this.bounceCount = 0;
      this.fallCount = 0;
      this.totalScore = 0;
    }
    this.computeSupportPoint(this.support);
    this.previousSupport.copy(this.support);
    this.supportVelocity.set(0, 0, 0);
    this.emit({ type: 'reset' });
  }

  replaceString(): void {
    this.wearEnergy = 0;
    this.wear = 0;
    this.setMessage('新线已换好：摩擦系数恢复，抽线更跟手。', 2.5);
  }

  getSpin(): number {
    return this.angularMomentum.length() / this.config.spinInertia;
  }

  getAxis(target = new Vector3()): Vector3 {
    if (this.angularMomentum.lengthSq() < 1e-10) return target.set(0, 0, 1);
    return target.copy(this.angularMomentum).normalize();
  }

  getAlignmentError(): number {
    const axis = this.getAxis(this.tmpA);
    this.computeIdealAxis(this.tmpB);
    return angleBetweenAxisAndIdeal(axis, this.tmpB);
  }

  setRightPointer(x: number, y: number, z?: number): void {
    this.right.input.x = x;
    this.right.input.y = y;
    if (z !== undefined) this.right.input.z = z;
    clampVectorToHandBounds(this.right.input);
  }

  addRightDepth(delta: number): void {
    this.right.input.z = MathUtils.clamp(this.right.input.z + delta, -0.52, 0.52);
  }

  moveLeftInput(dx: number, dy: number, dz: number): void {
    this.left.input.x += dx;
    this.left.input.y += dy;
    this.left.input.z += dz;
    clampVectorToHandBounds(this.left.input);
  }

  moveRightInput(dx: number, dy: number, dz: number): void {
    this.right.input.x += dx;
    this.right.input.y += dy;
    this.right.input.z += dz;
    clampVectorToHandBounds(this.right.input);
  }

  setLeftInput(x: number, y: number, z?: number): void {
    this.left.input.set(x, y, z ?? this.left.input.z);
    clampVectorToHandBounds(this.left.input);
  }

  startCharge(): void {
    if (this.state !== 'seat') return;
    this.charging = true;
  }

  releaseCharge(): void {
    if (!this.charging) return;
    this.charging = false;
    if (this.state === 'seat') {
      this.throwDiabolo(4.6 + this.charge * 4.5);
    }
    this.charge = 0;
  }

  cancelCharge(): void {
    this.charging = false;
    this.charge = 0;
  }

  throwDiabolo(power = 7.2): boolean {
    if (this.state !== 'seat') {
      this.setMessage('只有在线上时才能抛起。', 2);
      return false;
    }
    const p = MathUtils.clamp(power, 3.8, 9.4);
    this.state = 'air';
    this.airTime = 0;
    this.catchCooldown = 0.22;
    this.throwStartY = this.position.y;
    this.maxHeightGain = 0;
    this.velocity.set(
      (this.right.vel.x + this.left.vel.x) * 0.12,
      p,
      (this.right.vel.z + this.left.vel.z) * 0.1,
    );
    this.travelTarget = 0.5;
    this.gateActive = false;
    this.emit({ type: 'message', tone: 'info', text: `出手速度 ${p.toFixed(1)} m/s，注意看轴线和线方向。` });
    return true;
  }

  triggerTrick(id: string): boolean {
    const def = getTrick(id);
    if (this.activeTrick) {
      this.setMessage(`正在完成「${this.activeTrick.def.name}」，请先完成或等倒计时结束。`, 2);
      return false;
    }
    const spin = this.getSpin();
    if (spin < def.minSpin) {
      this.emit({
        type: 'message',
        tone: 'bad',
        text: `转速 ${spin.toFixed(0)} rad/s 不足，「${def.name}」建议至少 ${def.minSpin} rad/s。`,
      });
      return false;
    }

    const trick: ActiveTrick = {
      def,
      elapsed: 0,
      stroke: 0,
      maxTilt: this.getAlignmentError(),
      gatePassed: false,
      gateFailed: false,
      maxHeightGain: 0,
      hadBounce: false,
      phase: 0,
      nextPulseAt: 1.35,
      pulseIndex: 0,
      pulseArmed: true,
    };
    this.activeTrick = trick;
    this.emit({ type: 'trick-start', trickId: id });
    this.emit({ type: 'message', tone: 'good', text: `花样开始：${def.name} · ${def.stars} 星` });

    if (id === 'high-catch') {
      this.charge = 1;
      this.throwDiabolo(9.25);
      this.charge = 0;
    } else if (id === 'leg-pass') {
      this.startLegPass();
    } else if (id === 'moon-gaze') {
      this.injectWobble(0.58);
    } else if (id === 'phoenix-nod') {
      this.injectWobble(0.48);
      trick.pulseIndex = 1;
    } else if (id === 'ant-climb') {
      this.travelTarget = 0.91;
      this.right.assist.set(0.82, 2.08, -0.16);
    }
    return true;
  }

  injectWobble(amount = 0.5): void {
    const axis = this.getAxis(this.tmpA);
    // Add a perpendicular component to L, preserving its magnitude.
    const side = new Vector3(axis.z, 0, -axis.x);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    const vertical = new Vector3().crossVectors(axis, side).normalize();
    const perturbed = axis
      .clone()
      .addScaledVector(side, amount * 0.75)
      .addScaledVector(vertical, amount * 0.45)
      .normalize();
    const magnitude = this.angularMomentum.length();
    this.angularMomentum.copy(perturbed).multiplyScalar(magnitude);
    this.stability = Math.max(8, this.stability - amount * 22);
  }

  private startLegPass(): void {
    if (this.state !== 'seat') return;
    this.state = 'air';
    this.airTime = 0;
    this.catchCooldown = 0.18;
    this.throwStartY = this.position.y;
    this.maxHeightGain = 0;
    this.legSide = 1;
    this.velocity.set(2.15, 1.95, 0.05);
    const tApex = 1.95 / G;
    this.gatePosition
      .copy(this.position)
      .addScaledVector(this.velocity, tApex)
      .add(new Vector3(0, -0.5 * G * tApex * tApex, 0));
    this.gateActive = true;
  }

  update(frameDt: number): void {
    const dt = Math.min(Math.max(frameDt, 0), 0.05);
    this.accumulator += dt;
    let steps = 0;
    while (this.accumulator >= FIXED_STEP && steps < 10) {
      this.step(FIXED_STEP);
      this.accumulator -= FIXED_STEP;
      steps++;
    }
    if (steps === 10) this.accumulator = 0;
    // Visual spin angle follows the actual integrated angular speed.
    this.spinAngle += this.getSpin() * dt;
    if (this.messageTimer > 0) this.messageTimer -= dt;
  }

  private step(dt: number): void {
    this.elapsed += dt;
    if (this.catchCooldown > 0) this.catchCooldown -= dt;
    if (this.charging) this.charge = Math.min(1, this.charge + dt / 0.85);

    this.updateHand(this.left, dt);
    this.updateHand(this.right, dt);
    this.updateAssistTargets(dt);

    this.computeIdealAxis(this.idealAxis);
    this.previousSupport.copy(this.support);
    this.computeSupportPoint(this.support);
    this.supportVelocity.copy(this.support).sub(this.previousSupport).divideScalar(dt);

    this.updateTensionAndFrictionState(dt);

    if (this.state === 'down') {
      this.downTimer -= dt;
      this.legRaise = MathUtils.damp(this.legRaise, 0, 8, dt);
      if (this.downTimer <= 0) this.reset(false);
    } else if (this.state === 'air') {
      this.stepAir(dt);
    } else {
      this.stepSeat(dt);
    }

    this.updateGyroscopicDirection(dt);
    this.updateStability(dt);
    this.updateTrick(dt);
    this.updateWear(dt);
  }

  private updateHand(hand: Hand, dt: number): void {
    const target = this.tmpA.copy(hand.input).lerp(hand.assist, hand.assistBlend * 0.88);
    const oldX = hand.pos.x;
    const oldY = hand.pos.y;
    const oldZ = hand.pos.z;
    const blend = 1 - Math.exp(-24 * dt);
    hand.pos.lerp(target, blend);
    hand.vel.set(
      (hand.pos.x - oldX) / dt,
      (hand.pos.y - oldY) / dt,
      (hand.pos.z - oldZ) / dt,
    );
    if (!Number.isFinite(hand.vel.x)) hand.vel.set(0, 0, 0);
  }

  private updateAssistTargets(dt: number): void {
    const ant = this.activeTrick?.def.id === 'ant-climb';
    this.left.assistBlend = MathUtils.damp(this.left.assistBlend, 0, 6, dt);
    this.right.assistBlend = MathUtils.damp(this.right.assistBlend, ant ? 0.9 : 0, 5, dt);
    if (!ant) {
      this.travelTarget = MathUtils.damp(this.travelTarget, 0.5, 2.4, dt);
    }
    this.travel = MathUtils.damp(this.travel, this.travelTarget, 3.2, dt);
    this.legRaise = MathUtils.damp(this.legRaise, this.activeTrick?.def.id === 'leg-pass' ? 1 : 0, 7, dt);
  }

  computeIdealAxis(target = new Vector3()): Vector3 {
    const stringDir = this.tmpC.subVectors(this.right.pos, this.left.pos);
    if (stringDir.lengthSq() < 1e-6) return this.getAxis(target);
    target.crossVectors(stringDir, UP);
    if (target.lengthSq() < 1e-6) return this.getAxis(target);
    return target.normalize();
  }

  /**
   * Solve the lower point whose two segment lengths sum to the fixed string length.
   * x/z follow the current travel parameter; y is found numerically.
   */
  computeSupportPoint(target: Vector3, travel = this.travel): Vector3 {
    const t = MathUtils.clamp(travel, 0.12, 0.9);
    const l = this.left.pos;
    const r = this.right.pos;
    target.x = MathUtils.lerp(l.x, r.x, t);
    target.z = MathUtils.lerp(l.z, r.z, t);
    target.y = MathUtils.lerp(l.y, r.y, t) - 0.35;

    const lengthAt = (y: number): number => {
      const dl = Math.hypot(target.x - l.x, y - l.y, target.z - l.z);
      const dr = Math.hypot(target.x - r.x, y - r.y, target.z - r.z);
      return dl + dr;
    };

    let previousY = -0.25;
    let previousLength = lengthAt(previousY);
    let bestY = target.y;
    let bestDiff = Infinity;
    const samples = 56;
    for (let i = 0; i <= samples; i++) {
      const y = -0.25 + (2.65 * i) / samples;
      const length = lengthAt(y);
      const diff = Math.abs(length - STRING_LENGTH);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestY = y;
      }
      if (i > 0 && previousLength > STRING_LENGTH && length <= STRING_LENGTH) {
        const f0 = previousLength - STRING_LENGTH;
        const f1 = length - STRING_LENGTH;
        const ratio = f0 / (f0 - f1);
        target.y = MathUtils.lerp(previousY, y, MathUtils.clamp(ratio, 0, 1));
        return target;
      }
      previousY = y;
      previousLength = length;
    }
    target.y = bestY;
    return target;
  }

  private updateTensionAndFrictionState(dt: number): void {
    const distance = this.left.pos.distanceTo(this.right.pos);
    const separationStrain = Math.max(0, distance - 0.92) / 0.55;
    const rawHaul = Math.abs(this.segmentRate(this.left)) + Math.abs(this.segmentRate(this.right));
    this.haulSpeed = MathUtils.damp(this.haulSpeed, rawHaul * 0.5, 12, dt);
    const chargeLoad = this.charging ? this.charge * 2.2 : 0;
    const trickLoad = this.activeTrick?.def.id === 'ant-climb' ? 1.8 : 0;
    const targetTension =
      this.config.mass *
      G *
      (0.92 + separationStrain * 1.9 + Math.min(rawHaul, 10) * 0.55 + chargeLoad + trickLoad);
    this.tension = MathUtils.damp(this.tension, targetTension, 11, dt);
  }

  private segmentRate(hand: Hand): number {
    const dir = this.tmpB.subVectors(hand.pos, this.position);
    if (dir.lengthSq() < 1e-8) return 0;
    dir.normalize();
    return this.tmpA.copy(hand.vel).sub(this.velocity).dot(dir);
  }

  private currentFrictionMu(): number {
    return this.config.friction * (1 - this.wear * 0.004);
  }

  private applyStringFriction(dt: number): number {
    const spin = this.getSpin();
    const surfaceSpeed = spin * this.config.axleRadius;
    const mu = this.currentFrictionMu();
    let spinTorque = 0;
    let slipSum = 0;
    let wearRate = 0;

    for (const hand of [this.left, this.right]) {
      const awayRate = this.segmentRate(hand);
      // The tangent around the axle is approximated by the segment haul rate.
      const stringSpeed = awayRate * 1.35;
      const slip = stringSpeed - surfaceSpeed;
      slipSum += slip;
      const normalShare = this.tension * 0.5;
      // The line wraps the axle; a small capstan factor makes a loaded pull
      // substantially stronger than a single tangent contact.
      const wrapGrip = 4.2;
      let frictionForce = mu * normalShare * wrapGrip * Math.tanh(slip / 0.42);
      // The return stroke intentionally slackens the string; it should not brake
      // the spool as hard as a loaded outward power stroke.
      if (frictionForce < 0) frictionForce *= 0.22;
      spinTorque += this.config.axleRadius * frictionForce;
      wearRate += Math.abs(frictionForce * slip);
    }

    this.slip = slipSum * 0.5;
    this.frictionTorque = spinTorque;
    this.wearEnergy += wearRate * dt;
    // Sliding friction work accumulates into visible string wear.
    this.wear = Math.min(100, this.wearEnergy / 90);
    return spinTorque;
  }

  private stepSeat(dt: number): void {
    // Critically damped string-seat spring. Gravity gives a small realistic sag offset.
    const acceleration = this.tmpA.copy(this.support).sub(this.position).multiplyScalar(155);
    acceleration.addScaledVector(this.velocity, -18.5);
    acceleration.y -= G * 0.92;
    this.velocity.addScaledVector(acceleration, dt);
    this.position.addScaledVector(this.velocity, dt);

    if (this.position.y < 0.16) {
      this.beginFall('ground');
    }
  }

  private stepAir(dt: number): void {
    this.velocity.y -= G * dt;
    // Air drag gives slight horizontal damping, but gravity acts at COM and gives no torque.
    this.velocity.x *= Math.exp(-0.035 * dt);
    this.velocity.z *= Math.exp(-0.035 * dt);
    this.position.addScaledVector(this.velocity, dt);
    this.airTime += dt;
    this.maxHeightGain = Math.max(this.maxHeightGain, this.position.y - this.throwStartY);

    if (this.activeTrick?.def.id === 'leg-pass') this.checkLegGate();

    if (
      this.catchCooldown <= 0 &&
      this.velocity.y < 0.2 &&
      this.airTime > 0.24 &&
      this.position.y > 0.22
    ) {
      const delta = this.tmpA.copy(this.support).sub(this.position);
      const horizontal = Math.hypot(delta.x, delta.z);
      if (horizontal < 0.58 && Math.abs(delta.y) < 0.48 && delta.length() < 0.68) {
        this.attemptCatch();
      }
    }

    if (this.state === 'air' && this.position.y < this.config.headRadius * 0.72) {
      this.position.y = this.config.headRadius * 0.72;
      this.beginFall('ground');
    }
  }

  private checkLegGate(): void {
    const trick = this.activeTrick;
    if (!trick || trick.gatePassed) return;
    const d = this.tmpA.copy(this.gatePosition).sub(this.position);
    // Crossing near the planned gate sphere means the parabola threaded the leg.
    if (d.length() < 0.24) {
      trick.gatePassed = true;
      this.gateActive = false;
      this.emit({ type: 'message', tone: 'good', text: '穿过腿下光门！准备落线接稳。' });
    } else if (
      Math.abs(this.position.x - this.gatePosition.x) < 0.08 &&
      this.position.y < this.gatePosition.y - 0.22
    ) {
      trick.gateFailed = true;
      this.gateActive = false;
      this.emit({ type: 'message', tone: 'bad', text: '空竹碰到腿了！' });
      this.stability = Math.max(0, this.stability - 15);
    }
  }

  private attemptCatch(): void {
    this.computeIdealAxis(this.idealAxis);
    const axis = this.getAxis(this.tmpC);
    const angleError = angleBetweenAxisAndIdeal(axis, this.idealAxis);
    const relative = this.tmpA.copy(this.velocity).sub(this.supportVelocity);
    const normalSpeed = Math.max(0, -relative.y);
    const lateralSpeed = Math.hypot(relative.x, relative.z);
    const impact = normalSpeed + 0.32 * lateralSpeed;
    const angleLimit = this.config.catchAngleLimit + Math.min(this.getSpin() / 420, 0.16);

    this.lastImpact = impact;
    this.lastCatchAngle = MathUtils.radToDeg(angleError);

    if (angleError > angleLimit || impact > this.config.catchSpeedLimit) {
      this.bounceCount++;
      this.catchCooldown = 0.48;
      if (this.activeTrick) this.activeTrick.hadBounce = true;
      const reason = angleError > angleLimit ? 'angle' : 'speed';
      this.emit({
        type: 'bounce',
        reason,
        impact,
        angleDeg: MathUtils.radToDeg(angleError),
      });
      this.emit({
        type: 'message',
        tone: 'bad',
        text:
          reason === 'angle'
            ? `轴线夹角 ${MathUtils.radToDeg(angleError).toFixed(0)}° 太大，线把空竹弹飞了！`
            : `落线相对速度 ${impact.toFixed(1)} m/s 太快，没有顺冲接住！`,
      });

      const errorDirection = this.tmpB.copy(axis).addScaledVector(this.idealAxis, -axis.dot(this.idealAxis));
      if (errorDirection.lengthSq() < 1e-6) errorDirection.set(1, 0, 0);
      errorDirection.normalize();

      this.velocity.copy(this.supportVelocity).multiplyScalar(0.25);
      this.velocity.x += relative.x * 0.42;
      this.velocity.z += relative.z * 0.42;
      this.velocity.y = Math.max(2.35, normalSpeed * 0.43 + 1.15);
      this.velocity.addScaledVector(errorDirection, angleError * 3.2);
      this.stability = Math.max(0, this.stability - 16);
      return;
    }

    const angleQuality = 1 - angleError / angleLimit;
    const speedQuality = 1 - impact / this.config.catchSpeedLimit;
    const quality = MathUtils.clamp(0.48 * angleQuality + 0.52 * speedQuality, 0, 1);
    this.lastCatchQuality = quality;
    this.catchCount++;
    this.state = 'seat';
    this.position.copy(this.support);
    this.position.y -= 0.035;
    this.velocity.copy(this.supportVelocity).multiplyScalar(0.22);
    this.stability = Math.min(100, this.stability + 10 + quality * 12);
    this.emit({ type: 'catch', quality, impact, angleDeg: this.lastCatchAngle });
    this.emit({
      type: 'message',
      tone: 'good',
      text: `接住！角度 ${this.lastCatchAngle.toFixed(0)}°，相对速度 ${impact.toFixed(1)} m/s，接准度 ${(quality * 100).toFixed(0)}%。`,
    });
    this.resolveTrickCatch(quality);
  }

  private beginFall(reason: 'ground' | 'unstable'): void {
    if (this.state === 'down') return;
    this.state = 'down';
    this.downTimer = 1.9;
    this.fallCount++;
    this.bounceCount++;
    this.gateActive = false;
    this.velocity.set(0, 0, 0);
    this.emit({ type: 'bounce', reason: 'ground' });
    this.emit({ type: 'fall' });
    this.emit({
      type: 'message',
      tone: 'bad',
      text: reason === 'ground' ? '空竹落地，转速和评分中断；即将重新挂线。' : '歪斜超过救回窗口，空竹脱线落地。',
    });
    if (this.activeTrick) {
      this.finishActiveTrick(false, reason === 'ground' ? '空竹落地' : '失稳脱线');
    }
  }

  private updateGyroscopicDirection(dt: number): void {
    const oldSpin = this.getSpin();
    const spinTorque = this.state === 'air' ? 0 : this.applyStringFriction(dt);

    // Scalar spin integration: friction torque / Ispin, bearing drag, exponential air loss.
    let nextSpin = oldSpin + (spinTorque / this.config.spinInertia - this.config.bearingDrag) * dt;
    const decay = this.state === 'air' ? this.config.spinDecay * 1.35 : this.config.spinDecay;
    nextSpin *= Math.exp(-decay * dt);
    nextSpin = Math.max(0, nextSpin);

    const axis = this.getAxis(this.tmpA);
    const torque = new Vector3();

    if (this.state !== 'air' && nextSpin > 0.01) {
      // Gravity torque about the string support/pivot: τ = r_COM × mg.
      const lever = this.tmpB.copy(axis).multiplyScalar(this.config.comOffset);
      lever.y += this.config.axleRadius * 0.85;
      const gravityForce = new Vector3(0, -this.config.mass * G, 0);
      const gravityTorque = new Vector3().crossVectors(lever, gravityForce);
      torque.add(gravityTorque);

      // String alignment torque. Tension makes the line capable of righting the axis.
      this.computeIdealAxis(this.idealAxis);
      const alignmentError = this.tmpC.copy(this.idealAxis).sub(axis);
      const tensionLoad = this.tension / (this.config.mass * G);
      const alignMagnitude = 0.34 * this.config.controlAuthority * MathUtils.clamp(tensionLoad, 0.5, 3.4);
      torque.addScaledVector(alignmentError, alignMagnitude);

      // Small transverse damping from the string/axle contact.
      torque.addScaledVector(this.angularMomentum, -0.018 * dt * 0 + 0);
      this.precessionRate = gravityTorque.length() / Math.max(0.08, this.angularMomentum.length());
    } else if (this.state === 'air') {
      // Free flight: gravity acts at COM, so τ_g/COM = 0. Very weak aerodynamic wander.
      this.precessionRate = 0;
      torque.addScaledVector(axis, 0);
    }

    // Angular momentum theorem: dL/dt = τ. Larger Iω means slower axis turning.
    this.angularMomentum.addScaledVector(torque, dt);
    const newAxis = this.getAxis(new Vector3());
    this.angularMomentum.copy(newAxis).multiplyScalar(this.config.spinInertia * nextSpin);
  }

  private updateStability(dt: number): void {
    const error = this.getAlignmentError();
    const spin = this.getSpin();
    const spinSupport = Math.min(10, Math.max(0, spin - 24) * 0.22);
    const lowSpinPenalty = Math.max(0, 26 - spin) * 0.9;
    const target = MathUtils.clamp(100 - error * 112 + spinSupport - lowSpinPenalty, 0, 100);
    this.stability = MathUtils.damp(this.stability, target, 2.6, dt);

    const dangerousTilt = error > 0.78 || (this.getSpin() < 13 && error > 0.34);
    if (this.state === 'seat' && (dangerousTilt || this.stability < 12)) {
      this.dangerTime += dt;
      if (this.dangerTime > 1.35) this.beginFall('unstable');
    } else {
      this.dangerTime = Math.max(0, this.dangerTime - dt * 1.7);
    }
  }

  private updateWear(_dt: number): void {
    // wear is accumulated in friction integration; this hook keeps future heat/wear stages explicit.
  }

  private updateTrick(dt: number): void {
    const trick = this.activeTrick;
    if (!trick) return;
    trick.elapsed += dt;
    const error = this.getAlignmentError();
    trick.maxTilt = Math.max(trick.maxTilt, error);
    trick.maxHeightGain = Math.max(trick.maxHeightGain, this.maxHeightGain);

    if (trick.def.id === 'dragon-coil') {
      trick.stroke += Math.abs(this.haulSpeed) * dt * 1.55;
      if (trick.stroke >= 7.2 && this.stability >= 58) {
        this.awardActiveTrick(1, 1);
        return;
      }
    }

    if (trick.def.id === 'ant-climb') {
      if (this.getSpin() < 16) {
        this.travelTarget = 0.5;
      }
      if (this.travel > 0.875 && this.getSpin() >= 18 && trick.elapsed > 1.0) {
        this.awardActiveTrick(1, 1);
        return;
      }
    }

    if (trick.def.id === 'moon-gaze') {
      if (trick.maxTilt > 0.34 && error < 0.17 && trick.elapsed > 0.8) {
        this.awardActiveTrick(1.05, 1);
        return;
      }
    }

    if (trick.def.id === 'phoenix-nod') {
      if (trick.pulseIndex === 1 && trick.elapsed > 1.25 && trick.pulseArmed) {
        this.injectWobble(0.52);
        trick.pulseIndex = 2;
        trick.pulseArmed = false;
        trick.nextPulseAt = trick.elapsed + 4;
        this.emit({ type: 'message', tone: 'warn', text: '第二次歪斜！立刻扳正。' });
      }
      if (trick.pulseIndex === 2 && error < 0.16 && trick.elapsed > 1.6) {
        this.awardActiveTrick(1.12, 1);
        return;
      }
      if (trick.pulseIndex === 1 && trick.elapsed > 4.2 && error > 0.22) {
        this.finishActiveTrick(false, '第一次点头没有及时回正');
        return;
      }
      if (trick.pulseIndex === 2 && trick.nextPulseAt > 0 && trick.elapsed > trick.nextPulseAt && error > 0.2) {
        this.finishActiveTrick(false, '第二次点头没有及时回正');
        return;
      }
    }

    if (trick.def.id === 'leg-pass' && trick.gateFailed && trick.elapsed > 1.1) {
      this.finishActiveTrick(false, '碰到腿');
      return;
    }

    if (trick.elapsed >= trick.def.duration && this.activeTrick === trick) {
      let reason = '动作超时';
      if (trick.def.id === 'high-catch' && trick.maxHeightGain < 3) reason = `高度仅 ${trick.maxHeightGain.toFixed(1)} m，不足 3 m`;
      if (trick.def.id === 'leg-pass' && !trick.gatePassed) reason = '没有穿过光门';
      this.finishActiveTrick(false, reason);
    }
  }

  private resolveTrickCatch(quality: number): void {
    const trick = this.activeTrick;
    if (!trick) return;
    const catchFactor = MathUtils.clamp(0.78 + quality * 0.42 - (trick.hadBounce ? 0.22 : 0), 0.55, 1.2);

    if (trick.def.id === 'high-catch') {
      if (trick.maxHeightGain >= 3) {
        this.awardActiveTrick(1, catchFactor);
      } else {
        this.finishActiveTrick(false, `抛高增量 ${trick.maxHeightGain.toFixed(1)} m，未达到 3 m`);
      }
      return;
    }

    if (trick.def.id === 'leg-pass') {
      if (trick.gatePassed) this.awardActiveTrick(1, catchFactor);
      else this.finishActiveTrick(false, '没有穿过腿下光门');
    }
  }

  private awardActiveTrick(difficultyBonus: number, catchFactor: number): void {
    const trick = this.activeTrick;
    if (!trick) return;
    const stabilityFactor = MathUtils.clamp(0.62 + (this.stability / 100) * 0.62, 0.62, 1.24);
    const difficultyMultiplier = (0.88 + trick.def.stars * 0.16) * difficultyBonus;
    const total = Math.round(trick.def.baseScore * stabilityFactor * catchFactor * difficultyMultiplier);
    const breakdown: ScoreBreakdown = {
      trick: trick.def.name,
      trickId: trick.def.id,
      base: trick.def.baseScore,
      difficulty: trick.def.stars,
      stabilityFactor,
      catchFactor,
      total,
      time: this.elapsed,
    };
    this.totalScore += total;
    this.emit({ type: 'score', score: breakdown });
    this.finishActiveTrick(true);
  }

  private finishActiveTrick(success: boolean, reason?: string): void {
    const trick = this.activeTrick;
    if (!trick) return;
    this.activeTrick = null;
    this.gateActive = false;
    this.travelTarget = 0.5;
    this.emit({ type: 'trick-end', trickId: trick.def.id, success, reason });
    if (!success && reason) {
      this.emit({ type: 'message', tone: 'warn', text: `「${trick.def.name}」未完成：${reason}` });
    } else if (success) {
      this.emit({ type: 'message', tone: 'good', text: `「${trick.def.name}」完成，评分已计入。` });
    }
  }

  getTelemetry(): Telemetry {
    const axis = this.getAxis(new Vector3());
    const ideal = this.computeIdealAxis(new Vector3());
    const error = angleBetweenAxisAndIdeal(axis, ideal);
    const spin = this.getSpin();
    return {
      state: this.state,
      spin,
      rpm: (spin * 60) / (2 * Math.PI),
      axisX: axis.x,
      axisY: axis.y,
      axisZ: axis.z,
      tiltDeg: MathUtils.radToDeg(error),
      yawDeg: MathUtils.radToDeg(Math.atan2(axis.x, axis.z)),
      stability: this.stability,
      tension: this.tension,
      haulSpeed: this.haulSpeed,
      slip: this.slip,
      frictionTorque: this.frictionTorque,
      precessionRate: this.precessionRate,
      wear: this.wear,
      airTime: this.airTime,
      maxHeightGain: this.maxHeightGain,
      charge: this.charge,
      travel: this.travel,
      left: {
        x: this.left.pos.x,
        y: this.left.pos.y,
        z: this.left.pos.z,
        vx: this.left.vel.x,
        vy: this.left.vel.y,
        vz: this.left.vel.z,
      },
      right: {
        x: this.right.pos.x,
        y: this.right.pos.y,
        z: this.right.pos.z,
        vx: this.right.vel.x,
        vy: this.right.vel.y,
        vz: this.right.vel.z,
      },
      activeTrickId: this.activeTrick?.def.id ?? null,
      message: this.message,
    };
  }
}
