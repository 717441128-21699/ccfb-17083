import * as THREE from 'three';
import type { DiaboloConfig } from '../game/types';

export interface DiaboloView {
  root: THREE.Group;
  axisPivot: THREE.Group;
  spinner: THREE.Group;
  setAxis: (axis: THREE.Vector3) => void;
  setSpinAngle: (angle: number) => void;
  setEmphasis: (amount: number) => void;
  dispose: () => void;
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);

function createCup(sign: 1 | -1, config: DiaboloConfig, material: THREE.Material, rimMaterial: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const height = config.headRadius * 0.92;
  const innerRadius = config.axleRadius * 2.4;
  const segments = 56;

  // Cylinder's top is +Y. For +Y cup the wide rim is outside/top; for -Y reverse radii.
  const wideTop = sign === 1 ? config.headRadius : innerRadius;
  const narrowBottom = sign === 1 ? innerRadius : config.headRadius;
  const cup = new THREE.Mesh(
    new THREE.CylinderGeometry(wideTop, narrowBottom, height, segments, 1, true),
    material,
  );
  cup.position.y = sign * (config.axleLength * 0.42 + height * 0.5);
  cup.castShadow = true;
  cup.receiveShadow = true;
  group.add(cup);

  const outerY = sign * (config.axleLength * 0.42 + height);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(config.headRadius * 0.96, 0.012, 12, 64), rimMaterial);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = outerY;
  rim.castShadow = true;
  group.add(rim);

  const face = new THREE.Mesh(
    new THREE.CircleGeometry(config.headRadius * 0.82, 56),
    material,
  );
  face.rotation.x = sign === 1 ? -Math.PI / 2 : Math.PI / 2;
  face.position.y = outerY + sign * 0.004;
  face.castShadow = true;
  group.add(face);

  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(config.axleRadius * 2.2, config.axleRadius * 2.2, 0.035, 24),
    rimMaterial,
  );
  hub.position.y = sign * (config.axleLength * 0.42 + 0.018);
  hub.castShadow = true;
  group.add(hub);

  return group;
}

export function createDiaboloView(config: DiaboloConfig): DiaboloView {
  const root = new THREE.Group();
  const axisPivot = new THREE.Group();
  const spinner = new THREE.Group();
  axisPivot.add(spinner);
  root.add(axisPivot);

  const bodyMaterial = new THREE.MeshStandardMaterial({
    color: config.primary,
    roughness: config.kind === 'bearing' ? 0.28 : 0.52,
    metalness: config.kind === 'bearing' ? 0.55 : 0.12,
    side: THREE.DoubleSide,
  });
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: config.secondary,
    roughness: 0.34,
    metalness: 0.28,
    side: THREE.DoubleSide,
  });
  const axleMaterial = new THREE.MeshStandardMaterial({
    color: config.axleColor,
    roughness: 0.22,
    metalness: 0.75,
  });

  const axle = new THREE.Mesh(
    new THREE.CylinderGeometry(config.axleRadius, config.axleRadius, config.axleLength * 1.9, 24),
    axleMaterial,
  );
  axle.castShadow = true;
  spinner.add(axle);

  if (config.kind === 'single') {
    spinner.add(createCup(1, config, bodyMaterial, rimMaterial));
    const counter = new THREE.Mesh(
      new THREE.CylinderGeometry(config.axleRadius * 3.2, config.axleRadius * 2.1, 0.11, 28),
      axleMaterial,
    );
    counter.position.y = -config.axleLength * 0.95;
    counter.castShadow = true;
    spinner.add(counter);
    const tail = new THREE.Mesh(new THREE.SphereGeometry(config.axleRadius * 2.6, 20, 12), rimMaterial);
    tail.position.y = -config.axleLength * 1.55;
    tail.castShadow = true;
    spinner.add(tail);
  } else {
    spinner.add(createCup(1, config, bodyMaterial, rimMaterial));
    spinner.add(createCup(-1, config, bodyMaterial, rimMaterial));
  }

  if (config.kind === 'bearing') {
    for (const y of [-config.axleLength * 0.55, config.axleLength * 0.55]) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(config.axleRadius * 2.5, config.axleRadius * 0.55, 10, 32),
        axleMaterial,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      spinner.add(ring);
    }
  }

  // A subtle luminous stripe makes spin speed readable even before motion blur.
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.018, config.headRadius * 0.55, 0.012),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  stripe.position.set(config.headRadius * 0.55, config.headRadius * 0.45, 0);
  spinner.add(stripe);

  root.scale.setScalar(1);

  return {
    root,
    axisPivot,
    spinner,
    setAxis(axis: THREE.Vector3) {
      if (axis.lengthSq() < 1e-8) return;
      axisPivot.quaternion.setFromUnitVectors(Y_AXIS, axis.clone().normalize());
    },
    setSpinAngle(angle: number) {
      spinner.rotation.y = angle;
    },
    setEmphasis(amount: number) {
      bodyMaterial.emissive.setHex(amount > 0.05 ? config.secondary : 0x000000);
      bodyMaterial.emissiveIntensity = amount * 0.35;
    },
    dispose() {
      root.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
    },
  };
}

export function disposeThreeTree(object: THREE.Object3D): void {
  object.traverse((child) => {
    if (child instanceof THREE.Mesh || child instanceof THREE.Line || child instanceof THREE.Points) {
      child.geometry?.dispose();
      const material = child.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((m) => m.dispose());
      else material?.dispose();
    }
  });
}
