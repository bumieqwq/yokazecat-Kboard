import * as THREE from "three";
import type { ItemKind } from "../../api/types";

export interface ItemShapePair {
  core: THREE.BufferGeometry;
  cage: THREE.EdgesGeometry;
}

/** 共享的 3D 全息资产池：复用单位几何体与程序化刻度贴图，拦截 three-forcegraph 内部误释放，组件卸载时统一销毁。 */
export class HologramAssetPool {
  public readonly projectCoreGeo: THREE.BufferGeometry;
  public readonly projectCageGeo: THREE.EdgesGeometry;
  public readonly projectDialGeo: THREE.BufferGeometry;
  public readonly projectGimbalGeo: THREE.BufferGeometry;
  public readonly projectPinGeo: THREE.BufferGeometry;
  public readonly reticleRingGeo: THREE.BufferGeometry;
  public readonly hoverRingGeo: THREE.BufferGeometry;
  public readonly hitSphereGeo: THREE.BufferGeometry;
  public readonly particlePulseGeo: THREE.BufferGeometry;
  public readonly itemShapes: Readonly<Record<ItemKind, ItemShapePair>>;
  public readonly astrolabeDialTexture: THREE.CanvasTexture;
  public readonly coreHaloTexture: THREE.CanvasTexture;

  private readonly realDisposers: Array<() => void> = [];

  public constructor() {
    this.projectCoreGeo = this.trackGeo(new THREE.OctahedronGeometry(1, 1));
    const cageSource = new THREE.IcosahedronGeometry(1, 1);
    this.projectCageGeo = this.trackGeo(new THREE.EdgesGeometry(cageSource, 1));
    cageSource.dispose();

    this.projectDialGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    this.projectGimbalGeo = this.trackGeo(new THREE.RingGeometry(1.16, 1.21, 64));
    this.projectPinGeo = this.trackGeo(new THREE.ConeGeometry(0.14, 0.46, 4));
    this.reticleRingGeo = this.trackGeo(new THREE.RingGeometry(1.38, 1.5, 36));
    this.hoverRingGeo = this.trackGeo(new THREE.RingGeometry(1.28, 1.4, 48));
    this.hitSphereGeo = this.trackGeo(new THREE.SphereGeometry(1, 12, 10));
    // 与 1px 细线几乎等粗的极细锥形电波信号脉冲（前端 0.055 → 尾端 0.025，沿曲线切线滑行）
    this.particlePulseGeo = this.trackGeo(
      new THREE.CylinderGeometry(0.055, 0.025, 3.2, 5).rotateX(Math.PI / 2),
    );

    this.itemShapes = {
      feature: this.makePair(new THREE.OctahedronGeometry(1, 0)),
      bug: this.makePair(new THREE.IcosahedronGeometry(1, 0)),
      story: this.makePair(new THREE.DodecahedronGeometry(1, 0)),
      task: this.makePair(new THREE.BoxGeometry(1.22, 1.22, 1.22)),
      spike: this.makePair(new THREE.ConeGeometry(0.95, 1.72, 6)),
      doc: this.makePair(new THREE.CylinderGeometry(0.82, 0.82, 1.3, 6)),
      chore: this.makePair(new THREE.TetrahedronGeometry(1.16, 0)),
    };

    this.astrolabeDialTexture = this.trackTex(createAstrolabeDialTexture());
    this.coreHaloTexture = this.trackTex(createCoreHaloTexture());
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    const realDispose = geo.dispose.bind(geo);
    this.realDisposers.push(realDispose);
    geo.dispose = () => undefined;
    return geo;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    const realDispose = tex.dispose.bind(tex);
    this.realDisposers.push(realDispose);
    tex.dispose = () => undefined;
    return tex;
  }

  private makePair(core: THREE.BufferGeometry): ItemShapePair {
    const trackedCore = this.trackGeo(core);
    const cage = this.trackGeo(new THREE.EdgesGeometry(core, 1));
    return { core: trackedCore, cage };
  }

  public dispose(): void {
    for (const run of this.realDisposers) {
      run();
    }
    this.realDisposers.length = 0;
  }
}

/** 在 512x512 透明画布上程序化绘制全白星盘刻度环（通过材质 color 实时染成项目主题色）。 */
function createAstrolabeDialTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;
    ctx.clearRect(0, 0, size, size);
    ctx.strokeStyle = "#ffffff";
    ctx.fillStyle = "#ffffff";

    // 外圈 3 段带缺口的科技定位弧
    ctx.lineWidth = 3.2;
    ctx.globalAlpha = 0.85;
    for (let i = 0; i < 3; i += 1) {
      const start = (i * Math.PI * 2) / 3 + 0.16;
      const end = ((i + 1) * Math.PI * 2) / 3 - 0.16;
      ctx.beginPath();
      ctx.arc(cx, cy, 236, start, end);
      ctx.stroke();
    }

    // 主刻度环底圆
    ctx.lineWidth = 1.6;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.arc(cx, cy, 212, 0, Math.PI * 2);
    ctx.stroke();

    // 72 道 5° 精细刻度线 + 12 道 30° 主刻度线
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      const isCardinal = deg % 90 === 0;
      const isMajor = deg % 30 === 0;
      const innerR = isCardinal ? 186 : isMajor ? 194 : 203;
      const outerR = 212;

      ctx.lineWidth = isCardinal ? 3.0 : isMajor ? 2.1 : 1.1;
      ctx.globalAlpha = isCardinal ? 0.98 : isMajor ? 0.8 : 0.46;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(rad) * innerR, cy + Math.sin(rad) * innerR);
      ctx.lineTo(cx + Math.cos(rad) * outerR, cy + Math.sin(rad) * outerR);
      ctx.stroke();

      if (isCardinal) {
        const mx = cx + Math.cos(rad) * 224;
        const my = cy + Math.sin(rad) * 224;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(rad + Math.PI / 4);
        ctx.globalAlpha = 0.95;
        ctx.fillRect(-4, -4, 8, 8);
        ctx.restore();
      }
    }

    // 内圈虚线辅助轨
    ctx.lineWidth = 1.4;
    ctx.globalAlpha = 0.42;
    ctx.setLineDash([8, 10]);
    ctx.beginPath();
    ctx.arc(cx, cy, 174, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** 绘制柔和中心星核光晕贴图（仅暗色模式克制使用，避免糊化线框）。 */
function createCoreHaloTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, 2, cx, cx, cx);
    grad.addColorStop(0, "rgba(255, 255, 255, 0.82)");
    grad.addColorStop(0.28, "rgba(255, 255, 255, 0.28)");
    grad.addColorStop(0.65, "rgba(255, 255, 255, 0.06)");
    grad.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}
