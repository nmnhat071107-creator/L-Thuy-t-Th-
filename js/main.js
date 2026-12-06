// main.js — Điểm khởi chạy ứng dụng AMBULANCE-SIM, vòng lặp requestAnimationFrame & xử lý sự kiện tương tác

import {
  GRID_MINOR,
  MERGE_RADIUS,
  TJUNC_RADIUS,
  closestPointOnSegment,
  snapPointToGrid,
} from './core/geometry.js';
import { shortestPath } from './core/shortest_path.js';
import { tickSimulationFrame, MAX_ACTIVE_PATIENTS_PER_BATCH } from './core/dispatch.js';
import { AppState } from './state.js';
import { Camera } from './canvas/camera.js';
import { BackgroundMapManager } from './canvas/bg_image.js';
import { CanvasRenderer } from './canvas/renderer.js';
import { ToolbarUI } from './ui/toolbar.js';
import { PanelsUI } from './ui/panels.js';

// Hệ số thời gian mô phỏng: 1 giây thực = 0.55 phút mô phỏng ở tốc độ 1x (trực quan, mượt mà)
const SIM_MINUTES_PER_REAL_SEC = 0.55;

class AmbulanceSimApp {
  constructor() {
    this.canvas = document.getElementById('mapCanvas');
    this.viewport = document.getElementById('mapViewport');
    this.state = new AppState();

    this.camera = new Camera(this.canvas, () => this._updateZoomHud());
    this.bgManager = new BackgroundMapManager(() => {});
    this.renderer = new CanvasRenderer(this.canvas, this.camera, this.bgManager);

    const uiCallbacks = {
      onStateChanged: () => this.refreshUI(),
      setTool: (tool) => this.toolbar.setTool(tool),
      showToast: (msg, type = 'info') => this.showToast(msg, type),
      fitView: () => {
        this.camera.fitToNodes(this.state.graph.nodeList(), 95);
        this._updateZoomHud();
      },
    };

    this.toolbar = new ToolbarUI(this.state, uiCallbacks);
    this.panels = new PanelsUI(this.state, this.camera, this.bgManager, uiCallbacks);

    // Trạng thái thao tác chuột
    this.pointer = {
      isDown: false,
      mode: 'none', // pan | drag_nodes | marquee | drag_bg | click_candidate
      startScreen: { x: 0, y: 0 },
      lastScreen: { x: 0, y: 0 },
      startWorld: { x: 0, y: 0 },
      moved: false,
      undoSavedForDrag: false,
      hitNodeId: -1,
      spacePressed: false,
    };

    this._bindCanvasEvents();
    this._bindKeyboardShortcuts();
    this._bindDragDropImage();
    this._bindZoomButtons();

    // Khởi tạo dữ liệu mẫu ban đầu và căn khớp khung nhìn
    this.state.loadDemoScenario(true);
    requestAnimationFrame(() => {
      this.camera.fitToNodes(this.state.graph.nodeList(), 95);
      this._updateZoomHud();
      this.refreshUI();
    });

    this.lastFrameMs = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  refreshUI() {
    this.toolbar.sync();
    this.panels.syncAll();
    this._updateCursorStyle();
  }

  showToast(message, type = 'info') {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const item = document.createElement('div');
    item.className = `toast-item toast-${type}`;
    item.textContent = message;
    container.appendChild(item);
    setTimeout(() => {
      item.style.opacity = '0';
      item.style.transition = 'opacity 0.25s ease';
      setTimeout(() => item.remove(), 260);
    }, 2900);
  }

  _updateZoomHud() {
    const el = document.getElementById('lblZoomPct');
    if (el) el.textContent = `${Math.round(this.camera.scale * 100)}%`;
  }

  _updateCursorStyle() {
    if (this.pointer.spacePressed || this.pointer.mode === 'pan') {
      this.canvas.style.cursor = 'grabbing';
      return;
    }
    if (this.bgManager.hasImage && !this.bgManager.locked && this.state.tool === 'select') {
      this.canvas.style.cursor = 'move';
      return;
    }
    switch (this.state.tool) {
      case 'add_node':
      case 'add_road':
        this.canvas.style.cursor = 'crosshair';
        break;
      case 'delete':
        this.canvas.style.cursor = 'pointer';
        break;
      default:
        this.canvas.style.cursor = this.state.hoveredNodeId !== -1 ? 'pointer' : 'default';
    }
  }

  _getScreenCoords(ev) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ev.clientX - rect.left,
      y: ev.clientY - rect.top,
    };
  }

  _hitTestNode(worldPos) {
    const hitRadius = Math.max(11, 14 / this.camera.scale);
    return this.state.graph.findNodeNear(worldPos, hitRadius);
  }

  _hitTestEdge(worldPos) {
    const maxDist = Math.max(6, 9 / this.camera.scale);
    let bestId = -1;
    let bestD = maxDist;
    for (const e of this.state.graph.edges.values()) {
      const a = this.state.graph.node(e.u);
      const b = this.state.graph.node(e.v);
      if (!a || !b) continue;
      const cp = closestPointOnSegment(a, b, worldPos);
      if (cp.dist <= bestD) {
        bestD = cp.dist;
        bestId = e.id;
      }
    }
    return bestId;
  }

  _bindZoomButtons() {
    document.getElementById('btnZoomIn')?.addEventListener('click', () => {
      this.camera.zoomAt(this.camera.viewportWidth * 0.5, this.camera.viewportHeight * 0.5, 1.22);
      this._updateZoomHud();
    });
    document.getElementById('btnZoomOut')?.addEventListener('click', () => {
      this.camera.zoomAt(this.camera.viewportWidth * 0.5, this.camera.viewportHeight * 0.5, 1 / 1.22);
      this._updateZoomHud();
    });
  }

  _bindCanvasEvents() {
    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.state.tool === 'add_road' && this.state.roadStartNodeId !== -1) {
        this.state.roadStartNodeId = -1;
        this.refreshUI();
      }
    });

    this.canvas.addEventListener(
      'wheel',
      (ev) => {
        ev.preventDefault();
        const scr = this._getScreenCoords(ev);
        const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
        this.camera.zoomAt(scr.x, scr.y, factor);
        this._updateZoomHud();
      },
      { passive: false }
    );

    this.canvas.addEventListener('pointerenter', () => {
      this.state.cursorInside = true;
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.state.cursorInside = false;
      this.state.hoveredNodeId = -1;
      this.state.hoveredEdgeId = -1;
    });

    this.canvas.addEventListener('pointerdown', (ev) => {
      const scr = this._getScreenCoords(ev);
      const wrld = this.camera.screenToWorld(scr.x, scr.y);

      this.pointer.isDown = true;
      this.pointer.startScreen = { ...scr };
      this.pointer.lastScreen = { ...scr };
      this.pointer.startWorld = { ...wrld };
      this.pointer.moved = false;
      this.pointer.undoSavedForDrag = false;
      this.canvas.setPointerCapture?.(ev.pointerId);

      // Chuột phải, chuột giữa, hoặc Space + Chuột trái => Pan camera
      if (ev.button === 2 || ev.button === 1 || this.pointer.spacePressed) {
        this.pointer.mode = 'pan';
        this._updateCursorStyle();
        return;
      }

      if (ev.button !== 0) return;

      const hitNode = this._hitTestNode(wrld);
      this.pointer.hitNodeId = hitNode;

      if (this.state.tool === 'select') {
        if (ev.shiftKey && hitNode === -1) {
          // Shift + Kéo chuột trên vùng trống -> Khung quét chọn nhiều điểm
          this.pointer.mode = 'marquee';
          this.state.marquee = { x1: wrld.x, y1: wrld.y, x2: wrld.x, y2: wrld.y };
          return;
        }

        if (hitNode !== -1) {
          this.state.selectedEdgeId = -1;
          if (ev.shiftKey) {
            if (this.state.selectedNodeIds.has(hitNode)) {
              this.state.selectedNodeIds.delete(hitNode);
            } else {
              this.state.selectedNodeIds.add(hitNode);
            }
          } else if (!this.state.selectedNodeIds.has(hitNode)) {
            this.state.selectedNodeIds.clear();
            this.state.selectedNodeIds.add(hitNode);
          }
          this.pointer.mode = 'drag_nodes';
          this.refreshUI();
          return;
        }

        // Bấm trực tiếp lên đoạn đường ở chế độ Chọn -> Mở thẻ đặt tên đường / đổi cấp đường
        const hitEdge = this._hitTestEdge(wrld);
        if (hitEdge !== -1) {
          this.state.selectedNodeIds.clear();
          this.state.selectedEdgeId = hitEdge;
          this.pointer.mode = 'edge_select';
          this.refreshUI();
          return;
        }

        if (this.state.selectedEdgeId !== -1) {
          this.state.selectedEdgeId = -1;
          this.refreshUI();
        }

        // Bấm vùng trống ở chế độ Chọn: nếu ảnh nền đang mở khóa thì kéo ảnh nền, ngược lại kéo Pan mượt
        if (this.bgManager.hasImage && !this.bgManager.locked) {
          this.pointer.mode = 'drag_bg';
        } else {
          this.pointer.mode = 'pan';
        }
        return;
      }

      this.pointer.mode = 'click_candidate';
    });

    this.canvas.addEventListener('pointermove', (ev) => {
      const scr = this._getScreenCoords(ev);
      const wrld = this.camera.screenToWorld(scr.x, scr.y);

      this.state.cursorWorld = wrld;
      this.state.cursorInside = true;

      const coordEl = document.getElementById('lblCursorXY');
      if (coordEl) {
        coordEl.textContent = `X: ${Math.round(wrld.x)} · Y: ${Math.round(wrld.y)}`;
      }

      if (!this.pointer.isDown) {
        this.state.hoveredNodeId = this._hitTestNode(wrld);
        this.state.hoveredEdgeId = this.state.hoveredNodeId === -1 ? this._hitTestEdge(wrld) : -1;
        this._updateCursorStyle();
        return;
      }

      const dxScr = scr.x - this.pointer.lastScreen.x;
      const dyScr = scr.y - this.pointer.lastScreen.y;
      if (Math.hypot(scr.x - this.pointer.startScreen.x, scr.y - this.pointer.startScreen.y) > 4) {
        this.pointer.moved = true;
      }

      if (this.pointer.mode === 'pan') {
        this.camera.panBy(dxScr, dyScr);
      } else if (this.pointer.mode === 'drag_bg') {
        this.bgManager.moveByWorld(dxScr / this.camera.scale, dyScr / this.camera.scale);
      } else if (this.pointer.mode === 'drag_nodes' && this.pointer.moved) {
        if (!this.pointer.undoSavedForDrag) {
          this.state.pushUndo();
          this.pointer.undoSavedForDrag = true;
        }
        const dwx = dxScr / this.camera.scale;
        const dwy = dyScr / this.camera.scale;
        for (const nid of this.state.selectedNodeIds) {
          const n = this.state.graph.node(nid);
          if (!n) continue;
          let nx = n.x + dwx;
          let ny = n.y + dwy;
          if (this.state.snapGrid && this.state.selectedNodeIds.size === 1) {
            const snapped = snapPointToGrid(nx, ny, GRID_MINOR);
            nx = snapped.x;
            ny = snapped.y;
          }
          this.state.graph.moveNode(nid, nx, ny, true);
        }
        this.state.rebuildFleet();
        this.state.invalidateAnalysis();
        this.toolbar.sync();
      } else if (this.pointer.mode === 'marquee' && this.state.marquee) {
        this.state.marquee.x2 = wrld.x;
        this.state.marquee.y2 = wrld.y;
      }

      this.pointer.lastScreen = { ...scr };
    });

    this.canvas.addEventListener('pointerup', (ev) => {
      if (!this.pointer.isDown) return;
      const scr = this._getScreenCoords(ev);
      const wrld = this.camera.screenToWorld(scr.x, scr.y);

      if (this.pointer.mode === 'marquee' && this.state.marquee) {
        const mq = this.state.marquee;
        const minX = Math.min(mq.x1, mq.x2);
        const maxX = Math.max(mq.x1, mq.x2);
        const minY = Math.min(mq.y1, mq.y2);
        const maxY = Math.max(mq.y1, mq.y2);
        for (const n of this.state.graph.nodes.values()) {
          if (n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY) {
            this.state.selectedNodeIds.add(n.id);
          }
        }
        this.state.marquee = null;
        this.refreshUI();
      } else if (!this.pointer.moved && ev.button === 0) {
        this._handleCanvasClick(wrld, ev);
      } else if (this.pointer.mode === 'drag_nodes' && this.pointer.moved) {
        this.refreshUI();
      }

      this.pointer.isDown = false;
      this.pointer.mode = 'none';
      this._updateCursorStyle();
    });
  }

  _handleCanvasClick(worldPos, ev) {
    const st = this.state;
    const hitNode = this._hitTestNode(worldPos);
    const hitEdge = hitNode === -1 ? this._hitTestEdge(worldPos) : -1;

    // 1) Chọn / Di chuyển (V)
    if (st.tool === 'select') {
      if (hitNode === -1 && !ev.shiftKey) {
        st.selectedNodeIds.clear();
        this.refreshUI();
      }
      return;
    }

    // 2) Thêm điểm (N)
    if (st.tool === 'add_node') {
      let pos = { ...worldPos };
      if (st.snapGrid) pos = snapPointToGrid(pos.x, pos.y, GRID_MINOR);
      const res = st.createNodeInteractive(pos.x, pos.y);
      st.selectedNodeIds.clear();
      st.selectedNodeIds.add(res.nodeId);
      const node = st.graph.node(res.nodeId);
      if (res.snappedToEdge) {
        this.showToast(`✂️ Đã tự động tách cạnh tạo ngã ba ${node.label}`, 'success');
      } else if (!res.created) {
        this.showToast(`Đã chọn đỉnh ${node.label} gần vị trí bấm (≤${MERGE_RADIUS}px)`, 'info');
      }
      this.refreshUI();
      return;
    }

    // 3) Đặt / Gỡ Trạm cứu thương (S)
    if (st.tool === 'station') {
      if (hitNode === -1) {
        this.showToast('Hãy bấm trực tiếp lên một đỉnh giao lộ để đặt hoặc gỡ Trạm', 'warn');
        return;
      }
      const res = st.toggleStation(hitNode, 2);
      const lbl = st.graph.node(hitNode)?.label;
      if (res?.added) {
        this.showToast(`🏥 Đã đặt Trạm S${res.station.number} tại đỉnh ${lbl}`, 'success');
      } else {
        this.showToast(`Đã gỡ Trạm cứu thương khỏi đỉnh ${lbl}`, 'info');
      }
      this.refreshUI();
      return;
    }

    // 4) Chọn điểm bị thương (A) — giới hạn tối đa 5 người cho mỗi lần chọn điều phối (tổng toàn bản đồ)
    if (st.tool === 'accident') {
      if (hitNode === -1) {
        this.showToast('Hãy bấm trực tiếp lên một đỉnh giao lộ để chọn điểm bị thương', 'warn');
        return;
      }
      if (st.getRemainingSelectionQuota() <= 0) {
        this.showToast(
          `Giới hạn tối đa ${MAX_ACTIVE_PATIENTS_PER_BATCH} người bị thương cho mỗi lần chọn điều phối (đã chọn ${st.getActivePatientsCount()}/${MAX_ACTIVE_PATIENTS_PER_BATCH})`,
          'warn'
        );
        return;
      }
      // Nếu đợt trước đã cứu xong (RESOLVED), tự động ẩn các chữ "✅ Đã cứu" cũ và lưu thống kê trước khi chọn đợt mới
      if (!st.sim.running) {
        st.archiveAndClearResolvedAccidents();
      }
      const existing = st.getAccident(hitNode);
      const nextCount = existing ? existing.totalPatients + 1 : 1;
      const updated = st.setAccident(hitNode, nextCount, true);
      const lbl = st.graph.node(hitNode)?.label;
      const activeTotal = st.getActivePatientsCount();
      if (updated && updated.rescuedCount > 0) {
        this.showToast(
          `🩹 Đỉnh ${lbl}: thêm nạn nhân mới (cần cứu ${updated.remainingPatients} · đợt chọn ${activeTotal}/${MAX_ACTIVE_PATIENTS_PER_BATCH})`,
          'warn'
        );
      } else if (updated) {
        this.showToast(
          `🩹 Đỉnh ${lbl}: ${updated.remainingPatients} người bị thương (tổng đợt chọn ${activeTotal}/${MAX_ACTIVE_PATIENTS_PER_BATCH})`,
          'warn'
        );
      }
      // Nếu hệ thống đang chạy và có xe rảnh tối ưu -> điều chở liền, không chờ đợi
      if (st.sim.running && !st.sim.paused && st.getWaitingPatientsCount() > 0) {
        st.startDispatchSimulation();
      }
      this.refreshUI();
      return;
    }

    // 5) Chọn 2 điểm A -> B tìm đường ngắn nhất Dijkstra (P)
    if (st.tool === 'shortest_path') {
      if (hitNode === -1) {
        this.showToast('Hãy bấm chọn một đỉnh trên đồ thị', 'warn');
        return;
      }
      if (st.pathQuery.sourceId === -1 || (st.pathQuery.sourceId !== -1 && st.pathQuery.targetId !== -1)) {
        st.pathQuery.sourceId = hitNode;
        st.pathQuery.targetId = -1;
        st.pathQuery.result = null;
      } else if (hitNode !== st.pathQuery.sourceId) {
        st.pathQuery.targetId = hitNode;
        st.pathQuery.result = shortestPath(st.graph, st.pathQuery.sourceId, hitNode);
        if (st.pathQuery.result.reachable) {
          const r = st.pathQuery.result;
          this.showToast(
            `🧭 Đường nhanh nhất: ${r.lengthKm.toFixed(2)} km · ${r.timeMin.toFixed(2)} phút`,
            'success'
          );
        } else {
          this.showToast('Hai đỉnh không liên thông!', 'error');
        }
      }
      this.refreshUI();
      return;
    }

    // 6) Nối đường phẳng (E) — hỗ trợ bấm đỉnh có sẵn, tách ngã ba <= 10px hoặc tạo đỉnh mới
    if (st.tool === 'add_road') {
      let resolvedNodeId = hitNode;
      if (resolvedNodeId === -1) {
        let pos = { ...worldPos };
        if (st.snapGrid) pos = snapPointToGrid(pos.x, pos.y, GRID_MINOR);
        const snapNode = st.createNodeInteractive(pos.x, pos.y);
        resolvedNodeId = snapNode.nodeId;
      }

      if (st.roadStartNodeId === -1 || !st.graph.hasNode(st.roadStartNodeId)) {
        st.roadStartNodeId = resolvedNodeId;
        this.refreshUI();
        return;
      }

      if (resolvedNodeId === st.roadStartNodeId) return;

      const conn = st.connectNodesInteractive(st.roadStartNodeId, resolvedNodeId);
      if (!conn.ok) {
        this.showToast(conn.error, 'error');
      } else {
        const createdCnt = conn.result.createdNodes.length;
        const mergedCnt = conn.result.mergedNodes.length;
        if (createdCnt > 0 || mergedCnt > 0) {
          this.showToast(
            `✂️ Đã tự tách/gộp phẳng (${createdCnt} giao lộ mới, ${mergedCnt} điểm gộp ≤12px)`,
            'success'
          );
        }
        st.roadStartNodeId = st.chainMode ? resolvedNodeId : -1;
      }
      this.refreshUI();
      return;
    }

    // 7) Xóa (X)
    if (st.tool === 'delete') {
      if (hitNode !== -1) {
        const lbl = st.graph.node(hitNode)?.label;
        st.deleteNodeById(hitNode, true);
        this.showToast(`🗑️ Đã xóa đỉnh ${lbl}`, 'info');
        this.refreshUI();
      } else if (hitEdge !== -1) {
        st.deleteEdgeById(hitEdge);
        this.showToast('🗑️ Đã xóa đoạn đường', 'info');
        this.refreshUI();
      }
    }
  }

  _bindKeyboardShortcuts() {
    window.addEventListener('keydown', (ev) => {
      if (ev.code === 'Space' && !this._isTypingTarget(ev.target)) {
        this.pointer.spacePressed = true;
        this._updateCursorStyle();
      }

      // Đóng modal hoặc hủy nối đường khi nhấn Escape
      if (ev.key === 'Escape') {
        const modal = document.getElementById('guideModal');
        if (modal && !modal.classList.contains('hidden')) {
          modal.classList.add('hidden');
          return;
        }
        if (this.state.roadStartNodeId !== -1) {
          this.state.roadStartNodeId = -1;
          this.refreshUI();
          return;
        }
        if (this.state.selectedNodeIds.size > 0 || this.state.selectedEdgeId !== -1) {
          this.state.selectedNodeIds.clear();
          this.state.selectedEdgeId = -1;
          this.refreshUI();
        }
        return;
      }

      if (this._isTypingTarget(ev.target)) return;

      // Hoàn tác Ctrl+Z / Cmd+Z (khóa khi xe đang chạy)
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        if (this.state.isGraphLocked()) {
          this.showToast('🔒 Đang chạy cứu hộ — không thể hoàn tác chỉnh sửa bản đồ', 'warn');
          return;
        }
        if (this.state.undo()) {
          this.showToast('↩ Đã hoàn tác (Ctrl+Z)', 'info');
          this.refreshUI();
        }
        return;
      }

      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;

      const k = ev.key.toLowerCase();
      if (k === 'v') this.toolbar.setTool('select');
      else if (k === 'n') this.toolbar.setTool('add_node');
      else if (k === 's') this.toolbar.setTool('station');
      else if (k === 'a') this.toolbar.setTool('accident');
      else if (k === 'e') this.toolbar.setTool('add_road');
      else if (k === 'x') this.toolbar.setTool('delete');
      else if (k === 'f') {
        this.camera.fitToNodes(this.state.graph.nodeList(), 95);
        this._updateZoomHud();
      } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
        if (this.state.isGraphLocked()) return;
        if (this.state.selectedNodeIds.size > 0) {
          const n = this.state.deleteSelectedNodes();
          this.showToast(`🗑️ Đã xóa ${n} đỉnh đã chọn`, 'info');
          this.refreshUI();
        }
      }
    });

    window.addEventListener('keyup', (ev) => {
      if (ev.code === 'Space') {
        this.pointer.spacePressed = false;
        this._updateCursorStyle();
      }
    });
  }

  _isTypingTarget(el) {
    if (!el) return false;
    const tag = el.tagName?.toLowerCase();
    return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable;
  }

  _bindDragDropImage() {
    const dropOverlay = document.getElementById('dropOverlay');
    let dragDepth = 0;

    this.viewport.addEventListener('dragenter', (ev) => {
      ev.preventDefault();
      dragDepth += 1;
      dropOverlay?.classList.remove('hidden');
    });

    this.viewport.addEventListener('dragover', (ev) => {
      ev.preventDefault();
    });

    this.viewport.addEventListener('dragleave', (ev) => {
      ev.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) dropOverlay?.classList.add('hidden');
    });

    this.viewport.addEventListener('drop', async (ev) => {
      ev.preventDefault();
      dragDepth = 0;
      dropOverlay?.classList.add('hidden');

      const file = ev.dataTransfer?.files?.[0];
      if (!file) return;
      try {
        await this.bgManager.loadFromFile(file, this.camera);
        this.panels.syncBgBar();
        this.showToast(`🖼️ Đã thả ảnh bản đồ: ${file.name}`, 'success');
        this.refreshUI();
      } catch (err) {
        this.showToast(err.message, 'error');
      }
    });
  }

  _loop(nowMs) {
    const dtSec = Math.min(0.08, Math.max(0, (nowMs - this.lastFrameMs) / 1000));
    this.lastFrameMs = nowMs;

    if (this.state.sim.running && !this.state.sim.paused) {
      const dtSimMin = dtSec * SIM_MINUTES_PER_REAL_SEC * this.state.speedMultiplier;
      const events = tickSimulationFrame(dtSimMin, this.state);

      if (events.length > 0) {
        for (const ev of events) {
          let cat = 'info';
          if (ev.type === 'wave_dispatch') {
            cat = 'dispatch';
            this.showToast(ev.message, 'warn');
          } else if (ev.type === 'start_rtb' || ev.type === 'start_return_home' || ev.type === 'docked') {
            cat = 'rtb';
          } else if (ev.type === 'rescue_complete') {
            cat = 'success';
            this.showToast(ev.message, 'success');
          } else if (ev.type === 'mission_complete') {
            cat = 'success';
            this.showToast(ev.message, 'success');
          }
          this.state.addLog(ev.message, cat);
        }
        this.refreshUI();
      } else {
        // Cập nhật đồng hồ giải cứu: dừng ngay khi nạn nhân cuối cùng được đưa tới bệnh viện
        this.panels._syncKPIs();
        if (!this.state.rightPanelCollapsed && this.state.activeRightTab === 'fleet') {
          const clockEl = document.getElementById('lblSimClock');
          if (clockEl) {
            clockEl.textContent =
              this.state.sim.rescueFinishTimeMin !== null
                ? `Giải cứu: ${this.state.sim.rescueFinishTimeMin.toFixed(2)}p`
                : `t = ${this.state.sim.timeMin.toFixed(2)}p`;
          }
        }
      }
    }

    this.renderer.render(this.state, nowMs);
    requestAnimationFrame(this._loop);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.ambulanceApp = new AmbulanceSimApp();
});
