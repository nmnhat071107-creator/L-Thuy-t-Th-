// state.js — Quản lý trạng thái toàn cục AMBULANCE-SIM, vòng đời sự cố ACTIVE/RESOLVED & lịch sử Undo (Ctrl+Z)

import { PX_PER_KM, MERGE_RADIUS, TJUNC_RADIUS, ROAD_TYPES } from './core/geometry.js';
import { PlanarGraph, addNodeWithSnap, insertRoadPlanar } from './core/planar_insert.js';
import { extractClosedFaces } from './core/planar_faces.js';
import { shortestPath, analyzeGraph } from './core/shortest_path.js';
import { placeStations } from './core/station_placement.js';
import {
  MAX_VEHICLES_PER_STATION,
  MAX_ACTIVE_PATIENTS_PER_BATCH,
  INCIDENT_STATUS,
  VEHICLE_STAGE,
  RETURN_STRATEGY,
  DISPATCH_STRATEGY,
  createIncident,
  syncIncidentMetrics,
  isVehicleReturning,
  buildFleetFromStations,
  dispatchIdleVehicles,
  startVehicleRTB,
  recomputeStationAvailability,
} from './core/dispatch.js';

const MAX_UNDO = 50;

export class AppState {
  constructor() {
    this.graph = new PlanarGraph();
    this.stations = [];   // { nodeId, number, capacity, available }
    this.accidents = [];  // Incident: { nodeId, totalPatients, rescuedCount, assignedCount, remainingPatients, waitingPatients, status }
    this.fleet = [];

    this.tool = 'select';
    this.roadType = 'highway';
    this.customRoadLengthKm = 0;
    this.snapGrid = false;
    this.autoSplit = true;
    this.chainMode = false;

    this.selectedNodeIds = new Set();
    this.selectedEdgeId = -1;
    this.hoveredNodeId = -1;
    this.hoveredEdgeId = -1;
    this.cursorWorld = { x: 0, y: 0 };
    this.cursorInside = false;
    this.roadStartNodeId = -1;
    this.marquee = null;

    this.pathQuery = {
      sourceId: -1,
      targetId: -1,
      result: null,
    };

    this.placementResult = null;
    this.showVoronoi = true;

    this.dispatchStrategy = DISPATCH_STRATEGY.GREEDY;
    this.autoRTB = true;
    this.returnStrategy = RETURN_STRATEGY.HOME;
    this.speedMultiplier = 1;

    this.sim = {
      running: false,
      paused: false,
      completed: false,
      timeMin: 0,
      rescueFinishTimeMin: null,
      maxWave: 0,
      totalRescued: 0,
    };

    // Lưu lịch sử tổng số lần bị thương theo từng điểm qua các đợt (sau khi xóa nhãn Đã cứu cũ khỏi map)
    this.archivedInjuryStats = new Map(); // nodeId -> { totalVictims, roundsCount }

    this.highlightRings = [];
    this.logs = [];
    this.undoStack = [];
    this.analysisCache = null;
    this.closedFacesCache = null;

    this.leftPanelCollapsed = false;
    this.rightPanelCollapsed = true;
    this.activeRightTab = 'fleet';
  }

  invalidateAnalysis() {
    this.analysisCache = null;
    this.closedFacesCache = null;
    if (this.selectedEdgeId !== -1 && !this.graph.hasEdge(this.selectedEdgeId)) {
      this.selectedEdgeId = -1;
    }
    if (this.pathQuery.sourceId !== -1 && this.pathQuery.targetId !== -1) {
      if (this.graph.hasNode(this.pathQuery.sourceId) && this.graph.hasNode(this.pathQuery.targetId)) {
        this.pathQuery.result = shortestPath(this.graph, this.pathQuery.sourceId, this.pathQuery.targetId);
      } else {
        this.clearPathQuery();
      }
    }
  }

  getAnalysis() {
    if (!this.analysisCache) {
      this.analysisCache = analyzeGraph(this.graph);
    }
    return this.analysisCache;
  }

  getClosedFaces() {
    if (!this.closedFacesCache) {
      this.closedFacesCache = extractClosedFaces(this.graph);
    }
    return this.closedFacesCache;
  }

  setEdgeNameInteractive(edgeId, name, applyToCorridor = false) {
    if (!this.graph.hasEdge(edgeId)) return 0;
    this.pushUndo();
    const cleanName = String(name || '').trim();
    const ids = applyToCorridor ? this.graph.getCorridorEdgeIds(edgeId) : [edgeId];
    for (const eid of ids) {
      this.graph.setEdgeName(eid, cleanName);
    }
    this.addLog(
      cleanName
        ? `🏷️ Đã đặt tên "${cleanName}" cho ${ids.length > 1 ? `cả tuyến (${ids.length} đoạn)` : 'đoạn đường'}.`
        : `🏷️ Đã xóa tên đường (${ids.length} đoạn).`,
      'info'
    );
    return ids.length;
  }

  setEdgeRoadTypeInteractive(edgeId, roadKey) {
    if (!this.graph.hasEdge(edgeId)) return false;
    this.pushUndo();
    this.graph.setEdgeRoadType(edgeId, roadKey);
    this.invalidateAnalysis();
    return true;
  }

  setEdgeLengthKmInteractive(edgeId, lengthKm) {
    if (!this.graph.hasEdge(edgeId)) return false;
    const km = Number(lengthKm);
    if (!Number.isFinite(km) || km <= 0) return false;
    this.pushUndo();
    const e = this.graph.edge(edgeId);
    const uLbl = this.graph.node(e.u)?.label || e.u;
    const vLbl = this.graph.node(e.v)?.label || e.v;
    this.graph.setEdgeLengthKm(edgeId, km);
    this.invalidateAnalysis();
    this.addLog(`📏 Cập nhật độ dài đoạn ${uLbl}–${vLbl}: ${e.lengthKm.toFixed(2)} km (${e.timeMin.toFixed(2)} phút).`, 'info');
    return true;
  }

  addHighlightRing(x, y, label = '', merged = false) {
    this.highlightRings.push({
      x,
      y,
      label,
      merged,
      bornAt: performance.now(),
      durationMs: 1650,
    });
  }

  addLog(message, category = 'info') {
    const stamp = `${this.sim.timeMin.toFixed(2)}p`;
    this.logs.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      simStamp: stamp,
      wallTime: new Date().toLocaleTimeString('vi-VN', { hour12: false }),
      category,
      message,
    });
    if (this.logs.length > 150) this.logs.length = 150;
  }

  pushUndo() {
    const snap = {
      graph: this.graph.serialize(),
      stations: this.stations.map((s) => ({ ...s })),
      accidents: this.accidents.map((a) => ({ ...a })),
    };
    this.undoStack.push(snap);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const snap = this.undoStack.pop();
    this.stopAndResetSimStateOnly(false);
    this.graph.restore(snap.graph);
    this.stations = snap.stations.map((s) => ({ ...s, available: s.capacity }));
    this.accidents = snap.accidents.map((a) =>
      syncIncidentMetrics({
        nodeId: a.nodeId,
        totalPatients: a.totalPatients,
        rescuedCount: a.rescuedCount || 0,
        assignedCount: 0,
      })
    );
    this.rebuildFleet();
    this.selectedNodeIds.clear();
    this.roadStartNodeId = -1;
    this.placementResult = null;
    this.invalidateAnalysis();
    this.addLog('Đã hoàn tác thao tác trước đó (Ctrl+Z).', 'info');
    return true;
  }

  rebuildFleet() {
    this.fleet = buildFleetFromStations(this.stations, this.graph);
    recomputeStationAvailability(this.stations, this.fleet);
  }

  // Khóa mọi thao tác chỉnh sửa đồ thị/trạm khi xe cứu thương đang chạy trên bản đồ
  isGraphLocked() {
    return this.sim.running || this.fleet.some((v) => v.stage !== VEHICLE_STAGE.IDLE);
  }

  stopAndResetSimStateOnly(resetIncidentsToInitial = true) {
    this.sim.running = false;
    this.sim.paused = false;
    this.sim.completed = false;
    this.sim.timeMin = 0;
    this.sim.rescueFinishTimeMin = null;
    this.sim.maxWave = 0;
    this.sim.totalRescued = 0;
    if (resetIncidentsToInitial) {
      for (const a of this.accidents) {
        a.rescuedCount = 0;
        a.assignedCount = 0;
        syncIncidentMetrics(a);
      }
    }
    this.rebuildFleet();
  }

  // Nút "↺ Đặt lại": đưa toàn bộ xe về trạm IDLE và khôi phục lại số nạn nhân ban đầu (xóa trạng thái Đã cứu)
  resetSimulation(clearAccidentsToo = false) {
    if (clearAccidentsToo) {
      this.pushUndo();
      this.accidents = [];
    }
    this.stopAndResetSimStateOnly(true);
    this.addLog('↺ Đã đưa toàn bộ xe về trạm IDLE và khôi phục trạng thái nạn nhân ban đầu.', 'info');
  }

  // Nút "🧹 Xóa hết điểm bị thương": dọn sạch toàn bộ điểm bị thương & nhãn ✅ Đã cứu trên bản đồ
  clearAllAccidents() {
    if (this.accidents.length === 0) return false;
    this.pushUndo();
    this.accidents = [];
    this.stopAndResetSimStateOnly(false);
    this.addLog('🧹 Đã xóa toàn bộ điểm bị thương và nhãn ✅ Đã cứu trên bản đồ.', 'info');
    return true;
  }

  clearAllGraph(keepUndo = true) {
    if (keepUndo && this.graph.nodes.size > 0) this.pushUndo();
    this.stopAndResetSimStateOnly(false);
    this.graph.clear();
    this.stations = [];
    this.accidents = [];
    this.archivedInjuryStats.clear();
    this.fleet = [];
    this.selectedNodeIds.clear();
    this.roadStartNodeId = -1;
    this.clearPathQuery();
    this.placementResult = null;
    this.invalidateAnalysis();
  }

  clearPathQuery() {
    this.pathQuery = { sourceId: -1, targetId: -1, result: null };
  }

  loadDemoScenario(withPresetDispatchSetup = true) {
    if (this.graph.nodes.size > 0) this.pushUndo();
    this.clearAllGraph(false);

    const baseCoords = [
      [140, 110], [440, 90],  [740, 130],
      [110, 310], [420, 330], [760, 310],
      [150, 510], [440, 530], [740, 490],
      [940, 220], [930, 430],
    ];
    const ids = baseCoords.map(([x, y]) => this.graph.addNode(x, y));

    const demoRoads = [
      [0, 1, 'main', 'Đ. Lê Lợi'],         [1, 2, 'main', 'Đ. Lê Lợi'],         [2, 9, 'main', 'Đ. Phạm Văn Đồng'],
      [3, 4, 'local', 'Đ. Nguyễn Thị Pha'],[4, 5, 'main', 'ĐT 1-3'],            [5, 9, 'local', 'Đ. Phan Chu Trinh'],
      [6, 7, 'main', 'Đ. Võ Văn Kiệt'],    [7, 8, 'main', 'Đ. Võ Văn Kiệt'],    [8, 10, 'local', 'Đ. Hoàng Diệu'],
      [0, 3, 'local', 'Đ. Trần Phú'],      [3, 6, 'local', 'Đ. Trần Phú'],
      [1, 4, 'local', 'Đ. Hai Bà Trưng'],  [4, 7, 'local', 'Đ. Hai Bà Trưng'],
      [2, 5, 'highway', 'Cao tốc CT-01'],  [5, 8, 'highway', 'Cao tốc CT-01'],  [9, 10, 'highway', 'Vành đai Đông'],
      [0, 7, 'highway', 'Cao tốc Bắc–Nam'],
      [6, 2, 'highway', 'Đại lộ Xuyên Tâm'],
    ];

    const newIntersections = [];
    for (const [ia, ib, rType, rName] of demoRoads) {
      const res = insertRoadPlanar(this.graph, ids[ia], ids[ib], rType, {
        autoSplit: true,
        mergeRadius: MERGE_RADIUS,
        name: rName,
      });
      for (const hp of res.highlightPoints) newIntersections.push(hp);
    }

    for (const hp of newIntersections) {
      this.addHighlightRing(hp.x, hp.y, hp.label, hp.merged);
    }

    if (withPresetDispatchSetup) {
      const placed = placeStations(this.graph, 2, 'k-center');
      this.placementResult = placed;
      this.stations = placed.stationNodeIds.map((nid, idx) => ({
        nodeId: nid,
        number: idx + 1,
        capacity: 2,
        available: 2,
      }));
      this.rebuildFleet();

      const accNodeId = !this.isStation(ids[0]) ? ids[0] : ids[6];
      this.setAccident(accNodeId, 5, false);
    }

    this.invalidateAnalysis();
    this.logs = [];
    this.addLog(
      `Đã nạp mạng lưới mẫu: |V|=${this.graph.nodes.size} đỉnh, |E|=${this.graph.edges.size} đoạn đường, 4 xe cứu thương sẵn sàng cứu hộ 5 nạn nhân.`,
      'success'
    );
  }

  // ---- Thao tác Đỉnh & Cạnh ----
  createNodeInteractive(x, y) {
    this.pushUndo();
    const res = addNodeWithSnap(this.graph, x, y, {
      autoSplit: this.autoSplit,
      mergeRadius: MERGE_RADIUS,
      tJunctionRadius: TJUNC_RADIUS,
    });
    if (res.snappedToEdge) {
      const n = this.graph.node(res.nodeId);
      this.addHighlightRing(n.x, n.y, n.label, false);
      this.addLog(`✂️ Đã tự động tách cạnh tạo ngã ba tại đỉnh ${n.label} (${Math.round(n.x)}, ${Math.round(n.y)}).`, 'info');
    }
    this.invalidateAnalysis();
    return res;
  }

  connectNodesInteractive(aId, bId) {
    this.pushUndo();
    try {
      const res = insertRoadPlanar(this.graph, aId, bId, this.roadType, {
        autoSplit: this.autoSplit,
        mergeRadius: MERGE_RADIUS,
        lengthKm: this.customRoadLengthKm > 0 ? this.customRoadLengthKm : 0,
      });
      for (const hp of res.highlightPoints) {
        this.addHighlightRing(hp.x, hp.y, hp.label, hp.merged);
      }
      if (res.createdNodes.length > 0 || res.mergedNodes.length > 0) {
        const createdNames = res.createdNodes.map((id) => this.graph.node(id)?.label).join(', ');
        const mergedNames = res.mergedNodes.map((id) => this.graph.node(id)?.label).join(', ');
        const parts = [];
        if (createdNames) parts.push(`tạo giao lộ ${createdNames}`);
        if (mergedNames) parts.push(`gộp vào đỉnh ${mergedNames} (≤12px)`);
        this.addLog(`✂️ Chèn đường phẳng: ${parts.join(' · ')}.`, 'info');
      }
      this.invalidateAnalysis();
      return { ok: true, result: res };
    } catch (err) {
      this.undoStack.pop();
      return { ok: false, error: err.message };
    }
  }

  deleteNodeById(nodeId, recordUndo = true) {
    if (!this.graph.hasNode(nodeId)) return;
    if (recordUndo) this.pushUndo();
    this.stopAndResetSimStateOnly(true);
    const lbl = this.graph.node(nodeId)?.label || nodeId;
    this.graph.removeNode(nodeId);
    this.stations = this.stations.filter((s) => s.nodeId !== nodeId);
    this.stations.forEach((s, idx) => { s.number = idx + 1; });
    this.accidents = this.accidents.filter((a) => a.nodeId !== nodeId);
    this.selectedNodeIds.delete(nodeId);
    if (this.roadStartNodeId === nodeId) this.roadStartNodeId = -1;
    this.rebuildFleet();
    this.placementResult = null;
    this.invalidateAnalysis();
    this.addLog(`Đã xóa đỉnh ${lbl} và các đoạn đường liên thuộc.`, 'info');
  }

  deleteSelectedNodes() {
    if (this.selectedNodeIds.size === 0) return 0;
    this.pushUndo();
    this.stopAndResetSimStateOnly(true);
    const ids = Array.from(this.selectedNodeIds);
    for (const id of ids) this.graph.removeNode(id);
    this.stations = this.stations.filter((s) => this.graph.hasNode(s.nodeId));
    this.stations.forEach((s, idx) => { s.number = idx + 1; });
    this.accidents = this.accidents.filter((a) => this.graph.hasNode(a.nodeId));
    this.selectedNodeIds.clear();
    this.rebuildFleet();
    this.placementResult = null;
    this.invalidateAnalysis();
    this.addLog(`Đã xóa hàng loạt ${ids.length} đỉnh đã chọn.`, 'info');
    return ids.length;
  }

  deleteEdgeById(edgeId) {
    if (!this.graph.hasEdge(edgeId)) return;
    this.pushUndo();
    this.stopAndResetSimStateOnly(true);
    const e = this.graph.edge(edgeId);
    const uLbl = this.graph.node(e.u)?.label || e.u;
    const vLbl = this.graph.node(e.v)?.label || e.v;
    this.graph.removeEdge(edgeId);
    this.placementResult = null;
    this.invalidateAnalysis();
    this.addLog(`Đã xóa đoạn đường ${uLbl} – ${vLbl}.`, 'info');
  }

  // ---- Trạm cứu thương ----
  isStation(nodeId) {
    return this.stations.some((s) => s.nodeId === nodeId);
  }

  getStation(nodeId) {
    return this.stations.find((s) => s.nodeId === nodeId) || null;
  }

  toggleStation(nodeId, defaultVehicles = 2) {
    if (!this.graph.hasNode(nodeId)) return null;
    this.pushUndo();
    this.stopAndResetSimStateOnly(true);
    const idx = this.stations.findIndex((s) => s.nodeId === nodeId);
    const lbl = this.graph.node(nodeId).label;
    if (idx >= 0) {
      this.stations.splice(idx, 1);
      this.stations.forEach((s, i) => { s.number = i + 1; });
      this.rebuildFleet();
      this.placementResult = null;
      this.addLog(`Đã gỡ Trạm cứu thương khỏi đỉnh ${lbl}.`, 'info');
      return { added: false };
    }
    const number = this.stations.length + 1;
    const st = { nodeId, number, capacity: defaultVehicles, available: defaultVehicles };
    this.stations.push(st);
    this.rebuildFleet();
    this.addLog(`🏥 Đã đặt Trạm S${number} tại đỉnh ${lbl} (${defaultVehicles} xe).`, 'success');
    return { added: true, station: st };
  }

  setStationCapacity(nodeId, capacity) {
    const st = this.getStation(nodeId);
    if (!st) return false;
    const clamped = Math.max(1, Math.min(MAX_VEHICLES_PER_STATION, Math.round(capacity)));
    if (st.capacity === clamped) return true;
    this.pushUndo();
    this.stopAndResetSimStateOnly(true);
    st.capacity = clamped;
    st.available = clamped;
    this.rebuildFleet();
    this.addLog(`Cập nhật biên chế Trạm S${st.number}: ${clamped} xe cứu thương (tối đa ${MAX_VEHICLES_PER_STATION} xe/trạm).`, 'info');
    return true;
  }

  runAutoStationPlacement(k, vehiclesPerStation = 2, objective = 'k-center') {
    if (this.graph.nodes.size === 0) {
      throw new Error('Bản đồ chưa có đỉnh nào để đặt trạm');
    }
    this.pushUndo();
    this.stopAndResetSimStateOnly(true);
    const res = placeStations(this.graph, k, objective);
    this.placementResult = res;
    const cap = Math.max(1, Math.min(MAX_VEHICLES_PER_STATION, Math.round(vehiclesPerStation)));
    this.stations = res.stationNodeIds.map((nid, idx) => ({
      nodeId: nid,
      number: idx + 1,
      capacity: cap,
      available: cap,
    }));
    this.rebuildFleet();
    const labels = res.stationNodeIds.map((id, i) => `S${i + 1}(${this.graph.node(id)?.label})`).join(', ');
    this.addLog(
      `🏥 Đặt ${res.k} trạm tự động (${objective === 'k-center' ? 'K-Center Minimax' : 'K-Median'}): ${labels} · Xa nhất ${res.maxMinutes.toFixed(2)} phút.`,
      'success'
    );
    return res;
  }

  // ---- Quản lý Điểm bị thương (Incident: ACTIVE / RESOLVED) ----
  getAccident(nodeId) {
    return this.accidents.find((a) => a.nodeId === nodeId) || null;
  }

  getActivePatientsCount() {
    let sum = 0;
    for (const a of this.accidents) {
      syncIncidentMetrics(a);
      if (a.status === INCIDENT_STATUS.ACTIVE) sum += a.remainingPatients;
    }
    return sum;
  }

  getRemainingSelectionQuota() {
    return Math.max(0, MAX_ACTIVE_PATIENTS_PER_BATCH - this.getActivePatientsCount());
  }

  getWaitingPatientsCount() {
    let sum = 0;
    for (const a of this.accidents) {
      syncIncidentMetrics(a);
      if (a.status === INCIDENT_STATUS.ACTIVE) sum += a.waitingPatients;
    }
    return sum;
  }

  removeAccident(nodeId, recordUndo = true) {
    const idx = this.accidents.findIndex((a) => a.nodeId === nodeId);
    if (idx < 0) return false;
    if (recordUndo) this.pushUndo();
    const lbl = this.graph.node(nodeId)?.label || nodeId;
    this.accidents.splice(idx, 1);
    this.addLog(`Đã gỡ điểm bị thương tại đỉnh ${lbl}.`, 'info');
    return true;
  }

  // Lưu vào lịch sử thống kê và dọn sạch các điểm đã cứu (RESOLVED) của đợt trước khỏi bản đồ
  archiveAndClearResolvedAccidents() {
    if (this.sim.running) return 0;
    const resolvedList = this.accidents.filter((a) => {
      syncIncidentMetrics(a);
      return a.status === INCIDENT_STATUS.RESOLVED;
    });
    if (resolvedList.length === 0) return 0;

    for (const a of resolvedList) {
      const count = a.rescuedCount > 0 ? a.rescuedCount : a.totalPatients;
      if (count > 0) {
        const prev = this.archivedInjuryStats.get(a.nodeId) || { totalVictims: 0, roundsCount: 0 };
        prev.totalVictims += count;
        prev.roundsCount += 1;
        this.archivedInjuryStats.set(a.nodeId, prev);
      }
    }
    this.accidents = this.accidents.filter((a) => a.status !== INCIDENT_STATUS.RESOLVED);
    return resolvedList.length;
  }

  // Tổng hợp các điểm và tổng số lần/người bị thương tích lũy qua mọi đợt
  getNodeInjuryStats() {
    const map = new Map();
    for (const [nodeId, rec] of this.archivedInjuryStats.entries()) {
      const n = this.graph.node(nodeId);
      if (!n) continue;
      map.set(nodeId, {
        nodeId,
        label: n.label,
        totalVictims: rec.totalVictims,
        roundsCount: rec.roundsCount,
      });
    }
    for (const a of this.accidents) {
      const n = this.graph.node(a.nodeId);
      if (!n) continue;
      const cur = map.get(a.nodeId) || {
        nodeId: a.nodeId,
        label: n.label,
        totalVictims: 0,
        roundsCount: 0,
      };
      cur.totalVictims += a.totalPatients;
      cur.roundsCount += 1;
      map.set(a.nodeId, cur);
    }
    return [...map.values()].sort(
      (x, y) => y.totalVictims - x.totalVictims || x.label.localeCompare(y.label)
    );
  }

  setAccident(nodeId, newTotalPatients, recordUndo = true) {
    if (!this.graph.hasNode(nodeId)) return null;

    // Khi bắt đầu chọn điểm bị thương cho đợt mới sau khi đợt trước đã cứu xong:
    // tự động lưu thống kê & ẩn các chữ "✅ Đã cứu" của đợt trước để bản đồ không bị rối mắt!
    if (newTotalPatients > 0 && !this.sim.running) {
      this.archiveAndClearResolvedAccidents();
    }

    const lbl = this.graph.node(nodeId).label;
    const idx = this.accidents.findIndex((a) => a.nodeId === nodeId);

    if (newTotalPatients <= 0) {
      if (idx >= 0) {
        if (recordUndo) this.pushUndo();
        const ex = this.accidents[idx];
        // Không giảm xuống dưới số đã cứu / đang đón
        if (ex.rescuedCount + ex.assignedCount > 0) {
          ex.totalPatients = ex.rescuedCount + ex.assignedCount;
          syncIncidentMetrics(ex);
          return ex;
        }
        this.accidents.splice(idx, 1);
        this.addLog(`Đã xóa điểm bị thương tại đỉnh ${lbl}.`, 'info');
      }
      return null;
    }

    // Tổng số nạn nhân ACTIVE ở các điểm KHÁC (giới hạn tối đa 5 người / mỗi lần chọn điều phối)
    let otherActive = 0;
    for (const a of this.accidents) {
      syncIncidentMetrics(a);
      if (a.nodeId !== nodeId && a.status === INCIDENT_STATUS.ACTIVE) {
        otherActive += a.remainingPatients;
      }
    }
    const maxActiveForThisNode = Math.max(0, MAX_ACTIVE_PATIENTS_PER_BATCH - otherActive);

    if (idx >= 0) {
      const ex = this.accidents[idx];
      syncIncidentMetrics(ex);
      const minAllowed = Math.max(1, ex.rescuedCount + ex.assignedCount);
      const maxTotalForThisNode = Math.max(minAllowed, ex.rescuedCount + maxActiveForThisNode);
      const clamped = Math.max(minAllowed, Math.min(maxTotalForThisNode, Math.round(newTotalPatients)));
      if (clamped === ex.totalPatients) {
        return ex;
      }
      if (recordUndo) this.pushUndo();
      const wasResolved = ex.status === INCIDENT_STATUS.RESOLVED;
      ex.totalPatients = clamped;
      syncIncidentMetrics(ex);

      if (recordUndo) {
        const totalActiveNow = this.getActivePatientsCount();
        if (wasResolved && ex.status === INCIDENT_STATUS.ACTIVE) {
          this.addLog(
            `🩹 Điểm ${lbl} phát sinh thêm ${ex.remainingPatients} nạn nhân mới (đợt chọn: ${totalActiveNow}/${MAX_ACTIVE_PATIENTS_PER_BATCH}) — kích hoạt lại ACTIVE.`,
            'warn'
          );
        } else {
          this.addLog(
            `🩹 Cập nhật hiện trường ${lbl}: cần cứu ${ex.remainingPatients} người (tổng đợt chọn: ${totalActiveNow}/${MAX_ACTIVE_PATIENTS_PER_BATCH}).`,
            'warn'
          );
        }
      }
      return ex;
    }

    if (maxActiveForThisNode <= 0) {
      return null;
    }

    if (recordUndo) this.pushUndo();
    const clampedNew = Math.max(1, Math.min(maxActiveForThisNode, Math.round(newTotalPatients)));
    const inc = createIncident(nodeId, clampedNew);
    this.accidents.push(inc);
    if (recordUndo) {
      const totalActiveNow = this.getActivePatientsCount();
      this.addLog(
        `🩹 Đánh dấu hiện trường mới tại đỉnh ${lbl}: ${inc.totalPatients} người (tổng đợt chọn: ${totalActiveNow}/${MAX_ACTIVE_PATIENTS_PER_BATCH}).`,
        'warn'
      );
    }
    return inc;
  }

  // ---- Khởi chạy Điều phối: CHẶN tuyệt đối khi không còn nạn nhân ACTIVE nào cần cứu ----
  startDispatchSimulation() {
    if (this.stations.length === 0) {
      throw new Error('Chưa có trạm cứu thương nào! Hãy đặt trạm (phím S hoặc K-Center) trước.');
    }

    const activePatientsCount = this.getActivePatientsCount();
    if (this.accidents.length === 0 || activePatientsCount === 0) {
      return {
        blocked: true,
        reason: 'no_active_incidents',
        message: '⚠️ Chưa có điểm bị thương mới! Vui lòng chọn thêm điểm bị thương trên bản đồ (phím A) trước khi xuất kích.',
        dispatchedCount: 0,
        waitingCount: 0,
      };
    }

    const waitingBefore = this.getWaitingPatientsCount();
    if (waitingBefore === 0) {
      return {
        blocked: false,
        alreadyAssigned: true,
        message: 'Các nạn nhân hiện tại đều đã có xe cứu thương đang di chuyển tới đón.',
        dispatchedCount: 0,
        waitingCount: 0,
      };
    }

    // Nếu tất cả xe đang IDLE (bắt đầu đợt điều phối mới), đặt lại đồng hồ đo thời gian giải cứu từ 0.00p
    const allVehiclesIdle = this.fleet.every((v) => v.stage === VEHICLE_STAGE.IDLE);
    if (allVehiclesIdle) {
      this.sim.timeMin = 0;
      this.sim.rescueFinishTimeMin = null;
      this.sim.maxWave = 0;
      this.sim.totalRescued = 0;
    }

    this.sim.running = true;
    this.sim.paused = false;
    this.sim.completed = false;

    const { dispatched, unreachableWarnings } = dispatchIdleVehicles({
      graph: this.graph,
      fleet: this.fleet,
      stations: this.stations,
      accidents: this.accidents,
      strategy: this.dispatchStrategy,
      returnStrategy: this.returnStrategy,
      simTimeMin: this.sim.timeMin,
      isFollowUpWave: this.sim.maxWave > 0,
    });

    for (const w of unreachableWarnings) {
      this.addLog(`⚠️ ${w}`, 'error');
    }

    for (const d of dispatched) {
      this.sim.maxWave = Math.max(this.sim.maxWave, d.wave);
      this.addLog(
        `🚑 Đợt ${d.wave}: ${d.vehicleId} xuất kích từ ${d.fromStationCode}(${d.fromNodeLabel}) → ${d.toAccidentLabel} [${d.pathLabels.join('→')}] · ${d.lengthKm.toFixed(2)} km · ${d.timeMin.toFixed(2)} phút.`,
        'dispatch'
      );
    }

    const stillWaiting = this.getWaitingPatientsCount();
    if (stillWaiting > 0 && dispatched.length > 0) {
      this.addLog(
        `⏳ Đã điều tối đa ${dispatched.length} xe rảnh (1 xe = 1 người). Còn ${stillWaiting} người chờ xe đợt sau — xe về trạm sớm nhất sẽ tự động quay lại đón!`,
        'warn'
      );
    }

    return {
      blocked: false,
      dispatchedCount: dispatched.length,
      waitingCount: stillWaiting,
      unreachableWarnings,
    };
  }

  recallVehicleById(vehicleId) {
    const veh = this.fleet.find((v) => v.id === vehicleId);
    if (!veh) return false;
    if (veh.stage !== VEHICLE_STAGE.ON_SCENE && veh.stage !== VEHICLE_STAGE.EN_ROUTE) return false;

    const info = startVehicleRTB({
      graph: this.graph,
      vehicle: veh,
      stations: this.stations,
      accidents: this.accidents,
      returnStrategy: this.returnStrategy,
      simTimeMin: this.sim.timeMin,
    });

    if (info) {
      this.sim.running = true;
      this.sim.paused = false;
      this.addLog(
        `↩ Gọi ${veh.id}${info.carryingVictim ? '👤' : ''} chạy về trạm ${info.targetStationCode} (${info.targetStationLabel}) · ${info.timeMin.toFixed(2)} phút.`,
        'rtb'
      );
      return true;
    }
    return false;
  }

  recallAllActiveVehicles() {
    const onSceneList = this.fleet.filter((v) => v.stage === VEHICLE_STAGE.ON_SCENE);
    const targets =
      onSceneList.length > 0
        ? onSceneList
        : this.fleet.filter((v) => v.stage === VEHICLE_STAGE.EN_ROUTE);

    let count = 0;
    for (const veh of targets) {
      if (this.recallVehicleById(veh.id)) count += 1;
    }
    return count;
  }

  getKPIs() {
    const V = this.graph.nodes.size;
    const E = this.graph.edges.size;
    const stationCount = this.stations.length;
    let idleCount = 0;
    let rescuingCount = 0;
    let rtbCount = 0;

    for (const v of this.fleet) {
      if (v.stage === VEHICLE_STAGE.IDLE) idleCount += 1;
      else if (isVehicleReturning(v.stage)) rtbCount += 1;
      else rescuingCount += 1;
    }

    const activePatients = this.getActivePatientsCount();
    const waitingVictims = this.getWaitingPatientsCount();
    const totalVictims = this.accidents.reduce((s, a) => s + a.totalPatients, 0);

    return {
      V,
      E,
      stationCount,
      totalFleet: this.fleet.length,
      idleCount,
      rescuingCount,
      rtbCount,
      activePatients,
      waitingVictims,
      totalVictims,
      rescuedVictims: this.sim.totalRescued,
    };
  }

  exportStateJSON() {
    const euler = this.getAnalysis();
    return {
      ok: true,
      engine: 'AMBULANCE-SIM Planar Graph Engine',
      limits: {
        pxPerKm: PX_PER_KM,
        mergeRadiusPx: MERGE_RADIUS,
        tJunctionRadiusPx: TJUNC_RADIUS,
        minVehiclesPerStation: 1,
        maxVehiclesPerStation: MAX_VEHICLES_PER_STATION,
        maxActivePatientsPerBatch: MAX_ACTIVE_PATIENTS_PER_BATCH,
      },
      euler: {
        V: euler.vertices,
        E: euler.edges,
        C: euler.components,
        F: euler.faces,
        formula: `${euler.faces} = ${euler.edges} - ${euler.vertices} + ${euler.components} + 1`,
        isConnected: euler.isConnected,
        eulerStatus: euler.eulerStatusVi,
      },
      state: {
        nodes: this.graph.nodeList().map((n) => ({
          id: n.id,
          label: n.label,
          x: n.x,
          y: n.y,
          isIntersection: n.isIntersection,
          isStation: this.isStation(n.id),
          accidentRemaining: this.getAccident(n.id)?.remainingPatients || 0,
          degree: this.graph.degree(n.id),
        })),
        edges: this.graph.edgeList().map((e) => ({
          id: e.id,
          u: e.u,
          v: e.v,
          type: e.type,
          typeName: e.typeName,
          speedKmh: e.speedKmh,
          lengthKm: Number(e.lengthKm.toFixed(4)),
          minutes: Number(e.timeMin.toFixed(4)),
        })),
        stations: this.stations.map((s) => ({
          nodeId: s.nodeId,
          code: `S${s.number}`,
          label: this.graph.node(s.nodeId)?.label || '',
          capacity: s.capacity,
          available: s.available,
        })),
        accidents: this.accidents.map((a) => ({
          nodeId: a.nodeId,
          label: this.graph.node(a.nodeId)?.label || '',
          totalPatients: a.totalPatients,
          rescuedCount: a.rescuedCount,
          assignedCount: a.assignedCount,
          remainingPatients: a.remainingPatients,
          waitingPatients: a.waitingPatients,
          status: a.status,
        })),
        fleet: this.fleet.map((v) => ({
          id: v.id,
          stage: v.stage,
          wave: v.wave,
          homeStation: v.homeStationCode,
          currentStation: v.currentStationCode,
          returnStation: v.returnStationCode || null,
          carryingVictim: v.carryingVictim,
          x: Number(v.x.toFixed(1)),
          y: Number(v.y.toFixed(1)),
        })),
      },
      roadTypes: Object.values(ROAD_TYPES).map((r) => ({
        code: r.code,
        name: r.key,
        labelVi: r.labelVi,
        speedKmh: r.speedKmh,
      })),
    };
  }
}
