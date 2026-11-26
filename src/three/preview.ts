import * as THREE from 'three';
import type { DiaboloConfig } from '../game/types';
import { createDiaboloView } from './diaboloMesh';

export interface DiaboloPreview {
  destroy: () => void;
  setConfig: (config: DiaboloConfig) => void;
}

export function createDiaboloPreview(container: HTMLElement, initial: DiaboloConfig): DiaboloPreview {
  const canvas = document.createElement('canvas');
  canvas.className = 'preview-canvas';
  container.appendChild(canvas);
  const context = canvas.getContext('webgl2', { antialias: true, alpha: true });
  if (!context) {
    container.innerHTML = '<div class="preview-fallback">当前环境不支持 WebGL2 预览</div>';
    return { destroy() {}, setConfig() {} };
  }

  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 20);
  camera.position.set(0, 0.35, 3.1);
  camera.lookAt(0, 0, 0);

  scene.add(new THREE.HemisphereLight(0xffffff, 0x334155, 2.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(3, 4, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight(0x8ab4ff, 1.1);
  rim.position.set(-4, 2, -3);
  scene.add(rim);

  let view = createDiaboloView(initial);
  view.root.rotation.z = Math.PI / 2; // local Y axis becomes roughly horizontal/X for card display
  scene.add(view.root);

  const resize = () => {
    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(container);
  resize();

  let raf = 0;
  let start = performance.now();
  const frame = () => {
    const t = (performance.now() - start) / 1000;
    view.spinner.rotation.y = t * 7;
    view.root.rotation.set(Math.sin(t * 0.5) * 0.08, t * 0.45, Math.PI / 2 + Math.sin(t * 0.7) * 0.08);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  };
  frame();

  return {
    setConfig(config) {
      scene.remove(view.root);
      view.dispose();
      view = createDiaboloView(config);
      view.root.rotation.z = Math.PI / 2;
      scene.add(view.root);
    },
    destroy() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      view.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
