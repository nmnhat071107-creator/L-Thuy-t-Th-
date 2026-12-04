// bg_image.js — Quản lý ảnh nền bản đồ: tải file, kéo thả, độ mờ 10-100%, tỷ lệ 20-300%, khóa/di chuyển & căn giữa

export class BackgroundImageManager {
  constructor(onUpdate) {
    this.onUpdate = onUpdate;
    this.image = null;
    this.fileName = '';
    this.opacity = 0.55;  // 0.1 .. 1.0
    this.scale = 1.0;     // 0.2 .. 3.0
    this.locked = true;   // true = khóa ảnh, false = cho phép kéo di chuyển ảnh khớp lưới
    this.worldX = 430;    // tâm ảnh theo tọa độ world
    this.worldY = 320;
  }

  get hasImage() {
    return this.image !== null;
  }

  loadFromFile(file, camera) {
    if (!file || !file.type.startsWith('image/')) {
      return Promise.reject(new Error('Vui lòng chọn tệp hình ảnh hợp lệ (PNG, JPG, WEBP, SVG)'));
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          this.image = img;
          this.fileName = file.name;
          this.locked = false; // Mở khóa ngay sau khi up để tiện căn chỉnh
          if (camera) {
            this.centerInView(camera);
            // Tự điều chỉnh tỷ lệ ban đầu vừa khung nhìn nếu ảnh quá lớn
            const fitScale = Math.min(
              (camera.cssWidth * 0.78) / Math.max(1, img.width * camera.zoom),
              (camera.cssHeight * 0.78) / Math.max(1, img.height * camera.zoom)
            );
            this.scale = Math.max(0.2, Math.min(3.0, Number(Math.min(1.2, fitScale).toFixed(2))));
          }
          this.onUpdate?.();
          resolve(this);
        };
        img.onerror = () => reject(new Error('Không thể đọc dữ liệu ảnh'));
        img.src = reader.result;
      };
      reader.onerror = () => reject(new Error('Lỗi đọc file ảnh'));
      reader.readAsDataURL(file);
    });
  }

  centerInView(camera) {
    if (!camera) return;
    this.worldX = camera.cx;
    this.worldY = camera.cy;
    this.onUpdate?.();
  }

  setOpacity(val) {
    this.opacity = Math.max(0.1, Math.min(1.0, val));
    this.onUpdate?.();
  }

  setScale(val) {
    this.scale = Math.max(0.2, Math.min(3.0, val));
    this.onUpdate?.();
  }

  toggleLock() {
    this.locked = !this.locked;
    this.onUpdate?.();
    return this.locked;
  }

  moveByWorldDelta(dx, dy) {
    if (!this.hasImage || this.locked) return;
    this.worldX += dx;
    this.worldY += dy;
    this.onUpdate?.();
  }

  hitTest(wx, wy) {
    if (!this.hasImage || this.locked) return false;
    const w = this.image.width * this.scale;
    const h = this.image.height * this.scale;
    return (
      wx >= this.worldX - w * 0.5 &&
      wx <= this.worldX + w * 0.5 &&
      wy >= this.worldY - h * 0.5 &&
      wy <= this.worldY + h * 0.5
    );
  }

  clear() {
    this.image = null;
    this.fileName = '';
    this.locked = true;
    this.onUpdate?.();
  }

  draw(ctx) {
    if (!this.hasImage) return;
    const w = this.image.width * this.scale;
    const h = this.image.height * this.scale;
    const x = this.worldX - w * 0.5;
    const y = this.worldY - h * 0.5;

    ctx.save();
    ctx.globalAlpha = this.opacity;
    ctx.drawImage(this.image, x, y, w, h);
    ctx.globalAlpha = 1.0;

    if (!this.locked) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);
    }
    ctx.restore();
  }
}
