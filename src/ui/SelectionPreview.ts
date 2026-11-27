// 空竹选择页：独立的小型 WebGL2 自转预览
import { DIABOLOS, DiaboloSpec } from '../physics/specs';
import { Scene3d } from '../render/Scene3d';

export class SelectionPreview {
  private scene: Scene3d;
  private spec: DiaboloSpec;
  private raf = 0;

  constructor(canvas: HTMLCanvasElement, initialSpec: DiaboloSpec = DIABOLOS[0]) {
    this.spec = initialSpec;
    this.scene = new Scene3d(canvas, initialSpec, true);
    requestAnimationFrame(() => this.scene.resize());
    window.addEventListener('resize', this.handleResize);
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      this.scene.renderPreview(this.spec, t / 1000);
    };
    this.raf = requestAnimationFrame(loop);
  }

  setSpec(spec: DiaboloSpec): void {
    this.spec = spec;
  }

  private handleResize = () => this.scene.resize();

  dispose(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.handleResize);
    this.scene.dispose();
  }
}
