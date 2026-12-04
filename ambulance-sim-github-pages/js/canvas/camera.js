// camera.js — Camera 2D chuẩn xác với Zoom, Pan, ResizeObserver, DPR & nghịch đảo ma trận tọa độ

export class Camera {
  constructor(canvas, onResizeOrChange) {
    this.canvas = canvas;
    this.onChange = onResizeOrChange;

    // Camera center trong world space (mặc định tâm bản đồ mẫu 800x600 ở giữa)
    this.cx = 430;
    this.cy = 320;
    this.zoom = 1.0;
    this.minZoom = 0.2;
    this.maxZoom = 4.5;

    this.cssWidth = 800;
    this.cssHeight = 600;
    this.dpr = window.devicePixelRatio || 1;

    this._resizeObserver = null;
    this._bindResizeObserver();
  }

  _bindResizeObserver() {
    const parent = this.canvas.parentElement;
    if (!parent || typeof ResizeObserver === 'undefined') {
      this.syncSize();
      return;
    }
    this._resizeObserver = new ResizeObserver(() => {
      this.syncSize();
    });
    this._resizeObserver.observe(parent);
    this.syncSize();
  }

  syncSize() {
    const parent = this.canvas.parentElement;
    const rect = parent ? parent.getBoundingClientRect() : this.canvas.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    const dpr = window.devicePixelRatio || 1;

    if (w !== this.cssWidth || h !== this.cssHeight || dpr !== this.dpr) {
      this.cssWidth = w;
      this.cssHeight = h;
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.canvas.style.width = `${w}px`;
      this.canvas.style.height = `${h}px`;
      this.onChange?.();
    }
  }

  // Biến đổi Tọa độ Thế giới (World) -> Màn hình (Screen CSS px)
  worldToScreen(wx, wy) {
    return {
      x: (wx - this.cx) * this.zoom + this.cssWidth * 0.5,
      y: (wy - this.cy) * this.zoom + this.cssHeight * 0.5,
    };
  }

  // Nghịch đảo ma trận: Tọa độ Màn hình (Screen CSS px) -> Thế giới (World)
  screenToWorld(sx, sy) {
    return {
      x: (sx - this.cssWidth * 0.5) / this.zoom + this.cx,
      y: (sy - this.cssHeight * 0.5) / this.zoom + this.cy,
    };
  }

  // Biên không gian thế giới phủ kín 100% khung nhìn hiện tại (dùng để vẽ lưới tọa độ vô tận)
  getWorldBounds() {
    const tl = this.screenToWorld(0, 0);
    const br = this.screenToWorld(this.cssWidth, this.cssHeight);
    return {
      worldLeft: tl.x,
      worldTop: tl.y,
      worldRight: br.x,
      worldBottom: br.y,
      width: br.x - tl.x,
      height: br.y - tl.y,
    };
  }

  applyTransform(ctx) {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.translate(this.cssWidth * 0.5, this.cssHeight * 0.5);
    ctx.scale(this.zoom, this.zoom);
    ctx.translate(-this.cx, -this.cy);
  }

  resetScreenTransform(ctx) {
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  panByScreenDelta(dx, dy) {
    this.cx -= dx / this.zoom;
    this.cy -= dy / this.zoom;
    this.onChange?.();
  }

  zoomAtScreenPoint(sx, sy, factor) {
    const before = this.screenToWorld(sx, sy);
    const nextZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.zoom * factor));
    this.zoom = nextZoom;
    const after = this.screenToWorld(sx, sy);
    this.cx += before.x - after.x;
    this.cy += before.y - after.y;
    this.onChange?.();
  }

  fitToPoints(points, paddingPx = 80) {
    if (!points || points.length === 0) {
      this.cx = 430;
      this.cy = 320;
      this.zoom = 1.0;
      this.onChange?.();
      return;
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    const spanX = Math.max(120, maxX - minX);
    const spanY = Math.max(120, maxY - minY);
    const availW = Math.max(200, this.cssWidth - paddingPx * 2);
    const availH = Math.max(200, this.cssHeight - paddingPx * 2);
    this.zoom = Math.max(this.minZoom, Math.min(1.6, Math.min(availW / spanX, availH / spanY)));
    this.cx = (minX + maxX) * 0.5;
    this.cy = (minY + maxY) * 0.5;
    this.onChange?.();
  }

  destroy() {
    this._resizeObserver?.disconnect();
  }
}
