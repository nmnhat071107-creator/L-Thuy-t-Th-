// toolbar.js — Thanh công cụ nổi chọn điểm/vẽ đường, thanh phụ ngữ cảnh & Thẻ sửa tọa độ / tác vụ nhanh

import { ROAD_TYPES } from '../core/geometry.js';
import { MAX_VEHICLES_PER_STATION, MAX_PATIENTS_PER_INCIDENT } from '../core/dispatch.js';

export class ToolbarUI {
  constructor(state, callbacks) {
    this.state = state;
    this.cb = callbacks; // { onStateChanged, showToast, fitView }

    this.toolButtons = Array.from(document.querySelectorAll('.floating-toolbar .tool-btn[data-tool]'));
    this.contextBar = document.getElementById('toolContextBar');
    this.inspectorCard = document.getElementById('nodeInspectorCard');

    this._lastContextSignature = '';
    this._lastInspectorSignature = '';

    this._bindEvents();
  }

  _bindEvents() {
    for (const btn of this.toolButtons) {
      btn.addEventListener('click', () => {
        const tool = btn.dataset.tool;
        this.setTool(tool);
      });
    }

    document.getElementById('btnUndo')?.addEventListener('click', () => {
      if (this.state.isGraphLocked()) return;
      if (this.state.undo()) {
        this.cb.showToast('↩ Đã hoàn tác thao tác trước', 'info');
        this.cb.onStateChanged();
      } else {
        this.cb.showToast('Không còn thao tác nào để hoàn tác', 'warn');
      }
    });

    document.getElementById('btnFitView')?.addEventListener('click', () => {
      this.cb.fitView();
    });

    document.getElementById('btnClearMap')?.addEventListener('click', () => {
      if (this.state.isGraphLocked()) return;
      this.state.clearAllGraph(true);
      this.state.addLog('🧹 Đã xóa trắng toàn bộ bản đồ.', 'warn');
      this.cb.showToast('🧹 Đã xóa trắng bản đồ', 'info');
      this.cb.onStateChanged();
    });

    document.getElementById('btnLoadDemoToolbar')?.addEventListener('click', () => {
      if (this.state.isGraphLocked()) return;
      this.state.loadDemoScenario(true);
      this.cb.fitView();
      this.cb.showToast('🗺️ Đã nạp dữ liệu mẫu chuẩn hóa', 'success');
      this.cb.onStateChanged();
    });
  }

  setTool(tool) {
    if (this.state.isGraphLocked() && tool !== 'accident') {
      this.cb.showToast('🔒 Đang chạy cứu hộ — tạm khóa chỉnh sửa đồ thị cho đến khi xe về trạm', 'warn');
      return;
    }
    this.state.tool = tool;
    if (tool !== 'add_road') {
      this.state.roadStartNodeId = -1;
    }
    this.sync();
    this.cb.onStateChanged();
  }

  sync() {
    const locked = this.state.isGraphLocked();
    if (locked && this.state.tool !== 'accident') {
      this.state.tool = 'accident';
      this.state.roadStartNodeId = -1;
      this.state.selectedNodeIds.clear();
    }

    for (const btn of this.toolButtons) {
      const isAccident = btn.dataset.tool === 'accident';
      btn.disabled = locked && !isAccident;
      btn.classList.toggle('active', btn.dataset.tool === this.state.tool);
    }

    for (const id of ['btnUndo', 'btnClearMap', 'btnLoadDemoToolbar']) {
      const el = document.getElementById(id);
      if (el) el.disabled = locked;
    }

    this._renderContextBar();
    this._renderNodeInspector();
  }

  _renderContextBar() {
    const st = this.state;
    const tool = st.tool;

    const sig = JSON.stringify({
      tool,
      roadType: st.roadType,
      customLen: st.customRoadLengthKm,
      snapGrid: st.snapGrid,
      autoSplit: st.autoSplit,
      chainMode: st.chainMode,
      roadStart: st.roadStartNodeId,
      pA: st.pathQuery.sourceId,
      pB: st.pathQuery.targetId,
      pReach: st.pathQuery.result?.reachable,
      pMin: st.pathQuery.result?.timeMin,
    });

    if (sig === this._lastContextSignature) return;
    this._lastContextSignature = sig;

    if (tool === 'add_node') {
      this.contextBar.classList.remove('hidden');
      this.contextBar.innerHTML = `
        <label class="check-row" style="margin:0">
          <input type="checkbox" id="ctxSnapGrid" ${st.snapGrid ? 'checked' : ''} />
          <span>🧲 Bắt lưới 25px</span>
        </label>
        <label class="check-row" style="margin:0">
          <input type="checkbox" id="ctxAutoSplitNode" ${st.autoSplit ? 'checked' : ''} />
          <span>✂️ Tách ngã ba ≤10px</span>
        </label>
        <span class="toolbar-sep"></span>
        <div style="display:inline-flex;align-items:center;gap:5px">
          <span style="font-size:11px;color:var(--text-muted)">Tọa độ:</span>
          <input id="quickNodeX" type="number" placeholder="X" value="300" class="coord-input" style="width:66px;padding:3px 6px" />
          <input id="quickNodeY" type="number" placeholder="Y" value="250" class="coord-input" style="width:66px;padding:3px 6px" />
          <button id="btnQuickAddNode" class="mini-hud-btn">+ Tạo đỉnh</button>
        </div>
      `;

      this.contextBar.querySelector('#ctxSnapGrid')?.addEventListener('change', (e) => {
        st.snapGrid = e.target.checked;
        this.cb.onStateChanged();
      });
      this.contextBar.querySelector('#ctxAutoSplitNode')?.addEventListener('change', (e) => {
        st.autoSplit = e.target.checked;
        this.cb.onStateChanged();
      });
      this.contextBar.querySelector('#btnQuickAddNode')?.addEventListener('click', () => {
        const xVal = parseFloat(this.contextBar.querySelector('#quickNodeX').value);
        const yVal = parseFloat(this.contextBar.querySelector('#quickNodeY').value);
        if (!Number.isFinite(xVal) || !Number.isFinite(yVal)) {
          this.cb.showToast('Vui lòng nhập số tọa độ X, Y hợp lệ', 'error');
          return;
        }
        const res = st.createNodeInteractive(xVal, yVal);
        const node = st.graph.node(res.nodeId);
        st.selectedNodeIds.clear();
        st.selectedNodeIds.add(res.nodeId);
        this.cb.showToast(
          res.created ? `📍 Đã tạo đỉnh ${node.label} (${node.x}, ${node.y})` : `Đã chọn đỉnh có sẵn ${node.label}`,
          'success'
        );
        this.cb.onStateChanged();
      });
      return;
    }

    if (tool === 'add_road') {
      this.contextBar.classList.remove('hidden');
      const startLbl = st.roadStartNodeId !== -1 ? st.graph.node(st.roadStartNodeId)?.label : null;
      this.contextBar.innerHTML = `
        <div style="display:inline-flex;gap:4px">
          ${Object.values(ROAD_TYPES)
            .map(
              (r) => `
            <button class="mini-hud-btn ${st.roadType === r.key ? 'unlocked' : ''}" data-ctx-road="${r.key}"
              style="${st.roadType === r.key ? `border-color:${r.color};color:#fff;background:rgba(34,211,238,0.16)` : ''}">
              ${r.shortLabel}
            </button>
          `
            )
            .join('')}
        </div>
        <span class="toolbar-sep"></span>
        <label class="check-row" style="margin:0">
          <input type="checkbox" id="ctxChainMode" ${st.chainMode ? 'checked' : ''} />
          <span>⛓️ Nối liên tiếp</span>
        </label>
        <label class="check-row" style="margin:0">
          <input type="checkbox" id="ctxAutoSplitRoad" ${st.autoSplit ? 'checked' : ''} />
          <span>✂️ Tự tách giao điểm</span>
        </label>
        <span class="toolbar-sep"></span>
        <div style="display:inline-flex;align-items:center;gap:5px">
          <span style="font-size:11px;color:var(--text-muted)">Dài (km):</span>
          <input id="ctxRoadLengthKm" type="number" step="0.1" min="0.01" placeholder="Tự động"
            value="${st.customRoadLengthKm > 0 ? st.customRoadLengthKm : ''}"
            class="coord-input" style="width:74px;padding:3px 6px"
            title="Để trống để tự tính theo tỷ lệ 60px = 1km, hoặc nhập độ dài km" />
        </div>
        ${
          startLbl
            ? `<span class="mono-tag">Từ ${startLbl} → Chọn điểm tiếp (Esc hủy)</span>`
            : `<span style="font-size:11px;color:var(--text-muted)">Chọn điểm đầu để nối đường</span>`
        }
      `;

      this.contextBar.querySelectorAll('[data-ctx-road]').forEach((btn) => {
        btn.addEventListener('click', () => {
          st.roadType = btn.dataset.ctxRoad;
          this._lastContextSignature = '';
          this.cb.onStateChanged();
        });
      });
      this.contextBar.querySelector('#ctxChainMode')?.addEventListener('change', (e) => {
        st.chainMode = e.target.checked;
        this.cb.onStateChanged();
      });
      this.contextBar.querySelector('#ctxAutoSplitRoad')?.addEventListener('change', (e) => {
        st.autoSplit = e.target.checked;
        this.cb.onStateChanged();
      });
      this.contextBar.querySelector('#ctxRoadLengthKm')?.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value);
        st.customRoadLengthKm = Number.isFinite(v) && v > 0 ? v : 0;
      });
      return;
    }

    if (tool === 'accident') {
      this.contextBar.classList.remove('hidden');
      this.contextBar.innerHTML = `
        <span style="font-size:11.5px;color:var(--text-secondary)">
          🩹 Bấm lên đỉnh để đặt điểm bị thương (bấm lặp lại để tăng số nạn nhân <strong>1..5</strong>)
        </span>
      `;
      return;
    }

    if (tool === 'station') {
      this.contextBar.classList.remove('hidden');
      this.contextBar.innerHTML = `
        <span style="font-size:11.5px;color:var(--text-secondary)">
          🏥 Bấm trực tiếp lên một đỉnh giao lộ để <strong>Đặt</strong> hoặc <strong>Gỡ</strong> Trạm cứu thương
        </span>
      `;
      return;
    }

    this.contextBar.classList.add('hidden');
    this.contextBar.innerHTML = '';
  }

  _renderNodeInspector() {
    const st = this.state;
    const count = st.selectedNodeIds.size;

    // Chọn một đoạn đường để đặt / sửa tên đường & cấp đường
    if (count === 0 && st.selectedEdgeId !== -1 && st.graph.hasEdge(st.selectedEdgeId)) {
      const edge = st.graph.edge(st.selectedEdgeId);
      const uLbl = st.graph.node(edge.u)?.label || edge.u;
      const vLbl = st.graph.node(edge.v)?.label || edge.v;
      const corridorIds = st.graph.getCorridorEdgeIds(edge.id);
      const sig = `edge:${edge.id}:${edge.name || ''}:${edge.typeName}:${edge.lengthKm}:${corridorIds.length}`;
      if (sig === this._lastInspectorSignature) return;
      this._lastInspectorSignature = sig;

      const safeName = (edge.name || '').replace(/"/g, '&quot;');
      this.inspectorCard.classList.remove('hidden');
      this.inspectorCard.innerHTML = `
        <div class="insp-head">
          <span class="insp-title">🛣️ Đoạn ${uLbl} – ${vLbl}</span>
          <button id="btnDeselectEdge" class="step-mini-btn" title="Đóng">✕</button>
        </div>
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:7px;font-family:var(--font-mono)">
          ${edge.lengthKm.toFixed(2)} km · ${edge.speedKmh} km/h · ${edge.timeMin.toFixed(2)} phút
        </div>
        <label class="field-label" style="margin-bottom:7px">
          <span>Tên đường (hiển thị dọc tuyến)</span>
          <input id="inpEdgeName" type="text" class="coord-input" value="${safeName}" placeholder="VD: Đ. Nguyễn Thị Pha, ĐT 1-3..." style="font-family:var(--font-sans);font-size:12px" />
        </label>
        <div class="insp-grid-2" style="margin-bottom:8px">
          <label class="field-label">
            <span>Độ dài (km)</span>
            <input id="inpEdgeLengthKm" type="number" step="0.05" min="0.01" class="coord-input" value="${Number(edge.lengthKm.toFixed(3))}" />
          </label>
          <label class="field-label">
            <span>Cấp đường</span>
            <select id="selEdgeRoadType" class="select-input">
              <option value="highway" ${edge.typeName === 'highway' ? 'selected' : ''}>Cao tốc (80)</option>
              <option value="main" ${edge.typeName === 'main' ? 'selected' : ''}>Chính (50)</option>
              <option value="local" ${edge.typeName === 'local' ? 'selected' : ''}>Nhánh (30)</option>
            </select>
          </label>
        </div>
        <div class="insp-actions">
          <button id="btnSaveEdgeName" class="action-btn action-cyan">✓ Lưu đoạn này</button>
          <button id="btnSaveCorridorName" class="action-btn action-secondary" title="Áp dụng tên này cho toàn bộ các đoạn liền kề cùng tuyến">
            🛣️ Cả tuyến (${corridorIds.length})
          </button>
          <button id="btnDeleteEdge" class="action-btn action-ghost insp-row-full" style="color:#fda4af">
            🗑️ Xóa đoạn đường này
          </button>
        </div>
      `;

      const inpName = this.inspectorCard.querySelector('#inpEdgeName');
      const inpLen = this.inspectorCard.querySelector('#inpEdgeLengthKm');
      const saveSingle = () => {
        const kmVal = parseFloat(inpLen.value);
        if (!Number.isFinite(kmVal) || kmVal <= 0) {
          this.cb.showToast('Độ dài quãng đường phải lớn hơn 0 km', 'error');
          return;
        }
        const lenChanged = Math.abs(kmVal - edge.lengthKm) > 1e-4;
        const nameChanged = inpName.value.trim() !== (edge.name || '');
        if (lenChanged) {
          st.setEdgeLengthKmInteractive(edge.id, kmVal);
        }
        if (nameChanged || !lenChanged) {
          st.setEdgeNameInteractive(edge.id, inpName.value, false);
        }
        this.cb.showToast(
          `✓ Đã lưu đoạn ${uLbl}–${vLbl} (${kmVal.toFixed(2)} km · ${edge.timeMin.toFixed(2)}p)`,
          'success'
        );
        this._lastInspectorSignature = '';
        this.cb.onStateChanged();
      };
      const saveCorridor = () => {
        const n = st.setEdgeNameInteractive(edge.id, inpName.value, true);
        this.cb.showToast(
          inpName.value.trim()
            ? `🛣️ Đã đặt tên "${inpName.value.trim()}" cho ${n} đoạn thuộc tuyến`
            : `🏷️ Đã xóa tên cho ${n} đoạn thuộc tuyến`,
          'success'
        );
        this._lastInspectorSignature = '';
        this.cb.onStateChanged();
      };

      this.inspectorCard.querySelector('#btnDeselectEdge')?.addEventListener('click', () => {
        st.selectedEdgeId = -1;
        this.cb.onStateChanged();
      });
      this.inspectorCard.querySelector('#btnSaveEdgeName')?.addEventListener('click', saveSingle);
      this.inspectorCard.querySelector('#btnSaveCorridorName')?.addEventListener('click', saveCorridor);
      inpName?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') saveSingle();
      });
      inpLen?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') saveSingle();
      });
      this.inspectorCard.querySelector('#selEdgeRoadType')?.addEventListener('change', (ev) => {
        st.setEdgeRoadTypeInteractive(edge.id, ev.target.value);
        this._lastInspectorSignature = '';
        this.cb.onStateChanged();
      });
      this.inspectorCard.querySelector('#btnDeleteEdge')?.addEventListener('click', () => {
        st.deleteEdgeById(edge.id, true);
        st.selectedEdgeId = -1;
        this.cb.showToast('🗑️ Đã xóa đoạn đường', 'info');
        this.cb.onStateChanged();
      });
      return;
    }

    if (count === 0) {
      this.inspectorCard.classList.add('hidden');
      this._lastInspectorSignature = 'empty';
      return;
    }

    // Chọn nhiều điểm (Shift + Bấm / Shift + Kéo)
    if (count > 1) {
      const sig = `multi:${Array.from(st.selectedNodeIds).join(',')}`;
      if (sig === this._lastInspectorSignature) return;
      this._lastInspectorSignature = sig;

      this.inspectorCard.classList.remove('hidden');
      this.inspectorCard.innerHTML = `
        <div class="insp-head">
          <span class="insp-title">Đã chọn ${count} đỉnh</span>
          <button id="btnDeselectMulti" class="step-mini-btn" title="Bỏ chọn">✕</button>
        </div>
        <p style="margin:0 0 8px;font-size:11.5px;color:var(--text-muted)">
          Kéo một đỉnh trong nhóm để di chuyển hàng loạt.
        </p>
        <div class="insp-actions">
          <button id="btnDeleteMulti" class="action-btn action-primary insp-row-full">
            🗑️ Xóa ${count} đỉnh đã chọn
          </button>
        </div>
      `;
      this.inspectorCard.querySelector('#btnDeselectMulti')?.addEventListener('click', () => {
        st.selectedNodeIds.clear();
        this.cb.onStateChanged();
      });
      this.inspectorCard.querySelector('#btnDeleteMulti')?.addEventListener('click', () => {
        const removed = st.deleteSelectedNodes();
        this.cb.showToast(`🗑️ Đã xóa ${removed} đỉnh`, 'info');
        this.cb.onStateChanged();
      });
      return;
    }

    // Chọn đúng 1 điểm: Thẻ thông tin & tác vụ nhanh
    const nodeId = Array.from(st.selectedNodeIds)[0];
    const node = st.graph.node(nodeId);
    if (!node) {
      st.selectedNodeIds.clear();
      this.inspectorCard.classList.add('hidden');
      return;
    }

    const deg = st.graph.degree(nodeId);
    const station = st.getStation(nodeId);
    const accident = st.getAccident(nodeId);

    const sig = JSON.stringify({
      id: node.id,
      x: node.x,
      y: node.y,
      deg,
      stCap: station?.capacity || 0,
      stNum: station?.number || 0,
      accV: accident?.totalPatients || 0,
      accR: accident?.rescuedCount || 0,
      accS: accident?.status || '',
    });
    if (sig === this._lastInspectorSignature) return;
    this._lastInspectorSignature = sig;

    this.inspectorCard.classList.remove('hidden');
    this.inspectorCard.innerHTML = `
      <div class="insp-head">
        <div>
          <span class="insp-title">${node.isIntersection ? 'Giao lộ' : 'Đỉnh'} ${node.label}</span>
          ${station ? `<span class="mini-count" style="margin-left:4px">S${station.number}</span>` : ''}
        </div>
        <span class="insp-deg">deg = ${deg}</span>
      </div>

      <div class="insp-coords">
        <label class="field-label">
          <span>X (px)</span>
          <input id="inspInputX" type="number" step="1" value="${Math.round(node.x)}" class="coord-input" />
        </label>
        <label class="field-label">
          <span>Y (px)</span>
          <input id="inspInputY" type="number" step="1" value="${Math.round(node.y)}" class="coord-input" />
        </label>
        <button id="btnApplyCoords" class="mini-hud-btn" style="height:28px" title="Áp dụng tọa độ X, Y">Lưu</button>
      </div>

      <div class="insp-actions">
        <button id="btnInspToggleStation" class="mini-hud-btn">
          ${station ? `🏥 Gỡ Trạm S${station.number}` : '🏥 Đặt Trạm'}
        </button>
        <button id="btnInspConnectFrom" class="mini-hud-btn">
          🔗 Nối từ đây
        </button>

        ${
          station
            ? `
          <div class="entity-item insp-row-full">
            <span>Biên chế xe S${station.number} (1–2)</span>
            <div class="stepper-group">
              <button id="btnInspVehMinus" class="step-mini-btn" ${station.capacity <= 1 ? 'disabled' : ''}>−</button>
              <span class="step-val">${station.capacity} xe</span>
              <button id="btnInspVehPlus" class="step-mini-btn" ${station.capacity >= MAX_VEHICLES_PER_STATION ? 'disabled title="Tối đa 2 xe/trạm"' : ''}>+</button>
            </div>
          </div>
        `
            : ''
        }

        <div class="entity-item insp-row-full ${accident?.status === 'RESOLVED' ? 'incident-resolved' : ''}">
          <span>${accident?.status === 'RESOLVED' ? '✅ Đã cứu xong' : '🩹 Người bị thương'}</span>
          <div class="stepper-group">
            <button id="btnInspVicMinus" class="step-mini-btn" ${accident && accident.rescuedCount + accident.assignedCount > 0 && accident.totalPatients <= accident.rescuedCount + accident.assignedCount ? 'disabled' : ''}>−</button>
            <span class="step-val">${accident ? (accident.status === 'RESOLVED' ? `${accident.rescuedCount}/${accident.totalPatients}` : accident.totalPatients) : 0}</span>
            <button id="btnInspVicPlus" class="step-mini-btn" ${accident && accident.totalPatients >= MAX_PATIENTS_PER_INCIDENT ? 'disabled title="Tối đa 5 người/điểm"' : ''}>+</button>
          </div>
        </div>

        <button id="btnInspDeleteNode" class="mini-hud-btn danger insp-row-full">
          🗑️ Xóa đỉnh ${node.label}
        </button>
      </div>
    `;

    const applyCoords = () => {
      const nx = parseFloat(this.inspectorCard.querySelector('#inspInputX').value);
      const ny = parseFloat(this.inspectorCard.querySelector('#inspInputY').value);
      if (!Number.isFinite(nx) || !Number.isFinite(ny)) return;
      st.pushUndo();
      st.graph.moveNode(nodeId, nx, ny, true);
      st.rebuildFleet();
      st.invalidateAnalysis();
      this._lastInspectorSignature = '';
      this.cb.onStateChanged();
    };

    this.inspectorCard.querySelector('#btnApplyCoords')?.addEventListener('click', applyCoords);
    this.inspectorCard.querySelector('#inspInputX')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyCoords();
    });
    this.inspectorCard.querySelector('#inspInputY')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') applyCoords();
    });

    this.inspectorCard.querySelector('#btnInspToggleStation')?.addEventListener('click', () => {
      st.toggleStation(nodeId, 2);
      this._lastInspectorSignature = '';
      this.cb.onStateChanged();
    });

    this.inspectorCard.querySelector('#btnInspConnectFrom')?.addEventListener('click', () => {
      st.tool = 'add_road';
      st.roadStartNodeId = nodeId;
      this._lastContextSignature = '';
      this.cb.onStateChanged();
    });

    this.inspectorCard.querySelector('#btnInspVehMinus')?.addEventListener('click', () => {
      if (station && station.capacity > 1) {
        st.setStationCapacity(nodeId, station.capacity - 1);
        this._lastInspectorSignature = '';
        this.cb.onStateChanged();
      }
    });

    this.inspectorCard.querySelector('#btnInspVehPlus')?.addEventListener('click', () => {
      if (station && station.capacity < MAX_VEHICLES_PER_STATION) {
        st.setStationCapacity(nodeId, station.capacity + 1);
        this._lastInspectorSignature = '';
        this.cb.onStateChanged();
      }
    });

    this.inspectorCard.querySelector('#btnInspVicMinus')?.addEventListener('click', () => {
      const cur = accident ? accident.totalPatients : 0;
      if (cur > 0) {
        st.setAccident(nodeId, cur - 1, true);
        this._lastInspectorSignature = '';
        this.cb.onStateChanged();
      }
    });

    this.inspectorCard.querySelector('#btnInspVicPlus')?.addEventListener('click', () => {
      const cur = accident ? accident.totalPatients : 0;
      if (cur < MAX_PATIENTS_PER_INCIDENT) {
        st.setAccident(nodeId, cur + 1, true);
        this._lastInspectorSignature = '';
        this.cb.onStateChanged();
      }
    });

    this.inspectorCard.querySelector('#btnInspDeleteNode')?.addEventListener('click', () => {
      st.deleteNodeById(nodeId, true);
      this.cb.onStateChanged();
    });
  }
}
