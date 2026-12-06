// panels.js — Quản lý Header KPI, Bảng 3 bước bên trái, Thanh ảnh nền, Bảng phân tích Euler/Đội xe/JSON & Modal Hướng dẫn

import {
  MAX_VEHICLES_PER_STATION,
  MAX_ACTIVE_PATIENTS_PER_BATCH,
  VEHICLE_STAGE,
  INCIDENT_STATUS,
  stageLabelVi,
} from '../core/dispatch.js';
import { placeStations } from '../core/station_placement.js';

export class PanelsUI {
  constructor(state, camera, bgManager, callbacks) {
    this.state = state;
    this.camera = camera;
    this.bgManager = bgManager;
    this.cb = callbacks; // { onStateChanged, showToast, fitView }

    this._lastStationsSig = '';
    this._lastAccidentsSig = '';
    this._lastFleetSig = '';
    this._lastInjuryStatsSig = '';
    this._lastLogTopId = '';
    this._lastEulerSig = '';

    this._bindTopbar();
    this._bindLeftPanel();
    this._bindBgControls();
    this._bindRightPanel();
    this._bindGuideModal();
  }

  _bindTopbar() {
    const leftSidebar = document.getElementById('leftSidebar');
    const rightSidebar = document.getElementById('rightSidebar');
    const btnToggleRight = document.getElementById('btnToggleRight');

    document.getElementById('btnToggleLeft')?.addEventListener('click', () => {
      this.state.leftPanelCollapsed = !this.state.leftPanelCollapsed;
      leftSidebar.classList.toggle('collapsed', this.state.leftPanelCollapsed);
      setTimeout(() => {
        this.camera.syncCanvasSize();
        this.cb.onStateChanged();
      }, 220);
    });

    btnToggleRight?.addEventListener('click', () => {
      this.state.rightPanelCollapsed = !this.state.rightPanelCollapsed;
      rightSidebar.classList.toggle('collapsed', this.state.rightPanelCollapsed);
      btnToggleRight.classList.toggle('active', !this.state.rightPanelCollapsed);
      setTimeout(() => {
        this.camera.syncCanvasSize();
        this.cb.onStateChanged();
      }, 220);
    });

    document.getElementById('btnFullscreen')?.addEventListener('click', () => {
      if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    });
  }

  _bindLeftPanel() {
    const st = this.state;

    // Bước 1: Ảnh nền & Cấp đường
    const fileInput = document.getElementById('fileInputMap');
    document.getElementById('btnUploadMap')?.addEventListener('click', () => {
      fileInput?.click();
    });
    fileInput?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        await this.bgManager.loadFromFile(file, this.camera);
        this.syncBgBar();
        this.cb.showToast(`🖼️ Đã tải ảnh nền: ${file.name}`, 'success');
        this.cb.onStateChanged();
      } catch (err) {
        this.cb.showToast(err.message, 'error');
      }
      fileInput.value = '';
    });

    document.getElementById('btnLoadDemoSide')?.addEventListener('click', () => {
      st.loadDemoScenario(true);
      this.cb.fitView();
      this.cb.showToast('🗺️ Đã nạp mạng lưới mẫu chuẩn hóa', 'success');
      this.cb.onStateChanged();
    });

    document.querySelectorAll('.road-pill[data-road]').forEach((pill) => {
      pill.addEventListener('click', () => {
        st.roadType = pill.dataset.road;
        this.cb.onStateChanged();
      });
    });

    // Bước 2: Đặt trạm tự động K-Center Minimax
    document.getElementById('btnAutoPlaceStations')?.addEventListener('click', () => {
      const k = parseInt(document.getElementById('inputStationK').value, 10) || 2;
      const vehPerSt = parseInt(document.getElementById('inputVehiclesPerStation').value, 10) || 2;
      const obj = document.getElementById('selectPlacementObj').value;
      try {
        const res = st.runAutoStationPlacement(k, vehPerSt, obj);
        this.cb.showToast(`🏥 Đã đặt ${res.k} trạm tối ưu (${res.maxMinutes.toFixed(2)}p max)`, 'success');
        this.cb.onStateChanged();
      } catch (err) {
        this.cb.showToast(err.message, 'error');
      }
    });

    document.getElementById('chkShowVoronoi')?.addEventListener('change', (e) => {
      st.showVoronoi = e.target.checked;
      this.cb.onStateChanged();
    });

    // Bước 3: Điều phối & RTB
    document.getElementById('btnPresetWave2')?.addEventListener('click', () => {
      if (st.graph.nodes.size < 3) {
        st.loadDemoScenario(false);
        this.cb.fitView();
      }
      st.pushUndo();
      st.stopAndResetSimStateOnly();
      const placed = placeStations(st.graph, 2, 'k-center');
      st.placementResult = placed;
      st.stations = placed.stationNodeIds.map((nid, idx) => ({
        nodeId: nid,
        number: idx + 1,
        capacity: 2,
        available: 2,
      }));
      st.rebuildFleet();
      st.accidents = [];
      const nodes = st.graph.nodeList();
      const targetNode = nodes.find((n) => !st.isStation(n.id)) || nodes[0];
      st.setAccident(targetNode.id, 5, false);
      st.addLog(
        `⚡ Đã nạp kịch bản kiểm thử Đợt 2+: 2 trạm × 2 xe = 4 xe cứu thương, hiện trường ${targetNode.label} có 5 nạn nhân.`,
        'warn'
      );
      this.cb.showToast(`⚡ Sẵn sàng: 4 xe cứu hộ 5 người tại đỉnh ${targetNode.label}`, 'warn');
      this.cb.onStateChanged();
    });

    document.getElementById('selectDispatchStrategy')?.addEventListener('change', (e) => {
      st.dispatchStrategy = e.target.value;
    });

    document.getElementById('btnClearAllAccidents')?.addEventListener('click', () => {
      if (st.clearAllAccidents()) {
        this.cb.showToast('🧹 Đã dọn sạch toàn bộ điểm bị thương trên bản đồ', 'info');
        this.cb.onStateChanged();
      } else {
        this.cb.showToast('Hiện không có điểm bị thương nào trên bản đồ', 'info');
      }
    });

    document.getElementById('btnRunDispatch')?.addEventListener('click', () => {
      try {
        const res = st.startDispatchSimulation();
        if (res.blocked) {
          this.cb.showToast(res.message, 'warn');
          st.addLog(res.message, 'warn');
          // Tự động kích hoạt công cụ Chọn điểm bị thương (A) để người dùng chọn điểm mới ngay
          this.cb.setTool?.('accident');
          this.cb.onStateChanged();
          return;
        }
        if (res.alreadyAssigned) {
          this.cb.showToast(res.message, 'info');
          return;
        }
        if (res.waitingCount > 0) {
          this.cb.showToast(
            `🚑 Xuất kích ${res.dispatchedCount} xe Đợt 1 · Còn ${res.waitingCount} người chờ xe đợt sau!`,
            'warn'
          );
        } else if (res.dispatchedCount > 0) {
          this.cb.showToast(`🚑 Đã xuất kích ${res.dispatchedCount} xe cứu thương`, 'success');
        } else {
          this.cb.showToast('Đội xe đang làm nhiệm vụ trên đường', 'info');
        }
        this.cb.onStateChanged();
      } catch (err) {
        this.cb.showToast(err.message, 'error');
      }
    });

    document.getElementById('btnPauseSim')?.addEventListener('click', () => {
      if (!st.sim.running) return;
      st.sim.paused = !st.sim.paused;
      this.cb.onStateChanged();
    });

    document.getElementById('btnResetSim')?.addEventListener('click', () => {
      st.resetSimulation(false);
      this.cb.showToast('↺ Đã đưa toàn bộ xe về trạm sẵn sàng', 'info');
      this.cb.onStateChanged();
    });

    document.querySelectorAll('.speed-pill[data-speed]').forEach((btn) => {
      btn.addEventListener('click', () => {
        st.speedMultiplier = parseFloat(btn.dataset.speed) || 1;
        document.querySelectorAll('.speed-pill').forEach((b) => {
          b.classList.toggle('active', b === btn);
        });
      });
    });

    document.getElementById('chkAutoRTB')?.addEventListener('change', (e) => {
      st.autoRTB = e.target.checked;
      // Nếu vừa bật Auto-RTB và có xe đang chờ lệnh tại hiện trường -> cho về trạm ngay
      if (st.autoRTB) {
        for (const v of st.fleet) {
          if (v.stage === VEHICLE_STAGE.ON_SCENE && v.readyForRTB) {
            st.recallVehicleById(v.id);
          }
        }
      }
      this.cb.onStateChanged();
    });

    document.getElementById('selectReturnStrategy')?.addEventListener('change', (e) => {
      st.returnStrategy = e.target.value;
    });

    document.getElementById('btnRecallAll')?.addEventListener('click', () => {
      const count = st.recallAllActiveVehicles();
      if (count > 0) {
        this.cb.showToast(`↩ Đã phát lệnh cho ${count} xe chạy về trạm cứu thương`, 'success');
        this.cb.onStateChanged();
      } else {
        this.cb.showToast('Hiện không có xe nào đang ở ngoài hiện trường', 'info');
      }
    });
  }

  _bindBgControls() {
    document.getElementById('sliderBgOpacity')?.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10) || 55;
      document.getElementById('lblBgOpacity').textContent = `${val}%`;
      this.bgManager.setOpacityPercent(val);
    });

    document.getElementById('sliderBgScale')?.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10) || 100;
      document.getElementById('lblBgScale').textContent = `${val}%`;
      this.bgManager.setScalePercent(val, this.camera);
    });

    document.getElementById('btnToggleBgLock')?.addEventListener('click', () => {
      const locked = this.bgManager.toggleLock();
      this.syncBgBar();
      this.cb.showToast(
        locked ? '🔒 Đã khóa cố định ảnh bản đồ' : '🔓 Đã mở khóa: kéo chuột trên nền trống để căn khớp ảnh với lưới',
        'info'
      );
    });

    document.getElementById('btnCenterBg')?.addEventListener('click', () => {
      this.bgManager.centerInCamera(this.camera);
    });

    document.getElementById('btnClearRoadsKeepBg')?.addEventListener('click', () => {
      this.state.clearAllGraph(true);
      this.state.tool = 'add_node';
      this.state.addLog('🧹 Đã xóa đường mẫu và giữ nguyên ảnh nền bản đồ để chấm điểm mới.', 'info');
      this.cb.showToast('🧹 Đã xóa đường mẫu (giữ lại ảnh nền) — sẵn sàng chấm điểm!', 'success');
      this.cb.onStateChanged();
    });

    document.getElementById('btnRemoveBg')?.addEventListener('click', () => {
      this.bgManager.clear();
      this.syncBgBar();
      this.cb.showToast('✕ Đã xóa ảnh nền bản đồ', 'info');
    });
  }

  syncBgBar() {
    const bar = document.getElementById('bgControlBar');
    if (!bar) return;
    if (!this.bgManager.hasImage) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    document.getElementById('bgFileName').textContent = `🖼️ ${this.bgManager.fileName || 'Ảnh bản đồ'}`;
    const opPct = Math.round(this.bgManager.opacity * 100);
    const scPct = Math.round(this.bgManager.scale * 100);
    document.getElementById('sliderBgOpacity').value = String(opPct);
    document.getElementById('lblBgOpacity').textContent = `${opPct}%`;
    document.getElementById('sliderBgScale').value = String(scPct);
    document.getElementById('lblBgScale').textContent = `${scPct}%`;

    const lockBtn = document.getElementById('btnToggleBgLock');
    lockBtn.textContent = this.bgManager.locked ? '🔒 Khóa ảnh' : '🔓 Đang di chuyển ảnh';
    lockBtn.classList.toggle('unlocked', !this.bgManager.locked);
  }

  _bindRightPanel() {
    const tabs = document.querySelectorAll('.tab-btn[data-tab]');
    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        this.state.activeRightTab = target;
        tabs.forEach((b) => b.classList.toggle('active', b === btn));
        document.getElementById('tabPaneFleet')?.classList.toggle('active', target === 'fleet');
        document.getElementById('tabPaneEuler')?.classList.toggle('active', target === 'euler');
        document.getElementById('tabPaneAdj')?.classList.toggle('active', target === 'adj');
        document.getElementById('tabPaneJson')?.classList.toggle('active', target === 'json');
        this.syncRightPanel(true);
      });
    });

    document.getElementById('btnClearLogs')?.addEventListener('click', () => {
      this.state.logs = [];
      this._lastLogTopId = '';
      this.syncRightPanel(true);
    });

    document.getElementById('btnCopyJson')?.addEventListener('click', async () => {
      const jsonStr = JSON.stringify(this.state.exportStateJSON(), null, 2);
      try {
        await navigator.clipboard.writeText(jsonStr);
        this.cb.showToast('📋 Đã sao chép JSON vào bộ nhớ tạm', 'success');
      } catch {
        this.cb.showToast('Không thể truy cập clipboard trình duyệt', 'warn');
      }
    });

    document.getElementById('btnDownloadJson')?.addEventListener('click', () => {
      const jsonStr = JSON.stringify(this.state.exportStateJSON(), null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'ambulance_sim_state.json';
      a.click();
      URL.revokeObjectURL(url);
      this.cb.showToast('⬇ Đã tải xuống ambulance_sim_state.json', 'success');
    });
  }

  _bindGuideModal() {
    const modal = document.getElementById('guideModal');
    document.getElementById('btnOpenGuide')?.addEventListener('click', () => {
      modal?.classList.remove('hidden');
    });
    document.getElementById('btnCloseGuide')?.addEventListener('click', () => {
      modal?.classList.add('hidden');
    });
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  }

  // Cập nhật toàn bộ KPI, danh sách Trạm/Tai nạn và Bảng phân tích
  syncAll(forceRight = false) {
    this._syncKPIs();
    this._syncRoadPills();
    this._syncStationListMini();
    this._syncAccidentListMini();
    this._syncSimButtons();
    if (!this.state.rightPanelCollapsed || forceRight) {
      this.syncRightPanel(forceRight);
    }
  }

  _syncKPIs() {
    const kpi = this.state.getKPIs();
    document.getElementById('kpiV').textContent = String(kpi.V);
    document.getElementById('kpiE').textContent = String(kpi.E);
    document.getElementById('kpiStations').textContent = String(kpi.stationCount);
    document.getElementById('kpiIdle').textContent = String(kpi.idleCount);
    document.getElementById('kpiRescuing').textContent = String(kpi.rescuingCount);
    document.getElementById('kpiRTB').textContent = String(kpi.rtbCount);

    const waitWrap = document.getElementById('kpiWaitingWrap');
    if (kpi.waitingVictims > 0 && (this.state.sim.running || kpi.rescuingCount + kpi.rtbCount > 0)) {
      waitWrap.classList.remove('hidden');
      document.getElementById('kpiWaiting').textContent = String(kpi.waitingVictims);
    } else {
      waitWrap.classList.add('hidden');
    }

    const analysis = this.state.getAnalysis();
    const rightBadge = document.getElementById('rightBadge');
    if (rightBadge) {
      rightBadge.textContent = `F=${analysis.faces}`;
    }
  }

  _syncRoadPills() {
    document.querySelectorAll('.road-pill[data-road]').forEach((pill) => {
      pill.classList.toggle('active', pill.dataset.road === this.state.roadType);
    });
  }

  _syncSimButtons() {
    const pauseBtn = document.getElementById('btnPauseSim');
    if (pauseBtn) {
      pauseBtn.disabled = !this.state.sim.running;
      pauseBtn.textContent = this.state.sim.paused ? '▶ Tiếp' : '⏸ Dừng';
    }

    const runBtn = document.getElementById('btnRunDispatch');
    if (runBtn) {
      const activePatients = this.state.getActivePatientsCount();
      if (activePatients === 0) {
        runBtn.classList.remove('action-primary');
        runBtn.classList.add('action-waiting');
        runBtn.textContent = '⚠️ Chọn điểm bị thương';
      } else {
        runBtn.classList.remove('action-waiting');
        runBtn.classList.add('action-primary');
        runBtn.textContent = `▶ Xuất kích (${activePatients}/${MAX_ACTIVE_PATIENTS_PER_BATCH} người)`;
      }
    }

    // Khóa các khu vực chỉnh sửa đồ thị & trạm khi xe cứu thương đang chạy
    const locked = this.state.isGraphLocked();
    const stepBlocks = document.querySelectorAll('#leftSidebar .step-block');
    if (stepBlocks[0]) stepBlocks[0].classList.toggle('locked-during-sim', locked);
    if (stepBlocks[1]) stepBlocks[1].classList.toggle('locked-during-sim', locked);

    const lockIds = [
      'btnUploadMap',
      'inputStationK',
      'inputVehiclesPerStation',
      'btnAutoPlaceStations',
      'selectPlacementObj',
      'btnPresetWave2',
      'btnLoadDemoSide',
      'btnClearRoadsKeepBg',
    ];
    for (const id of lockIds) {
      const el = document.getElementById(id);
      if (el) el.disabled = locked;
    }
    document.querySelectorAll('.road-pill[data-road]').forEach((el) => {
      el.disabled = locked;
    });
    document.querySelectorAll('#stationListMini button').forEach((el) => {
      if (locked) el.disabled = true;
    });
  }

  _syncStationListMini() {
    const container = document.getElementById('stationListMini');
    if (!container) return;
    const locked = this.state.isGraphLocked();
    const sig =
      `${locked ? 1 : 0}|` +
      this.state.stations.map((s) => `${s.nodeId}:${s.number}:${s.capacity}:${s.available}`).join('|');
    if (sig === this._lastStationsSig) return;
    this._lastStationsSig = sig;

    if (this.state.stations.length === 0) {
      container.innerHTML = `<div style="font-size:11px;color:var(--text-muted)">Chưa có trạm nào — bấm K-Center hoặc phím S trên đỉnh.</div>`;
      return;
    }

    container.innerHTML = this.state.stations
      .map((s) => {
        const lbl = this.state.graph.node(s.nodeId)?.label || s.nodeId;
        return `
        <div class="entity-item">
          <span style="white-space:nowrap"><strong>S${s.number}</strong> · ${lbl} <small style="color:var(--emerald)">(${s.available}/${s.capacity})</small></span>
          <div class="stepper-group">
            <button class="step-mini-btn" data-st-dec="${s.nodeId}" ${locked || s.capacity <= 1 ? 'disabled' : ''}>−</button>
            <span class="step-val">${s.capacity} xe</span>
            <button class="step-mini-btn" data-st-inc="${s.nodeId}" ${locked || s.capacity >= MAX_VEHICLES_PER_STATION ? 'disabled title="Tối đa 2 xe/trạm"' : ''}>+</button>
            <button class="step-mini-btn" data-st-del="${s.nodeId}" ${locked ? 'disabled' : ''} title="Gỡ trạm">✕</button>
          </div>
        </div>
      `;
      })
      .join('');

    container.querySelectorAll('[data-st-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nid = parseInt(btn.dataset.stDec, 10);
        const st = this.state.getStation(nid);
        if (st && st.capacity > 1) {
          this.state.setStationCapacity(nid, st.capacity - 1);
          this.cb.onStateChanged();
        }
      });
    });
    container.querySelectorAll('[data-st-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nid = parseInt(btn.dataset.stInc, 10);
        const st = this.state.getStation(nid);
        if (st && st.capacity < MAX_VEHICLES_PER_STATION) {
          this.state.setStationCapacity(nid, st.capacity + 1);
          this.cb.onStateChanged();
        }
      });
    });
    container.querySelectorAll('[data-st-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nid = parseInt(btn.dataset.stDel, 10);
        this.state.toggleStation(nid);
        this.cb.onStateChanged();
      });
    });
  }

  _syncAccidentListMini() {
    const container = document.getElementById('accidentListMini');
    if (!container) return;
    const activeTotal = this.state.getActivePatientsCount();
    const quotaFull = activeTotal >= MAX_ACTIVE_PATIENTS_PER_BATCH;

    const quotaBadge = document.getElementById('accidentQuotaBadge');
    if (quotaBadge) {
      quotaBadge.textContent = `${activeTotal}/${MAX_ACTIVE_PATIENTS_PER_BATCH} người`;
      quotaBadge.classList.toggle('quota-full', quotaFull);
    }

    const sig =
      `${activeTotal}|` +
      this.state.accidents
        .map((a) => `${a.nodeId}:${a.totalPatients}:${a.rescuedCount}:${a.assignedCount}:${a.status}`)
        .join('|');
    if (sig === this._lastAccidentsSig) return;
    this._lastAccidentsSig = sig;

    if (this.state.accidents.length === 0) {
      container.innerHTML = `<div style="font-size:11px;color:var(--text-muted)">Chưa có điểm bị thương — bấm phím A chọn đỉnh (tối đa ${MAX_ACTIVE_PATIENTS_PER_BATCH} người).</div>`;
      return;
    }

    container.innerHTML = this.state.accidents
      .map((a) => {
        const lbl = this.state.graph.node(a.nodeId)?.label || a.nodeId;
        const isResolved = a.status === INCIDENT_STATUS.RESOLVED;
        const minLocked = a.rescuedCount + a.assignedCount;
        const decDisabled = minLocked > 0 && a.totalPatients <= minLocked;
        const waitBadge =
          !isResolved && a.waitingPatients > 0 && this.state.sim.running
            ? ` <small style="color:var(--amber)">⏳${a.waitingPatients}</small>`
            : '';
        const statusText = isResolved
          ? ` <small style="color:var(--emerald)">Xong</small>`
          : a.rescuedCount > 0
          ? ` <small style="color:#fda4af">(+${a.remainingPatients})</small>`
          : '';
        return `
        <div class="entity-item ${isResolved ? 'incident-resolved' : ''}">
          <span style="white-space:nowrap">${isResolved ? '✅' : '🩹'} <strong>${lbl}</strong>${statusText}${waitBadge}</span>
          <div class="stepper-group">
            <button class="step-mini-btn" data-acc-dec="${a.nodeId}" ${decDisabled ? 'disabled title="Không thể giảm thấp hơn số đã cứu"' : ''}>−</button>
            <span class="step-val">${isResolved ? `${a.rescuedCount}/${a.totalPatients}` : `${a.remainingPatients} ng`}</span>
            <button class="step-mini-btn" data-acc-inc="${a.nodeId}" ${quotaFull ? `disabled title="Đã đủ tối đa ${MAX_ACTIVE_PATIENTS_PER_BATCH} người cho lần chọn này"` : 'title="Thêm 1 nạn nhân mới cho lần chọn này"'}>+</button>
            <button class="step-mini-btn" data-acc-del="${a.nodeId}" title="Xóa điểm sự cố này">✕</button>
          </div>
        </div>
      `;
      })
      .join('');

    container.querySelectorAll('[data-acc-dec]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nid = parseInt(btn.dataset.accDec, 10);
        const acc = this.state.getAccident(nid);
        if (acc) {
          this.state.setAccident(nid, acc.totalPatients - 1, true);
          this.cb.onStateChanged();
        }
      });
    });
    container.querySelectorAll('[data-acc-inc]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nid = parseInt(btn.dataset.accInc, 10);
        const acc = this.state.getAccident(nid);
        if (acc && this.state.getRemainingSelectionQuota() > 0) {
          this.state.setAccident(nid, acc.totalPatients + 1, true);
          if (this.state.sim.running && !this.state.sim.paused && this.state.getWaitingPatientsCount() > 0) {
            this.state.startDispatchSimulation();
          }
          this.cb.onStateChanged();
        } else {
          this.cb.showToast(`Giới hạn tối đa ${MAX_ACTIVE_PATIENTS_PER_BATCH} người cho mỗi lần chọn điều phối`, 'warn');
        }
      });
    });
    container.querySelectorAll('[data-acc-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nid = parseInt(btn.dataset.accDel, 10);
        this.state.removeAccident(nid, true);
        this.cb.onStateChanged();
      });
    });
  }

  syncRightPanel(force = false) {
    const tab = this.state.activeRightTab;
    document.getElementById('lblSimClock').textContent = `t = ${this.state.sim.timeMin.toFixed(2)}p`;

    if (tab === 'fleet') {
      this._renderFleetTab(force);
    } else if (tab === 'euler') {
      this._renderEulerTab(force);
    } else if (tab === 'adj') {
      this._renderAdjTab();
    } else if (tab === 'json') {
      document.getElementById('jsonOutputBox').textContent = JSON.stringify(
        this.state.exportStateJSON(),
        null,
        2
      );
    }
  }

  _renderFleetTab(force = false) {
    const clockEl = document.getElementById('lblSimClock');
    if (clockEl) {
      clockEl.textContent =
        this.state.sim.rescueFinishTimeMin !== null
          ? `Giải cứu: ${this.state.sim.rescueFinishTimeMin.toFixed(2)}p`
          : `t = ${this.state.sim.timeMin.toFixed(2)}p`;
    }

    const fleetEl = document.getElementById('fleetTrackerList');
    const fleetSig = this.state.fleet
      .map((v) => `${v.id}:${v.stage}:${v.readyForRTB}:${v.wave}:${v.currentStationCode}:${v.returnStationCode}`)
      .join('|');

    if (force || fleetSig !== this._lastFleetSig) {
      this._lastFleetSig = fleetSig;
      if (this.state.fleet.length === 0) {
        fleetEl.innerHTML = `<div style="color:var(--text-muted);font-size:12px">Chưa biên chế xe cứu thương nào.</div>`;
      } else {
        fleetEl.innerHTML = this.state.fleet
          .map((v) => {
            const canRecall = v.stage === VEHICLE_STAGE.ON_SCENE || v.stage === VEHICLE_STAGE.EN_ROUTE;
            let routeDesc = `Đang trực tại trạm gốc ${v.currentStationCode}`;
            if (v.stage === VEHICLE_STAGE.EN_ROUTE) {
              routeDesc = `Đợt ${v.wave}: ${v.currentStationCode} → Hiện trường ${v.targetAccidentLabel}`;
            } else if (v.stage === VEHICLE_STAGE.ON_SCENE) {
              routeDesc = `Đợt ${v.wave}: Sơ cứu tại ${v.targetAccidentLabel}`;
            } else if (v.stage === VEHICLE_STAGE.DELIVERING_TO_NEAREST) {
              routeDesc = v.isTwoLegNearest
                ? `Chặng 1: 👤 Chở bệnh nhân → Trạm gần nhất ${v.deliverStationCode}`
                : `👤 Chở bệnh nhân ↩ Trạm gốc ${v.deliverStationCode}`;
            } else if (v.stage === VEHICLE_STAGE.RETURNING_TO_HOME) {
              routeDesc = `Chặng 2: Xe rỗng ↩ Về trạm gốc ${v.returnStationCode}`;
            }

            return `
            <div class="veh-card stage-${v.stage}">
              <div class="veh-top">
                <span class="veh-id">${v.id}${v.carryingVictim ? ' 👤' : ''}</span>
                <span class="stage-pill ${v.stage}">${stageLabelVi(v.stage, v.readyForRTB, v.isTwoLegNearest)}</span>
              </div>
              <div class="veh-meta">
                <span>${routeDesc}</span>
                ${
                  canRecall
                    ? `<button class="mini-hud-btn" data-recall-veh="${v.id}" title="Gọi xe này chạy về trạm ngay">↩ Gọi về trạm</button>`
                    : `<span style="font-family:var(--font-mono)">${v.tripsCompleted} chuyến</span>`
                }
              </div>
            </div>
          `;
          })
          .join('');

        fleetEl.querySelectorAll('[data-recall-veh]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const vid = btn.dataset.recallVeh;
            if (this.state.recallVehicleById(vid)) {
              this.cb.showToast(`↩ Đã gọi ${vid} chạy về trạm`, 'success');
              this.cb.onStateChanged();
            }
          });
        });
      }
    }

    // Thống kê các điểm và tổng số lần bị thương tích lũy qua các đợt
    const statsEl = document.getElementById('nodeInjuryStatsList');
    const totalLbl = document.getElementById('lblTotalInjuries');
    if (statsEl) {
      const stats = this.state.getNodeInjuryStats();
      const totalAll = stats.reduce((s, x) => s + x.totalVictims, 0);
      if (totalLbl) {
        totalLbl.textContent = `Tổng: ${totalAll} lượt`;
      }
      const statsSig = stats.map((x) => `${x.nodeId}:${x.totalVictims}:${x.roundsCount}`).join('|');
      if (force || statsSig !== this._lastInjuryStatsSig) {
        this._lastInjuryStatsSig = statsSig;
        if (stats.length === 0) {
          statsEl.innerHTML = `<div style="color:var(--text-muted);font-size:11.5px">Chưa ghi nhận điểm bị thương nào.</div>`;
        } else {
          statsEl.innerHTML = stats
            .map(
              (item) => `
              <div class="injury-stat-row">
                <span class="injury-stat-node">🩹 Đỉnh <strong>${item.label}</strong></span>
                <span class="injury-stat-val"><strong>${item.totalVictims}</strong> lần <small>(${item.roundsCount} đợt)</small></span>
              </div>
            `
            )
            .join('');
        }
      }
    }

    const logEl = document.getElementById('eventLogList');
    const topId = this.state.logs[0]?.id || 'empty';
    if (force || topId !== this._lastLogTopId) {
      this._lastLogTopId = topId;
      if (this.state.logs.length === 0) {
        logEl.innerHTML = `<div style="color:var(--text-muted);font-size:11.5px">Chưa có sự kiện nào.</div>`;
      } else {
        logEl.innerHTML = this.state.logs
          .slice(0, 50)
          .map(
            (lg) => `
          <div class="log-item cat-${lg.category}">
            <span class="log-stamp">[${lg.simStamp}]</span>
            <span>${lg.message}</span>
          </div>
        `
          )
          .join('');
      }
    }
  }

  _renderEulerTab(force = false) {
    const a = this.state.getAnalysis();
    const sig = `${a.vertices}:${a.edges}:${a.components}:${a.oddDegreeCount}`;
    if (!force && sig === this._lastEulerSig) return;
    this._lastEulerSig = sig;

    const el = document.getElementById('eulerPanelContent');
    el.innerHTML = `
      <div class="euler-formula-card">
        <div style="font-size:11px;color:var(--text-muted);margin-bottom:4px">CÔNG THỨC ĐẶC TRƯNG EULER ĐỒ THỊ PHẲNG</div>
        <div class="euler-eq">F = E − V + C + 1</div>
        <div class="euler-sub">${a.faces} = ${a.edges} − ${a.vertices} + ${a.components} + 1</div>
      </div>

      <div class="stat-grid">
        <div class="stat-cell">
          <span>Số đỉnh |V|</span>
          <strong>${a.vertices}</strong>
        </div>
        <div class="stat-cell">
          <span>Số cạnh |E|</span>
          <strong>${a.edges}</strong>
        </div>
        <div class="stat-cell">
          <span>Thành phần liên thông (C)</span>
          <strong>${a.components} ${a.isConnected ? '✔' : ''}</strong>
        </div>
        <div class="stat-cell">
          <span>Số miền phẳng (F)</span>
          <strong>${a.faces} miền</strong>
        </div>
        <div class="stat-cell">
          <span>Bậc trung bình</span>
          <strong>${a.avgDegree.toFixed(2)}</strong>
        </div>
        <div class="stat-cell">
          <span>Tổng chiều dài đường</span>
          <strong>${a.totalLengthKm.toFixed(2)} km</strong>
        </div>
        <div class="stat-cell" style="grid-column:1 / -1">
          <span>Bất đẳng thức phẳng (E ≤ 3V − 6)</span>
          <strong style="color:${a.satisfiesPlanarBound ? 'var(--emerald)' : 'var(--rose)'}">
            ${
              a.vertices < 3
                ? 'Thỏa mãn (V < 3)'
                : `${a.edges} ≤ ${3 * a.vertices - 6} (${a.satisfiesPlanarBound ? 'Thỏa mãn đồ thị phẳng đơn' : 'Vượt ngưỡng'})`
            }
          </strong>
        </div>
        <div class="stat-cell" style="grid-column:1 / -1">
          <span>Kiểm tra đường đi / chu trình Euler</span>
          <strong style="color:var(--cyan);font-family:var(--font-sans);font-size:12px">${a.eulerStatusVi}</strong>
        </div>
      </div>
    `;
  }

  _renderAdjTab() {
    const a = this.state.getAnalysis();
    const el = document.getElementById('adjPanelContent');
    if (a.adjacencyList.length === 0) {
      el.innerHTML = `<div style="color:var(--text-muted)">Đồ thị chưa có đỉnh nào.</div>`;
      return;
    }

    el.innerHTML = `
      <div class="pane-head">
        <h3>Danh sách kề (${a.vertices} đỉnh)</h3>
        <span class="mono-tag">2|E| = ${a.edges * 2}</span>
      </div>
      ${a.adjacencyList
        .map((row) => {
          const nbText =
            row.neighbors.length === 0
              ? '<em style="color:var(--text-muted)">Đỉnh cô lập</em>'
              : row.neighbors
                  .map((nb) => `${nb.label}(${nb.timeMin.toFixed(1)}p)`)
                  .join(' , ');
          return `
          <div class="adj-row">
            <div class="adj-head">${row.label} ${row.isIntersection ? '[Giao lộ]' : ''} · deg=${row.degree}</div>
            <div class="adj-neighbors">→ ${nbText}</div>
          </div>
        `;
        })
        .join('')}
    `;
  }
}
