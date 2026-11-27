// Three.js WebGL2 场景：公园环境、空竹/手杆/线绳的渲染与每帧同步
import * as THREE from 'three';
import { DiaboloPhysics } from '../physics/engine';
import { DiaboloSpec } from '../physics/specs';
import { add, scale } from '../physics/vec';

/** 预分配的可变形圆管（绳用），每帧只更新顶点 */
class DynamicTube {
  mesh: THREE.Mesh;
  private positions: Float32Array;
  private tubular: number;
  private radial: number;
  private curve = new THREE.QuadraticBezierCurve3();
  private tmp = new THREE.Vector3();

  constructor(tubular = 24, radial = 6, radius = 0.004) {
    this.tubular = tubular;
    this.radial = radial;
    const geo = new THREE.BufferGeometry();
    const verts = (tubular + 1) * (radial + 1);
    this.positions = new Float32Array(verts * 3);
    const uvs = new Float32Array(verts * 2);
    const indices: number[] = [];
    for (let i = 0; i <= tubular; i++) {
      for (let j = 0; j <= radial; j++) {
        const id = i * (radial + 1) + j;
        uvs[id * 2] = i / tubular;
        uvs[id * 2 + 1] = j / radial;
        if (i < tubular && j < radial) {
          const a = id;
          const b = id + radial + 1;
          indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mat = new THREE.MeshStandardMaterial({ color: 0x4a3520, roughness: 0.95, metalness: 0.0 });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.castShadow = true;
    void radius;
  }

  update(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3): void {
    this.curve.v0.copy(p0);
    this.curve.v1.copy(p1);
    this.curve.v2.copy(p2);
    const frame = new THREE.Vector3();
    const side = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i <= this.tubular; i++) {
      const u = i / this.tubular;
      const p = this.curve.getPoint(u, this.tmp);
      const tangent = this.curve.getTangent(u).normalize();
      frame.crossVectors(tangent, up);
      if (frame.lengthSq() < 1e-6) frame.set(1, 0, 0);
      frame.normalize();
      side.crossVectors(frame, tangent).normalize();
      for (let j = 0; j <= this.radial; j++) {
        const ang = (j / this.radial) * Math.PI * 2;
        const r = 0.0035;
        const id = i * (this.radial + 1) + j;
        this.positions[id * 3] = p.x + (frame.x * Math.cos(ang) + side.x * Math.sin(ang)) * r;
        this.positions[id * 3 + 1] = p.y + (frame.y * Math.cos(ang) + side.y * Math.sin(ang)) * r;
        this.positions[id * 3 + 2] = p.z + (frame.z * Math.cos(ang) + side.z * Math.sin(ang)) * r;
      }
    }
    const attr = this.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.geometry.computeBoundingSphere();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

export class Scene3d {
  renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private diaboloGroup = new THREE.Group();
  private spinner = new THREE.Group();
  private spinAngle = 0;
  private leftWand = new THREE.Group();
  private rightWand = new THREE.Group();
  private tubeA: DynamicTube;
  private tubeB: DynamicTube;
  private trail: THREE.Line;
  private trailPts: THREE.Vector3[] = [];
  private raf = 0;
  private previewOnly = false;

  constructor(private canvas: HTMLCanvasElement, spec: DiaboloSpec, preview = false) {
    this.previewOnly = preview;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    if (!this.renderer.capabilities.isWebGL2) {
      throw new Error('当前环境不支持 WebGL2，无法渲染 3D 场景');
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !preview;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 60);
    if (preview) {
      this.camera.position.set(0.35, 0.25, 0.55);
      this.camera.lookAt(0, 0, 0);
    } else {
      this.camera.position.set(0, 1.5, 2.95);
      this.camera.lookAt(0, 1.02, 0);
    }

    this.scene.background = new THREE.Color(0xbfe2f7);
    this.scene.fog = new THREE.Fog(0xbfe2f7, 7, 18);

    this.buildLights();
    if (!preview) this.buildPark();

    this.tubeA = new DynamicTube();
    this.tubeB = new DynamicTube();
    this.scene.add(this.tubeA.mesh, this.tubeB.mesh);
    this.scene.add(this.leftWand, this.rightWand, this.diaboloGroup);
    this.diaboloGroup.add(this.spinner);

    const trailGeo = new THREE.BufferGeometry();
    const trailPos = new Float32Array(40 * 3);
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
    const trailMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 });
    this.trail = new THREE.Line(trailGeo, trailMat);
    this.trail.visible = false;
    this.scene.add(this.trail);

    this.buildDiabolo(spec);
    if (!preview) this.buildWands();
    this.resize();
  }

  private buildLights(): void {
    const hemi = new THREE.HemisphereLight(0xdff1ff, 0x6a8f57, 0.95);
    this.scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xfff3d6, 2.0);
    sun.position.set(3.5, 6, 2.5);
    if (!this.previewOnly) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1024, 1024);
      sun.shadow.camera.left = -4;
      sun.shadow.camera.right = 4;
      sun.shadow.camera.top = 5;
      sun.shadow.camera.bottom = -2;
      sun.shadow.camera.near = 0.5;
      sun.shadow.camera.far = 16;
    }
    this.scene.add(sun);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.25));
  }

  private buildPark(): void {
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x79b36a, roughness: 1 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const path = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 18),
      new THREE.MeshStandardMaterial({ color: 0xcdbb95, roughness: 1 }),
    );
    path.rotation.x = -Math.PI / 2;
    path.position.set(0, 0.005, -4);
    path.receiveShadow = true;
    this.scene.add(path);

    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 1 });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7d3a, roughness: 1 });
    const makeTree = (x: number, z: number, s: number) => {
      const g = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * s, 0.09 * s, 0.9 * s, 8), trunkMat);
      trunk.position.y = 0.45 * s;
      trunk.castShadow = true;
      g.add(trunk);
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry((0.5 - i * 0.11) * s, 0.8 * s, 10), leafMat);
        cone.position.y = (1.0 + i * 0.5) * s;
        cone.castShadow = true;
        g.add(cone);
      }
      g.position.set(x, 0, z);
      this.scene.add(g);
    };
    makeTree(-3.2, -2.5, 1.1);
    makeTree(3.0, -3.5, 0.9);
    makeTree(-2.4, -6.5, 1.3);
    makeTree(2.6, -7.5, 1.15);
    makeTree(-4.2, 1.2, 0.85);
    makeTree(4.0, 0.6, 0.95);

    // 远处长椅
    const bench = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: 0x9c6b3f, roughness: 0.9 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.06, 0.32), wood);
    seat.position.y = 0.42;
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.4, 0.05), wood);
    back.position.set(0, 0.66, -0.16);
    bench.add(seat, back);
    bench.position.set(-2.1, 0, -1.6);
    bench.rotation.y = 0.5;
    bench.traverse((o) => { if (o instanceof THREE.Mesh) o.castShadow = true; });
    this.scene.add(bench);
  }

  private buildWands(): void {
    const stickMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.6 });
    const gripMat = new THREE.MeshStandardMaterial({ color: 0x2f2f2f, roughness: 0.8 });
    for (const w of [this.leftWand, this.rightWand]) {
      const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.011, 0.32, 10), stickMat);
      stick.position.y = -0.16;
      stick.castShadow = true;
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.09, 10), gripMat);
      grip.position.y = -0.29;
      const hand = new THREE.Mesh(
        new THREE.SphereGeometry(0.035, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xe8b88f, roughness: 0.7 }),
      );
      hand.position.y = -0.31;
      hand.castShadow = true;
      w.add(stick, grip, hand);
    }
  }

  /** 按规格构建空竹：自转轴为本地 X 轴；几何都挂在内层 spinner 上做自旋 */
  buildDiabolo(spec: DiaboloSpec): void {
    this.spinner.clear();
    this.spinAngle = 0;
    const cupMat = new THREE.MeshStandardMaterial({ color: spec.color, roughness: 0.45, metalness: 0.08 });
    const rimMat = new THREE.MeshStandardMaterial({ color: spec.accent, roughness: 0.5 });
    const axleMat = new THREE.MeshStandardMaterial({ color: 0xcccccc, roughness: 0.3, metalness: 0.7 });

    const axle = new THREE.Mesh(
      new THREE.CylinderGeometry(spec.axleRadius, spec.axleRadius, 0.055, 16),
      axleMat,
    );
    axle.rotation.z = Math.PI / 2;
    axle.castShadow = true;
    this.spinner.add(axle);

    const makeBowl = (side: 1 | -1, radius: number, depth: number) => {
      const pts: THREE.Vector2[] = [];
      const steps = 10;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const r = spec.axleRadius * 1.4 + (radius - spec.axleRadius * 1.4) * Math.pow(u, 0.75);
        pts.push(new THREE.Vector2(r, u * depth));
      }
      const geo = new THREE.LatheGeometry(pts, 28);
      const bowl = new THREE.Mesh(geo, cupMat);
      bowl.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
      bowl.position.x = side * 0.02;
      bowl.castShadow = true;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.0045, 8, 32), rimMat);
      rim.rotation.y = Math.PI / 2;
      rim.position.x = side * (0.02 + depth);
      rim.castShadow = true;
      const g = new THREE.Group();
      g.add(bowl, rim);
      return g;
    };

    if (spec.kind === 'double') {
      this.spinner.add(makeBowl(1, spec.cupRadius, 0.055), makeBowl(-1, spec.cupRadius, 0.055));
    } else {
      this.spinner.add(makeBowl(1, spec.cupRadius, 0.07));
      const counter = new THREE.Mesh(
        new THREE.ConeGeometry(spec.cupRadius * 0.32, 0.045, 20),
        rimMat,
      );
      counter.rotation.z = Math.PI / 2;
      counter.position.x = -0.035;
      counter.castShadow = true;
      this.spinner.add(counter);
      // 重心标记（小红点），直观展示单头空竹重心偏置
      const cg = new THREE.Mesh(
        new THREE.SphereGeometry(0.008, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xff3030, emissive: 0x661010 }),
      );
      cg.position.x = spec.cgOffset;
      this.spinner.add(cg);
    }
  }

  private v3toThree(v: { x: number; y: number; z: number }): THREE.Vector3 {
    return new THREE.Vector3(v.x, v.y, v.z);
  }

  private lastSpinTime: number | null = null;

  /** 每帧把物理状态同步到渲染对象 */
  update(ph: DiaboloPhysics, now: number): void {
    const s = ph.state;
    this.diaboloGroup.position.copy(this.v3toThree(s.pos));
    this.diaboloGroup.quaternion.set(s.quat.x, s.quat.y, s.quat.z, s.quat.w);

    // 内层按自旋转速累积旋转（视觉高速自旋，与轴姿态解耦）
    const dt = this.lastSpinTime == null ? 0 : Math.min(0.05, (now - this.lastSpinTime) / 1000);
    this.lastSpinTime = now;
    this.spinAngle = (this.spinAngle + s.spin * dt) % (Math.PI * 2);
    this.spinner.rotation.x = this.spinAngle;

    const lTip = this.v3toThree(ph.left.pos);
    const rTip = this.v3toThree(ph.right.pos);
    this.leftWand.position.copy(lTip);
    this.rightWand.position.copy(rTip);

    // 绳：线上时分两段接到接触点，空中时单段下垂
    if (s.onString && s.contactOffset) {
      const contact = this.v3toThree(add(s.pos, s.contactOffset));
      this.tubeA.mesh.visible = true;
      this.tubeB.mesh.visible = true;
      this.tubeA.update(lTip, this.sagControl(lTip, contact, ph.tension, 0.5), contact);
      this.tubeB.update(contact, this.sagControl(contact, rTip, ph.tension, 0.5), rTip);
    } else {
      this.tubeA.mesh.visible = true;
      this.tubeB.mesh.visible = false;
      this.tubeA.update(lTip, this.sagControl(lTip, rTip, ph.tension, 1.4), rTip);
    }

    // 空中轨迹
    if (!s.onString) {
      this.trail.visible = true;
      this.trailPts.push(this.v3toThree(s.pos));
      if (this.trailPts.length > 40) this.trailPts.shift();
      const attr = this.trail.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < 40; i++) {
        const p = this.trailPts[Math.max(0, this.trailPts.length - 40 + i)] ?? this.trailPts[0];
        attr.setXYZ(i, p.x, p.y, p.z);
      }
      attr.needsUpdate = true;
      this.trail.geometry.setDrawRange(0, this.trailPts.length);
    } else {
      this.trail.visible = false;
      this.trailPts.length = 0;
    }

    this.renderer.render(this.scene, this.camera);
  }

  private sagControl(a: THREE.Vector3, b: THREE.Vector3, tension: number, gain: number): THREE.Vector3 {
    const mid = a.clone().lerp(b, 0.5);
    const span = a.distanceTo(b);
    const sag = 0.05 * gain * (1.15 - tension) * Math.min(1.4, span);
    mid.y -= sag;
    return mid;
  }

  private previewSpecId: string | null = null;

  /** 空竹选择页的自转预览：外层轴姿态固定，内层 spinner 高速自转 */
  renderPreview(spec: DiaboloSpec, time: number): void {
    if (this.previewSpecId !== spec.id) {
      this.buildDiabolo(spec);
      this.previewSpecId = spec.id;
    }
    this.diaboloGroup.quaternion.identity();
    this.spinner.rotation.x = time * 9;
    this.renderer.render(this.scene, this.camera);
  }

  resize(): void {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  startPreviewLoop(specRef: () => DiaboloSpec): void {
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.renderPreview(specRef(), t / 1000);
    };
    this.raf = requestAnimationFrame(loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.tubeA.dispose();
    this.tubeB.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry?.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m?.dispose();
      }
    });
    this.renderer.dispose();
  }
}

// 保持 scale 引用（物理坐标换算工具，未来扩展用）
void scale;
