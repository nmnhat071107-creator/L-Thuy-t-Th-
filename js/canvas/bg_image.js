// bg_image.js — Quản lý ảnh nền bản đồ thật: tải tệp, kéo thả, chỉnh độ mờ, tỷ lệ, khóa/di chuyển & căn giữa

export class BackgroundMapManager {
  constructor(onChange = null) {
    this.image = null;
    this.fileName = '';
    this.naturalWidth = 0;
    this.naturalHeight = 0;

    this.worldX = 0;     // Tọa độ góc trái trên của ảnh trong hệ tọa độ World
    this.worldY = 0;
    this.opacity = 0.55; // 0.10 .. 1.00
    this.scale = 1.0;    // 0.20 .. 3.00
    this.locked = true;  // true = Khóa ảnh, false = Cho phép kéo di chuyển ảnh căn khớp lưới

    this.onChange = onChange;
  }

  get hasImage() {
    return Boolean(this.image);
  }

  loadFromFile(file, camera = null) {
    return new Promise((resolve, reject) => {
      if (!file || !file.type.startsWith('image/')) {
        reject(new Error('Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WEBP, SVG...)'));
        return;
      }

      const reader = new FileReader();
      reader.onload = (ev) => {
        const img = new Image();
        img.onload = () => {
          this.image = img;
          this.fileName = file.name;
          this.naturalWidth = img.naturalWidth || img.width;
          this.naturalHeight = img.naturalHeight || img.height;
          this.opacity = 0.55;
          this.locked = true;

          // Tự động chọn tỷ lệ vừa khung nhìn ban đầu
          if (camera) {
            const bounds = camera.getWorldBounds();
            const fitScale = Math.min(
              (bounds.width * 0.85) / Math.max(1, this.naturalWidth),
              (bounds.height * 0.85) / Math.max(1, this.naturalHeight)
            );
            this.scale = Math.max(0.2, Math.min(3.0, Math.round(fitScale * 100) / 100 || 1.0));
            this.centerInCamera(camera);
          } else {
            this.scale = 1.0;
            this.worldX = 0;
            this.worldY = 0;
          }

          if (this.onChange) this.onChange();
          resolve(this);
        };
        img.onerror = () => reject(new Error('Không thể giải mã tệp ảnh này'));
        img.src = ev.target.result;
      };
      reader.onerror = () => reject(new Error('Lỗi đọc tệp ảnh từ máy'));
      reader.readAsDataURL(file);
    });
  }

  centerInCamera(camera) {
    if (!this.image || !camera) return;
    const bounds = camera.getWorldBounds();
    const w = this.naturalWidth * this.scale;
    const h = this.naturalHeight * this.scale;
    this.worldX = Math.round((bounds.worldLeft + (bounds.width - w) * 0.5) / 5) * 5;
    this.worldY = Math.round((bounds.worldTop + (bounds.height - h) * 0.5) / 5) * 5;
    if (this.onChange) this.onChange();
  }

  setOpacityPercent(pct) {
    this.opacity = Math.max(0.1, Math.min(1.0, pct / 100));
    if (this.onChange) this.onChange();
  }

  setScalePercent(pct, camera = null) {
    const nextScale = Math.max(0.2, Math.min(3.0, pct / 100));
    if (this.image) {
      // Phóng quanh tâm ảnh hiện tại
      const oldW = this.naturalWidth * this.scale;
      const oldH = this.naturalHeight * this.scale;
      const cx = this.worldX + oldW * 0.5;
      const cy = this.worldY + oldH * 0.5;
      this.scale = nextScale;
      this.worldX = cx - this.naturalWidth * this.scale * 0.5;
      this.worldY = cy - this.naturalHeight * this.scale * 0.5;
    } else {
      this.scale = nextScale;
    }
    if (this.onChange) this.onChange();
  }

  moveByWorld(dwx, dwy) {
    if (this.locked || !this.image) return;
    this.worldX += dwx;
    this.worldY += dwy;
  }

  toggleLock() {
    this.locked = !this.locked;
    if (this.onChange) this.onChange();
    return this.locked;
  }

  clear() {
    this.image = null;
    this.fileName = '';
    this.locked = true;
    if (this.onChange) this.onChange();
  }

  draw(ctx, camera) {
    if (!this.image) return;
    const w = this.naturalWidth * this.scale;
    const h = this.naturalHeight * this.scale;

    ctx.save();
    ctx.globalAlpha = this.opacity;
    ctx.drawImage(this.image, this.worldX, this.worldY, w, h);

    // Khi đang mở khóa chỉnh vị trí ảnh, vẽ khung căn chỉnh tinh tế
    if (!this.locked) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.5 / camera.scale;
      ctx.setLineDash([8 / camera.scale, 5 / camera.scale]);
      ctx.strokeRect(this.worldX, this.worldY, w, h);
    }
    ctx.restore();
  }
}
