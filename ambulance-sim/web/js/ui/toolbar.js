// toolbar.js — Thanh công cụ nổi chọn điểm, thẻ sửa tọa độ nhanh, inspector đa điểm & ảnh nền

import { TOOLS } from '../state.js';
import { ROAD_TYPES } from '../core/planar_insert.js';

export class FloatingToolbarController {
  constructor(state, bgImage, camera, { onToast, onStartConnectFrom }) {
    this.state = state;
    this.bgImage = bgImage;
    this.camera = camera;
    this.onToast = onToast;
    this.onStartConnectFrom = onStartConnectFrom;

    this.toolbarEl = document.getElementById('floatingToolbar');
    this.quickCoordBar = document.getElementById('quickCoordBar');
    this.connectRoadBar = document.getElementById('connectRoadBar');
    this.inputQuickX = document.getElementById('inputQuickX');
    this.inputQuickY = document.getElementById('inputQuickY');
    this.btnAddCoordPoint = document.getElementById('btnAddCoordPoint');

    this.inspectorCard = document.getElementById('inspectorCard');
    this.pathCard = document.getElementById('pathCard');

    this.bgControlsBar = document.getElementById('bgControlsBar');
    this.rngBgOpacity = document.getElementById('rngBgOpacity');
    this.valBgOpacity = document.getElementById('valBgOpacity');
    this.rngBgScale = document.getElementById('rngBgScale');
    this.valBgScale = document.getElementById('valBgScale');
    this.btnBgToggleLock = document.getElementById('btnBgToggleLock');
    this.btnBgCenter = document.getElementById('btnBgCenter');
    this.btnBgClearRoads = document.getElementById('btnBgClearRoads');
    this.btnBgRemove = document.getElementById('btnBgRemove');

    this._bindEvents();
    this.render();
  }

  _bindEvents() {
    this.toolbarEl.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.tool-btn');
      if (!btn) return;
      if (btn.id === 'btnUndoTool') {
        if (!this.state.undo()) this.onToast?.('Không còn thao tác để hoàn tác', 'warn');
        return;
      }
      if (btn.id === 'btnFitView') {
        const pts = [...this.state.graph.nodes.values()];
        this.camera.fitToPoints(pts);
        return;
      }
      const tool = btn.dataset.tool;
      if (tool) this.setTool(tool);
    });

    this.btnAddCoordPoint.addEventListener('click', () => {
      const x = Number(this.inputQuickX.value);
      const y = Number(this.inputQuickY.value);
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        this.onToast?.('Tọa độ X, Y không hợp lệ', 'error');
        return;
      }
      try {
        const res = this.state.addNodeSmartAt(x, y, { snapToEdge: this.state.autoSplit });
        const node = this.state.graph.nodes.get(res.nodeId);
        this.onToast?.(`Đã thêm điểm ${node.label} (${Math.round(node.x)}, ${Math.round(node.y)})`, 'success');
      } catch (err) {
        this.onToast?.(err.message, 'error');
      }
    });

    this.connectRoadBar?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-float-road]');
      if (!btn) return;
      this.state.roadType = btn.dataset.floatRoad;
      this.state.emit('roadType');
    });

    // Điều khiển ảnh nền bản đồ nổi
    this.rngBgOpacity.addEventListener('input', () => {
      const pct = Number(this.rngBgOpacity.value);
      this.valBgOpacity.textContent = `${pct}%`;
      this.bgImage.setOpacity(pct / 100);
    });

    this.rngBgScale.addEventListener('input', () => {
      const pct = Number(this.rngBgScale.value);
      this.valBgScale.textContent = `${pct}%`;
      this.bgImage.setScale(pct / 100);
    });

    this.btnBgToggleLock.addEventListener('click', () => {
      this.bgImage.toggleLock();
      this.renderBgControls();
    });

    this.btnBgCenter.addEventListener('click', () => {
      this.bgImage.centerInView(this.camera);
    });

    this.btnBgClearRoads.addEventListener('click', () => {
      this.state.clearAll();
      this.onToast?.('Đã xóa đường mẫu, giữ nguyên ảnh nền để chấm điểm mới', 'success');
    });

    this.btnBgRemove.addEventListener('click', () => {
      this.bgImage.clear();
      this.renderBgControls();
    });
  }

  setTool(tool) {
    this.state.activeTool = tool;
    this.state.connectSourceId = null;
    if (tool !== TOOLS.SHORTEST_PATH) {
      // Giữ path highlight nếu người dùng chưa xóa, hoặc chỉ xóa lúc bấm clear
    }
    this.render();
    this.state.emit('tool');
  }

  render() {
    for (const btn of this.toolbarEl.querySelectorAll('.tool-btn[data-tool]')) {
      btn.classList.toggle('active', btn.dataset.tool === this.state.activeTool);
    }
    this.quickCoordBar.classList.toggle('hidden', this.state.activeTool !== TOOLS.ADD_NODE);
    if (this.connectRoadBar) {
      this.connectRoadBar.classList.toggle('hidden', this.state.activeTool !== TOOLS.CONNECT);
      for (const b of this.connectRoadBar.querySelectorAll('[data-float-road]')) {
        b.classList.toggle('btn-primary', b.dataset.floatRoad === this.state.roadType);
        b.classList.toggle('btn-secondary', b.dataset.floatRoad !== this.state.roadType);
      }
    }
    this.renderInspector();
    this.renderPathCard();
    this.renderBgControls();
  }

  renderBgControls() {
    if (!this.bgImage.hasImage) {
      this.bgControlsBar.classList.add('hidden');
      return;
    }
    this.bgControlsBar.classList.remove('hidden');
    const opPct = Math.round(this.bgImage.opacity * 100);
    const scPct = Math.round(this.bgImage.scale * 100);
    this.rngBgOpacity.value = String(opPct);
    this.valBgOpacity.textContent = `${opPct}%`;
    this.rngBgScale.value = String(scPct);
    this.valBgScale.textContent = `${scPct}%`;
    this.btnBgToggleLock.textContent = this.bgImage.locked
      ? '🔒 Đã khóa ảnh (bấm để kéo)'
      : '🔓 Đang mở khóa (kéo ảnh)';
  }

  renderInspector() {
    const selCount = this.state.selectedNodeIds.size;

    // 1. Chọn nhiều điểm (Shift + Bấm / Shift + Kéo)
    if (selCount > 1) {
      const labels = [...this.state.selectedNodeIds]
        .map((id) => this.state.graph.nodes.get(id)?.label)
        .filter(Boolean)
        .join(', ');
      this.inspectorCard.classList.remove('hidden');
      this.inspectorCard.innerHTML = `
        <div class="insp-header">
          <span class="card-title">📦 Đã chọn ${selCount} điểm</span>
          <button class="btn btn-ghost btn-xs" id="btnInspClose">✕</button>
        </div>
        <div class="inline-label" style="margin-bottom:8px;white-space:normal">${labels}</div>
        <div class="inline-label" style="margin-bottom:8px;color:#7dd3fc">Kéo 1 điểm bất kỳ trong nhóm để di chuyển hàng loạt</div>
        <button class="btn btn-danger-ghost btn-sm full-width" id="btnBatchDelete">🗑️ Xóa ${selCount} điểm đã chọn</button>
      `;
      this.inspectorCard.querySelector('#btnInspClose').onclick = () => {
        this.state.selectedNodeIds.clear();
        this.state.emit('selection');
      };
      this.inspectorCard.querySelector('#btnBatchDelete').onclick = () => {
        this.state.removeSelectedNodes();
      };
      return;
    }

    // 2. Chọn đúng 1 điểm -> Thẻ thông tin & tác vụ nhanh (sửa X, Y, xem deg, đặt Trạm/Bị thương/Nối/Xóa)
    if (selCount === 1) {
      const nodeId = [...this.state.selectedNodeIds][0];
      const n = this.state.graph.nodes.get(nodeId);
      if (!n) {
        this.inspectorCard.classList.add('hidden');
        return;
      }
      const deg = this.state.graph.adj.get(nodeId)?.size ?? 0;
      const isSt = this.state.isStation(nodeId);
      const acc = this.state.getAccident(nodeId);

      this.inspectorCard.classList.remove('hidden');
      this.inspectorCard.innerHTML = `
        <div class="insp-header">
          <span class="card-title">📍 Điểm ${n.label} ${n.isIntersection ? '(Giao lộ)' : ''}</span>
          <span class="badge badge-IDLE">deg = ${deg}</span>
        </div>
        <div class="insp-coords">
          <label>Tọa độ X (px)<input type="number" id="inspX" value="${Math.round(n.x * 10) / 10}" step="5" /></label>
          <label>Tọa độ Y (px)<input type="number" id="inspY" value="${Math.round(n.y * 10) / 10}" step="5" /></label>
        </div>
        <div class="btn-grid-2">
          <button class="btn btn-secondary btn-xs" id="btnInspStation">${isSt ? '🏥 Gỡ Trạm' : '🏥 Đặt Trạm'}</button>
          <button class="btn btn-secondary btn-xs" id="btnInspAccident">${acc ? `🩹 Bị thương (${acc.victims})` : '🩹 Đặt bị thương'}</button>
          <button class="btn btn-primary btn-xs" id="btnInspConnect">🔗 Nối từ đây</button>
          <button class="btn btn-danger-ghost btn-xs" id="btnInspDelete">🗑️ Xóa điểm</button>
        </div>
      `;

      const xInput = this.inspectorCard.querySelector('#inspX');
      const yInput = this.inspectorCard.querySelector('#inspY');
      const applyCoords = () => {
        const nx = Number(xInput.value);
        const ny = Number(yInput.value);
        if (Number.isFinite(nx) && Number.isFinite(ny)) {
          this.state.moveNode(nodeId, nx, ny, { recordUndo: true });
        }
      };
      xInput.onchange = applyCoords;
      yInput.onchange = applyCoords;

      this.inspectorCard.querySelector('#btnInspStation').onclick = () => {
        this.state.toggleStation(nodeId, 2);
      };
      this.inspectorCard.querySelector('#btnInspAccident').onclick = () => {
        this.state.setOrIncrementAccident(nodeId);
      };
      this.inspectorCard.querySelector('#btnInspConnect').onclick = () => {
        this.setTool(TOOLS.CONNECT);
        this.onStartConnectFrom?.(nodeId);
      };
      this.inspectorCard.querySelector('#btnInspDelete').onclick = () => {
        this.state.removeNode(nodeId);
      };
      return;
    }

    // 3. Chọn 1 cạnh -> Xem & đổi cấp đường / xóa cạnh
    if (this.state.selectedEdgeId !== null) {
      const e = this.state.graph.edges.get(this.state.selectedEdgeId);
      if (!e) {
        this.inspectorCard.classList.add('hidden');
        return;
      }
      const u = this.state.graph.nodes.get(e.u);
      const v = this.state.graph.nodes.get(e.v);
      this.inspectorCard.classList.remove('hidden');
      this.inspectorCard.innerHTML = `
        <div class="insp-header">
          <span class="card-title">🛣️ Đoạn ${u?.label ?? '?'} – ${v?.label ?? '?'}</span>
          <button class="btn btn-ghost btn-xs" id="btnInspCloseEdge">✕</button>
        </div>
        <div class="inline-label" style="margin-bottom:6px;white-space:normal">
          ${e.typeLabelVi} · <b>${e.lengthKm.toFixed(2)} km</b> · ${e.speedKmh} km/h · <b>${e.timeMin.toFixed(2)} phút</b>
        </div>
        <div class="btn-grid-3" style="margin-bottom:6px">
          <button class="btn btn-xs ${e.typeName === 'highway' ? 'btn-primary' : 'btn-secondary'}" data-rt="highway">Cao tốc</button>
          <button class="btn btn-xs ${e.typeName === 'main' ? 'btn-primary' : 'btn-secondary'}" data-rt="main">Chính</button>
          <button class="btn btn-xs ${e.typeName === 'local' ? 'btn-primary' : 'btn-secondary'}" data-rt="local">Nhánh</button>
        </div>
        <button class="btn btn-danger-ghost btn-xs full-width" id="btnInspDelEdge">🗑️ Xóa đoạn đường</button>
      `;
      this.inspectorCard.querySelector('#btnInspCloseEdge').onclick = () => {
        this.state.selectedEdgeId = null;
        this.state.emit('selection');
      };
      for (const b of this.inspectorCard.querySelectorAll('[data-rt]')) {
        b.onclick = () => {
          const rt = ROAD_TYPES[b.dataset.rt];
          this.state.pushUndoSnapshot();
          e.type = rt.code;
          e.typeName = rt.name;
          e.typeLabelVi = rt.labelVi;
          e.color = rt.color;
          e.speedKmh = rt.speedKmh;
          e.timeMin = (e.lengthKm / rt.speedKmh) * 60;
          e.minutes = e.timeMin;
          e.timeH = e.timeMin / 60;
          this.state.recomputeShortestPathIfActive();
          this.state.emit('graph');
        };
      }
      this.inspectorCard.querySelector('#btnInspDelEdge').onclick = () => {
        this.state.removeEdge(e.id);
      };
      return;
    }

    this.inspectorCard.classList.add('hidden');
  }

  renderPathCard() {
    const p = this.state.highlightedPath;
    if (!p && this.state.pathStartId === null) {
      this.pathCard.classList.add('hidden');
      return;
    }
    this.pathCard.classList.remove('hidden');

    const startLabel = this.state.graph.nodes.get(this.state.pathStartId)?.label ?? '?';
    if (!p) {
      this.pathCard.innerHTML = `
        <div class="insp-header">
          <span class="card-title">🧭 Dijkstra A → B</span>
          <button class="btn btn-ghost btn-xs" id="btnClearPath">✕</button>
        </div>
        <div class="inline-label">Đã chọn điểm đầu <b>${startLabel}</b>. Hãy bấm chọn điểm đích B trên bản đồ.</div>
      `;
      this.pathCard.querySelector('#btnClearPath').onclick = () => this.state.clearShortestPath();
      return;
    }

    if (!p.reachable) {
      const endLabel = this.state.graph.nodes.get(this.state.pathEndId)?.label ?? '?';
      this.pathCard.innerHTML = `
        <div class="insp-header">
          <span class="card-title">🧭 Dijkstra ${startLabel} → ${endLabel}</span>
          <button class="btn btn-ghost btn-xs" id="btnClearPath">✕</button>
        </div>
        <div style="color:#fca5a5;font-size:12px">Không có đường đi liên thông giữa hai điểm này!</div>
      `;
      this.pathCard.querySelector('#btnClearPath').onclick = () => this.state.clearShortestPath();
      return;
    }

    const routeStr = p.nodes.map((id) => this.state.graph.nodes.get(id)?.label ?? '?').join(' → ');
    this.pathCard.innerHTML = `
      <div class="insp-header">
        <span class="card-title">🧭 Đường ngắn nhất Dijkstra</span>
        <button class="btn btn-ghost btn-xs" id="btnClearPath">✕</button>
      </div>
      <div style="font-weight:700;color:#fde047;margin-bottom:4px;word-break:break-word">${routeStr}</div>
      <div style="font-size:12px;color:#e2e8f0">
        Quãng đường: <b>${p.lengthKm.toFixed(2)} km</b> · Thời gian: <b>${p.timeMin.toFixed(2)} phút</b>
      </div>
    `;
    this.pathCard.querySelector('#btnClearPath').onclick = () => this.state.clearShortestPath();
  }
}
