// dispatch.js — Điều phối đa trạm (1 xe = 1 người), tự động đón đợt 2+ & chu trình 4 giai đoạn + RTB
// Đồng nhất 1-1 với src/dispatch.cpp

import { INF, dijkstra, pathFromTree, reversePath } from './shortest_path.js';

export const VEHICLE_STATUS = {
  IDLE: 'IDLE',
  EN_ROUTE: 'EN_ROUTE',
  ON_SCENE: 'ON_SCENE',
  RETURNING_TO_BASE: 'RETURNING_TO_BASE',
};

export const STATUS_LABELS_VI = {
  IDLE: 'Sẵn sàng tại trạm',
  EN_ROUTE: 'Xuất kích đến hiện trường',
  ON_SCENE: 'Sơ cứu tại hiện trường',
  RETURNING_TO_BASE: 'Chạy về trạm cứu thương',
};

export const ON_SCENE_DURATION_MIN = 0.4;

export function buildFleetFromStations(stations) {
  const sorted = [...stations].sort((a, b) => a.number - b.number);
  const fleet = [];
  let idx = 0;
  for (const st of sorted) {
    for (let k = 0; k < st.capacity; k++) {
      idx++;
      const id = `AMB-${String(idx).padStart(2, '0')}`;
      fleet.push({
        id,
        index: idx,
        homeStationNode: st.nodeId,
        homeStationNumber: st.number,
        homeStationCode: `S${st.number}`,
        currentStationNode: st.nodeId,
        currentStationNumber: st.number,
        currentStationCode: `S${st.number}`,
        status: VEHICLE_STATUS.IDLE,
        carryingVictim: false,
        wave: 0,
        targetAccidentNode: null,
        returnStationNode: null,
        returnStationCode: null,
        outboundRoute: null,
        returnRoute: null,
        stageStartSimMin: 0,
        stageDurationSimMin: 0,
        progress: 0,
        x: null,
        y: null,
        heading: 0,
      });
    }
  }
  return fleet;
}

export function chooseReturnStation(stations, accTree, homeStationNode, rtbStrategy = 'home') {
  if (rtbStrategy === 'home') {
    const home = stations.find((s) => s.nodeId === homeStationNode);
    if (home && accTree.reachable(home.nodeId)) return home;
  }
  let best = null;
  let bestDist = INF;
  for (const st of stations) {
    const d = accTree.distanceTo(st.nodeId);
    if (d < bestDist - 1e-9) {
      bestDist = d;
      best = st;
    }
  }
  return best ?? stations.find((s) => s.nodeId === homeStationNode) ?? null;
}

// Tính nội suy tọa độ & góc hướng của xe dọc theo PathResult tại thời gian tElapsedMin trên tuyến
export function samplePositionAlongPath(graph, pathResult, elapsedMin) {
  if (!pathResult || !pathResult.reachable || pathResult.nodes.length === 0) {
    return null;
  }
  if (pathResult.legs.length === 0) {
    const n = graph.nodes.get(pathResult.nodes[0]);
    return n ? { x: n.x, y: n.y, heading: 0, done: true } : null;
  }
  if (elapsedMin <= 0) {
    const a = graph.nodes.get(pathResult.legs[0].from);
    const b = graph.nodes.get(pathResult.legs[0].to);
    return { x: a.x, y: a.y, heading: Math.atan2(b.y - a.y, b.x - a.x), done: false };
  }
  for (const leg of pathResult.legs) {
    const start = leg.cumulativeMin - leg.timeMin;
    if (elapsedMin <= leg.cumulativeMin) {
      const k = leg.timeMin > 1e-12 ? Math.max(0, Math.min(1, (elapsedMin - start) / leg.timeMin)) : 1;
      const a = graph.nodes.get(leg.from);
      const b = graph.nodes.get(leg.to);
      return {
        x: a.x + (b.x - a.x) * k,
        y: a.y + (b.y - a.y) * k,
        heading: Math.atan2(b.y - a.y, b.x - a.x),
        done: false,
      };
    }
  }
  const lastLeg = pathResult.legs[pathResult.legs.length - 1];
  const a = graph.nodes.get(lastLeg.from);
  const b = graph.nodes.get(lastLeg.to);
  return { x: b.x, y: b.y, heading: Math.atan2(b.y - a.y, b.x - a.x), done: true };
}

// Lập kế hoạch điều phối đầy đủ đa đợt (1 xe = 1 người + tự động đón đợt 2+)
export function planMultiWaveDispatch(graph, stations, accidents, { rtbStrategy = 'home', autoRtb = true, onSceneMinutes = ON_SCENE_DURATION_MIN } = {}) {
  if (!accidents || accidents.length === 0) {
    throw new Error('Chưa chọn điểm bị thương nào trên bản đồ');
  }
  const sortedStations = [...stations].sort((a, b) => a.number - b.number);
  const stationMap = new Map(sortedStations.map((s) => [s.nodeId, s]));
  const warnings = [];
  if (sortedStations.length === 0) {
    warnings.push('Chưa có trạm cứu thương nào trên bản đồ');
  }

  const accTrees = accidents.map((a) => dijkstra(graph, a.nodeId));
  const simVehicles = [];
  let vIdx = 0;
  for (const st of sortedStations) {
    for (let k = 0; k < st.capacity; k++) {
      vIdx++;
      simVehicles.push({
        id: `AMB-${String(vIdx).padStart(2, '0')}`,
        index: vIdx,
        homeStationNode: st.nodeId,
        homeStationNumber: st.number,
        currentStationNode: st.nodeId,
        currentStationNumber: st.number,
        readyTimeMin: 0,
        lastWave: 0,
      });
    }
  }

  const need = accidents.map((a) => a.victims);
  const totalVictims = need.reduce((s, v) => s + v, 0);
  const outcome = accidents.map((a) => ({
    nodeId: a.nodeId,
    label: graph.nodes.get(a.nodeId)?.label ?? '?',
    victims: a.victims,
    wave1Assigned: 0,
    waitingAfterWave1: 0,
    assigned: 0,
    unserved: 0,
  }));

  const routes = [];
  let wave1Dispatched = 0;
  let totalTimeMin = 0;
  let maxWave1TimeMin = 0;
  let makespanMin = 0;
  let wavesCount = 0;

  function emitSortie(sv, accIdx, waveNum) {
    const outbound = reversePath(graph, pathFromTree(graph, accTrees[accIdx], sv.currentStationNode));
    const retSt = chooseReturnStation(sortedStations, accTrees[accIdx], sv.homeStationNode, rtbStrategy);
    const retNode = retSt ? retSt.nodeId : sv.homeStationNode;
    const retNumber = retSt ? retSt.number : sv.homeStationNumber;
    const retPath = pathFromTree(graph, accTrees[accIdx], retNode);

    const dispatchTimeMin = sv.readyTimeMin;
    const arrivalSceneMin = dispatchTimeMin + outbound.timeMin;
    const departSceneMin = arrivalSceneMin + onSceneMinutes;
    const arrivalBaseMin = departSceneMin + retPath.timeMin;

    const r = {
      vehicleId: sv.id,
      vehicleIndex: sv.index,
      wave: waveNum,
      stationNode: sv.currentStationNode,
      stationCode: `S${sv.currentStationNumber}`,
      stationName: `Trạm S${sv.currentStationNumber}`,
      stationLabel: graph.nodes.get(sv.currentStationNode)?.label ?? '?',
      accidentNode: accidents[accIdx].nodeId,
      accidentIndex: accIdx,
      accidentLabel: graph.nodes.get(accidents[accIdx].nodeId)?.label ?? '?',
      returnStationNode: retNode,
      returnStationCode: `S${retNumber}`,
      returnStationLabel: graph.nodes.get(retNode)?.label ?? '?',
      dispatchTimeMin,
      arrivalSceneMin,
      onSceneMinutes,
      departSceneMin,
      arrivalBaseMin,
      ...outbound,
      returnRoute: retPath,
    };

    sv.readyTimeMin = arrivalBaseMin;
    sv.currentStationNode = retNode;
    sv.currentStationNumber = retNumber;
    sv.lastWave = waveNum;

    routes.push(r);
    outcome[accIdx].assigned += 1;
    if (waveNum === 1) {
      outcome[accIdx].wave1Assigned += 1;
      wave1Dispatched++;
      maxWave1TimeMin = Math.max(maxWave1TimeMin, arrivalSceneMin);
    }
    wavesCount = Math.max(wavesCount, waveNum);
    totalTimeMin += outbound.timeMin;
    makespanMin = Math.max(makespanMin, arrivalBaseMin);
  }

  // Đợt 1: Global Greedy trên mọi cặp (xe đang sẵn sàng, điểm bị thương)
  const pairs = [];
  for (let vi = 0; vi < simVehicles.length; vi++) {
    for (let ai = 0; ai < accidents.length; ai++) {
      const t = accTrees[ai].distanceTo(simVehicles[vi].currentStationNode);
      if (t < INF) pairs.push({ t, vi, ai });
    }
  }
  pairs.sort((p, q) => p.t - q.t || p.vi - q.vi || p.ai - q.ai);

  const usedWave1 = new Set();
  for (const pair of pairs) {
    if (usedWave1.has(pair.vi) || need[pair.ai] <= 0) continue;
    usedWave1.add(pair.vi);
    emitSortie(simVehicles[pair.vi], pair.ai, 1);
    need[pair.ai]--;
  }

  let waitingAfterWave1 = 0;
  for (let ai = 0; ai < accidents.length; ai++) {
    outcome[ai].waitingAfterWave1 = need[ai];
    waitingAfterWave1 += need[ai];
  }

  if (waitingAfterWave1 > 0) {
    warnings.push(`Đợt 1 điều ${wave1Dispatched} xe, còn ${waitingAfterWave1} nạn nhân giữ trạng thái chờ xe đợt sau`);
  }

  // Đợt 2+: ngay khi chiếc xe RTB sớm nhất & tiện nhất trả nạn nhân xong, tự động xuất kích
  while (true) {
    const remaining = need.reduce((s, v) => s + v, 0);
    if (remaining <= 0) break;

    let minReady = INF;
    for (const sv of simVehicles) {
      let canReach = false;
      for (let ai = 0; ai < accidents.length; ai++) {
        if (need[ai] > 0 && accTrees[ai].reachable(sv.currentStationNode)) {
          canReach = true;
          break;
        }
      }
      if (canReach && sv.readyTimeMin < minReady) minReady = sv.readyTimeMin;
    }
    if (!Number.isFinite(minReady)) break;

    let bestVi = -1;
    let bestAi = -1;
    let bestTravel = INF;
    for (let vi = 0; vi < simVehicles.length; vi++) {
      if (simVehicles[vi].readyTimeMin > minReady + 1e-9) continue;
      for (let ai = 0; ai < accidents.length; ai++) {
        if (need[ai] <= 0) continue;
        const d = accTrees[ai].distanceTo(simVehicles[vi].currentStationNode);
        if (d < bestTravel - 1e-9) {
          bestTravel = d;
          bestVi = vi;
          bestAi = ai;
        }
      }
    }
    if (bestVi === -1 || bestAi === -1) break;

    emitSortie(simVehicles[bestVi], bestAi, simVehicles[bestVi].lastWave + 1);
    need[bestAi]--;
  }

  let totalUnserved = 0;
  for (let ai = 0; ai < accidents.length; ai++) {
    outcome[ai].unserved = need[ai];
    totalUnserved += need[ai];
    if (need[ai] > 0) {
      warnings.push(`KHÔNG THỂ TIẾP CẬN: điểm ${outcome[ai].label} còn ${need[ai]} nạn nhân không có đường đi từ trạm nào`);
    }
  }

  return {
    strategy: 'greedy',
    rtbStrategy,
    autoRtb,
    shortage: waitingAfterWave1 > 0 || totalUnserved > 0,
    hasWaitingQueue: waitingAfterWave1 > 0,
    waitingCountAfterWave1: waitingAfterWave1,
    wavesCount,
    totalVictims,
    wave1Dispatched,
    totalDispatched: routes.length,
    totalUnserved,
    totalTimeMin,
    maxWave1TimeMin,
    makespanMin,
    totalTimeH: totalTimeMin / 60.0,
    maxTimeH: maxWave1TimeMin / 60.0,
    warnings,
    accidents: outcome,
    routes,
  };
}

// Điều phối động theo thời gian thực cho các xe đang IDLE (dùng cho cả đợt 1 & tự động đợt 2+ khi xe về trạm)
export function dispatchAvailableVehiclesLive(simState, simTimeMin) {
  const { graph, stations, accidents, vehicles, rtbStrategy, onSceneMinutes = ON_SCENE_DURATION_MIN } = simState;
  const idleVehicles = vehicles.filter((v) => v.status === VEHICLE_STATUS.IDLE);
  if (idleVehicles.length === 0) return [];

  const activeAccidents = accidents.filter((a) => (a.waitingVictims ?? a.victims) > 0);
  if (activeAccidents.length === 0) return [];

  const accTrees = new Map();
  for (const a of activeAccidents) {
    accTrees.set(a.nodeId, dijkstra(graph, a.nodeId));
  }

  const pairs = [];
  for (const v of idleVehicles) {
    for (const a of activeAccidents) {
      const tree = accTrees.get(a.nodeId);
      const t = tree.distanceTo(v.currentStationNode);
      if (t < INF) {
        pairs.push({ t, v, a, tree });
      }
    }
  }
  pairs.sort((p, q) => p.t - q.t || p.v.index - q.v.index);

  const launched = [];
  const usedV = new Set();

  for (const { v, a, tree } of pairs) {
    if (usedV.has(v.id)) continue;
    const waiting = a.waitingVictims ?? a.victims;
    if (waiting <= 0) continue;

    usedV.add(v.id);
    a.waitingVictims = waiting - 1;
    a.assignedVictims = (a.assignedVictims ?? 0) + 1;

    const outbound = reversePath(graph, pathFromTree(graph, tree, v.currentStationNode));
    const retSt = chooseReturnStation(stations, tree, v.homeStationNode, rtbStrategy);
    const retNode = retSt ? retSt.nodeId : v.homeStationNode;
    const retCode = retSt ? `S${retSt.number}` : v.homeStationCode;
    const retPath = pathFromTree(graph, tree, retNode);

    v.wave = (v.wave || 0) + 1;
    v.status = VEHICLE_STATUS.EN_ROUTE;
    v.carryingVictim = false;
    v.targetAccidentNode = a.nodeId;
    v.targetAccidentLabel = graph.nodes.get(a.nodeId)?.label ?? '?';
    v.returnStationNode = retNode;
    v.returnStationCode = retCode;
    v.outboundRoute = outbound;
    v.returnRoute = retPath;
    v.stageStartSimMin = simTimeMin;
    v.stageDurationSimMin = outbound.timeMin;
    v.progress = 0;

    const stNode = graph.nodes.get(v.currentStationNode);
    if (stNode) {
      v.x = stNode.x;
      v.y = stNode.y;
    }

    const logEntry = {
      id: `${v.id}-W${v.wave}-${simState.dispatchLogs.length + 1}`,
      vehicleId: v.id,
      wave: v.wave,
      fromCode: v.currentStationCode,
      fromLabel: stNode?.label ?? '?',
      toLabel: v.targetAccidentLabel,
      returnCode: retCode,
      routeLabels: outbound.nodes.map((nid) => graph.nodes.get(nid)?.label ?? '?').join(' → '),
      lengthKm: outbound.lengthKm,
      timeMin: outbound.timeMin,
      returnTimeMin: retPath.timeMin,
      dispatchTimeMin: simTimeMin,
      arrivalSceneMin: simTimeMin + outbound.timeMin,
      status: 'EN_ROUTE',
    };
    simState.dispatchLogs.push(logEntry);
    launched.push(v);
  }

  return launched;
}

// Chuyển một xe đang ON_SCENE hoặc EN_ROUTE sang trạng thái RETURNING_TO_BASE (hồi trạm RTB)
export function commandVehicleReturnToBase(simState, vehicle, simTimeMin) {
  if (!vehicle) return false;
  if (vehicle.status === VEHICLE_STATUS.IDLE || vehicle.status === VEHICLE_STATUS.RETURNING_TO_BASE) {
    return false;
  }

  const { graph, stations, accidents, rtbStrategy } = simState;

  if (vehicle.status === VEHICLE_STATUS.ON_SCENE) {
    // Recompute return path in case RTB strategy changed while waiting on scene
    const tree = dijkstra(graph, vehicle.targetAccidentNode);
    const retSt = chooseReturnStation(stations, tree, vehicle.homeStationNode, rtbStrategy);
    const retNode = retSt ? retSt.nodeId : vehicle.homeStationNode;
    const retCode = retSt ? `S${retSt.number}` : vehicle.homeStationCode;
    vehicle.returnStationNode = retNode;
    vehicle.returnStationCode = retCode;
    vehicle.returnRoute = pathFromTree(graph, tree, retNode);
    vehicle.carryingVictim = true;
    vehicle.status = VEHICLE_STATUS.RETURNING_TO_BASE;
    vehicle.stageStartSimMin = simTimeMin;
    vehicle.stageDurationSimMin = vehicle.returnRoute.timeMin;
    vehicle.progress = 0;
    return true;
  }

  if (vehicle.status === VEHICLE_STATUS.EN_ROUTE) {
    // Hủy xuất kích giữa chừng: trả lại 1 nạn nhân về hàng đợi tại hiện trường và quay về trạm theo node gần nhất trên tuyến
    const acc = accidents.find((a) => a.nodeId === vehicle.targetAccidentNode);
    if (acc && acc.assignedVictims > 0) {
      acc.assignedVictims -= 1;
      acc.waitingVictims = (acc.waitingVictims ?? 0) + 1;
    }
    const elapsed = Math.max(0, simTimeMin - vehicle.stageStartSimMin);
    const legs = vehicle.outboundRoute?.legs ?? [];
    let anchorNode = vehicle.currentStationNode;
    let bestDist = Infinity;
    for (const leg of legs) {
      const nFrom = graph.nodes.get(leg.from);
      const nTo = graph.nodes.get(leg.to);
      if (nFrom && vehicle.x !== null) {
        const d = Math.hypot(nFrom.x - vehicle.x, nFrom.y - vehicle.y);
        if (d < bestDist) { bestDist = d; anchorNode = nFrom.id; }
      }
      if (nTo && vehicle.x !== null) {
        const d = Math.hypot(nTo.x - vehicle.x, nTo.y - vehicle.y);
        if (d < bestDist) { bestDist = d; anchorNode = nTo.id; }
      }
    }
    void elapsed;
    const tree = dijkstra(graph, anchorNode);
    const retSt = chooseReturnStation(stations, tree, vehicle.homeStationNode, rtbStrategy);
    const retNode = retSt ? retSt.nodeId : vehicle.homeStationNode;
    const retCode = retSt ? `S${retSt.number}` : vehicle.homeStationCode;
    vehicle.carryingVictim = false;
    vehicle.returnStationNode = retNode;
    vehicle.returnStationCode = retCode;
    vehicle.returnRoute = pathFromTree(graph, tree, retNode);
    vehicle.status = VEHICLE_STATUS.RETURNING_TO_BASE;
    vehicle.stageStartSimMin = simTimeMin;
    vehicle.stageDurationSimMin = vehicle.returnRoute.timeMin;
    vehicle.progress = 0;
    return true;
  }
  return false;
}
