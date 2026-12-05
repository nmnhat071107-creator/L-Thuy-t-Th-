// camera.js — Ma trận Camera 2D (Zoom, Pan, biến đổi tọa độ World <-> Screen, ResizeObserver & DPR)

export class Camera {
  constructor(canvas, onResizeCallback = null) {
    this.canvas = canvas;
    this.onResizeCallback = onResizeCallback;

    this.scale = 1.0;
    this.minScale = 0.2;
    this.maxScale = 4.5;
    this.offsetX = 60;
    this.offsetY = 40;

    this.viewportWidth = 800;
    this.viewportHeight = 600;
    this.dpr = window.devicePixelRatio || 1;

    this._initResizeObserver();
  }

  _initResizeObserver() {
    const parent = this.canvas.parentElement || this.canvas;
    this.resizeObserver = new ResizeObserver(() => {
      this.syncCanvasSize();
      if (this.onResizeCallback) this.onResizeCallback();
    });
    this.resizeObserver.observe(parent);
    window.addEventListener('resize', () => {
      this.syncCanvasSize();
      if (this.onResizeCallback) this.onResizeCallback();
    });
    this.syncCanvasSize();
  }

  syncCanvasSize() {
    const parent = this.canvas.parentElement || this.canvas;
    const rect = parent.getBoundingClientRect();
    const w = Math.max(100, Math.floor(rect.width));
    const h = Math.max(100, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;

    if (w !== this.viewportWidth || h !== this.viewportHeight || dpr !== this.dpr) {
      this.viewportWidth = w;
      this.viewportHeight = h;
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
    }
  }

  worldToScreen(wx, wy) {
    return {
      x: wx * this.scale + this.offsetX,
      y: wy * this.scale + this.offsetY,
    };
  }

  screenToWorld(sx, sy) {
    return {
      x: (sx - this.offsetX) / this.scale,
      y: (sy - this.offsetY) / this.scale,
    };
  }

  // Tính biên thế giới từ ma trận nghịch đảo Camera — bảo đảm lưới phủ kín 100% diện tích khung nhìn
  getWorldBounds() {
    const topLeft = this.screenToWorld(0, 0);
    const bottomRight = this.screenToWorld(this.viewportWidth, this.viewportHeight);
    return {
      worldLeft: topLeft.x,
      worldTop: topLeft.y,
      worldRight: bottomRight.x,
      worldBottom: bottomRight.y,
      width: bottomRight.x - topLeft.x,
      height: bottomRight.y - topLeft.y,
    };
  }

  zoomAt(screenX, screenY, factor) {
    const worldBefore = this.screenToWorld(screenX, screenY);
    const nextScale = Math.max(this.minScale, Math.min(this.maxScale, this.scale * factor));
    this.scale = nextScale;
    this.offsetX = screenX - worldBefore.x * this.scale;
    this.offsetY = screenY - worldBefore.y * this.scale;
  }

  setZoomPercent(percent) {
    const cx = this.viewportWidth * 0.5;
    const cy = this.viewportHeight * 0.5;
    const target = Math.max(this.minScale, Math.min(this.maxScale, percent / 100));
    this.zoomAt(cx, cy, target / this.scale);
  }

  panBy(dxScreen, dyScreen) {
    this.offsetX += dxScreen;
    this.offsetY += dyScreen;
  }

  fitToNodes(nodes, paddingPx = 90) {
    this.syncCanvasSize();
    if (!nodes || nodes.length === 0) {
      this.scale = 1.0;
      this.offsetX = 80;
      this.offsetY = 60;
      return;
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const n of nodes) {
      if (n.x < minX) minX = n.x;
      if (n.y < minY) minY = n.y;
      if (n.x > maxX) maxX = n.x;
      if (n.y > maxY) maxY = n.y;
    }

    const spanW = Math.max(120, maxX - minX);
    const spanH = Math.max(120, maxY - minY);
    const availW = Math.max(200, this.viewportWidth - paddingPx * 2);
    const availH = Math.max(180, this.viewportHeight - paddingPx * 2);

    const nextScale = Math.max(0.35, Math.min(1.6, Math.min(availW / spanW, availH / spanH)));
    this.scale = nextScale;

    const centerX = (minX + maxX) * 0.5;
    const centerY = (minY + maxY) * 0.5;
    this.offsetX = this.viewportWidth * 0.5 - centerX * this.scale;
    this.offsetY = this.viewportHeight * 0.5 - centerY * this.scale;
  }
}
