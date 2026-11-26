import * as THREE from 'three';
import { DiaboloSimulation } from '../game/physics';
import type { DiaboloConfig } from '../game/types';
import { createDiaboloView, disposeThreeTree, type DiaboloView } from './diaboloMesh';

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const ZERO = new THREE.Vector3();

function setCylinderBetween(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3): void {
  const direction = new THREE.Vector3().subVectors(end, start);
  const length = Math.max(direction.length(), 0.001);
  mesh.position.copy(start).add(end).multiplyScalar(0.5);
  mesh.scale.set(1, length, 1);
  mesh.quaternion.setFromUnitVectors(Y_AXIS, direction.normalize());
}

function makeCylinderMesh(radius: number, material: THREE.Material, radialSegments = 14): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 1, radialSegments), material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export interface GameSceneOptions {
  showPerformer?: boolean;
  interactive?: boolean;
}

export class GameScene {
  readonly sim: DiaboloSimulation;
  readonly canvas: HTMLCanvasElement;
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private resizeObserver: ResizeObserver;
  private raf = 0;
  private lastTime = performance.now();
  private disposed = false;
  private options: Required<GameSceneOptions>;

  private diaboloView: DiaboloView;
  private stringLine: THREE.Line;
  private stringPositions: Float32Array;
  private readonly stringPointCount = 22;

  private leftRod: THREE.Mesh;
  private rightRod: THREE.Mesh;
  private leftArm: THREE.Mesh;
  private rightArm: THREE.Mesh;
  private leftHand: THREE.Mesh;
  private rightHand: THREE.Mesh;
  private leftLeg: THREE.Group;
  private rightLeg: THREE.Group;
  private gate: THREE.Mesh;
  private gateBeam: THREE.Mesh;

  private raycaster = new THREE.Raycaster();
  private pointerPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private hitPoint = new THREE.Vector3();
  private keys = new Set<string>();
  private virtualKeys = new Set<string>();

  constructor(container: HTMLElement, config: DiaboloConfig, options: GameSceneOptions = {}) {
    this.container = container;
    this.options = { showPerformer: true, interactive: true, ...options };
    this.sim = new DiaboloSimulation(config);

    this.canvas = document.createElement('canvas');
    this.canvas.className = 'game-canvas';
    this.canvas.setAttribute('aria-label', '抖空竹三维练习场');
    container.appendChild(this.canvas);

    const context = this.canvas.getContext('webgl2', { antialias: true, alpha: false });
    if (!context) throw new Error('当前浏览器或嵌入环境没有提供 WebGL2 上下文。');

    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, context, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.camera = new THREE.PerspectiveCamera(43, 1, 0.05, 60);
    this.camera.position.set(0, 1.82, 4.25);
    this.camera.lookAt(0, 1.02, 0);

    this.buildEnvironment();

    this.diaboloView = createDiaboloView(config);
    this.scene.add(this.diaboloView.root);

    const stringGeometry = new THREE.BufferGeometry();
    this.stringPositions = new Float32Array(this.stringPointCount * 3);
    stringGeometry.setAttribute('position', new THREE.BufferAttribute(this.stringPositions, 3));
    const stringMaterial = new THREE.LineBasicMaterial({ color: 0xfff7df, transparent: true, opacity: 0.96 });
    this.stringLine = new THREE.Line(stringGeometry, stringMaterial);
    this.stringLine.frustumCulled = false;
    this.scene.add(this.stringLine);

    const rodMaterial = new THREE.MeshStandardMaterial({ color: 0x5b3a1e, roughness: 0.58, metalness: 0.08 });
    this.leftRod = makeCylinderMesh(0.014, rodMaterial);
    this.rightRod = makeCylinderMesh(0.014, rodMaterial);
    this.scene.add(this.leftRod, this.rightRod);

    const skinMaterial = new THREE.MeshStandardMaterial({ color: 0xd89a67, roughness: 0.72 });
    const sleeveMaterial = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.68 });
    this.leftArm = makeCylinderMesh(0.045, sleeveMaterial);
    this.rightArm = makeCylinderMesh(0.045, sleeveMaterial);
    this.leftHand = new THREE.Mesh(new THREE.SphereGeometry(0.065, 20, 14), skinMaterial);
    this.rightHand = new THREE.Mesh(new THREE.SphereGeometry(0.065, 20, 14), skinMaterial);
    this.leftHand.castShadow = this.rightHand.castShadow = true;
    this.scene.add(this.leftArm, this.rightArm, this.leftHand, this.rightHand);

    const legs = this.buildPerformer();
    this.leftLeg = legs.left;
    this.rightLeg = legs.right;

    this.gate = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.018, 12, 56),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.9 }),
    );
    this.gate.visible = false;
    this.scene.add(this.gate);

    this.gateBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.035, 0.035, 0.9, 16),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.45 }),
    );
    this.gateBeam.rotation.z = Math.PI / 2;
    this.gateBeam.visible = false;
    this.gateBeam.castShadow = true;
    this.scene.add(this.gateBeam);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();

    if (this.options.interactive) this.bindInput();
    this.raf = requestAnimationFrame(this.frame);
  }

  private buildEnvironment(): void {
    this.scene.background = new THREE.Color(0xa8d8f0);
    this.scene.fog = new THREE.Fog(0xa8d8f0, 8, 18);

    const hemi = new THREE.HemisphereLight(0xeaf7ff, 0x52633a, 1.65);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff1cf, 2.35);
    sun.position.set(3.6, 6.2, 4.4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -4;
    sun.shadow.camera.right = 4;
    sun.shadow.camera.top = 4;
    sun.shadow.camera.bottom = -2;
    sun.shadow.camera.near = 0.5;
    sun.shadow.camera.far = 14;
    sun.shadow.bias = -0.00025;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight(0x9cc8ff, 0.55);
    fill.position.set(-4, 3, 2);
    this.scene.add(fill);

    const grass = new THREE.Mesh(
      new THREE.CircleGeometry(7, 96),
      new THREE.MeshStandardMaterial({ color: 0x5e8f43, roughness: 0.95 }),
    );
    grass.rotation.x = -Math.PI / 2;
    grass.receiveShadow = true;
    this.scene.add(grass);

    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(2.25, 2.32, 0.055, 96),
      new THREE.MeshStandardMaterial({ color: 0xd8c28f, roughness: 0.88 }),
    );
    pad.position.y = 0.012;
    pad.receiveShadow = true;
    this.scene.add(pad);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(1.52, 1.57, 96),
      new THREE.MeshBasicMaterial({ color: 0xf7edd0, side: THREE.DoubleSide, transparent: true, opacity: 0.75 }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.045;
    this.scene.add(ring);

    // Low-poly park trees around the practice circle.
    const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x7c4a25, roughness: 0.9 });
    const leafMaterials = [
      new THREE.MeshStandardMaterial({ color: 0x2f7d46, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0x3f9b58, roughness: 0.9 }),
    ];
    const treePositions: Array<[number, number, number, number]> = [
      [-3.4, 0, -2.2, 1.15],
      [3.5, 0, -2.7, 1.3],
      [-4.2, 0, 0.8, 0.9],
      [4.1, 0, 0.4, 1.0],
      [0.2, 0, -4.1, 1.25],
    ];
    treePositions.forEach(([x, y, z, scale], index) => {
      const tree = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.75, 12), trunkMaterial);
      trunk.position.y = 0.38;
      trunk.castShadow = true;
      tree.add(trunk);
      const leaves = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.05, 18), leafMaterials[index % 2]);
      leaves.position.y = 1.05;
      leaves.castShadow = true;
      tree.add(leaves);
      tree.position.set(x, y, z);
      tree.scale.setScalar(scale);
      this.scene.add(tree);
    });
  }

  private buildPerformer(): { left: THREE.Group; right: THREE.Group } {
    const performer = new THREE.Group();
    performer.position.set(0, 0, -0.62);

    const cloth = new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.72 });
    const darkCloth = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.8 });
    const skin = new THREE.MeshStandardMaterial({ color: 0xd89a67, roughness: 0.72 });

    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.42, 8, 18), cloth);
    torso.position.y = 1.17;
    torso.castShadow = true;
    performer.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 28, 18), skin);
    head.position.y = 1.62;
    head.castShadow = true;
    performer.add(head);

    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.164, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.52), darkCloth);
    hair.position.y = 1.66;
    hair.castShadow = true;
    performer.add(hair);

    const makeLeg = (x: number): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.91, 0);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.55, 6, 14), darkCloth);
      leg.position.y = -0.34;
      leg.castShadow = true;
      pivot.add(leg);
      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.27), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
      shoe.position.set(0, -0.69, 0.055);
      shoe.castShadow = true;
      pivot.add(shoe);
      performer.add(pivot);
      return pivot;
    };

    const left = makeLeg(-0.13);
    const right = makeLeg(0.13);
    this.scene.add(performer);
    return { left, right };
  }

  private bindInput(): void {
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
  }

  private handleContextMenu = (event: Event): void => event.preventDefault();

  private handlePointerDown = (event: PointerEvent): void => {
    this.canvas.setPointerCapture?.(event.pointerId);
    this.updatePointer(event);
  };

  private handlePointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch' && event.buttons === 0) return;
    this.updatePointer(event);
  };

  private updatePointer(event: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.pointerPlane, this.hitPoint)) {
      this.sim.setRightPointer(this.hitPoint.x, this.hitPoint.y);
    }
  }

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.sim.addRightDepth(event.deltaY * 0.00115);
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
    const controlled = [
      'Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
      'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyQ', 'KeyE', 'KeyZ', 'KeyC',
      'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'KeyR',
    ];
    if (controlled.includes(event.code)) event.preventDefault();
    this.keys.add(event.code);

    if (event.code === 'Space' && !event.repeat) this.sim.startCharge();
    if (event.code.startsWith('Digit') && !event.repeat) {
      const index = Number(event.code.slice(5));
      const ids = ['ant-climb', 'leg-pass', 'high-catch', 'moon-gaze', 'dragon-coil', 'phoenix-nod'];
      if (index >= 1 && index <= ids.length) this.sim.triggerTrick(ids[index - 1]);
    }
    if (event.code === 'KeyR' && !event.repeat) this.sim.reset(true);
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
    if (event.code === 'Space') this.sim.releaseCharge();
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.virtualKeys.clear();
    this.sim.cancelCharge();
  };

  setVirtualKey(code: string, pressed: boolean): void {
    if (pressed) {
      this.virtualKeys.add(code);
      if (code === 'Space') this.sim.startCharge();
    } else {
      this.virtualKeys.delete(code);
      if (code === 'Space') this.sim.releaseCharge();
    }
  }

  triggerTrick(id: string): boolean {
    return this.sim.triggerTrick(id);
  }

  throwCharged(): void {
    this.sim.startCharge();
    window.setTimeout(() => this.sim.releaseCharge(), 180);
  }

  reset(): void {
    this.sim.reset(true);
  }

  private updateKeyboard(dt: number): void {
    const all = new Set([...this.keys, ...this.virtualKeys]);
    const speed = (all.has('ShiftLeft') || all.has('ShiftRight') ? 1.28 : 0.92) * dt;

    let lx = 0;
    let ly = 0;
    let lz = 0;
    if (all.has('KeyA')) lx -= speed;
    if (all.has('KeyD')) lx += speed;
    if (all.has('KeyW')) ly += speed;
    if (all.has('KeyS')) ly -= speed;
    if (all.has('KeyQ')) lz -= speed;
    if (all.has('KeyE')) lz += speed;
    if (lx || ly || lz) this.sim.moveLeftInput(lx, ly, lz);

    let rx = 0;
    let ry = 0;
    let rz = 0;
    if (all.has('ArrowLeft')) rx -= speed;
    if (all.has('ArrowRight')) rx += speed;
    if (all.has('ArrowUp')) ry += speed;
    if (all.has('ArrowDown')) ry -= speed;
    if (all.has('KeyZ')) rz -= speed;
    if (all.has('KeyC')) rz += speed;
    if (rx || ry || rz) this.sim.moveRightInput(rx, ry, rz);
  }

  private resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private frame = (now: number): void => {
    if (this.disposed) return;
    const dt = Math.min((now - this.lastTime) / 1000, 0.05);
    this.lastTime = now;

    this.updateKeyboard(dt);
    this.sim.update(dt);
    this.updateVisuals(now / 1000);
    this.renderer.render(this.scene, this.camera);
    this.raf = requestAnimationFrame(this.frame);
  };

  private gripFor(tip: THREE.Vector3, side: -1 | 1, target: THREE.Vector3): THREE.Vector3 {
    return target.set(tip.x + side * 0.27, tip.y - 0.47, tip.z - 0.25);
  }

  private updateVisuals(time: number): void {
    const sim = this.sim;
    const axis = sim.getAxis(new THREE.Vector3());
    this.diaboloView.root.position.copy(sim.position);
    this.diaboloView.setAxis(axis);
    this.diaboloView.setSpinAngle(sim.spinAngle);
    this.diaboloView.setEmphasis(sim.activeTrick ? 0.5 + Math.sin(time * 10) * 0.25 : sim.charge * 0.4);

    const leftTip = sim.left.pos;
    const rightTip = sim.right.pos;
    const leftGrip = this.gripFor(leftTip, -1, new THREE.Vector3());
    const rightGrip = this.gripFor(rightTip, 1, new THREE.Vector3());

    setCylinderBetween(this.leftRod, leftGrip, leftTip);
    setCylinderBetween(this.rightRod, rightGrip, rightTip);
    setCylinderBetween(this.leftArm, new THREE.Vector3(-0.22, 1.39, -0.62), leftGrip);
    setCylinderBetween(this.rightArm, new THREE.Vector3(0.22, 1.39, -0.62), rightGrip);
    this.leftHand.position.copy(leftGrip);
    this.rightHand.position.copy(rightGrip);

    this.updateString(axis);
    this.updatePerformerLegs();
    this.updateGate();
  }

  private updateString(axis: THREE.Vector3): void {
    const sim = this.sim;
    const center = sim.position;
    const leftTip = sim.left.pos;
    const rightTip = sim.right.pos;

    const contact = (tip: THREE.Vector3): THREE.Vector3 => {
      const toTip = new THREE.Vector3().subVectors(tip, center);
      const projected = toTip.addScaledVector(axis, -toTip.dot(axis));
      if (projected.lengthSq() < 1e-6) projected.set(0, 1, 0);
      projected.normalize();
      const radial = new THREE.Vector3().crossVectors(projected, axis).normalize();
      if (radial.y > 0) radial.negate();
      return center.clone().addScaledVector(radial, sim.config.axleRadius * 2.1);
    };

    const leftContact = contact(leftTip);
    const rightContact = contact(rightTip);
    const bottom = center.clone().add(new THREE.Vector3(0, -sim.config.axleRadius * 2.4, 0));
    const points: THREE.Vector3[] = [leftTip.clone(), leftContact.clone()];
    for (let i = 1; i <= this.stringPointCount - 4; i++) {
      const t = i / (this.stringPointCount - 3);
      const a = leftContact.clone().lerp(bottom, t);
      const b = bottom.clone().lerp(rightContact, t);
      points.push(a.lerp(b, t));
    }
    points.push(rightContact.clone(), rightTip.clone());

    for (let i = 0; i < this.stringPointCount; i++) {
      const p = points[Math.min(i, points.length - 1)] ?? ZERO;
      this.stringPositions[i * 3] = p.x;
      this.stringPositions[i * 3 + 1] = p.y;
      this.stringPositions[i * 3 + 2] = p.z;
    }
    this.stringLine.geometry.attributes.position.needsUpdate = true;
    this.stringLine.geometry.computeBoundingSphere();
  }

  private updatePerformerLegs(): void {
    const raise = this.sim.legRaise;
    const side = this.sim.legSide;
    if (side === 1) {
      this.rightLeg.rotation.x = -1.18 * raise;
      this.leftLeg.rotation.x = THREE.MathUtils.damp(this.leftLeg.rotation.x, 0, 10, 0.016);
    } else {
      this.leftLeg.rotation.x = -1.18 * raise;
      this.rightLeg.rotation.x = THREE.MathUtils.damp(this.rightLeg.rotation.x, 0, 10, 0.016);
    }
  }

  private updateGate(): void {
    const active = this.sim.gateActive;
    this.gate.visible = active;
    this.gateBeam.visible = this.sim.activeTrick?.def.id === 'leg-pass';
    if (active) {
      this.gate.position.copy(this.sim.gatePosition);
      this.gate.lookAt(this.camera.position);
      const pulse = 1 + Math.sin(performance.now() * 0.008) * 0.08;
      this.gate.scale.setScalar(pulse);
    }
    if (this.gateBeam.visible) {
      this.gateBeam.position.copy(this.sim.gatePosition).add(new THREE.Vector3(0, -0.27, -0.08));
    }
  }

  destroy(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('wheel', this.handleWheel);
    this.canvas.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    disposeThreeTree(this.scene);
    this.diaboloView.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
