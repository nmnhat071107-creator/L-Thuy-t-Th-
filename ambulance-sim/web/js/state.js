// state.js — Quản lý toàn bộ trạng thái ứng dụng, lịch sử Undo (Ctrl+Z), dữ liệu mẫu & mô phỏng

import {
  MERGE_RADIUS,
  EDGE_SNAP_RADIUS,
  ROAD_TYPES,
  addRawNode,
  addRawEdge,
  removeRawEdge,
  recomputeIncidentEdges,
  insertNodeSmart,
  planarInsertRoad,
} from './core/planar_insert.js';
import { shortestPath, analyzeGraph } from './core/shortest_path.js';
import { placeStationsOptimal } from './core/station_placement.js';
import {
  VEHICLE_STATUS,
  ON_SCENE_DURATION_MIN,
  buildFleetFromStations,
  planMultiWaveDispatch,
  dispatchAvailableVehiclesLive,
  commandVehicleReturnToBase,
} from './core/dispatch.js';

export const TOOLS = {
  SELECT: 'select',
  ADD_NODE: 'addNode',
  CONNECT: 'connect',
  STATION: 'station',
  ACCIDENT: 'accident',
  SHORTEST_PATH: 'shortestPath',
  DELETE: 'delete',
};

export function createEmptyGraph() {
  return {
    nodes: new Map(),
    edges: new Map(),
    adj: new Map(),
    nextNodeId: 0,
    nextEdgeId: 0,
    autoLabelCounter: 0,
    intersectionCounter: 0,
  };
}

export class AppState {
  constructor() {
    this.graph = createEmptyGraph();
    this.stations = [];       // [{ nodeId, number, capacity }]
    this.nextStationNumber = 1;
    this.accidents = [];      // [{ nodeId, victims, waitingVictims, assignedVictims, rescuedVictims }]
    this.vehicles = [];       // Live fleet tracked across 4 stages

    // Công cụ & tùy chọn vẽ
    this.activeTool = TOOLS.SELECT;
    this.roadType = 'main';   // 'highway' | 'main' | 'local'
    this.snapToGrid = false;
    this.autoSplit = true;
    this.chainMode = true;

    // Lựa chọn trên bản đồ
    this.selectedNodeIds = new Set();
    this.selectedEdgeId = null;
    this.connectSourceId = null;
    this.pathStartId = null;
    this.pathEndId = null;
    this.highlightedPath = null;
    this.voronoiAssignment = null;
    this.lastPlacementResult = null;
    this.pulseEffects = [];   // [{ x, y, createdAt, label }] Vòng sáng vàng báo tách/gộp giao điểm

    // Điều phối & Hồi trạm RTB
    this.autoRtb = true;
    this.rtbStrategy = 'home'; // 'home' | 'nearest'
    this.simRunning = false;
    this.simPaused = false;
    this.simSpeed = 1.0;
    this.simTimeMin = 0.0;
    this.onSceneMinutes = ON_SCENE_DURATION_MIN;
    this.lastDispatchPlan = null;
    this.dispatchLogs = [];
    this.rescuedTotal = 0;

    // Lịch sử Undo (Ctrl+Z)
    this.undoStack = [];
    this.listeners = new Set();

    // Tải sẵn bản đồ mẫu chuẩn khi mở ứng dụng
    this.loadDemo({ pushUndo: false });
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  emit(reason = 'update') {
    for (const fn of this.listeners) fn(this, reason);
  }

  // ---- Snapshot cho Undo (Ctrl+Z) ----
  pushUndoSnapshot() {
    const snap = {
      nodes: [...this.graph.nodes.values()].map((n) => ({ ...n })),
      edges: [...this.graph.edges.values()].map((e) => ({ ...e })),
      nextNodeId: this.graph.nextNodeId,
      nextEdgeId: this.graph.nextEdgeId,
      autoLabelCounter: this.graph.autoLabelCounter,
      intersectionCounter: this.graph.intersectionCounter,
      stations: this.stations.map((s) => ({ ...s })),
      nextStationNumber: this.nextStationNumber,
      accidents: this.accidents.map((a) => ({ ...a })),
    };
    this.undoStack.push(snap);
    if (this.undoStack.length > 50) this.undoStack.shift();
  }

  undo() {
    if (this.undoStack.length === 0) return false;
    const snap = this.undoStack.pop();
    const g = createEmptyGraph();
    for (const n of snap.nodes) {
      g.nodes.set(n.id, { ...n });
      g.adj.set(n.id, new Set());
    }
    for (const e of snap.edges) {
      g.edges.set(e.id, { ...e });
      g.adj.get(e.u)?.add(e.id);
      g.adj.get(e.v)?.add(e.id);
    }
    g.nextNodeId = snap.nextNodeId;
    g.nextEdgeId = snap.nextEdgeId;
    g.autoLabelCounter = snap.autoLabelCounter;
    g.intersectionCounter = snap.intersectionCounter;

    this.graph = g;
    this.stations = snap.stations.map((s) => ({ ...s }));
    this.nextStationNumber = snap.nextStationNumber;
    this.accidents = snap.accidents.map((a) => ({ ...a }));
    this.selectedNodeIds.clear();
    this.selectedEdgeId = null;
    this.connectSourceId = null;
    this.highlightedPath = null;
    this.resetSimulationState(false);
    this.emit('undo');
    return true;
  }

  // ---- Tải bản đồ mẫu & Xóa bản đồ ----
  loadDemo({ pushUndo = true } = {}) {
    if (pushUndo) this.pushUndoSnapshot();
    this.graph = createEmptyGraph();
    this.stations = [];
    this.nextStationNumber = 1;
    this.accidents = [];
    this.selectedNodeIds.clear();
    this.selectedEdgeId = null;
    this.connectSourceId = null;
    this.pathStartId = null;
    this.pathEndId = null;
    this.highlightedPath = null;
    this.voronoiAssignment = null;

    const pts = [
      [120, 120], [420, 100], [740, 140],
      [100, 320], [400, 340], [760, 320],
      [140, 540], [420, 560], [720, 520],
      [580, 220],
    ];
    const ids = pts.map(([x, y]) => addRawNode(this.graph, x, y));
    const roads = [
      [0, 1, 'main'], [1, 2, 'main'],
      [3, 4, 'local'], [4, 5, 'local'],
      [6, 7, 'main'], [7, 8, 'main'],
      [0, 3, 'local'], [3, 6, 'local'],
      [1, 4, 'local'], [4, 7, 'local'],
      [2, 5, 'highway'], [5, 8, 'highway'],
      [1, 9, 'main'], [9, 5, 'main'],
      [0, 7, 'highway'], [6, 2, 'highway'],
    ];

    for (const [a, b, rt] of roads) {
      planarInsertRoad(this.graph, ids[a], ids[b], rt, 0, 0, { autoSplit: true, mergeRadius: MERGE_RADIUS });
    }

    // Đặt sẵn 2 trạm K-Center (mỗi trạm 2 xe => 4 xe cứu thương) & 1 điểm 5 nạn nhân để demo đợt 2+
    const placement = placeStationsOptimal(this.graph, 2, 'k-center');
    this.lastPlacementResult = placement;
    this.voronoiAssignment = placement.assignment;
    for (const sid of placement.stationNodeIds) {
      this.stations.push({ nodeId: sid, number: this.nextStationNumber++, capacity: 2 });
    }
    const accNode = ids.find((nid) => !this.isStation(nid)) ?? ids[0];
    this.accidents.push({
      nodeId: accNode,
      victims: 5,
      waitingVictims: 5,
      assignedVictims: 0,
      rescuedVictims: 0,
    });

    this.resetSimulationState(false);
    this.emit('demo');
  }

  clearAll({ keepReset = true } = {}) {
    this.pushUndoSnapshot();
    this.graph = createEmptyGraph();
    this.stations = [];
    this.nextStationNumber = 1;
    this.accidents = [];
    this.selectedNodeIds.clear();
    this.selectedEdgeId = null;
    this.connectSourceId = null;
    this.pathStartId = null;
    this.pathEndId = null;
    this.highlightedPath = null;
    this.voronoiAssignment = null;
    this.lastPlacementResult = null;
    if (keepReset) this.resetSimulationState(false);
    this.emit('clear');
  }

  // ---- Đỉnh & Cạnh ----
  addNodeSmartAt(x, y, { snapToEdge = true } = {}) {
    this.pushUndoSnapshot();
    const res = insertNodeSmart(this.graph, x, y, {
      snapToEdge,
      edgeSnapRadius: EDGE_SNAP_RADIUS,
      mergeRadius: MERGE_RADIUS,
    });
    if (res.snappedToEdge) {
      const n = this.graph.nodes.get(res.nodeId);
      this.addYellowPulse(n.x, n.y, 'Tách ngã ba');
    }
    this.recomputeShortestPathIfActive();
    this.emit('graph');
    return res;
  }

  moveNode(nodeId, x, y, { recordUndo = false } = {}) {
    const n = this.graph.nodes.get(nodeId);
    if (!n) return;
    if (recordUndo) this.pushUndoSnapshot();
    n.x = x;
    n.y = y;
    recomputeIncidentEdges(this.graph, nodeId);
    this.recomputeShortestPathIfActive();
    this.emit('graph');
  }

  moveSelectedNodes(dx, dy) {
    if (this.selectedNodeIds.size === 0) return;
    for (const id of this.selectedNodeIds) {
      const n = this.graph.nodes.get(id);
      if (!n) continue;
      n.x += dx;
      n.y += dy;
      recomputeIncidentEdges(this.graph, id);
    }
    this.recomputeShortestPathIfActive();
    this.emit('graph');
  }

  removeNode(nodeId) {
    if (!this.graph.nodes.has(nodeId)) return;
    this.pushUndoSnapshot();
    const adj = [...(this.graph.adj.get(nodeId) ?? [])];
    for (const eid of adj) removeRawEdge(this.graph, eid);
    this.graph.adj.delete(nodeId);
    this.graph.nodes.delete(nodeId);
    this.stations = this.stations.filter((s) => s.nodeId !== nodeId);
    this.accidents = this.accidents.filter((a) => a.nodeId !== nodeId);
    this.selectedNodeIds.delete(nodeId);
    if (this.connectSourceId === nodeId) this.connectSourceId = null;
    if (this.pathStartId === nodeId || this.pathEndId === nodeId) {
      this.pathStartId = null;
      this.pathEndId = null;
      this.highlightedPath = null;
    }
    this.syncFleetPreserveIdle();
    this.emit('graph');
  }

  removeSelectedNodes() {
    if (this.selectedNodeIds.size === 0) return;
    this.pushUndoSnapshot();
    for (const nodeId of [...this.selectedNodeIds]) {
      if (!this.graph.nodes.has(nodeId)) continue;
      const adj = [...(this.graph.adj.get(nodeId) ?? [])];
      for (const eid of adj) removeRawEdge(this.graph, eid);
      this.graph.adj.delete(nodeId);
      this.graph.nodes.delete(nodeId);
      this.stations = this.stations.filter((s) => s.nodeId !== nodeId);
      this.accidents = this.accidents.filter((a) => a.nodeId !== nodeId);
    }
    this.selectedNodeIds.clear();
    this.connectSourceId = null;
    this.highlightedPath = null;
    this.syncFleetPreserveIdle();
    this.emit('graph');
  }

  addRoad(u, v, roadTypeKey = this.roadType, lengthKm = 0, speedKmh = 0) {
    this.pushUndoSnapshot();
    const res = planarInsertRoad(this.graph, u, v, roadTypeKey, lengthKm, speedKmh, {
      autoSplit: this.autoSplit,
      mergeRadius: MERGE_RADIUS,
    });
    for (const nid of [...res.createdNodes, ...res.mergedNodes]) {
      const n = this.graph.nodes.get(nid);
      if (n) {
        this.addYellowPulse(n.x, n.y, res.mergedNodes.includes(nid) ? 'Gộp 12px' : n.label);
      }
    }
    this.recomputeShortestPathIfActive();
    this.emit('graph');
    return res;
  }

  removeEdge(edgeId) {
    if (!this.graph.edges.has(edgeId)) return;
    this.pushUndoSnapshot();
    removeRawEdge(this.graph, edgeId);
    if (this.selectedEdgeId === edgeId) this.selectedEdgeId = null;
    this.recomputeShortestPathIfActive();
    this.emit('graph');
  }

  addYellowPulse(x, y, label = '') {
    this.pulseEffects.push({ x, y, label, createdAt: performance.now() });
  }

  // ---- Trạm & Đội xe ----
  isStation(nodeId) {
    return this.stations.some((s) => s.nodeId === nodeId);
  }

  getStation(nodeId) {
    return this.stations.find((s) => s.nodeId === nodeId) ?? null;
  }

  toggleStation(nodeId, defaultVehicles = 2) {
    if (!this.graph.nodes.has(nodeId)) return;
    this.pushUndoSnapshot();
    const idx = this.stations.findIndex((s) => s.nodeId === nodeId);
    if (idx !== -1) {
      this.stations.splice(idx, 1);
    } else {
      this.stations.push({ nodeId, number: this.nextStationNumber++, capacity: defaultVehicles });
    }
    this.voronoiAssignment = null;
    this.syncFleetPreserveIdle();
    this.emit('stations');
  }

  setStationVehicles(nodeId, capacity) {
    const st = this.getStation(nodeId);
    if (!st) return;
    const clamped = Math.max(1, Math.min(10, Math.round(capacity)));
    this.pushUndoSnapshot();
    st.capacity = clamped;
    this.syncFleetPreserveIdle();
    this.emit('stations');
  }

  placeStationsKCenter(k) {
    this.pushUndoSnapshot();
    const res = placeStationsOptimal(this.graph, k, 'k-center');
    this.stations = [];
    this.nextStationNumber = 1;
    for (const sid of res.stationNodeIds) {
      this.stations.push({ nodeId: sid, number: this.nextStationNumber++, capacity: 2 });
    }
    this.lastPlacementResult = res;
    this.voronoiAssignment = res.assignment;
    this.syncFleetPreserveIdle();
    this.emit('stations');
    return res;
  }

  // ---- Điểm bị thương ----
  getAccident(nodeId) {
    return this.accidents.find((a) => a.nodeId === nodeId) ?? null;
  }

  setOrIncrementAccident(nodeId, deltaOrSet = null) {
    if (!this.graph.nodes.has(nodeId)) return;
    this.pushUndoSnapshot();
    let acc = this.getAccident(nodeId);
    if (!acc) {
      const initial = deltaOrSet !== null ? Math.max(1, Math.min(10, deltaOrSet)) : 1;
      acc = { nodeId, victims: initial, waitingVictims: initial, assignedVictims: 0, rescuedVictims: 0 };
      this.accidents.push(acc);
    } else {
      const nextVal = deltaOrSet !== null ? deltaOrSet : (acc.victims >= 10 ? 1 : acc.victims + 1);
      acc.victims = Math.max(1, Math.min(10, nextVal));
      acc.waitingVictims = Math.max(0, acc.victims - acc.assignedVictims - acc.rescuedVictims);
    }
    this.emit('accidents');
  }

  adjustAccidentVictims(nodeId, delta) {
    const acc = this.getAccident(nodeId);
    if (!acc) return;
    this.pushUndoSnapshot();
    const next = acc.victims + delta;
    if (next <= 0) {
      this.accidents = this.accidents.filter((a) => a.nodeId !== nodeId);
    } else {
      acc.victims = Math.min(10, next);
      acc.waitingVictims = Math.max(0, acc.victims - acc.assignedVictims - acc.rescuedVictims);
    }
    this.emit('accidents');
  }

  removeAccident(nodeId) {
    this.pushUndoSnapshot();
    this.accidents = this.accidents.filter((a) => a.nodeId !== nodeId);
    this.emit('accidents');
  }

  // ---- Dijkstra A -> B ----
  pickPathNode(nodeId) {
    if (this.pathStartId === null || (this.pathStartId !== null && this.pathEndId !== null)) {
      this.pathStartId = nodeId;
      this.pathEndId = null;
      this.highlightedPath = null;
    } else {
      this.pathEndId = nodeId;
      this.recomputeShortestPathIfActive();
    }
    this.emit('path');
  }

  recomputeShortestPathIfActive() {
    if (this.pathStartId !== null && this.pathEndId !== null &&
        this.graph.nodes.has(this.pathStartId) && this.graph.nodes.has(this.pathEndId)) {
      this.highlightedPath = shortestPath(this.graph, this.pathStartId, this.pathEndId);
    } else {
      this.highlightedPath = null;
    }
  }

  clearShortestPath() {
    this.pathStartId = null;
    this.pathEndId = null;
    this.highlightedPath = null;
    this.emit('path');
  }

  // ---- Mô phỏng điều phối 4 giai đoạn & RTB ----
  syncFleetPreserveIdle() {
    this.vehicles = buildFleetFromStations(this.stations);
    for (const v of this.vehicles) {
      const stNode = this.graph.nodes.get(v.currentStationNode);
      if (stNode) {
        v.x = stNode.x;
        v.y = stNode.y;
      }
    }
  }

  resetSimulationState(shouldEmit = true) {
    this.simRunning = false;
    this.simPaused = false;
    this.simTimeMin = 0;
    this.rescuedTotal = 0;
    this.dispatchLogs = [];
    this.lastDispatchPlan = null;
    for (const a of this.accidents) {
      a.waitingVictims = a.victims;
      a.assignedVictims = 0;
      a.rescuedVictims = 0;
    }
    this.syncFleetPreserveIdle();
    if (shouldEmit) this.emit('simulation');
  }

  startDispatchSimulation() {
    if (this.stations.length === 0) throw new Error('Cần đặt ít nhất 1 trạm cứu thương trước khi điều phối');
    if (this.accidents.length === 0) throw new Error('Cần chọn ít nhất 1 điểm bị thương trước khi điều phối');

    this.resetSimulationState(false);

    // Lập kế hoạch tổng thể (cho thống kê dự báo & kiểm chứng đợt 1 / đợt 2+)
    this.lastDispatchPlan = planMultiWaveDispatch(this.graph, this.stations, this.accidents, {
      rtbStrategy: this.rtbStrategy,
      autoRtb: this.autoRtb,
      onSceneMinutes: this.onSceneMinutes,
    });

    // Khởi chạy đợt 1 trực tiếp trên đội xe live
    this.simRunning = true;
    this.simPaused = false;
    this.simTimeMin = 0;
    dispatchAvailableVehiclesLive(this, this.simTimeMin);
    this.emit('dispatchStart');
    return this.lastDispatchPlan;
  }

  recallVehicleToBase(vehicleId) {
    const v = this.vehicles.find((item) => item.id === vehicleId);
    if (!v) return false;
    const ok = commandVehicleReturnToBase(this, v, this.simTimeMin);
    if (ok) {
      this.simRunning = true;
      this.emit('simulation');
    }
    return ok;
  }

  recallAllVehiclesToBase() {
    let any = false;
    for (const v of this.vehicles) {
      if (commandVehicleReturnToBase(this, v, this.simTimeMin)) {
        any = true;
      }
    }
    if (any) {
      this.simRunning = true;
      this.emit('simulation');
    }
    return any;
  }

  // Bước cập nhật mô phỏng thời gian thực (deltaSimMin tính theo phút mô phỏng)
  stepSimulation(deltaRealSec) {
    if (!this.simRunning || this.simPaused) return;
    // Quy ước: tốc độ 1x => 1 phút mô phỏng = 4 giây thật (0.25 phút/giây) cho hoạt ảnh mượt & rõ ràng
    const deltaSimMin = deltaRealSec * 0.25 * this.simSpeed;
    this.simTimeMin += deltaSimMin;

    let anyJustReturned = false;
    let activeCount = 0;

    for (const v of this.vehicles) {
      if (v.status === VEHICLE_STATUS.IDLE) continue;

      if (v.status === VEHICLE_STATUS.EN_ROUTE) {
        const elapsed = this.simTimeMin - v.stageStartSimMin;
        const dur = Math.max(1e-6, v.stageDurationSimMin);
        v.progress = Math.min(1, elapsed / dur);
        const pos = this._samplePath(v.outboundRoute, elapsed);
        if (pos) { v.x = pos.x; v.y = pos.y; v.heading = pos.heading; }

        if (elapsed >= v.stageDurationSimMin) {
          // Tới hiện trường -> Sơ cứu (ON_SCENE)
          v.status = VEHICLE_STATUS.ON_SCENE;
          v.stageStartSimMin = this.simTimeMin;
          v.stageDurationSimMin = this.onSceneMinutes;
          v.progress = 0;
          const accNode = this.graph.nodes.get(v.targetAccidentNode);
          if (accNode) { v.x = accNode.x; v.y = accNode.y; }
          const log = [...this.dispatchLogs].reverse().find((l) => l.vehicleId === v.id && l.wave === v.wave);
          if (log) log.status = 'ON_SCENE';
        }
        activeCount++;
      } else if (v.status === VEHICLE_STATUS.ON_SCENE) {
        const elapsed = this.simTimeMin - v.stageStartSimMin;
        v.progress = Math.min(1, elapsed / Math.max(1e-6, v.stageDurationSimMin));
        v.carryingVictim = true;
        if (this.autoRtb && elapsed >= v.stageDurationSimMin) {
          commandVehicleReturnToBase(this, v, this.simTimeMin);
          const log = [...this.dispatchLogs].reverse().find((l) => l.vehicleId === v.id && l.wave === v.wave);
          if (log) log.status = 'RETURNING_TO_BASE';
        }
        activeCount++;
      } else if (v.status === VEHICLE_STATUS.RETURNING_TO_BASE) {
        const elapsed = this.simTimeMin - v.stageStartSimMin;
        const dur = Math.max(1e-6, v.stageDurationSimMin);
        v.progress = Math.min(1, elapsed / dur);
        const pos = this._samplePath(v.returnRoute, elapsed);
        if (pos) { v.x = pos.x; v.y = pos.y; v.heading = pos.heading; }

        if (elapsed >= v.stageDurationSimMin) {
          // Hoàn tất trả nạn nhân tại trạm RTB -> IDLE
          if (v.carryingVictim) {
            this.rescuedTotal++;
            const acc = this.accidents.find((a) => a.nodeId === v.targetAccidentNode);
            if (acc) {
              acc.assignedVictims = Math.max(0, acc.assignedVictims - 1);
              acc.rescuedVictims = (acc.rescuedVictims ?? 0) + 1;
            }
          }
          const log = [...this.dispatchLogs].reverse().find((l) => l.vehicleId === v.id && l.wave === v.wave);
          if (log) log.status = 'COMPLETED';

          v.currentStationNode = v.returnStationNode ?? v.homeStationNode;
          const stObj = this.getStation(v.currentStationNode);
          if (stObj) {
            v.currentStationNumber = stObj.number;
            v.currentStationCode = `S${stObj.number}`;
          }
          const baseNode = this.graph.nodes.get(v.currentStationNode);
          if (baseNode) { v.x = baseNode.x; v.y = baseNode.y; }
          v.status = VEHICLE_STATUS.IDLE;
          v.carryingVictim = false;
          v.targetAccidentNode = null;
          v.outboundRoute = null;
          v.returnRoute = null;
          v.progress = 0;
          anyJustReturned = true;
        } else {
          activeCount++;
        }
      }
    }

    // Tự động kích hoạt đợt 2+ ngay khi có xe hoàn tất trả nạn nhân về trạm
    if (anyJustReturned) {
      const launched = dispatchAvailableVehiclesLive(this, this.simTimeMin);
      if (launched.length > 0) activeCount += launched.length;
    }

    const totalWaiting = this.getTotalWaitingVictims();
    const onSceneWaitingManual = this.vehicles.some((v) => v.status === VEHICLE_STATUS.ON_SCENE && !this.autoRtb);
    if (activeCount === 0 && totalWaiting === 0 && !onSceneWaitingManual) {
      this.simRunning = false;
    }
  }

  _samplePath(pathResult, elapsedMin) {
    if (!pathResult || !pathResult.reachable || pathResult.nodes.length === 0) return null;
    if (pathResult.legs.length === 0) {
      const n = this.graph.nodes.get(pathResult.nodes[0]);
      return n ? { x: n.x, y: n.y, heading: 0 } : null;
    }
    if (elapsedMin <= 0) {
      const a = this.graph.nodes.get(pathResult.legs[0].from);
      const b = this.graph.nodes.get(pathResult.legs[0].to);
      return { x: a.x, y: a.y, heading: Math.atan2(b.y - a.y, b.x - a.x) };
    }
    for (const leg of pathResult.legs) {
      const start = leg.cumulativeMin - leg.timeMin;
      if (elapsedMin <= leg.cumulativeMin) {
        const k = leg.timeMin > 1e-12 ? Math.max(0, Math.min(1, (elapsedMin - start) / leg.timeMin)) : 1;
        const a = this.graph.nodes.get(leg.from);
        const b = this.graph.nodes.get(leg.to);
        return {
          x: a.x + (b.x - a.x) * k,
          y: a.y + (b.y - a.y) * k,
          heading: Math.atan2(b.y - a.y, b.x - a.x),
        };
      }
    }
    const last = pathResult.legs[pathResult.legs.length - 1];
    const a = this.graph.nodes.get(last.from);
    const b = this.graph.nodes.get(last.to);
    return { x: b.x, y: b.y, heading: Math.atan2(b.y - a.y, b.x - a.x) };
  }

  getTotalWaitingVictims() {
    return this.accidents.reduce((s, a) => s + (a.waitingVictims ?? 0), 0);
  }

  getKpiSummary() {
    const idle = this.vehicles.filter((v) => v.status === VEHICLE_STATUS.IDLE).length;
    const rescuing = this.vehicles.filter(
      (v) => v.status === VEHICLE_STATUS.EN_ROUTE || v.status === VEHICLE_STATUS.ON_SCENE
    ).length;
    const returning = this.vehicles.filter((v) => v.status === VEHICLE_STATUS.RETURNING_TO_BASE).length;
    const waiting = this.getTotalWaitingVictims();
    return {
      V: this.graph.nodes.size,
      E: this.graph.edges.size,
      stations: this.stations.length,
      idleVehicles: idle,
      totalVehicles: this.vehicles.length,
      rescuingVehicles: rescuing,
      returningVehicles: returning,
      waitingVictims: waiting,
      rescuedTotal: this.rescuedTotal,
    };
  }

  exportSnapshotJson() {
    const analysis = analyzeGraph(this.graph);
    const nodes = [...this.graph.nodes.values()].map((n) => ({
      ...n,
      isStation: this.isStation(n.id),
      accidentVictims: this.getAccident(n.id)?.victims ?? 0,
      degree: this.graph.adj.get(n.id)?.size ?? 0,
    }));
    const edges = [...this.graph.edges.values()];
    const stations = this.stations.map((s) => ({
      nodeId: s.nodeId,
      code: `S${s.number}`,
      name: `Trạm S${s.number}`,
      label: this.graph.nodes.get(s.nodeId)?.label ?? '?',
      capacity: s.capacity,
      available: this.vehicles.filter((v) => v.currentStationNode === s.nodeId && v.status === VEHICLE_STATUS.IDLE).length,
    }));
    return {
      ok: true,
      roadTypes: Object.values(ROAD_TYPES),
      limits: { pxPerKm: 60, mergeRadiusPx: MERGE_RADIUS, edgeSnapRadiusPx: EDGE_SNAP_RADIUS },
      analysis,
      state: { nodes, edges, stations, accidents: this.accidents },
      dispatchPlan: this.lastDispatchPlan,
    };
  }
}
