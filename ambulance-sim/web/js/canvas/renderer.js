// renderer.js — Vẽ lưới phủ 100%, đồ thị phẳng, vùng Voronoi, tuyến RTB nét đứt & hoạt ảnh xe cứu thương

import { ROAD_TYPES } from '../core/planar_insert.js';
import { VEHICLE_STATUS } from '../core/dispatch.js';

const VORONOI_COLORS = [
  'rgba(56, 189, 248, 0.12)',
  'rgba(16, 185, 129, 0.12)',
  'rgba(168, 85, 247, 0.12)',
  'rgba(245, 158, 11, 0.12)',
  'rgba(244, 63, 94, 0.12)',
  'rgba(99, 102, 241, 0.12)',
];

export class MapRenderer {
  constructor(canvas, camera, state, bgImage) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camera = camera;
    this.state = state;
    this.bgImage = bgImage;

    // Trạng thái tương tác chuột truyền từ main.js để vẽ preview trực quan
    this.hoverNodeId = null;
    this.hoverEdgeId = null;
    this.hoverWorldPos = null;
    this.edgeSnapPreview = null;    // { edgeId, point } khi rê <= 10px từ thân cạnh
    this.connectPreview = null;     // { fromNode, toPos, lengthKm, timeMin, intersections[] }
    this.marqueeRect = null;        // { x1, y1, x2, y2 } khi Shift+Kéo quét chọn nhiều điểm
    this.showVoronoi = true;
    this.showEdgeLabels = true;
  }

  render(nowMs = performance.now()) {
    const ctx = this.ctx;
    const cam = this.camera;

    // 1. Nền Command Center Dark UI phủ kín màn hình
    cam.resetScreenTransform(ctx);
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, cam.cssWidth, cam.cssHeight);

    // Áp dụng biến đổi World -> Screen
    cam.applyTransform(ctx);

    // 2. Ảnh nền bản đồ (nếu có)
    this.bgImage.draw(ctx);

    // 3. Lưới tọa độ 25px / 100px phủ kín 100% khung nhìn
    this._drawInfiniteGrid(ctx, cam);

    // 4. Vùng phục vụ Voronoi quanh các đỉnh (sau khi chạy K-Center)
    if (this.showVoronoi && this.state.voronoiAssignment) {
      this._drawVoronoiHalos(ctx);
    }

    // 5. Vẽ các cạnh (3 cấp đường) & nhãn thời gian phút
    this._drawEdges(ctx);

    // 6. Tô sáng đường đi ngắn nhất Dijkstra (A -> B)
    if (this.state.highlightedPath?.reachable) {
      this._drawShortestPathHighlight(ctx, nowMs);
    }

    // 7. Vẽ các tuyến điều phối (Xuất kích & Hồi trạm RTB nét đứt màu xanh ngọc #10b981)
    this._drawActiveDispatchRoutes(ctx, nowMs);

    // 8. Xem trước nối đường & điểm cắt giao lộ (Chain / Connect preview)
    if (this.connectPreview) {
      this._drawConnectPreview(ctx);
    }

    // 9. Xem trước tách ngã ba khi chuột cách thân cạnh <= 10px
    if (this.edgeSnapPreview) {
      this._drawEdgeSnapPreview(ctx);
    }

    // 10. Hiệu ứng vòng sáng vàng báo tách/gộp giao điểm (MERGE_RADIUS = 12px)
    this._drawYellowPulses(ctx, nowMs);

    // 11. Vẽ các đỉnh, giao lộ, trạm cứu thương & điểm bị thương
    this._drawNodes(ctx, nowMs);

    // 12. Vẽ đội xe cứu thương 4 giai đoạn
    this._drawVehicles(ctx, nowMs);

    // 13. Khung quét chọn nhiều điểm (Shift + Kéo chuột)
    if (this.marqueeRect) {
      this._drawMarquee(ctx, this.marqueeRect);
    }

    // 14. HUD tọa độ & chỉ số ngay trên con trỏ khi nối đường (Screen Space)
    cam.resetScreenTransform(ctx);
    if (this.connectPreview && this.hoverWorldPos) {
      this._drawConnectCursorHud(ctx);
    }
  }

  _drawInfiniteGrid(ctx, cam) {
    const { worldLeft, worldRight, worldTop, worldBottom } = cam.getWorldBounds();
    const minor = 25;
    const major = 100;

    const startXMinor = Math.floor(worldLeft / minor) * minor;
    const endXMinor = Math.ceil(worldRight / minor) * minor;
    const startYMinor = Math.floor(worldTop / minor) * minor;
    const endYMinor = Math.ceil(worldBottom / minor) * minor;

    ctx.save();
    // Ẩn lưới nhỏ 25px nếu zoom quá nhỏ để tránh dày đặc màn hình
    if (cam.zoom >= 0.45) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.065)';
      ctx.lineWidth = 1 / cam.zoom;
      ctx.beginPath();
      for (let x = startXMinor; x <= endXMinor; x += minor) {
        if (Math.round(x) % major === 0) continue;
        ctx.moveTo(x, worldTop);
        ctx.lineTo(x, worldBottom);
      }
      for (let y = startYMinor; y <= endYMinor; y += minor) {
        if (Math.round(y) % major === 0) continue;
        ctx.moveTo(worldLeft, y);
        ctx.lineTo(worldRight, y);
      }
      ctx.stroke();
    }

    // Lưới chính 100px luôn phủ kín 100%
    const startXMajor = Math.floor(worldLeft / major) * major;
    const endXMajor = Math.ceil(worldRight / major) * major;
    const startYMajor = Math.floor(worldTop / major) * major;
    const endYMajor = Math.ceil(worldBottom / major) * major;

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.15)';
    ctx.lineWidth = 1.15 / cam.zoom;
    ctx.beginPath();
    for (let x = startXMajor; x <= endXMajor; x += major) {
      ctx.moveTo(x, worldTop);
      ctx.lineTo(x, worldBottom);
    }
    for (let y = startYMajor; y <= endYMajor; y += major) {
      ctx.moveTo(worldLeft, y);
      ctx.lineTo(worldRight, y);
    }
    ctx.stroke();

    // Trục tọa độ gốc O(0,0) mờ tinh tế
    if (worldLeft <= 0 && worldRight >= 0) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 1.5 / cam.zoom;
      ctx.beginPath();
      ctx.moveTo(0, worldTop);
      ctx.lineTo(0, worldBottom);
      ctx.stroke();
    }
    if (worldTop <= 0 && worldBottom >= 0) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 1.5 / cam.zoom;
      ctx.beginPath();
      ctx.moveTo(worldLeft, 0);
      ctx.lineTo(worldRight, 0);
      ctx.stroke();
    }

    // Nhãn tọa độ dọc mép trên và mép trái viewport
    const fontSize = Math.max(9, Math.min(11, 10 / cam.zoom));
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.font = `500 ${fontSize}px ui-monospace, SFMono-Regular, monospace`;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    for (let x = startXMajor; x <= endXMajor; x += major) {
      ctx.fillText(`${x}`, x + 4 / cam.zoom, worldTop + 6 / cam.zoom);
    }
    for (let y = startYMajor; y <= endYMajor; y += major) {
      if (y - worldTop > 18 / cam.zoom) {
        ctx.fillText(`${y}`, worldLeft + 6 / cam.zoom, y + 3 / cam.zoom);
      }
    }
    ctx.restore();
  }

  _drawVoronoiHalos(ctx) {
    const stationOrder = new Map();
    this.state.stations.forEach((s, idx) => stationOrder.set(s.nodeId, idx));
    ctx.save();
    for (const item of this.state.voronoiAssignment) {
      if (item.stationNode === null) continue;
      const node = this.state.graph.nodes.get(item.nodeId);
      const stIdx = stationOrder.get(item.stationNode);
      if (!node || stIdx === undefined) continue;
      ctx.fillStyle = VORONOI_COLORS[stIdx % VORONOI_COLORS.length];
      ctx.beginPath();
      ctx.arc(node.x, node.y, 44, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawEdges(ctx) {
    const g = this.state.graph;
    for (const e of g.edges.values()) {
      const u = g.nodes.get(e.u);
      const v = g.nodes.get(e.v);
      if (!u || !v) continue;

      const rt = ROAD_TYPES[e.typeName] ?? ROAD_TYPES.main;
      const isHovered = this.hoverEdgeId === e.id;
      const isSelected = this.state.selectedEdgeId === e.id;

      ctx.save();
      ctx.lineCap = 'round';

      if (e.typeName === 'highway') {
        // Hào quang xanh cyan nhẹ cho cao tốc 80 km/h
        ctx.strokeStyle = 'rgba(6, 182, 212, 0.22)';
        ctx.lineWidth = rt.width + 5;
        ctx.beginPath();
        ctx.moveTo(u.x, u.y);
        ctx.lineTo(v.x, v.y);
        ctx.stroke();
      }

      if (isHovered || isSelected) {
        ctx.strokeStyle = isSelected ? 'rgba(250, 204, 21, 0.55)' : 'rgba(255, 255, 255, 0.32)';
        ctx.lineWidth = rt.width + 6;
        ctx.beginPath();
        ctx.moveTo(u.x, u.y);
        ctx.lineTo(v.x, v.y);
        ctx.stroke();
      }

      ctx.strokeStyle = rt.color;
      ctx.lineWidth = rt.width;
      ctx.beginPath();
      ctx.moveTo(u.x, u.y);
      ctx.lineTo(v.x, v.y);
      ctx.stroke();

      // Nhãn thời gian (phút) giữa đoạn đường
      if (this.showEdgeLabels && this.camera.zoom >= 0.55) {
        const mx = (u.x + v.x) * 0.5;
        const my = (u.y + v.y) * 0.5;
        const text = `${e.timeMin.toFixed(1)}p`;
        ctx.font = '600 10.5px ui-monospace, SFMono-Regular, monospace';
        const tw = ctx.measureText(text).width + 10;
        ctx.fillStyle = 'rgba(11, 17, 30, 0.85)';
        ctx.strokeStyle = e.typeName === 'highway' ? 'rgba(6, 182, 212, 0.45)' : 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = 1;
        this._roundRect(ctx, mx - tw * 0.5, my - 9, tw, 18, 5);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = e.typeName === 'highway' ? '#67e8f9' : '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, mx, my + 0.5);
      }

      ctx.restore();
    }
  }

  _drawShortestPathHighlight(ctx, nowMs) {
    const path = this.state.highlightedPath;
    const g = this.state.graph;
    if (!path || !path.nodes || path.nodes.length < 2) return;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.35)';
    ctx.lineWidth = 11;
    ctx.beginPath();
    path.nodes.forEach((nid, i) => {
      const n = g.nodes.get(nid);
      if (!n) return;
      if (i === 0) ctx.moveTo(n.x, n.y);
      else ctx.lineTo(n.x, n.y);
    });
    ctx.stroke();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 8]);
    ctx.lineDashOffset = -(nowMs * 0.045);
    ctx.beginPath();
    path.nodes.forEach((nid, i) => {
      const n = g.nodes.get(nid);
      if (!n) return;
      if (i === 0) ctx.moveTo(n.x, n.y);
      else ctx.lineTo(n.x, n.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Mũi tên chỉ hướng dọc đường đi ngắn nhất
    for (let i = 0; i + 1 < path.nodes.length; i++) {
      const a = g.nodes.get(path.nodes[i]);
      const b = g.nodes.get(path.nodes[i + 1]);
      if (a && b) this._drawArrowHead(ctx, a, b, '#facc15', 7);
    }
    ctx.restore();
  }

  _drawActiveDispatchRoutes(ctx, nowMs) {
    const g = this.state.graph;
    ctx.save();
    for (const v of this.state.vehicles) {
      if (v.status === VEHICLE_STATUS.EN_ROUTE && v.outboundRoute?.nodes?.length >= 2) {
        ctx.strokeStyle = 'rgba(249, 115, 22, 0.65)';
        ctx.lineWidth = 3.5;
        ctx.setLineDash([8, 6]);
        ctx.lineDashOffset = -(nowMs * 0.04);
        ctx.beginPath();
        v.outboundRoute.nodes.forEach((nid, i) => {
          const n = g.nodes.get(nid);
          if (!n) return;
          if (i === 0) ctx.moveTo(n.x, n.y);
          else ctx.lineTo(n.x, n.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Tuyến chạy về trạm RTB: đường nét đứt chuyển động màu xanh ngọc (#10b981) + mũi tên chỉ hướng
      if (v.status === VEHICLE_STATUS.RETURNING_TO_BASE && v.returnRoute?.nodes?.length >= 2) {
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.28)';
        ctx.lineWidth = 9;
        ctx.beginPath();
        v.returnRoute.nodes.forEach((nid, i) => {
          const n = g.nodes.get(nid);
          if (!n) return;
          if (i === 0) ctx.moveTo(n.x, n.y);
          else ctx.lineTo(n.x, n.y);
        });
        ctx.stroke();

        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 3.5;
        ctx.setLineDash([10, 7]);
        ctx.lineDashOffset = -(nowMs * 0.05);
        ctx.beginPath();
        v.returnRoute.nodes.forEach((nid, i) => {
          const n = g.nodes.get(nid);
          if (!n) return;
          if (i === 0) ctx.moveTo(n.x, n.y);
          else ctx.lineTo(n.x, n.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        for (let i = 0; i + 1 < v.returnRoute.nodes.length; i++) {
          const a = g.nodes.get(v.returnRoute.nodes[i]);
          const b = g.nodes.get(v.returnRoute.nodes[i + 1]);
          if (a && b) this._drawArrowHead(ctx, a, b, '#10b981', 7.5);
        }
      }
    }
    ctx.restore();
  }

  _drawArrowHead(ctx, a, b, color, size = 7) {
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(ang);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(size, 0);
    ctx.lineTo(-size * 0.7, -size * 0.65);
    ctx.lineTo(-size * 0.35, 0);
    ctx.lineTo(-size * 0.7, size * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  _drawConnectPreview(ctx) {
    const cp = this.connectPreview;
    const rt = ROAD_TYPES[this.state.roadType] ?? ROAD_TYPES.main;
    ctx.save();
    ctx.strokeStyle = rt.color;
    ctx.lineWidth = rt.width;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(cp.fromNode.x, cp.fromNode.y);
    ctx.lineTo(cp.toPos.x, cp.toPos.y);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const pt of cp.intersections || []) {
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawConnectCursorHud(ctx) {
    const cp = this.connectPreview;
    const scr = this.camera.worldToScreen(cp.toPos.x, cp.toPos.y);
    const cuts = cp.intersections?.length ?? 0;
    const text = `${cp.lengthKm.toFixed(2)} km · ${cp.timeMin.toFixed(1)} phút${cuts > 0 ? ` · ✂️ ${cuts} điểm cắt` : ''}`;
    ctx.save();
    ctx.font = '600 12px Inter, system-ui, sans-serif';
    const w = ctx.measureText(text).width + 18;
    const bx = Math.min(this.camera.cssWidth - w - 10, scr.x + 16);
    const by = Math.max(10, scr.y - 34);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.94)';
    ctx.strokeStyle = cuts > 0 ? '#facc15' : '#38bdf8';
    ctx.lineWidth = 1.2;
    this._roundRect(ctx, bx, by, w, 26, 7);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#f8fafc';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, bx + 9, by + 13.5);
    ctx.restore();
  }

  _drawEdgeSnapPreview(ctx) {
    const { point } = this.edgeSnapPreview;
    ctx.save();
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.arc(point.x, point.y, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#facc15';
    ctx.beginPath();
    ctx.arc(point.x, point.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawYellowPulses(ctx, nowMs) {
    const duration = 1800;
    this.state.pulseEffects = this.state.pulseEffects.filter((p) => nowMs - p.createdAt < duration);
    for (const p of this.state.pulseEffects) {
      const t = (nowMs - p.createdAt) / duration;
      const radius = 10 + t * 28;
      const alpha = Math.max(0, 1 - t);
      ctx.save();
      ctx.strokeStyle = `rgba(250, 204, 21, ${alpha})`;
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawNodes(ctx, nowMs) {
    const g = this.state.graph;
    for (const n of g.nodes.values()) {
      const st = this.state.getStation(n.id);
      const acc = this.state.getAccident(n.id);
      const isSelected = this.state.selectedNodeIds.has(n.id);
      const isConnectSrc = this.state.connectSourceId === n.id;
      const isPathEnd = this.state.pathStartId === n.id || this.state.pathEndId === n.id;
      const isHovered = this.hoverNodeId === n.id;

      ctx.save();

      // Vòng sáng báo động điểm bị thương
      if (acc) {
        const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);
        ctx.fillStyle = `rgba(239, 68, 68, ${0.15 + pulse * 0.16})`;
        ctx.beginPath();
        ctx.arc(n.x, n.y, 21 + pulse * 5, 0, Math.PI * 2);
        ctx.fill();
      }

      // Vòng chọn hoặc kết nối
      if (isSelected || isConnectSrc || isPathEnd || isHovered) {
        ctx.strokeStyle = isConnectSrc ? '#22d3ee' : isPathEnd ? '#facc15' : '#38bdf8';
        ctx.lineWidth = isSelected ? 2.8 : 2;
        ctx.beginPath();
        ctx.arc(n.x, n.y, st ? 19 : 15, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (st) {
        // Đỉnh là Trạm cứu thương (nền xanh dương/ngọc + chữ thập y tế + mã Sx)
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(n.x, n.y, 14.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Chữ thập y tế
        ctx.fillStyle = '#38bdf8';
        ctx.fillRect(n.x - 2, n.y - 6.5, 4, 13);
        ctx.fillRect(n.x - 6.5, n.y - 2, 13, 4);

        // Chấm xe túc trực ngay dưới trạm
        const idleHere = this.state.vehicles.filter(
          (v) => v.currentStationNode === n.id && v.status === VEHICLE_STATUS.IDLE
        ).length;
        const totalCap = st.capacity;
        const spacing = 8;
        const startDotX = n.x - ((totalCap - 1) * spacing) * 0.5;
        for (let k = 0; k < totalCap; k++) {
          ctx.fillStyle = k < idleHere ? '#10b981' : 'rgba(148, 163, 184, 0.35)';
          ctx.beginPath();
          ctx.arc(startDotX + k * spacing, n.y + 20, 3.1, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (n.isIntersection) {
        // Giao lộ tự tách (hình thoi nhỏ tinh tế viền vàng/cyan)
        ctx.fillStyle = acc ? '#dc2626' : '#0f172a';
        ctx.strokeStyle = acc ? '#fca5a5' : '#facc15';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(n.x, n.y - 9.5);
        ctx.lineTo(n.x + 9.5, n.y);
        ctx.lineTo(n.x, n.y + 9.5);
        ctx.lineTo(n.x - 9.5, n.y);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      } else {
        // Đỉnh giao lộ thường
        ctx.fillStyle = acc ? '#dc2626' : '#111827';
        ctx.strokeStyle = acc ? '#fca5a5' : '#94a3b8';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(n.x, n.y, 10, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Nhãn đỉnh (A, B, ..., I1, S1)
      ctx.font = '700 11px Inter, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      const labelText = st ? `${n.label} · S${st.number}` : n.label;
      const labelY = n.y - (st ? 18 : 13);
      ctx.fillStyle = 'rgba(7, 11, 20, 0.85)';
      const lw = ctx.measureText(labelText).width + 8;
      this._roundRect(ctx, n.x - lw * 0.5, labelY - 14, lw, 15, 4);
      ctx.fill();
      ctx.fillStyle = st ? '#7dd3fc' : n.isIntersection ? '#fde047' : '#f1f5f9';
      ctx.fillText(labelText, n.x, labelY - 1);

      // Thẻ số nạn nhân & trạng thái chờ đợt sau tại điểm bị thương
      if (acc) {
        const waiting = acc.waitingVictims ?? acc.victims;
        const rescued = acc.rescuedVictims ?? 0;
        const activeWait = this.state.simRunning && waiting > 0;
        const tag = activeWait
          ? `🩹 ${acc.victims} · ⏳ ${waiting} chờ đợt sau`
          : rescued > 0 && rescued === acc.victims
            ? `✔ Đã cứu ${acc.victims}/${acc.victims}`
            : `🩹 ${acc.victims} người`;

        ctx.font = '700 11px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(tag).width + 12;
        const tx = n.x - tw * 0.5;
        const ty = n.y + (st ? 26 : 15);
        ctx.fillStyle = activeWait ? 'rgba(180, 83, 9, 0.95)' : rescued === acc.victims ? 'rgba(6, 95, 70, 0.95)' : 'rgba(185, 28, 28, 0.94)';
        ctx.strokeStyle = activeWait ? '#fbbf24' : rescued === acc.victims ? '#34d399' : '#fca5a5';
        ctx.lineWidth = 1.2;
        this._roundRect(ctx, tx, ty, tw, 20, 6);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(tag, n.x, ty + 10.5);
      }

      ctx.restore();
    }
  }

  _drawVehicles(ctx, nowMs) {
    for (const v of this.state.vehicles) {
      if (v.status === VEHICLE_STATUS.IDLE || v.x === null || v.y === null) continue;

      ctx.save();
      ctx.translate(v.x, v.y);

      const isReturning = v.status === VEHICLE_STATUS.RETURNING_TO_BASE;
      const isOnScene = v.status === VEHICLE_STATUS.ON_SCENE;

      // Vòng tiến độ khi đang sơ cứu ON_SCENE
      if (isOnScene) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 17, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * (v.progress || 0));
        ctx.stroke();
      }

      // Thân xe cứu thương xoay theo hướng di chuyển
      ctx.save();
      ctx.rotate(v.heading || 0);
      ctx.fillStyle = isReturning ? '#065f46' : '#f8fafc';
      ctx.strokeStyle = isReturning ? '#10b981' : '#ef4444';
      ctx.lineWidth = 2;
      this._roundRect(ctx, -11, -7, 22, 14, 4);
      ctx.fill();
      ctx.stroke();

      // Đèn hiệu nhấp nháy
      const blink = Math.floor(nowMs / 160) % 2 === 0;
      ctx.fillStyle = isReturning ? '#34d399' : blink ? '#ef4444' : '#38bdf8';
      ctx.beginPath();
      ctx.arc(3, 0, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Nhãn xe theo đúng quy ước: AMB-xx👤 ↩ Sx khi RTB
      let badge = `${v.id}`;
      if (v.status === VEHICLE_STATUS.EN_ROUTE) {
        badge = `${v.id} → ${v.targetAccidentLabel ?? ''}`;
      } else if (v.status === VEHICLE_STATUS.ON_SCENE) {
        badge = `${v.id} 🩺 Sơ cứu`;
      } else if (isReturning) {
        badge = `${v.id}${v.carryingVictim ? '👤' : ''} ↩ ${v.returnStationCode ?? 'S?'}`;
      }

      ctx.font = '700 10.5px ui-monospace, SFMono-Regular, monospace';
      const bw = ctx.measureText(badge).width + 12;
      ctx.fillStyle = isReturning ? 'rgba(6, 78, 59, 0.95)' : 'rgba(15, 23, 42, 0.94)';
      ctx.strokeStyle = isReturning ? '#10b981' : '#f97316';
      ctx.lineWidth = 1.2;
      this._roundRect(ctx, -bw * 0.5, -28, bw, 18, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isReturning ? '#a7f3d0' : '#ffedd5';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(badge, 0, -18.5);

      ctx.restore();
    }
  }

  _drawMarquee(ctx, rect) {
    const x = Math.min(rect.x1, rect.x2);
    const y = Math.min(rect.y1, rect.y2);
    const w = Math.abs(rect.x2 - rect.x1);
    const h = Math.abs(rect.y2 - rect.y1);
    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([5, 4]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  _roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
