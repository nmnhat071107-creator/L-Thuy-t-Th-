// panels.js — Bảng điều khiển 3 bước bên trái, KPI Header & Bảng phân tích Euler / Theo dõi xe / Kề / JSON bên phải

import { analyzeGraph } from '../core/shortest_path.js';
import { VEHICLE_STATUS, STATUS_LABELS_VI } from '../core/dispatch.js';

export class PanelsController {
  constructor(state, renderer, camera, { onUploadBgClick, onToast }) {
    this.state = state;
    this.renderer = renderer;
    this.camera = camera;
    this.onUploadBgClick = onUploadBgClick;
    this.onToast = onToast;
    this.activeTab = 'fleet';

    this._cacheElements();
    this._bindEvents();
    this.renderAll();
  }

  _cacheElements() {
    this.panelLeft = document.getElementById('panelLeft');
    this.panelRight = document.getElementById('panelRight');
    this.btnToggleLeft = document.getElementById('btnToggleLeft');
    this.btnToggleRight = document.getElementById('btnToggleRight');
    this.btnFullscreen = document.getElementById('btnFullscreen');

    // KPI Strip
    this.kpiV = document.getElementById('kpiV');
    this.kpiE = document.getElementById('kpiE');
    this.kpiStations = document.getElementById('kpiStations');
    this.kpiIdle = document.getElementById('kpiIdle');
    this.kpiRescuing = document.getElementById('kpiRescuing');
    this.kpiReturning = document.getElementById('kpiReturning');
    this.kpiWaitingPill = document.getElementById('kpiWaitingPill');
    this.kpiWaiting = document.getElementById('kpiWaiting');

    // Step 1
    this.btnLoadDemo = document.getElementById('btnLoadDemo');
    this.btnUploadBg = document.getElementById('btnUploadBg');
    this.btnClearRoadsKeepBg = document.getElementById('btnClearRoadsKeepBg');
    this.btnClearAll = document.getElementById('btnClearAll');
    this.roadSelector = document.getElementById('roadTypeSelector');
    this.chkSnapGrid = document.getElementById('chkSnapGrid');
    this.chkAutoSplit = document.getElementById('chkAutoSplit');
    this.chkChainMode = document.getElementById('chkChainMode');
    this.chkShowVoronoi = document.getElementById('chkShowVoronoi');

    // Step 2
    this.inputStationK = document.getElementById('inputStationK');
    this.btnKMinus = document.getElementById('btnKMinus');
    this.btnKPlus = document.getElementById('btnKPlus');
    this.btnPlaceStations = document.getElementById('btnPlaceStations');
    this.placementMeta = document.getElementById('placementMeta');
    this.stationsList = document.getElementById('stationsList');

    // Step 3
    this.accidentsList = document.getElementById('accidentsList');
    this.btnRunDispatch = document.getElementById('btnRunDispatch');
    this.btnPauseSim = document.getElementById('btnPauseSim');
    this.btnResetSim = document.getElementById('btnResetSim');
    this.selectSimSpeed = document.getElementById('selectSimSpeed');
    this.chkAutoRtb = document.getElementById('chkAutoRtb');
    this.rtbStrategyGroup = document.getElementById('rtbStrategyGroup');
    this.btnRecallAll = document.getElementById('btnRecallAll');

    // Right Tabs
    this.tabFleet = document.getElementById('tabFleet');
    this.tabEuler = document.getElementById('tabEuler');
    this.tabAdj = document.getElementById('tabAdj');
    this.tabJson = document.getElementById('tabJson');
  }

  _bindEvents() {
    this.btnToggleLeft.addEventListener('click', () => {
      this.panelLeft.classList.toggle('collapsed');
      setTimeout(() => this.camera.syncSize(), 220);
    });

    this.btnToggleRight.addEventListener('click', () => {
      this.panelRight.classList.toggle('collapsed');
      setTimeout(() => this.camera.syncSize(), 220);
    });

    this.btnFullscreen.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });

    this.btnLoadDemo.addEventListener('click', () => {
      this.state.loadDemo();
      this.camera.fitToPoints([...this.state.graph.nodes.values()]);
      this.onToast?.('Đã tải bản đồ mẫu: 2 trạm (4 xe) & 1 điểm 5 người bị thương để test Đợt 2+', 'success');
    });

    this.btnUploadBg.addEventListener('click', () => this.onUploadBgClick?.());

    this.btnClearRoadsKeepBg.addEventListener('click', () => {
      this.state.clearAll();
      this.onToast?.('Đã xóa đồ thị, giữ nguyên ảnh nền bản đồ', 'success');
    });

    this.btnClearAll.addEventListener('click', () => {
      this.state.clearAll();
      this.onToast?.('Đã xóa trắng bản đồ', 'success');
    });

    this.roadSelector.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.road-btn');
      if (!btn) return;
      this.state.roadType = btn.dataset.road;
      this.renderStep1();
    });

    this.chkSnapGrid.addEventListener('change', () => { this.state.snapToGrid = this.chkSnapGrid.checked; });
    this.chkAutoSplit.addEventListener('change', () => { this.state.autoSplit = this.chkAutoSplit.checked; });
    this.chkChainMode.addEventListener('change', () => { this.state.chainMode = this.chkChainMode.checked; });
    this.chkShowVoronoi.addEventListener('change', () => {
      this.renderer.showVoronoi = this.chkShowVoronoi.checked;
      this.renderer.render();
    });

    this.btnKMinus.addEventListener('click', () => {
      this.inputStationK.value = String(Math.max(1, Number(this.inputStationK.value) - 1));
    });
    this.btnKPlus.addEventListener('click', () => {
      this.inputStationK.value = String(Math.min(20, Number(this.inputStationK.value) + 1));
    });

    this.btnPlaceStations.addEventListener('click', () => {
      try {
        const k = Math.max(1, parseInt(this.inputStationK.value, 10) || 1);
        const res = this.state.placeStationsKCenter(k);
        this.onToast?.(
          `Đã đặt ${k} trạm (${res.exact ? 'Tối ưu Brute-force' : res.method}): R_max = ${res.maxTimeMin.toFixed(2)} phút`,
          'success'
        );
      } catch (err) {
        this.onToast?.(err.message, 'error');
      }
    });

    this.btnRunDispatch.addEventListener('click', () => {
      try {
        const plan = this.state.startDispatchSimulation();
        if (plan.hasWaitingQueue) {
          this.onToast?.(
            `Đợt 1 điều ${plan.wave1Dispatched} xe. Còn ${plan.waitingCountAfterWave1} nạn nhân ⏳ chờ xe đợt sau!`,
            'warn'
          );
        } else {
          this.onToast?.(`Đã xuất kích ${plan.wave1Dispatched} xe cứu thương (1 xe = 1 người)`, 'success');
        }
        // Tự động mở bảng Theo dõi xe nếu người dùng muốn theo dõi hoặc cập nhật ngay
      } catch (err) {
        this.onToast?.(err.message, 'error');
      }
    });

    this.btnPauseSim.addEventListener('click', () => {
      if (!this.state.simRunning) return;
      this.state.simPaused = !this.state.simPaused;
      this.btnPauseSim.textContent = this.state.simPaused ? '▶ Tiếp tục' : '⏸ Tạm dừng';
    });

    this.btnResetSim.addEventListener('click', () => {
      this.state.resetSimulationState(true);
      this.btnPauseSim.textContent = '⏸ Tạm dừng';
      this.onToast?.('Đã đưa toàn bộ đội xe về trạng thái Sẵn sàng tại trạm', 'success');
    });

    this.selectSimSpeed.addEventListener('change', () => {
      this.state.simSpeed = Number(this.selectSimSpeed.value) || 1;
    });

    this.chkAutoRtb.addEventListener('change', () => {
      this.state.autoRtb = this.chkAutoRtb.checked;
    });

    this.rtbStrategyGroup.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.seg-btn');
      if (!btn) return;
      this.state.rtbStrategy = btn.dataset.rtb;
      this.renderStep3();
    });

    this.btnRecallAll.addEventListener('click', () => {
      const ok = this.state.recallAllVehiclesToBase();
      if (ok) this.onToast?.('Đã lệnh toàn bộ xe đang công tác chạy về trạm cứu thương', 'success');
      else this.onToast?.('Không có xe nào đang ở ngoài hiện trường', 'warn');
    });

    // Right panel tabs
    this.panelRight.querySelector('.tabs-bar').addEventListener('click', (ev) => {
      const btn = ev.target.closest('.tab-btn');
      if (!btn) return;
      this.activeTab = btn.dataset.tab;
      for (const b of this.panelRight.querySelectorAll('.tab-btn')) {
        b.classList.toggle('active', b.dataset.tab === this.activeTab);
      }
      const panes = { fleet: this.tabFleet, euler: this.tabEuler, adj: this.tabAdj, json: this.tabJson };
      Object.entries(panes).forEach(([k, el]) => el.classList.toggle('active', k === this.activeTab));
      this.renderRightPanel();
    });
  }

  renderAll() {
    this.renderKpi();
    this.renderStep1();
    this.renderStep2();
    this.renderStep3();
    this.renderRightPanel();
  }

  renderKpi() {
    const kpi = this.state.getKpiSummary();
    this.kpiV.textContent = String(kpi.V);
    this.kpiE.textContent = String(kpi.E);
    this.kpiStations.textContent = String(kpi.stations);
    this.kpiIdle.textContent = `${kpi.idleVehicles}/${kpi.totalVehicles}`;
    this.kpiRescuing.textContent = String(kpi.rescuingVehicles);
    this.kpiReturning.textContent = String(kpi.returningVehicles);

    const showWait = kpi.waitingVictims > 0 && (this.state.simRunning || this.state.lastDispatchPlan?.hasWaitingQueue);
    this.kpiWaitingPill.classList.toggle('hidden', !showWait);
    this.kpiWaiting.textContent = String(kpi.waitingVictims);
  }

  renderStep1() {
    for (const b of this.roadSelector.querySelectorAll('.road-btn')) {
      b.classList.toggle('active', b.dataset.road === this.state.roadType);
    }
    this.chkSnapGrid.checked = this.state.snapToGrid;
    this.chkAutoSplit.checked = this.state.autoSplit;
    this.chkChainMode.checked = this.state.chainMode;
  }

  renderStep2() {
    const pl = this.state.lastPlacementResult;
    if (pl) {
      this.placementMeta.innerHTML = `Thuật toán: <b>${pl.exact ? 'Brute-force tối ưu' : pl.method}</b> · R_max: <b>${pl.maxTimeMin.toFixed(2)}p</b> · TB: <b>${pl.avgTimeMin.toFixed(2)}p</b>`;
    } else {
      this.placementMeta.innerHTML = '<span style="color:#94a3b8">Chưa chạy K-Center (hoặc chọn công cụ 🏥 để đặt thủ công)</span>';
    }

    if (this.state.stations.length === 0) {
      this.stationsList.innerHTML = '<div class="entity-empty">Chưa có trạm cứu thương nào</div>';
      return;
    }

    this.stationsList.innerHTML = this.state.stations
      .map((s) => {
        const label = this.state.graph.nodes.get(s.nodeId)?.label ?? '?';
        return `
          <div class="entity-row">
            <span>🏥 <b>S${s.number}</b> (đỉnh ${label})</span>
            <div style="display:flex;align-items:center;gap:4px">
              <div class="stepper">
                <button class="stepper-btn" data-st-dec="${s.nodeId}">-</button>
                <input type="text" readonly value="${s.capacity} xe" style="width:42px;font-size:11px" />
                <button class="stepper-btn" data-st-inc="${s.nodeId}">+</button>
              </div>
              <button class="btn btn-danger-ghost btn-xs" data-st-del="${s.nodeId}" title="Gỡ trạm">✕</button>
            </div>
          </div>
        `;
      })
      .join('');

    this.stationsList.querySelectorAll('[data-st-dec]').forEach((b) => {
      b.onclick = () => {
        const st = this.state.getStation(Number(b.dataset.stDec));
        if (st && st.capacity > 1) this.state.setStationVehicles(st.nodeId, st.capacity - 1);
      };
    });
    this.stationsList.querySelectorAll('[data-st-inc]').forEach((b) => {
      b.onclick = () => {
        const st = this.state.getStation(Number(b.dataset.stInc));
        if (st && st.capacity < 10) this.state.setStationVehicles(st.nodeId, st.capacity + 1);
      };
    });
    this.stationsList.querySelectorAll('[data-st-del]').forEach((b) => {
      b.onclick = () => this.state.toggleStation(Number(b.dataset.stDel));
    });
  }

  renderStep3() {
    this.chkAutoRtb.checked = this.state.autoRtb;
    for (const b of this.rtbStrategyGroup.querySelectorAll('.seg-btn')) {
      b.classList.toggle('active', b.dataset.rtb === this.state.rtbStrategy);
    }

    if (this.state.accidents.length === 0) {
      this.accidentsList.innerHTML = '<div class="entity-empty">Chưa có điểm bị thương (dùng công cụ 🩹 A để chọn)</div>';
    } else {
      this.accidentsList.innerHTML = this.state.accidents
        .map((a) => {
          const label = this.state.graph.nodes.get(a.nodeId)?.label ?? '?';
          return `
            <div class="entity-row">
              <span>🩹 Đỉnh <b>${label}</b></span>
              <div style="display:flex;align-items:center;gap:4px">
                <div class="stepper">
                  <button class="stepper-btn" data-acc-dec="${a.nodeId}">-</button>
                  <input type="text" readonly value="${a.victims} ng" style="width:44px;font-size:11px" />
                  <button class="stepper-btn" data-acc-inc="${a.nodeId}">+</button>
                </div>
                <button class="btn btn-danger-ghost btn-xs" data-acc-del="${a.nodeId}">✕</button>
              </div>
            </div>
          `;
        })
        .join('');

      this.accidentsList.querySelectorAll('[data-acc-dec]').forEach((b) => {
        b.onclick = () => this.state.adjustAccidentVictims(Number(b.dataset.accDec), -1);
      });
      this.accidentsList.querySelectorAll('[data-acc-inc]').forEach((b) => {
        b.onclick = () => this.state.adjustAccidentVictims(Number(b.dataset.accInc), +1);
      });
      this.accidentsList.querySelectorAll('[data-acc-del]').forEach((b) => {
        b.onclick = () => this.state.removeAccident(Number(b.dataset.accDel));
      });
    }
  }

  renderRightPanel() {
    if (this.panelRight.classList.contains('collapsed')) return;
    if (this.activeTab === 'fleet') this._renderFleetTab();
    else if (this.activeTab === 'euler') this._renderEulerTab();
    else if (this.activeTab === 'adj') this._renderAdjTab();
    else if (this.activeTab === 'json') this._renderJsonTab();
  }

  _renderFleetTab() {
    const vehiclesHtml = this.state.vehicles.length === 0
      ? '<div class="entity-empty">Chưa có xe cứu thương nào được biên chế.</div>'
      : this.state.vehicles
          .map((v) => {
            const pct = Math.round((v.progress || 0) * 100);
            const canCallRtb = v.status === VEHICLE_STATUS.EN_ROUTE || v.status === VEHICLE_STATUS.ON_SCENE;
            const statusText = STATUS_LABELS_VI[v.status] ?? v.status;
            const targetInfo = v.status === VEHICLE_STATUS.RETURNING_TO_BASE
              ? `↩ Về ${v.returnStationCode} ${v.carryingVictim ? '(Chở 1👤)' : ''}`
              : v.targetAccidentLabel
                ? `→ Điểm ${v.targetAccidentLabel} (Đợt ${v.wave})`
                : `Đang trực tại ${v.currentStationCode}`;
            return `
              <div class="fleet-card">
                <div style="display:flex;justify-content:space-between;align-items:center">
                  <b>🚑 ${v.id} <small style="color:#94a3b8">(Gốc ${v.homeStationCode})</small></b>
                  <span class="badge badge-${v.status}">${v.status}</span>
                </div>
                <div style="font-size:11px;color:#cbd5e1">${statusText} · ${targetInfo}</div>
                <div class="progress-track">
                  <div class="progress-fill ${v.status === VEHICLE_STATUS.RETURNING_TO_BASE ? 'rtb' : ''}" style="width:${v.status === VEHICLE_STATUS.IDLE ? 0 : pct}%"></div>
                </div>
                ${canCallRtb ? `<button class="btn btn-emerald btn-xs" data-call-rtb="${v.id}">↩ Gọi ${v.id} về trạm</button>` : ''}
              </div>
            `;
          })
          .join('');

    const logsHtml = this.state.dispatchLogs.length === 0
      ? '<div class="entity-empty">Chưa có nhật ký điều phối. Bấm "🚨 Xuất kích Điều phối".</div>'
      : `
        <table class="log-table">
          <thead><tr><th>Xe</th><th>Đợt</th><th>Lộ trình</th><th>Phút</th><th>TT</th></tr></thead>
          <tbody>
            ${this.state.dispatchLogs
              .map((l) => `
                <tr>
                  <td><b>${l.vehicleId}</b></td>
                  <td>Đ${l.wave}</td>
                  <td>${l.routeLabels}</td>
                  <td>${l.timeMin.toFixed(1)}p</td>
                  <td>${l.status === 'COMPLETED' ? '✔' : l.status === 'RETURNING_TO_BASE' ? '↩' : '🚑'}</td>
                </tr>
              `)
              .join('')}
          </tbody>
        </table>
      `;

    this.tabFleet.innerHTML = `
      <div class="field-label">Đội xe trực tiếp (Tải trọng: tối đa 1 xe = 1 người)</div>
      ${vehiclesHtml}
      <div class="field-label mt-8">Nhật ký xuất kích đa đợt</div>
      ${logsHtml}
    `;

    this.tabFleet.querySelectorAll('[data-call-rtb]').forEach((btn) => {
      btn.onclick = () => {
        this.state.recallVehicleToBase(btn.dataset.callRtb);
      };
    });
  }

  _renderEulerTab() {
    const an = analyzeGraph(this.state.graph);
    this.tabEuler.innerHTML = `
      <div class="euler-formula-box">
        <div class="field-label" style="color:#cbd5e1">Công thức Euler cho đồ thị phẳng</div>
        <div class="euler-eq">F = E - V + C + 1 = ${an.edgeCount} - ${an.vertexCount} + ${an.connectedComponents} + 1 = ${an.eulerFaces}</div>
        <div style="font-size:11px;color:#94a3b8;margin-top:4px">Đồ thị phẳng chia mặt phẳng thành <b>${an.eulerFaces}</b> miền</div>
      </div>

      <div class="metric-grid">
        <div class="metric-box"><small>Số đỉnh |V|</small><strong>${an.vertexCount}</strong></div>
        <div class="metric-box"><small>Số cạnh |E|</small><strong>${an.edgeCount}</strong></div>
        <div class="metric-box"><small>Thành phần LT (C)</small><strong>${an.connectedComponents}</strong></div>
        <div class="metric-box"><small>Giao lộ tự tách</small><strong>${an.intersectionCount}</strong></div>
        <div class="metric-box"><small>Bậc min / max</small><strong>${an.minDegree} / ${an.maxDegree}</strong></div>
        <div class="metric-box"><small>Đỉnh bậc lẻ</small><strong>${an.oddDegreeCount}</strong></div>
      </div>

      <div class="fleet-card">
        <b>Tính liên thông</b>
        <div style="color:${an.isConnected ? '#34d399' : '#fbbf24'};font-weight:600">
          ${an.isConnected ? '✔ Đồ thị liên thông (C = 1)' : `⚠ Không liên thông (${an.connectedComponents} thành phần)`}
        </div>
      </div>

      <div class="fleet-card">
        <b>Kiểm tra đường đi / chu trình Euler</b>
        <div style="color:${an.eulerStatus === 'None' ? '#f87171' : '#34d399'};font-weight:600">${an.eulerDescription}</div>
      </div>

      <div class="fleet-card">
        <b>Điều kiện cần đồ thị phẳng đơn (E ≤ 3V - 6)</b>
        <div style="color:${an.planarInequalityOk ? '#6ee7b7' : '#f87171'}">
          ${an.vertexCount < 3 ? 'Đủ điều kiện (V < 3)' : `${an.edgeCount} ≤ ${3 * an.vertexCount - 6} (${an.planarInequalityOk ? 'Thỏa mãn ✔' : 'Vượt ngưỡng'})`}
        </div>
      </div>
    `;
  }

  _renderAdjTab() {
    const g = this.state.graph;
    if (g.nodes.size === 0) {
      this.tabAdj.innerHTML = '<div class="entity-empty">Đồ thị rỗng</div>';
      return;
    }
    const rows = [...g.nodes.values()]
      .sort((a, b) => a.id - b.id)
      .map((n) => {
        const adj = [...(g.adj.get(n.id) ?? [])];
        const items = adj
          .map((eid) => {
            const e = g.edges.get(eid);
            const other = g.nodes.get(e.u === n.id ? e.v : e.u);
            return `${other?.label ?? '?'} (${e.typeLabelVi}, ${e.timeMin.toFixed(2)}p)`;
          })
          .join(', ');
        return `
          <div class="adj-row">
            <div class="adj-head">${n.label} (deg=${adj.length}) [${Math.round(n.x)}, ${Math.round(n.y)}]</div>
            <div class="adj-neighbors">${items || '<i>(cô lập)</i>'}</div>
          </div>
        `;
      })
      .join('');
    this.tabAdj.innerHTML = `<div class="field-label">Danh sách kề (Adjacency List)</div>${rows}`;
  }

  _renderJsonTab() {
    const data = this.state.exportSnapshotJson();
    const jsonStr = JSON.stringify(data, null, 2);
    this.tabJson.innerHTML = `
      <div class="btn-grid-2">
        <button class="btn btn-primary btn-sm" id="btnCopyJson">📋 Copy JSON</button>
        <button class="btn btn-secondary btn-sm" id="btnDownloadJson">💾 Tải .json</button>
      </div>
      <pre class="json-pre" id="jsonPreview"></pre>
    `;
    this.tabJson.querySelector('#jsonPreview').textContent = jsonStr;
    this.tabJson.querySelector('#btnCopyJson').onclick = async () => {
      try {
        await navigator.clipboard.writeText(jsonStr);
        this.onToast?.('Đã copy JSON vào Clipboard', 'success');
      } catch {
        this.onToast?.('Không thể truy cập Clipboard', 'error');
      }
    };
    this.tabJson.querySelector('#btnDownloadJson').onclick = () => {
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ambulance-sim-state.json';
      a.click();
      URL.revokeObjectURL(url);
    };
  }
}
