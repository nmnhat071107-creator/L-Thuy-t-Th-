// renderer.js — Bộ dựng hình Canvas 2D: Lưới tọa độ 100%, ảnh nền, đồ thị phẳng, lộ trình RTB & hoạt ảnh xe cứu thương

import {
  GRID_MINOR,
  GRID_MAJOR,
  MERGE_RADIUS,
  TJUNC_RADIUS,
  getRoadSpec,
  snapPointToGrid,
} from '../core/geometry.js';
import { findEdgeSnap, previewRoadPlanar } from '../core/planar_insert.js';
import { VEHICLE_STAGE, INCIDENT_STATUS } from '../core/dispatch.js';

const STATION_PALETTE = [
  '#22d3ee',
  '#10b981',
  '#a78bfa',
  '#fb923c',
  '#38bdf8',
];

export class CanvasRenderer {
  constructor(canvas, camera, bgManager) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.camera = camera;
    this.bgManager = bgManager;
  }

  render(state, nowMs = performance.now()) {
    const ctx = this.ctx;
    const cam = this.camera;
    const dpr = cam.dpr;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // 1) Nền radar tối sâu
    ctx.fillStyle = '#070b12';
    ctx.fillRect(0, 0, cam.viewportWidth, cam.viewportHeight);

    // Áp ma trận Camera cho không gian World
    ctx.save();
    ctx.translate(cam.offsetX, cam.offsetY);
    ctx.scale(cam.scale, cam.scale);

    // 2) Ảnh nền bản đồ thật (vẽ dưới lưới nhẹ hoặc trên nền tối để dễ căn khớp lưới)
    if (this.bgManager && this.bgManager.hasImage) {
      this.bgManager.draw(ctx, cam);
    }

    // 3) Lưới tọa độ 25px / 100px phủ kín 100% khung nhìn
    this._drawFullViewportGrid(ctx, cam);

    // 4a) Vùng đệm màu xanh bao quanh đường bên ngoài (cách tim đường 50px) nằm dưới các ô khép kín & đường
    this._drawOuterRoadBuffer(ctx, state);

    // 4b) Tô màu các vùng đa giác khép kín (3 sắc độ xanh lá #164229, #547D5B, #17522E) nằm dưới đường
    this._drawClosedFaces(ctx, state);

    // 4b) Vùng phục vụ Voronoi của các trạm (nếu bật)
    if (state.showVoronoi && state.placementResult && state.stations.length > 0) {
      this._drawVoronoiHalos(ctx, state);
    }

    // 5) Các đoạn đường của đồ thị phẳng (3 cấp đường + Cao tốc vàng kem #E8D69B + Nhãn tên đường Halo)
    this._drawEdges(ctx, cam, state);

    // 6) Đường đi ngắn nhất A -> B (Dijkstra)
    if (state.pathQuery.result && state.pathQuery.result.reachable) {
      this._drawShortestPathHighlight(ctx, cam, state.pathQuery.result, nowMs);
    }

    // 7) Tuyến điều phối đi (EN_ROUTE) & Tuyến chạy về trạm (RTB nét đứt xanh ngọc #10b981 + mũi tên)
    this._drawActiveVehicleRoutes(ctx, cam, state, nowMs);

    // 8) Xem trước thao tác chuột (Tách ngã ba <= 10px, Nối đường + Điểm cắt dự kiến)
    this._drawInteractivePreview(ctx, cam, state, nowMs);

    // 9) Đỉnh giao lộ, Trạm cứu thương & Điểm bị thương
    this._drawNodes(ctx, cam, state, nowMs);

    // 10) Hiệu ứng vòng sáng vàng thông báo tự tách / gộp giao điểm phẳng
    this._drawHighlightRings(ctx, cam, state, nowMs);

    // 11) Đội xe cứu thương chuyển động thời gian thực
    this._drawFleet(ctx, cam, state, nowMs);

    // 12) Khung quét chọn nhiều điểm (Shift + Kéo chuột)
    if (state.marquee) {
      this._drawMarquee(ctx, cam, state.marquee);
    }

    ctx.restore();

    // 13) Thanh thước tọa độ gọn nhẹ sát mép trên & trái khung nhìn + Tooltip cạnh
    this._drawScreenEdgeRulers(ctx, cam);
    if (state.hoveredEdgeId !== -1 && state.tool !== 'add_road') {
      this._drawHoveredEdgeTooltip(ctx, cam, state);
    }

    ctx.restore();
  }

  _drawFullViewportGrid(ctx, cam) {
    const b = cam.getWorldBounds();
    const inv = 1 / cam.scale;

    // Lưới phụ 25px (ẩn tự động nếu zoom quá nhỏ < 0.38 để không rối mắt)
    if (cam.scale >= 0.38) {
      const startMinorX = Math.floor(b.worldLeft / GRID_MINOR) * GRID_MINOR;
      const endMinorX = Math.ceil(b.worldRight / GRID_MINOR) * GRID_MINOR;
      const startMinorY = Math.floor(b.worldTop / GRID_MINOR) * GRID_MINOR;
      const endMinorY = Math.ceil(b.worldBottom / GRID_MINOR) * GRID_MINOR;

      const alphaMinor = Math.min(0.45, (cam.scale - 0.32) * 0.65);
      ctx.beginPath();
      ctx.strokeStyle = `rgba(30, 41, 59, ${alphaMinor.toFixed(3)})`;
      ctx.lineWidth = inv;

      for (let x = startMinorX; x <= endMinorX; x += GRID_MINOR) {
        if (x % GRID_MAJOR === 0) continue;
        ctx.moveTo(x, b.worldTop);
        ctx.lineTo(x, b.worldBottom);
      }
      for (let y = startMinorY; y <= endMinorY; y += GRID_MINOR) {
        if (y % GRID_MAJOR === 0) continue;
        ctx.moveTo(b.worldLeft, y);
        ctx.lineTo(b.worldRight, y);
      }
      ctx.stroke();
    }

    // Lưới chính 100px luôn phủ kín 100% ở mọi mức zoom
    const majorStep = cam.scale < 0.3 ? GRID_MAJOR * 2 : GRID_MAJOR;
    const startMajorX = Math.floor(b.worldLeft / majorStep) * majorStep;
    const endMajorX = Math.ceil(b.worldRight / majorStep) * majorStep;
    const startMajorY = Math.floor(b.worldTop / majorStep) * majorStep;
    const endMajorY = Math.ceil(b.worldBottom / majorStep) * majorStep;

    ctx.beginPath();
    ctx.strokeStyle = 'rgba(51, 65, 85, 0.42)';
    ctx.lineWidth = 1.15 * inv;
    for (let x = startMajorX; x <= endMajorX; x += majorStep) {
      ctx.moveTo(x, b.worldTop);
      ctx.lineTo(x, b.worldBottom);
    }
    for (let y = startMajorY; y <= endMajorY; y += majorStep) {
      ctx.moveTo(b.worldLeft, y);
      ctx.lineTo(b.worldRight, y);
    }
    ctx.stroke();

    // Trục gốc (0, 0) nhẹ nhàng để định hướng không gian
    if (b.worldLeft <= 0 && b.worldRight >= 0) {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 1.4 * inv;
      ctx.moveTo(0, b.worldTop);
      ctx.lineTo(0, b.worldBottom);
      ctx.stroke();
    }
    if (b.worldTop <= 0 && b.worldBottom >= 0) {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.lineWidth = 1.4 * inv;
      ctx.moveTo(b.worldLeft, 0);
      ctx.lineTo(b.worldRight, 0);
      ctx.stroke();
    }
  }

  _drawScreenEdgeRulers(ctx, cam) {
    const b = cam.getWorldBounds();
    const step = cam.scale < 0.45 ? 200 : 100;

    ctx.save();
    ctx.font = '10px "JetBrains Mono", Consolas, monospace';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.48)';

    const startX = Math.ceil(b.worldLeft / step) * step;
    for (let wx = startX; wx <= b.worldRight; wx += step) {
      const sx = wx * cam.scale + cam.offsetX;
      if (sx < 36 || sx > cam.viewportWidth - 24) continue;
      ctx.fillText(`${wx}`, sx + 3, 12);
    }

    const startY = Math.ceil(b.worldTop / step) * step;
    for (let wy = startY; wy <= b.worldBottom; wy += step) {
      const sy = wy * cam.scale + cam.offsetY;
      if (sy < 22 || sy > cam.viewportHeight - 36) continue;
      ctx.fillText(`${wy}`, 5, sy - 3);
    }
    ctx.restore();
  }

  _drawVoronoiHalos(ctx, state) {
    const assignment = state.placementResult.assignment;
    if (!assignment) return;

    const stationColorMap = new Map();
    state.stations.forEach((s, idx) => {
      stationColorMap.set(s.nodeId, STATION_PALETTE[idx % STATION_PALETTE.length]);
    });

    ctx.save();
    for (const n of state.graph.nodes.values()) {
      const info = assignment.get(n.id);
      if (!info || info.stationNodeId == null) continue;
      const color = stationColorMap.get(info.stationNodeId);
      if (!color) continue;

      const grad = ctx.createRadialGradient(n.x, n.y, 4, n.x, n.y, 58);
      grad.addColorStop(0, `${color}22`);
      grad.addColorStop(1, `${color}00`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(n.x, n.y, 58, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawOuterRoadBuffer(ctx, state) {
    if (!state.graph || state.graph.edges.size === 0) return;

    const hasBg = Boolean(this.bgManager && this.bgManager.hasImage);
    const bufferPx = 50; // Vùng xanh bao quanh bên ngoài cách đường 50px

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (hasBg) ctx.globalAlpha = 0.34;

    // Viền ngoài mảnh tạo ranh giới mượt cho vùng đệm 50px
    ctx.beginPath();
    for (const e of state.graph.edges.values()) {
      const a = state.graph.node(e.u);
      const b = state.graph.node(e.v);
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.strokeStyle = '#25573a';
    ctx.lineWidth = bufferPx * 2 + 3;
    ctx.stroke();

    // Lớp nền xanh lá đậm rêu dịu (#113521) bao quanh cách đường đúng 50px (không bị chồng mờ tại góc)
    ctx.strokeStyle = '#113521';
    ctx.lineWidth = bufferPx * 2;
    ctx.stroke();

    ctx.restore();
  }

  _drawClosedFaces(ctx, state) {
    const faces = state.getClosedFaces();
    if (!faces || faces.length === 0) return;

    const hasBg = Boolean(this.bgManager && this.bgManager.hasImage);
    ctx.save();
    ctx.globalAlpha = hasBg ? 0.36 : 1.0;
    for (const face of faces) {
      const pts = face.points;
      if (!pts || pts.length < 3) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fillStyle = face.color;
      ctx.fill();
    }
    ctx.restore();
  }

  _drawEdges(ctx, cam, state) {
    const inv = 1 / cam.scale;
    const widthScale = Math.min(1.25, Math.max(0.78, inv));
    const showTimePills = cam.scale >= 0.56;

    // Vẽ đường theo thứ tự phân cấp: local -> main -> highway (cao tốc nổi bật nhất phía trên)
    const edgesOrdered = [...state.graph.edges.values()].sort((e1, e2) => e1.type - e2.type);

    for (const e of edgesOrdered) {
      const a = state.graph.node(e.u);
      const b = state.graph.node(e.v);
      if (!a || !b) continue;

      const spec = getRoadSpec(e.typeName);
      const isHovered = e.id === state.hoveredEdgeId;
      const isSelected = e.id === state.selectedEdgeId;
      const baseW = spec.width * widthScale;

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Lớp phát sáng khi trỏ chuột / đang chọn / Cao tốc
      if (isSelected || isHovered) {
        ctx.beginPath();
        ctx.strokeStyle = isSelected ? 'rgba(34, 211, 238, 0.42)' : 'rgba(251, 191, 36, 0.36)';
        ctx.lineWidth = baseW + 6.5 * widthScale;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (spec.key === 'highway') {
        // Viền/đổ bóng ấm #B8A369 tách biệt tuyến cao tốc với nền tối & ô xanh lá
        ctx.beginPath();
        ctx.strokeStyle = spec.casingColor || '#B8A369';
        ctx.lineWidth = baseW + 2.6 * widthScale;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      } else if (spec.key === 'main') {
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.72)';
        ctx.lineWidth = baseW + 1.8 * widthScale;
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }

      // Thân đường chính
      ctx.beginPath();
      ctx.strokeStyle = isSelected ? '#22d3ee' : isHovered ? '#fbbf24' : spec.color;
      ctx.lineWidth = baseW;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      // Vạch tim đường mảnh ấm cho Cao tốc (#B8A369)
      if (spec.key === 'highway' && !isHovered && !isSelected) {
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(120, 96, 40, 0.45)';
        ctx.lineWidth = 1.0 * inv;
        ctx.setLineDash([7 * inv, 7 * inv]);
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Lớp nhãn tên đường (xoay dọc theo tuyến + viền halo đen) & thời gian di chuyển (phút)
    for (const e of edgesOrdered) {
      const a = state.graph.node(e.u);
      const b = state.graph.node(e.v);
      if (!a || !b) continue;

      const spec = getRoadSpec(e.typeName);
      const isHovered = e.id === state.hoveredEdgeId;
      const isSelected = e.id === state.selectedEdgeId;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const lenPx = Math.hypot(dx, dy) * cam.scale;
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5;

      // Góc xoay thuận mắt (tự động lật chiều nếu ngược)
      let angle = Math.atan2(dy, dx);
      if (angle > Math.PI * 0.5 || angle < -Math.PI * 0.5) {
        angle += Math.PI;
      }

      let drewRoadName = false;
      const roadName = (e.name || '').trim();
      if (roadName) {
        const minZoom = spec.key === 'highway' ? 0.35 : spec.key === 'main' ? 0.48 : 0.7;
        if (cam.scale >= minZoom) {
          const fontSize = spec.key === 'highway' ? 12.5 : spec.key === 'main' ? 11.5 : 11;
          ctx.save();
          ctx.translate(mx, my);
          ctx.rotate(angle);
          ctx.scale(inv, inv);
          ctx.font = `600 ${fontSize}px "Be Vietnam Pro", "Inter", system-ui, sans-serif`;
          const tw = ctx.measureText(roadName).width;
          if (lenPx >= tw + 16) {
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.lineJoin = 'round';
            ctx.miterLimit = 2;
            // Viền Halo tối đậm #111827 dày 3px giúp chữ trắng nổi bật tuyệt đối
            ctx.strokeStyle = '#111827';
            ctx.lineWidth = 3.2;
            ctx.strokeText(roadName, 0, -1);
            ctx.fillStyle = isSelected ? '#67e8f9' : '#F3F4F6';
            ctx.fillText(roadName, 0, -1);
            drewRoadName = true;
          }
          ctx.restore();
        }
      }

      // Nhãn thời gian di chuyển (phút) gọn nhẹ — dịch nhẹ xuống dưới tim đường nếu đang hiển thị tên đường
      if (showTimePills && lenPx >= (drewRoadName ? 72 : 48)) {
        const txt = `${e.timeMin.toFixed(1)}p`;
        ctx.save();
        ctx.translate(mx, my);
        if (drewRoadName) {
          ctx.rotate(angle);
          ctx.scale(inv, inv);
          ctx.translate(0, 13);
        } else {
          ctx.scale(inv, inv);
        }
        ctx.font = '600 9.5px "JetBrains Mono", Consolas, monospace';
        const tw = ctx.measureText(txt).width;
        const pw = tw + 7;
        const ph = 14;
        ctx.fillStyle = 'rgba(7, 11, 18, 0.82)';
        ctx.strokeStyle = isSelected ? '#22d3ee' : isHovered ? '#fbbf24' : 'rgba(51, 65, 85, 0.72)';
        ctx.lineWidth = 1;
        this._roundRect(ctx, -pw * 0.5, -ph * 0.5, pw, ph, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = spec.key === 'highway' ? '#E8D69B' : '#cbd5e1';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, 0, 0.5);
        ctx.restore();
      }
    }
  }

  _drawShortestPathHighlight(ctx, cam, pathRes, nowMs) {
    if (!pathRes.path || pathRes.path.length < 2) return;
    const inv = 1 / cam.scale;

    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    // Vầng hào quang vàng hổ phách
    ctx.beginPath();
    for (let i = 0; i < pathRes.path.length; i++) {
      const p = pathRes.path[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.32)';
    ctx.lineWidth = 11 * inv;
    ctx.stroke();

    // Đường nét đứt chuyển động chỉ chiều A -> B
    ctx.beginPath();
    for (let i = 0; i < pathRes.path.length; i++) {
      const p = pathRes.path[i];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3.6 * inv;
    ctx.setLineDash([10 * inv, 6 * inv]);
    ctx.lineDashOffset = -((nowMs * 0.035) % 32) * inv;
    ctx.stroke();
    ctx.restore();
  }

  _drawActiveVehicleRoutes(ctx, cam, state, nowMs) {
    const inv = 1 / cam.scale;

    for (const veh of state.fleet) {
      if (!veh.activeRoute || !veh.activeRoute.legs || veh.activeRoute.legs.length === 0) continue;

      if (veh.stage === VEHICLE_STAGE.EN_ROUTE) {
        ctx.save();
        ctx.beginPath();
        const legs = veh.activeRoute.legs;
        ctx.moveTo(legs[0].fromPos.x, legs[0].fromPos.y);
        for (const lg of legs) ctx.lineTo(lg.toPos.x, lg.toPos.y);
        ctx.strokeStyle = 'rgba(244, 63, 94, 0.24)';
        ctx.lineWidth = 7 * inv;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.strokeStyle = '#fb7185';
        ctx.lineWidth = 2.4 * inv;
        ctx.setLineDash([8 * inv, 6 * inv]);
        ctx.lineDashOffset = -((nowMs * 0.045) % 28) * inv;
        ctx.stroke();
        ctx.restore();
      } else if (
        veh.stage === VEHICLE_STAGE.DELIVERING_TO_NEAREST ||
        veh.stage === VEHICLE_STAGE.RETURNING_TO_HOME
      ) {
        // Chặng 1 (DELIVERING_TO_NEAREST): nét đứt chuyển động màu xanh ngọc (#10b981)
        // Chặng 2 (RETURNING_TO_HOME): nét đứt chuyển động màu xanh dương (#38bdf8)
        const isLeg2 = veh.stage === VEHICLE_STAGE.RETURNING_TO_HOME;
        const strokeHex = isLeg2 ? '#38bdf8' : '#10b981';
        const glowRgba = isLeg2 ? 'rgba(56, 189, 248, 0.25)' : 'rgba(16, 185, 129, 0.25)';

        const legs = veh.activeRoute.legs;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(legs[0].fromPos.x, legs[0].fromPos.y);
        for (const lg of legs) ctx.lineTo(lg.toPos.x, lg.toPos.y);
        ctx.strokeStyle = glowRgba;
        ctx.lineWidth = 8 * inv;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.strokeStyle = strokeHex;
        ctx.lineWidth = 2.8 * inv;
        ctx.setLineDash([9 * inv, 6 * inv]);
        ctx.lineDashOffset = -((nowMs * 0.05) % 30) * inv;
        ctx.stroke();
        ctx.setLineDash([]);

        // Mũi tên chỉ hướng dọc theo từng chặng hồi trạm
        ctx.fillStyle = strokeHex;
        for (const lg of legs) {
          const dx = lg.toPos.x - lg.fromPos.x;
          const dy = lg.toPos.y - lg.fromPos.y;
          const segLen = Math.hypot(dx, dy);
          if (segLen < 28 * inv) continue;
          const ang = Math.atan2(dy, dx);
          const midX = lg.fromPos.x + dx * 0.55;
          const midY = lg.fromPos.y + dy * 0.55;

          ctx.save();
          ctx.translate(midX, midY);
          ctx.rotate(ang);
          const sz = 5.5 * inv;
          ctx.beginPath();
          ctx.moveTo(sz, 0);
          ctx.lineTo(-sz * 0.9, -sz * 0.72);
          ctx.lineTo(-sz * 0.45, 0);
          ctx.lineTo(-sz * 0.9, sz * 0.72);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.restore();
      }
    }
  }

  _drawInteractivePreview(ctx, cam, state) {
    if (!state.cursorInside) return;
    const inv = 1 / cam.scale;

    let targetPos = { ...state.cursorWorld };
    if (state.snapGrid) {
      targetPos = snapPointToGrid(targetPos.x, targetPos.y, GRID_MINOR);
    }

    // Kiểm tra bắt ngã ba <= 10px cho chế độ Thêm điểm (N) và Nối đường (E)
    if (state.tool === 'add_node' || state.tool === 'add_road') {
      const nearNode = state.graph.findNodeNear(state.cursorWorld, MERGE_RADIUS);
      let edgeSnap = null;
      if (nearNode === -1 && state.autoSplit) {
        edgeSnap = findEdgeSnap(state.graph, state.cursorWorld, TJUNC_RADIUS, MERGE_RADIUS);
        if (edgeSnap.hit) {
          targetPos = edgeSnap.point;
        }
      } else if (nearNode !== -1) {
        const nn = state.graph.node(nearNode);
        targetPos = { x: nn.x, y: nn.y };
      }

      // Hiển thị điểm bắt ngã ba vuông góc
      if (edgeSnap && edgeSnap.hit) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(edgeSnap.point.x, edgeSnap.point.y, 7 * inv, 0, Math.PI * 2);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 2 * inv;
        ctx.stroke();
        ctx.fillStyle = 'rgba(251, 191, 36, 0.3)';
        ctx.fill();

        ctx.translate(edgeSnap.point.x, edgeSnap.point.y - 16 * inv);
        ctx.scale(inv, inv);
        this._drawTagPill(ctx, '✂️ Tách ngã ba', '#fbbf24', '#0f172a');
        ctx.restore();
      } else if (state.tool === 'add_node' && nearNode === -1) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(targetPos.x, targetPos.y, 5.5 * inv, 0, Math.PI * 2);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.6 * inv;
        ctx.setLineDash([3 * inv, 3 * inv]);
        ctx.stroke();
        ctx.restore();
      }

      // Xem trước đoạn đường đang nối từ roadStartNodeId -> con trỏ
      if (state.tool === 'add_road' && state.roadStartNodeId !== -1 && state.graph.hasNode(state.roadStartNodeId)) {
        const startNode = state.graph.node(state.roadStartNodeId);
        const preview = previewRoadPlanar(
          state.graph,
          state.roadStartNodeId,
          targetPos,
          nearNode,
          state.roadType,
          { autoSplit: state.autoSplit, mergeRadius: MERGE_RADIUS }
        );

        if (preview) {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(startNode.x, startNode.y);
          ctx.lineTo(targetPos.x, targetPos.y);
          ctx.strokeStyle = preview.blockedReason ? '#ef4444' : preview.roadSpec.color;
          ctx.lineWidth = preview.roadSpec.width * inv;
          ctx.setLineDash([7 * inv, 5 * inv]);
          ctx.stroke();
          ctx.setLineDash([]);

          // Vẽ các điểm cắt phẳng dự kiến ngay trên đường kéo
          for (const cut of preview.cuts) {
            ctx.beginPath();
            ctx.arc(cut.x, cut.y, 6.5 * inv, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(251, 191, 36, 0.32)';
            ctx.fill();
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 2 * inv;
            ctx.stroke();
          }

          // Nhãn thông tin xem trước ngay trên con trỏ
          ctx.translate(targetPos.x + 14 * inv, targetPos.y - 14 * inv);
          ctx.scale(inv, inv);
          let label = `${preview.lengthKm.toFixed(2)} km · ${preview.timeMin.toFixed(2)} phút`;
          if (preview.cuts.length > 0) label += ` · ✂️ ${preview.cuts.length} giao điểm`;
          if (preview.blockedReason) label = `⚠ ${preview.blockedReason}`;
          this._drawTagPill(
            ctx,
            label,
            preview.blockedReason ? '#fca5a5' : '#e2e8f0',
            'rgba(15, 23, 42, 0.92)',
            preview.blockedReason ? '#ef4444' : preview.roadSpec.color
          );
          ctx.restore();
        }
      }
    }
  }

  _drawNodes(ctx, cam, state, nowMs) {
    const inv = 1 / cam.scale;
    const pulse = (Math.sin(nowMs * 0.0055) + 1) * 0.5;

    for (const n of state.graph.nodes.values()) {
      const isSelected = state.selectedNodeIds.has(n.id);
      const isHovered = state.hoveredNodeId === n.id;
      const isRoadStart = state.roadStartNodeId === n.id;
      const isPathA = state.pathQuery.sourceId === n.id;
      const isPathB = state.pathQuery.targetId === n.id;
      const station = state.getStation(n.id);
      const accident = state.getAccident(n.id);

      // 1) Vòng cảnh báo tại điểm sự cố: ACTIVE -> radar đỏ nhấp nháy; RESOLVED -> vòng tĩnh xanh lá nhẹ
      if (accident) {
        const isResolved = accident.status === INCIDENT_STATUS.RESOLVED;
        ctx.save();
        if (isResolved) {
          ctx.beginPath();
          ctx.arc(n.x, n.y, 15 * inv, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(16, 185, 129, 0.55)';
          ctx.lineWidth = 1.6 * inv;
          ctx.stroke();
        } else {
          const waveR = (14 + pulse * 14) * inv;
          ctx.beginPath();
          ctx.arc(n.x, n.y, waveR, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(244, 63, 94, ${(0.28 * (1 - pulse * 0.65)).toFixed(3)})`;
          ctx.fill();
          ctx.strokeStyle = `rgba(244, 63, 94, ${(0.75 * (1 - pulse * 0.5)).toFixed(3)})`;
          ctx.lineWidth = 1.5 * inv;
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2) Vòng chọn / hover / đầu mút A->B
      if (isSelected || isHovered || isRoadStart || isPathA || isPathB) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(n.x, n.y, 13 * inv, 0, Math.PI * 2);
        ctx.strokeStyle = isRoadStart
          ? '#22d3ee'
          : isPathA || isPathB
          ? '#fbbf24'
          : isSelected
          ? '#38bdf8'
          : 'rgba(148, 163, 184, 0.7)';
        ctx.lineWidth = 2.2 * inv;
        ctx.stroke();
        ctx.restore();
      }

      // 3) Vẽ biểu tượng đỉnh (Trạm / Tai nạn / Giao lộ phẳng I_k / Đỉnh thường)
      if (station) {
        const sz = 10.5 * inv;
        ctx.save();
        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = '#10b981';
        ctx.lineWidth = 2.4 * inv;
        this._roundRect(ctx, n.x - sz, n.y - sz, sz * 2, sz * 2, 4 * inv);
        ctx.fill();
        ctx.stroke();

        // Chữ thập y tế xanh ngọc trong trạm
        ctx.fillStyle = '#10b981';
        const arm = 5.2 * inv;
        const thick = 2.2 * inv;
        ctx.fillRect(n.x - arm, n.y - thick * 0.5, arm * 2, thick);
        ctx.fillRect(n.x - thick * 0.5, n.y - arm, thick, arm * 2);

        // Chấm đèn báo biên chế xe ngay dưới trạm (sáng = sẵn sàng, mờ = đang xuất kích)
        const dotGap = 5.5 * inv;
        const startDotX = n.x - ((station.capacity - 1) * dotGap) * 0.5;
        for (let i = 0; i < station.capacity; i++) {
          ctx.beginPath();
          ctx.arc(startDotX + i * dotGap, n.y + sz + 4.5 * inv, 2.1 * inv, 0, Math.PI * 2);
          ctx.fillStyle = i < station.available ? '#10b981' : 'rgba(100, 116, 139, 0.45)';
          ctx.fill();
        }
        ctx.restore();
      } else if (accident) {
        const isResolved = accident.status === INCIDENT_STATUS.RESOLVED;
        const r = 8.5 * inv;
        ctx.save();
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = isResolved ? '#047857' : '#be123c';
        ctx.fill();
        ctx.strokeStyle = isResolved ? '#6ee7b7' : '#fda4af';
        ctx.lineWidth = 2 * inv;
        ctx.stroke();
        ctx.restore();
      } else if (n.isIntersection) {
        // Đỉnh giao lộ phẳng tự sinh (I1, I2...): lõi vàng nhạt + viền đứt
        const r = 5.5 * inv;
        ctx.save();
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#1e293b';
        ctx.fill();
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 1.6 * inv;
        ctx.setLineDash([2.5 * inv, 2 * inv]);
        ctx.stroke();
        ctx.restore();
      } else {
        const r = 6.2 * inv;
        ctx.save();
        ctx.beginPath();
        ctx.arc(n.x, n.y, r, 0, Math.PI * 2);
        ctx.fillStyle = isSelected ? '#0284c7' : '#1e293b';
        ctx.fill();
        ctx.strokeStyle = isSelected ? '#7dd3fc' : '#94a3b8';
        ctx.lineWidth = 1.8 * inv;
        ctx.stroke();
        ctx.restore();
      }

      // 4) Nhãn tên đỉnh & Badge Trạm / Nạn nhân / Chờ xe đợt sau
      if (cam.scale >= 0.35) {
        ctx.save();
        ctx.translate(n.x, n.y);
        ctx.scale(inv, inv);

        // Nhãn đỉnh
        const topLabel = station ? `S${station.number} · ${n.label}` : n.label;
        ctx.font = station ? '700 11px "Be Vietnam Pro", Inter, sans-serif' : '600 10.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';

        const yOffset = station ? -14 : accident ? -12 : -9;
        ctx.strokeStyle = 'rgba(7, 11, 18, 0.92)';
        ctx.lineWidth = 3.2;
        ctx.strokeText(topLabel, 0, yOffset);
        ctx.fillStyle = station ? '#34d399' : n.isIntersection ? '#fde047' : '#f1f5f9';
        ctx.fillText(topLabel, 0, yOffset);

        // Nhãn số người bị thương & trạng thái RESOLVED / Chờ xe đợt sau
        if (accident) {
          const isResolved = accident.status === INCIDENT_STATUS.RESOLVED;
          const rem = accident.remainingPatients;
          let accText = '';
          if (isResolved) {
            accText = `✅ Đã cứu ${accident.rescuedCount}/${accident.totalPatients}`;
          } else if (accident.rescuedCount > 0) {
            accText = `🩹 Cần cứu ${rem} (${accident.rescuedCount}/${accident.totalPatients})`;
          } else if (state.sim.running || accident.assignedCount > 0) {
            accText = `🩹 Còn ${rem}/${accident.totalPatients} người`;
          } else {
            accText = `🩹 ${accident.totalPatients} người bị thương`;
          }

          this._drawBadgeAt(
            ctx,
            0,
            19,
            accText,
            isResolved ? '#a7f3d0' : '#fecdd3',
            isResolved ? 'rgba(6, 78, 59, 0.92)' : 'rgba(136, 19, 55, 0.92)',
            isResolved ? '#10b981' : '#f43f5e'
          );

          if (!isResolved && state.sim.running && accident.waitingPatients > 0) {
            this._drawBadgeAt(
              ctx,
              0,
              38,
              `⏳ Chờ xe đợt sau: ${accident.waitingPatients}`,
              '#fef3c7',
              'rgba(120, 53, 15, 0.94)',
              '#f59e0b'
            );
          }
        }

        if (isPathA || isPathB) {
          this._drawBadgeAt(
            ctx,
            0,
            station ? -31 : -26,
            isPathA ? 'ĐIỂM ĐẦU A' : 'ĐIỂM ĐÍCH B',
            '#0f172a',
            '#fbbf24',
            '#fde68a'
          );
        }

        ctx.restore();
      }
    }
  }

  _drawHighlightRings(ctx, cam, state, nowMs) {
    if (state.highlightRings.length === 0) return;
    const inv = 1 / cam.scale;

    state.highlightRings = state.highlightRings.filter((r) => nowMs - r.bornAt < r.durationMs);
    for (const ring of state.highlightRings) {
      const t = (nowMs - ring.bornAt) / ring.durationMs;
      const ease = 1 - Math.pow(1 - t, 3);
      const radius = (8 + ease * 28) * inv;
      const alpha = Math.max(0, 1 - t);

      ctx.save();
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(251, 191, 36, ${(alpha * 0.95).toFixed(3)})`;
      ctx.lineWidth = 2.6 * inv;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(ring.x, ring.y, radius * 0.55, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(251, 191, 36, ${(alpha * 0.25).toFixed(3)})`;
      ctx.fill();
      ctx.restore();
    }
  }

  _drawFleet(ctx, cam, state, nowMs) {
    const inv = 1 / cam.scale;
    const flash = Math.floor(nowMs / 160) % 2 === 0;

    // Nhóm các xe đang chạy để tránh đè thân & nhãn nếu xuất phát cùng lúc trên 1 đoạn
    const activeVehicles = state.fleet.filter((v) => v.stage !== VEHICLE_STAGE.IDLE);
    const drawnScreenPositions = [];

    activeVehicles.forEach((veh, idx) => {
      const isLeg1Deliver = veh.stage === VEHICLE_STAGE.DELIVERING_TO_NEAREST;
      const isLeg2Home = veh.stage === VEHICLE_STAGE.RETURNING_TO_HOME;
      const isOnScene = veh.stage === VEHICLE_STAGE.ON_SCENE;

      // Độ lệch vuông góc nhỏ nếu 2 xe đi sát nhau cùng tọa độ để thấy rõ từng chiếc
      let drawX = veh.x;
      let drawY = veh.y;
      let overlapOrder = 0;
      for (let j = 0; j < drawnScreenPositions.length; j++) {
        const other = drawnScreenPositions[j];
        if (Math.hypot(other.x - drawX, other.y - drawY) < 26 * inv) {
          overlapOrder += 1;
          const side = overlapOrder % 2 === 1 ? 1 : -1;
          const mult = Math.ceil(overlapOrder / 2);
          drawX += Math.cos(veh.angle + Math.PI * 0.5) * 10 * mult * side * inv;
          drawY += Math.sin(veh.angle + Math.PI * 0.5) * 10 * mult * side * inv;
        }
      }
      drawnScreenPositions.push({ x: drawX, y: drawY });

      ctx.save();
      ctx.translate(drawX, drawY);

      // Vòng tiến trình sơ cứu tại hiện trường (ON_SCENE)
      if (isOnScene) {
        const progress = Math.min(1, veh.onSceneElapsedMin / 0.35);
        ctx.beginPath();
        ctx.arc(0, 0, 15 * inv, -Math.PI * 0.5, -Math.PI * 0.5 + Math.PI * 2 * progress);
        ctx.strokeStyle = veh.readyForRTB ? '#10b981' : '#fbbf24';
        ctx.lineWidth = 2.8 * inv;
        ctx.stroke();
      }

      // Thân xe cứu thương xoay theo góc di chuyển
      ctx.save();
      ctx.rotate(veh.angle);
      const w = 18 * inv;
      const h = 10.5 * inv;

      ctx.fillStyle = isLeg1Deliver ? '#ecfdf5' : isLeg2Home ? '#e0f2fe' : '#f8fafc';
      ctx.strokeStyle = isLeg1Deliver ? '#10b981' : isLeg2Home ? '#38bdf8' : '#ef4444';
      ctx.lineWidth = 1.8 * inv;
      this._roundRect(ctx, -w * 0.5, -h * 0.5, w, h, 3 * inv);
      ctx.fill();
      ctx.stroke();

      // Kính chắn gió phía trước
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(w * 0.16, -h * 0.34, w * 0.24, h * 0.68);

      // Đèn còi cấp cứu nhấp nháy xanh - đỏ
      ctx.fillStyle = flash ? '#ef4444' : '#38bdf8';
      ctx.fillRect(-w * 0.12, -h * 0.38, w * 0.18, h * 0.34);
      ctx.fillStyle = flash ? '#38bdf8' : '#ef4444';
      ctx.fillRect(-w * 0.12, h * 0.04, w * 0.18, h * 0.34);
      ctx.restore();

      // Nhãn xe nổi phía trên: chuẩn "AMB-xx👤 ↩ Sx" khi chạy về trạm!
      ctx.scale(inv, inv);
      let tagText = '';
      let borderCol = '#38bdf8';
      let textCol = '#f8fafc';

      if (isLeg1Deliver) {
        const personIcon = veh.carryingVictim ? '👤' : '';
        tagText = veh.isTwoLegNearest
          ? `${veh.id}${personIcon} ↩ Trạm gần nhất ${veh.deliverStationCode}`
          : `${veh.id}${personIcon} ↩ ${veh.deliverStationCode}`;
        borderCol = '#10b981';
        textCol = '#a7f3d0';
      } else if (isLeg2Home) {
        tagText = `${veh.id} ↩ Về trạm gốc ${veh.returnStationCode}`;
        borderCol = '#38bdf8';
        textCol = '#bae6fd';
      } else if (isOnScene) {
        tagText = veh.readyForRTB ? `${veh.id}👤 · Chờ RTB` : `${veh.id} · Sơ cứu`;
        borderCol = '#f59e0b';
        textCol = '#fde68a';
      } else {
        const waveTag = veh.wave >= 2 ? ` [Đợt ${veh.wave}]` : '';
        tagText = `${veh.id} → ${veh.targetAccidentLabel}${waveTag}`;
        borderCol = '#fb7185';
        textCol = '#ffe4e6';
      }

      const badgeY = overlapOrder % 2 === 1 ? 18 : -17;
      this._drawBadgeAt(ctx, 0, badgeY, tagText, textCol, 'rgba(7, 11, 18, 0.9)', borderCol);
      ctx.restore();
    });
  }

  _drawMarquee(ctx, cam, mq) {
    const inv = 1 / cam.scale;
    const x = Math.min(mq.x1, mq.x2);
    const y = Math.min(mq.y1, mq.y2);
    const w = Math.abs(mq.x2 - mq.x1);
    const h = Math.abs(mq.y2 - mq.y1);

    ctx.save();
    ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.4 * inv;
    ctx.setLineDash([5 * inv, 4 * inv]);
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  _drawHoveredEdgeTooltip(ctx, cam, state) {
    const e = state.graph.edge(state.hoveredEdgeId);
    if (!e) return;
    const u = state.graph.node(e.u);
    const v = state.graph.node(e.v);
    if (!u || !v) return;

    const spec = getRoadSpec(e.typeName);
    const midScreen = cam.worldToScreen((u.x + v.x) * 0.5, (u.y + v.y) * 0.5);
    const text = `${u.label} – ${v.label} · ${spec.labelVi} (${e.speedKmh} km/h) · ${e.lengthKm.toFixed(2)} km · ${e.timeMin.toFixed(2)} phút`;

    ctx.save();
    ctx.translate(midScreen.x, midScreen.y - 22);
    this._drawTagPill(ctx, text, '#f8fafc', 'rgba(15, 23, 42, 0.95)', spec.color);
    ctx.restore();
  }

  _drawTagPill(ctx, text, textColor, bgColor, borderColor = 'rgba(148, 163, 184, 0.4)') {
    ctx.font = '600 11px "Be Vietnam Pro", Inter, sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 14;
    const ph = 22;
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.2;
    this._roundRect(ctx, 0, -ph * 0.5, pw, ph, 6);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 7, 0.5);
  }

  _drawBadgeAt(ctx, cx, cy, text, textColor, bgColor, borderColor) {
    ctx.font = '600 10.5px "Be Vietnam Pro", Inter, sans-serif';
    const tw = ctx.measureText(text).width;
    const pw = tw + 12;
    const ph = 18;
    ctx.fillStyle = bgColor;
    ctx.strokeStyle = borderColor;
    ctx.lineWidth = 1.1;
    this._roundRect(ctx, cx - pw * 0.5, cy - ph * 0.5, pw, ph, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 0.5);
  }

  _roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  }
}
