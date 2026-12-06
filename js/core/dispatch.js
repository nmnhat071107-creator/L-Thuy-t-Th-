// dispatch.js — Điều phối 1 Xe = 1 Người, giới hạn 1..2 xe/trạm & tối đa 5 người/lần chọn, trạng thái ACTIVE/RESOLVED & hồi trạm 2 chặng
// Đồng nhất 1-1 với src/dispatch.cpp

import { dijkstra, pathFromTree, shortestPath } from './shortest_path.js';

export const MAX_VEHICLES_PER_STATION = 2;
export const MAX_ACTIVE_PATIENTS_PER_BATCH = 5;
export const MAX_PATIENTS_PER_INCIDENT = MAX_ACTIVE_PATIENTS_PER_BATCH; // Alias tương thích ngược

export const INCIDENT_STATUS = {
  ACTIVE: 'ACTIVE',
  RESOLVED: 'RESOLVED',
};

export const VEHICLE_STAGE = {
  IDLE: 'IDLE',
  EN_ROUTE: 'EN_ROUTE',
  ON_SCENE: 'ON_SCENE',
  DELIVERING_TO_NEAREST: 'DELIVERING_TO_NEAREST', // Chặng 1: Chở bệnh nhân về trạm gần nhất / trạm gốc (#10b981)
  RETURNING_TO_HOME: 'RETURNING_TO_HOME',         // Chặng 2: Xe rỗng quay về đúng trạm gốc (#38bdf8)
};

export const RETURN_STRATEGY = {
  HOME: 'home',       // Về thẳng trạm gốc (Home Station)
  NEAREST: 'nearest', // Trả bệnh nhân tại trạm gần nhất -> Bắt buộc quay về trạm gốc
};

export const DISPATCH_STRATEGY = {
  GREEDY: 'greedy',
  MCF: 'mcf',
};

export const ON_SCENE_DURATION_MIN = 0.35;

export function createIncident(nodeId, totalPatients = 1) {
  const total = Math.max(1, Math.round(totalPatients));
  return syncIncidentMetrics({
    nodeId,
    totalPatients: total,
    rescuedCount: 0,
    assignedCount: 0,
    remainingPatients: total,
    waitingPatients: total,
    status: INCIDENT_STATUS.ACTIVE,
  });
}

export function syncIncidentMetrics(inc) {
  inc.totalPatients = Math.max(1, Math.round(inc.totalPatients || 1));
  inc.rescuedCount = Math.max(0, Math.min(inc.totalPatients, Math.round(inc.rescuedCount || 0)));
  inc.assignedCount = Math.max(
    0,
    Math.min(inc.totalPatients - inc.rescuedCount, Math.round(inc.assignedCount || 0))
  );
  inc.remainingPatients = Math.max(0, inc.totalPatients - inc.rescuedCount);
  inc.waitingPatients = Math.max(0, inc.totalPatients - inc.rescuedCount - inc.assignedCount);
  inc.status = inc.remainingPatients === 0 ? INCIDENT_STATUS.RESOLVED : INCIDENT_STATUS.ACTIVE;
  return inc;
}

export function formatVehicleId(seq) {
  return `AMB-${String(seq).padStart(2, '0')}`;
}

export function stageLabelVi(stage, readyForRTB = false, isTwoLegNearest = false) {
  switch (stage) {
    case VEHICLE_STAGE.IDLE:
      return 'Sẵn sàng';
    case VEHICLE_STAGE.EN_ROUTE:
      return 'Đang đến hiện trường';
    case VEHICLE_STAGE.ON_SCENE:
      return readyForRTB ? 'Chờ lệnh về trạm' : 'Đang sơ cứu';
    case VEHICLE_STAGE.DELIVERING_TO_NEAREST:
      return isTwoLegNearest ? '↩ Chặng 1: Trạm gần nhất' : '↩ Đang về trạm gốc';
    case VEHICLE_STAGE.RETURNING_TO_HOME:
      return '↩ Chặng 2: Về trạm gốc';
    default:
      return 'Sẵn sàng';
  }
}

export function isVehicleReturning(stage) {
  return stage === VEHICLE_STAGE.DELIVERING_TO_NEAREST || stage === VEHICLE_STAGE.RETURNING_TO_HOME;
}

export function buildFleetFromStations(stations, graph) {
  const sorted = [...stations].sort((a, b) => a.number - b.number);
  const fleet = [];
  let seq = 1;

  for (const st of sorted) {
    const node = graph.node(st.nodeId);
    const pos = node ? { x: node.x, y: node.y } : { x: 0, y: 0 };
    const cap = Math.max(1, Math.min(MAX_VEHICLES_PER_STATION, st.capacity));
    for (let k = 1; k <= cap; k++) {
      fleet.push({
        id: formatVehicleId(seq++),
        homeStationNodeId: st.nodeId,
        homeStationNumber: st.number,
        homeStationCode: `S${st.number}`,
        currentStationNodeId: st.nodeId,
        currentStationNumber: st.number,
        currentStationCode: `S${st.number}`,
        slotIndex: k,
        stage: VEHICLE_STAGE.IDLE,
        wave: 0,
        tripsCompleted: 0,
        carryingVictim: false,
        patientSecured: false,
        readyForRTB: false,
        isTwoLegNearest: false,
        targetAccidentNodeId: null,
        targetAccidentLabel: '',
        deliverStationNodeId: null,
        deliverStationNumber: 0,
        deliverStationCode: '',
        returnStationNodeId: null,
        returnStationNumber: 0,
        returnStationCode: '',
        activeRoute: null,
        routeStartSimMin: 0,
        routeElapsedMin: 0,
        onSceneElapsedMin: 0,
        x: pos.x,
        y: pos.y,
        angle: 0,
      });
    }
  }
  return fleet;
}

function allocateVehiclesGreedy(timeMat, waitingCounts) {
  const V = timeMat.length;
  const A = waitingCounts.length;
  const need = [...waitingCounts];
  const usedVehicle = Array(V).fill(false);
  const assignments = [];

  const pairs = [];
  for (let v = 0; v < V; v++) {
    for (let a = 0; a < A; a++) {
      if (need[a] > 0 && Number.isFinite(timeMat[v][a])) {
        pairs.push({ t: timeMat[v][a], v, a });
      }
    }
  }
  pairs.sort((p, q) => (p.t !== q.t ? p.t - q.t : p.v !== q.v ? p.v - q.v : p.a - q.a));

  for (const { t, v, a } of pairs) {
    if (usedVehicle[v] || need[a] <= 0) continue;
    usedVehicle[v] = true;
    need[a] -= 1;
    assignments.push({ vIdx: v, aIdx: a, timeMin: t });
  }
  return assignments;
}

function allocateVehiclesMCF(timeMat, waitingCounts) {
  const V = timeMat.length;
  const A = waitingCounts.length;
  const source = 0;
  const sink = V + A + 1;
  const N = sink + 1;

  const adj = Array.from({ length: N }, () => []);
  function addFlowEdge(from, to, cap, cost) {
    const fwd = { to, cap, cost, rev: adj[to].length };
    const bwd = { to: from, cap: 0, cost: -cost, rev: adj[from].length };
    adj[from].push(fwd);
    adj[to].push(bwd);
    return adj[from].length - 1;
  }

  const edgeLookup = Array.from({ length: V }, () => Array(A).fill(-1));
  for (let v = 0; v < V; v++) addFlowEdge(source, 1 + v, 1, 0);
  for (let v = 0; v < V; v++) {
    for (let a = 0; a < A; a++) {
      if (waitingCounts[a] > 0 && Number.isFinite(timeMat[v][a])) {
        edgeLookup[v][a] = addFlowEdge(1 + v, 1 + V + a, 1, timeMat[v][a]);
      }
    }
  }
  for (let a = 0; a < A; a++) {
    if (waitingCounts[a] > 0) addFlowEdge(1 + V + a, sink, waitingCounts[a], 0);
  }

  while (true) {
    const dist = Array(N).fill(Infinity);
    const prevNode = Array(N).fill(-1);
    const prevEdge = Array(N).fill(-1);
    dist[source] = 0;

    for (let iter = 0; iter < N - 1; iter++) {
      let changed = false;
      for (let u = 0; u < N; u++) {
        if (!Number.isFinite(dist[u])) continue;
        for (let i = 0; i < adj[u].length; i++) {
          const e = adj[u][i];
          if (e.cap > 0 && dist[u] + e.cost < dist[e.to] - 1e-11) {
            dist[e.to] = dist[u] + e.cost;
            prevNode[e.to] = u;
            prevEdge[e.to] = i;
            changed = true;
          }
        }
      }
      if (!changed) break;
    }

    if (!Number.isFinite(dist[sink])) break;

    let push = Infinity;
    for (let cur = sink; cur !== source; cur = prevNode[cur]) {
      const u = prevNode[cur];
      push = Math.min(push, adj[u][prevEdge[cur]].cap);
    }
    for (let cur = sink; cur !== source; cur = prevNode[cur]) {
      const u = prevNode[cur];
      const e = adj[u][prevEdge[cur]];
      e.cap -= push;
      adj[cur][e.rev].cap += push;
    }
  }

  const assignments = [];
  for (let v = 0; v < V; v++) {
    for (let a = 0; a < A; a++) {
      const idx = edgeLookup[v][a];
      if (idx >= 0) {
        const fwd = adj[1 + v][idx];
        const flow = adj[fwd.to][fwd.rev].cap;
        if (flow > 0) {
          assignments.push({ vIdx: v, aIdx: a, timeMin: timeMat[v][a] });
        }
      }
    }
  }
  assignments.sort((p, q) => p.timeMin - q.timeMin);
  return assignments;
}

export function computeReturnRoute(graph, fromNodeId, vehicle, stations, returnStrategy) {
  if (!stations || stations.length === 0) return null;

  let targetStation = null;
  if (returnStrategy === RETURN_STRATEGY.HOME) {
    targetStation = stations.find((s) => s.nodeId === vehicle.homeStationNodeId) || null;
  }

  const tree = dijkstra(graph, fromNodeId);

  if (!targetStation || !tree.dist.has(targetStation.nodeId)) {
    let bestT = Infinity;
    for (const st of stations) {
      const d = tree.dist.get(st.nodeId);
      if (d !== undefined && d < bestT) {
        bestT = d;
        targetStation = st;
      }
    }
  }

  if (!targetStation || !tree.dist.has(targetStation.nodeId)) {
    return null;
  }

  const path = pathFromTree(graph, tree, targetStation.nodeId);
  return { station: targetStation, path };
}

// Tính thời điểm sớm nhất xe quay về trạng thái IDLE tại trạm gốc để so sánh chạy nối chuyến
function estimateVehicleReadyState(graph, veh, stations, returnStrategy, simTimeMin) {
  if (veh.stage === VEHICLE_STAGE.IDLE) {
    return {
      readyAtMin: simTimeMin,
      readyStationNodeId: veh.currentStationNodeId,
      isCurrentlyIdle: true,
    };
  }

  let remMin = Math.max(0, (veh.activeRoute?.timeMin || 0) - (veh.routeElapsedMin || 0));

  if (veh.stage === VEHICLE_STAGE.EN_ROUTE) {
    remMin += ON_SCENE_DURATION_MIN;
    const ret = computeReturnRoute(graph, veh.targetAccidentNodeId, veh, stations, returnStrategy);
    if (ret) {
      remMin += ret.path.timeMin;
      if (returnStrategy === RETURN_STRATEGY.NEAREST && ret.station.nodeId !== veh.homeStationNodeId) {
        const leg2 = shortestPath(graph, ret.station.nodeId, veh.homeStationNodeId);
        if (leg2.reachable) remMin += leg2.timeMin;
      }
    }
  } else if (veh.stage === VEHICLE_STAGE.ON_SCENE) {
    remMin = Math.max(0, ON_SCENE_DURATION_MIN - (veh.onSceneElapsedMin || 0));
    const ret = computeReturnRoute(graph, veh.targetAccidentNodeId, veh, stations, returnStrategy);
    if (ret) {
      remMin += ret.path.timeMin;
      if (returnStrategy === RETURN_STRATEGY.NEAREST && ret.station.nodeId !== veh.homeStationNodeId) {
        const leg2 = shortestPath(graph, ret.station.nodeId, veh.homeStationNodeId);
        if (leg2.reachable) remMin += leg2.timeMin;
      }
    }
  } else if (veh.stage === VEHICLE_STAGE.DELIVERING_TO_NEAREST) {
    if (veh.deliverStationNodeId && veh.deliverStationNodeId !== veh.homeStationNodeId) {
      const leg2 = shortestPath(graph, veh.deliverStationNodeId, veh.homeStationNodeId);
      if (leg2.reachable) remMin += leg2.timeMin;
    }
  }

  return {
    readyAtMin: simTimeMin + remMin,
    readyStationNodeId: veh.homeStationNodeId,
    isCurrentlyIdle: false,
  };
}

// Điều phối tối ưu tổng thời gian giải cứu (Minimum-Makespan Multi-Trip):
// Nếu 1 xe gần đi lên + đi về + quay lại đón tiếp vẫn nhanh hơn xe ở xa đi 1 lượt,
// hệ thống giữ xe xa ở lại và để xe gần chạy hết để tối ưu thời gian hoàn tất.
function allocateTimeOptimalMultiTrip({
  graph,
  fleet,
  stations,
  activeAccidents,
  trees,
  waitingCounts,
  strategy,
  returnStrategy,
  simTimeMin,
}) {
  const validFleet = fleet.filter(
    (v) =>
      (v.stage === VEHICLE_STAGE.IDLE && graph.hasNode(v.currentStationNodeId)) ||
      (v.stage !== VEHICLE_STAGE.IDLE && graph.hasNode(v.homeStationNodeId))
  );

  // Chuẩn bị bộ nhớ đệm khoảng cách từ trạm về trạm gốc cho chiến lược Nearest 2 chặng
  const stationDistCache = new Map();
  const getStationTravelMin = (fromStId, toStId) => {
    if (fromStId === toStId) return 0;
    const key = `${fromStId}->${toStId}`;
    if (!stationDistCache.has(key)) {
      const p = shortestPath(graph, fromStId, toStId);
      stationDistCache.set(key, p.reachable ? p.timeMin : Infinity);
    }
    return stationDistCache.get(key);
  };

  // Tính thời gian giao bệnh nhân & trạm giao gần nhất từ mỗi hiện trường
  const nearestHospitalForAcc = activeAccidents.map((_, aIdx) => {
    let bestSt = null;
    let bestTime = Infinity;
    for (const st of stations) {
      const d = trees[aIdx].dist.get(st.nodeId);
      if (d !== undefined && d < bestTime) {
        bestTime = d;
        bestSt = st;
      }
    }
    return { station: bestSt, timeMin: bestTime };
  });

  const simVehs = validFleet.map((veh) => {
    const init = estimateVehicleReadyState(graph, veh, stations, returnStrategy, simTimeMin);
    return {
      veh,
      readyAtMin: init.readyAtMin,
      readyStationNodeId: init.readyStationNodeId,
      isCurrentlyIdle: init.isCurrentlyIdle,
      assignedNow: false,
    };
  });

  const need = [...waitingCounts];
  const totalNeed = need.reduce((s, x) => s + x, 0);

  // Với chiến lược Min-Cost Max-Flow (MCF): giải bài toán luồng cực đại chi phí cực tiểu toàn cục
  // trên các slot chuyến đi (gồm cả xe đang rảnh và lượt quay lại nối chuyến của xe gần).
  if (strategy === DISPATCH_STRATEGY.MCF) {
    const slotMeta = [];
    const slotCostRows = [];
    const maxSlotsPerVeh = Math.min(totalNeed, 5);

    for (let svIdx = 0; svIdx < simVehs.length; svIdx++) {
      const sv = simVehs[svIdx];
      // Ước lượng thời gian vòng khép kín nhỏ nhất của xe để cộng trễ cho các slot nối chuyến
      let minCycleMin = Infinity;
      for (let aIdx = 0; aIdx < activeAccidents.length; aIdx++) {
        if (waitingCounts[aIdx] <= 0) continue;
        const tOutHome = trees[aIdx].dist.get(sv.veh.homeStationNodeId);
        if (tOutHome === undefined || !Number.isFinite(tOutHome)) continue;
        let cycle = tOutHome + ON_SCENE_DURATION_MIN;
        if (returnStrategy === RETURN_STRATEGY.NEAREST) {
          const nh = nearestHospitalForAcc[aIdx];
          if (nh.station) {
            cycle += nh.timeMin + getStationTravelMin(nh.station.nodeId, sv.veh.homeStationNodeId);
          }
        } else {
          cycle += tOutHome;
        }
        if (cycle < minCycleMin) minCycleMin = cycle;
      }

      for (let k = 0; k < maxSlotsPerVeh; k++) {
        if (k > 0 && !Number.isFinite(minCycleMin)) break;
        const slotReadyOffset = (sv.readyAtMin - simTimeMin) + k * minCycleMin;
        const stationNode = k === 0 ? sv.readyStationNodeId : sv.veh.homeStationNodeId;
        const row = activeAccidents.map((_, aIdx) => {
          const tOut = trees[aIdx].dist.get(stationNode);
          if (tOut === undefined || !Number.isFinite(tOut)) return Infinity;
          let tDeliver = Infinity;
          if (returnStrategy === RETURN_STRATEGY.NEAREST) {
            const nh = nearestHospitalForAcc[aIdx];
            if (!nh.station) return Infinity;
            tDeliver = nh.timeMin;
          } else {
            const dHome = trees[aIdx].dist.get(sv.veh.homeStationNodeId);
            if (dHome === undefined || !Number.isFinite(dHome)) return Infinity;
            tDeliver = dHome;
          }
          return slotReadyOffset + tOut + ON_SCENE_DURATION_MIN + tDeliver;
        });

        if (row.some((c) => Number.isFinite(c))) {
          slotMeta.push({ svIdx, isImmediate: k === 0 && sv.isCurrentlyIdle });
          slotCostRows.push(row);
        }
      }
    }

    const mcfAssigned = allocateVehiclesMCF(slotCostRows, waitingCounts);
    const immediateAssignments = [];
    for (const { vIdx, aIdx, timeMin } of mcfAssigned) {
      const meta = slotMeta[vIdx];
      if (meta && meta.isImmediate) {
        const sv = simVehs[meta.svIdx];
        if (!sv.assignedNow) {
          sv.assignedNow = true;
          immediateAssignments.push({ veh: sv.veh, aIdx, timeMin });
        }
      }
    }
    return immediateAssignments;
  }

  const immediateAssignments = [];

  for (let step = 0; step < totalNeed; step++) {
    let bestChoice = null;

    for (let svIdx = 0; svIdx < simVehs.length; svIdx++) {
      const sv = simVehs[svIdx];
      for (let aIdx = 0; aIdx < activeAccidents.length; aIdx++) {
        if (need[aIdx] <= 0) continue;

        const tOut = trees[aIdx].dist.get(sv.readyStationNodeId);
        if (tOut === undefined || !Number.isFinite(tOut)) continue;

        let tDeliver = Infinity;
        let tBackHome = 0;
        if (returnStrategy === RETURN_STRATEGY.NEAREST) {
          const nh = nearestHospitalForAcc[aIdx];
          if (!nh.station) continue;
          tDeliver = nh.timeMin;
          tBackHome = getStationTravelMin(nh.station.nodeId, sv.veh.homeStationNodeId);
        } else {
          const dHome = trees[aIdx].dist.get(sv.veh.homeStationNodeId);
          if (dHome === undefined || !Number.isFinite(dHome)) continue;
          tDeliver = dHome;
          tBackHome = 0;
        }

        // Greedy: ưu tiên cặp (xe, nạn nhân) tiếp cận hiện trường sớm nhất trước (arrivalMin)
        const finishDeliverMin = sv.readyAtMin + tOut + ON_SCENE_DURATION_MIN + tDeliver;
        const nextReadyMin = finishDeliverMin + tBackHome;
        const arrivalMin = sv.readyAtMin + tOut;

        const isBetter =
          !bestChoice ||
          arrivalMin < bestChoice.arrivalMin - 1e-6 ||
          (Math.abs(arrivalMin - bestChoice.arrivalMin) <= 1e-6 &&
            (finishDeliverMin < bestChoice.finishDeliverMin - 1e-6 ||
              (Math.abs(finishDeliverMin - bestChoice.finishDeliverMin) <= 1e-6 &&
                sv.isCurrentlyIdle &&
                !bestChoice.isCurrentlyIdle)));

        if (isBetter) {
          bestChoice = {
            svIdx,
            aIdx,
            finishDeliverMin,
            arrivalMin,
            nextReadyMin,
            tOut,
            isCurrentlyIdle: sv.isCurrentlyIdle,
          };
        }
      }
    }

    if (!bestChoice) break;

    const chosenSv = simVehs[bestChoice.svIdx];
    need[bestChoice.aIdx] -= 1;

    // Chỉ xuất kích ngay lập tức nếu xe này đang IDLE và chưa nhận chuyến nào trong tick hiện tại
    if (chosenSv.isCurrentlyIdle && !chosenSv.assignedNow) {
      chosenSv.assignedNow = true;
      immediateAssignments.push({
        veh: chosenSv.veh,
        aIdx: bestChoice.aIdx,
        timeMin: bestChoice.tOut,
      });
    }

    // Cập nhật trạng thái ảo cho lượt chạy nối chuyến tiếp theo của chính xe này
    chosenSv.readyAtMin = bestChoice.nextReadyMin;
    chosenSv.readyStationNodeId = chosenSv.veh.homeStationNodeId;
  }

  return immediateAssignments;
}

export function dispatchIdleVehicles({
  graph,
  fleet,
  stations,
  accidents,
  strategy = DISPATCH_STRATEGY.GREEDY,
  returnStrategy = RETURN_STRATEGY.HOME,
  simTimeMin = 0,
  isFollowUpWave = false,
}) {
  const activeAccidents = accidents.filter((a) => {
    syncIncidentMetrics(a);
    return (
      a.status === INCIDENT_STATUS.ACTIVE &&
      a.remainingPatients > 0 &&
      a.waitingPatients > 0 &&
      graph.hasNode(a.nodeId)
    );
  });

  const idleVehicles = fleet.filter(
    (v) => v.stage === VEHICLE_STAGE.IDLE && graph.hasNode(v.currentStationNodeId)
  );

  if (activeAccidents.length === 0 || idleVehicles.length === 0) {
    return { dispatched: [], unreachableWarnings: [] };
  }

  const trees = activeAccidents.map((acc) => dijkstra(graph, acc.nodeId));
  const A = activeAccidents.length;
  const waitingCounts = activeAccidents.map((a) => a.waitingPatients);
  const unreachableWarnings = [];
  for (let a = 0; a < A; a++) {
    let anyReachable = false;
    for (const st of stations) {
      if (trees[a].dist.has(st.nodeId)) {
        anyReachable = true;
        break;
      }
    }
    if (!anyReachable) {
      const lbl = graph.node(activeAccidents[a].nodeId)?.label || activeAccidents[a].nodeId;
      unreachableWarnings.push(`Hiện trường ${lbl} bị cô lập (không có đường nối từ các trạm)!`);
    }
  }

  const chosen = allocateTimeOptimalMultiTrip({
    graph,
    fleet,
    stations,
    activeAccidents,
    trees,
    waitingCounts,
    strategy,
    returnStrategy,
    simTimeMin,
  });

  const dispatched = [];
  for (const { veh, aIdx } of chosen) {
    const acc = activeAccidents[aIdx];
    const outbound = shortestPath(graph, veh.currentStationNodeId, acc.nodeId);
    if (!outbound.reachable) continue;

    const accNode = graph.node(acc.nodeId);
    const stNode = graph.node(veh.currentStationNodeId);

    veh.wave = veh.tripsCompleted + 1;
    veh.stage = VEHICLE_STAGE.EN_ROUTE;
    veh.carryingVictim = false;
    veh.patientSecured = false;
    veh.readyForRTB = false;
    veh.isTwoLegNearest = false;
    veh.targetAccidentNodeId = acc.nodeId;
    veh.targetAccidentLabel = accNode ? accNode.label : String(acc.nodeId);
    veh.deliverStationNodeId = null;
    veh.deliverStationCode = '';
    veh.returnStationNodeId = null;
    veh.returnStationCode = '';
    veh.activeRoute = outbound;
    veh.routeStartSimMin = simTimeMin;
    veh.routeElapsedMin = 0;
    veh.onSceneElapsedMin = 0;

    if (outbound.legs.length > 0) {
      const firstLeg = outbound.legs[0];
      veh.angle = Math.atan2(firstLeg.toPos.y - firstLeg.fromPos.y, firstLeg.toPos.x - firstLeg.fromPos.x);
    }

    acc.assignedCount += 1;
    syncIncidentMetrics(acc);

    const stObj = stations.find((s) => s.nodeId === veh.currentStationNodeId);
    if (stObj) stObj.available = Math.max(0, stObj.available - 1);

    dispatched.push({
      vehicleId: veh.id,
      wave: veh.wave,
      isFollowUpWave,
      fromStationCode: veh.currentStationCode,
      fromNodeLabel: stNode ? stNode.label : '',
      toAccidentNodeId: acc.nodeId,
      toAccidentLabel: veh.targetAccidentLabel,
      lengthKm: outbound.lengthKm,
      timeMin: outbound.timeMin,
      pathLabels: outbound.path.map((p) => p.label),
    });
  }

  return { dispatched, unreachableWarnings };
}

// Khởi chạy hành trình hồi trạm:
// - Nếu đang EN_ROUTE bị gọi về sớm (không chở bệnh nhân): chạy thẳng về trạm gốc (RETURNING_TO_HOME).
// - Nếu từ ON_SCENE (chở 1 bệnh nhân): Chặng 1 (DELIVERING_TO_NEAREST) -> nếu chọn Nearest != Home thì tự động nối Chặng 2 (RETURNING_TO_HOME)!
export function startVehicleRTB({ graph, vehicle, stations, accidents, returnStrategy, simTimeMin }) {
  let originNodeId = vehicle.targetAccidentNodeId;
  let carrying = true;

  if (vehicle.stage === VEHICLE_STAGE.EN_ROUTE) {
    carrying = false;
    const acc = accidents.find((a) => a.nodeId === vehicle.targetAccidentNodeId);
    if (acc) {
      acc.assignedCount = Math.max(0, acc.assignedCount - 1);
      syncIncidentMetrics(acc);
    }
    originNodeId = getNearestGraphNodeToVehicle(graph, vehicle);
  } else if (vehicle.stage === VEHICLE_STAGE.ON_SCENE) {
    carrying = true;
    originNodeId = vehicle.targetAccidentNodeId;
    if (!vehicle.patientSecured) {
      const acc = accidents.find((a) => a.nodeId === vehicle.targetAccidentNodeId);
      if (acc) {
        acc.rescuedCount = Math.min(acc.totalPatients, acc.rescuedCount + 1);
        acc.assignedCount = Math.max(0, acc.assignedCount - 1);
        syncIncidentMetrics(acc);
      }
      vehicle.patientSecured = true;
    }
  } else {
    return null;
  }

  const effectiveStrategy = carrying ? returnStrategy : RETURN_STRATEGY.HOME;
  const rtb = computeReturnRoute(graph, originNodeId, vehicle, stations, effectiveStrategy);
  if (!rtb) return null;

  vehicle.carryingVictim = carrying;
  vehicle.readyForRTB = false;

  if (!carrying) {
    // Xe rỗng quay thẳng về trạm gốc (Chặng 2)
    vehicle.stage = VEHICLE_STAGE.RETURNING_TO_HOME;
    vehicle.isTwoLegNearest = false;
    vehicle.deliverStationNodeId = null;
    vehicle.deliverStationCode = '';
    vehicle.returnStationNodeId = rtb.station.nodeId;
    vehicle.returnStationNumber = rtb.station.number;
    vehicle.returnStationCode = `S${rtb.station.number}`;
  } else {
    // Chặng 1: Chở bệnh nhân tới trạm cấp cứu gần nhất hoặc trạm gốc
    vehicle.stage = VEHICLE_STAGE.DELIVERING_TO_NEAREST;
    vehicle.deliverStationNodeId = rtb.station.nodeId;
    vehicle.deliverStationNumber = rtb.station.number;
    vehicle.deliverStationCode = `S${rtb.station.number}`;
    vehicle.returnStationNodeId = vehicle.homeStationNodeId;
    vehicle.returnStationNumber = vehicle.homeStationNumber;
    vehicle.returnStationCode = vehicle.homeStationCode;
    vehicle.isTwoLegNearest =
      returnStrategy === RETURN_STRATEGY.NEAREST && rtb.station.nodeId !== vehicle.homeStationNodeId;
  }

  vehicle.activeRoute = rtb.path;
  vehicle.routeStartSimMin = simTimeMin;
  vehicle.routeElapsedMin = 0;

  const originNode = graph.node(originNodeId);
  if (originNode && Math.hypot(vehicle.x - originNode.x, vehicle.y - originNode.y) > 2) {
    const distKm = Math.hypot(vehicle.x - originNode.x, vehicle.y - originNode.y) / 60.0;
    const leadMin = (distKm / 50.0) * 60.0;
    const shiftedLegs = rtb.path.legs.map((lg) => ({
      ...lg,
      cumulativeMin: lg.cumulativeMin + leadMin,
    }));
    vehicle.activeRoute = {
      ...rtb.path,
      timeMin: rtb.path.timeMin + leadMin,
      lengthKm: rtb.path.lengthKm + distKm,
      legs: [
        {
          edgeId: -1,
          from: -1,
          to: originNodeId,
          fromPos: { x: vehicle.x, y: vehicle.y },
          toPos: { x: originNode.x, y: originNode.y },
          type: 1,
          typeName: 'main',
          speedKmh: 50,
          lengthKm: distKm,
          timeMin: leadMin,
          timeH: leadMin / 60,
          cumulativeMin: leadMin,
          cumulativeH: leadMin / 60,
        },
        ...shiftedLegs,
      ],
    };
  }

  return {
    vehicleId: vehicle.id,
    carryingVictim: carrying,
    isTwoLegNearest: vehicle.isTwoLegNearest,
    targetStationCode: carrying ? vehicle.deliverStationCode : vehicle.returnStationCode,
    targetStationLabel: graph.node(rtb.station.nodeId)?.label || '',
    timeMin: vehicle.activeRoute.timeMin,
    lengthKm: vehicle.activeRoute.lengthKm,
  };
}

function getNearestGraphNodeToVehicle(graph, vehicle) {
  let bestId = vehicle.currentStationNodeId;
  let bestD = Infinity;
  for (const n of graph.nodes.values()) {
    const d = Math.hypot(n.x - vehicle.x, n.y - vehicle.y);
    if (d < bestD) {
      bestD = d;
      bestId = n.id;
    }
  }
  return bestId;
}

export function sampleRoutePosition(route, elapsedMin) {
  if (!route || !route.path || route.path.length === 0) return null;
  if (!route.legs || route.legs.length === 0) {
    const pt = route.path[route.path.length - 1];
    return { x: pt.x, y: pt.y, angle: 0, finished: true, legIndex: 0 };
  }

  for (let i = 0; i < route.legs.length; i++) {
    const leg = route.legs[i];
    const startMin = leg.cumulativeMin - leg.timeMin;
    if (elapsedMin <= leg.cumulativeMin) {
      const ratio = leg.timeMin > 1e-9 ? Math.max(0, Math.min(1, (elapsedMin - startMin) / leg.timeMin)) : 1;
      const x = leg.fromPos.x + (leg.toPos.x - leg.fromPos.x) * ratio;
      const y = leg.fromPos.y + (leg.toPos.y - leg.fromPos.y) * ratio;
      const angle = Math.atan2(leg.toPos.y - leg.fromPos.y, leg.toPos.x - leg.fromPos.x);
      return { x, y, angle, finished: false, legIndex: i };
    }
  }

  const lastLeg = route.legs[route.legs.length - 1];
  const angle = Math.atan2(lastLeg.toPos.y - lastLeg.fromPos.y, lastLeg.toPos.x - lastLeg.fromPos.x);
  return { x: lastLeg.toPos.x, y: lastLeg.toPos.y, angle, finished: true, legIndex: route.legs.length - 1 };
}

export function tickSimulationFrame(dtSimMin, ctx) {
  const {
    graph,
    fleet,
    stations,
    accidents,
    autoRTB,
    returnStrategy,
    dispatchStrategy,
    sim,
  } = ctx;

  sim.timeMin += dtSimMin;
  const events = [];
  let anyReturnedHome = false;
  let anyDeliveredPatient = false;

  for (const veh of fleet) {
    if (veh.stage === VEHICLE_STAGE.IDLE) {
      const stNode = graph.node(veh.currentStationNodeId);
      if (stNode) {
        veh.x = stNode.x;
        veh.y = stNode.y;
      }
      continue;
    }

    if (veh.stage === VEHICLE_STAGE.EN_ROUTE) {
      veh.routeElapsedMin += dtSimMin;
      const sample = sampleRoutePosition(veh.activeRoute, veh.routeElapsedMin);
      if (sample) {
        veh.x = sample.x;
        veh.y = sample.y;
        veh.angle = sample.angle;
        if (sample.finished) {
          veh.stage = VEHICLE_STAGE.ON_SCENE;
          veh.onSceneElapsedMin = 0;
          veh.readyForRTB = false;
          events.push({
            type: 'arrive_scene',
            timeMin: sim.timeMin,
            message: `${veh.id} (Đợt ${veh.wave}) đã tiếp cận hiện trường ${veh.targetAccidentLabel} — bắt đầu sơ cứu.`,
          });
        }
      }
      continue;
    }

    if (veh.stage === VEHICLE_STAGE.ON_SCENE) {
      veh.onSceneElapsedMin += dtSimMin;
      if (veh.onSceneElapsedMin >= ON_SCENE_DURATION_MIN) {
        if (!veh.patientSecured) {
          veh.patientSecured = true;
          const acc = accidents.find((a) => a.nodeId === veh.targetAccidentNodeId);
          if (acc) {
            const prevStatus = acc.status;
            acc.rescuedCount = Math.min(acc.totalPatients, acc.rescuedCount + 1);
            acc.assignedCount = Math.max(0, acc.assignedCount - 1);
            syncIncidentMetrics(acc);
            sim.totalRescued += 1;

            if (prevStatus !== INCIDENT_STATUS.RESOLVED && acc.status === INCIDENT_STATUS.RESOLVED) {
              events.push({
                type: 'incident_resolved',
                timeMin: sim.timeMin,
                message: `✅ Điểm ${veh.targetAccidentLabel} đã cứu xong ${acc.rescuedCount}/${acc.totalPatients} người (RESOLVED).`,
              });
            }
          }
        }

        if (autoRTB) {
          const rtbInfo = startVehicleRTB({
            graph,
            vehicle: veh,
            stations,
            accidents,
            returnStrategy,
            simTimeMin: sim.timeMin,
          });
          if (rtbInfo) {
            const legLabel = rtbInfo.isTwoLegNearest
              ? `Chặng 1: chở bệnh nhân tới trạm gần nhất ${rtbInfo.targetStationCode}`
              : `chở bệnh nhân về trạm gốc ${rtbInfo.targetStationCode}`;
            events.push({
              type: 'start_rtb',
              timeMin: sim.timeMin,
              message: `${veh.id}👤 sơ cứu xong tại ${veh.targetAccidentLabel} → ${legLabel} (${rtbInfo.timeMin.toFixed(2)}p).`,
            });
          }
        } else if (!veh.readyForRTB) {
          veh.readyForRTB = true;
          events.push({
            type: 'wait_rtb',
            timeMin: sim.timeMin,
            message: `${veh.id} đã sơ cứu xong tại ${veh.targetAccidentLabel} — đang chờ lệnh gọi về trạm.`,
          });
        }
      }
      continue;
    }

    // CHẶNG 1: Chở bệnh nhân tới trạm gần nhất (hoặc trạm gốc)
    if (veh.stage === VEHICLE_STAGE.DELIVERING_TO_NEAREST) {
      veh.routeElapsedMin += dtSimMin;
      const sample = sampleRoutePosition(veh.activeRoute, veh.routeElapsedMin);
      if (sample) {
        veh.x = sample.x;
        veh.y = sample.y;
        veh.angle = sample.angle;
        if (sample.finished) {
          const deliveredCode = veh.deliverStationCode;
          const deliveredNodeId = veh.deliverStationNodeId;
          if (veh.carryingVictim) {
            anyDeliveredPatient = true;
          }
          veh.carryingVictim = false;
          veh.patientSecured = false;
          veh.tripsCompleted += 1;

          // Kiểm tra xem trạm bàn giao bệnh nhân có phải chính là trạm gốc không?
          const homeExists = stations.some((s) => s.nodeId === veh.homeStationNodeId);
          if (homeExists && deliveredNodeId !== veh.homeStationNodeId) {
            // CHẶNG 2 BẮT BUỘC: Xe rỗng tiếp tục chạy theo Dijkstra về đúng trạm gốc (homeStationNodeId)!
            const homePath = shortestPath(graph, deliveredNodeId, veh.homeStationNodeId);
            if (homePath.reachable) {
              veh.stage = VEHICLE_STAGE.RETURNING_TO_HOME;
              veh.returnStationNodeId = veh.homeStationNodeId;
              veh.returnStationNumber = veh.homeStationNumber;
              veh.returnStationCode = veh.homeStationCode;
              veh.activeRoute = homePath;
              veh.routeStartSimMin = sim.timeMin;
              veh.routeElapsedMin = 0;
              events.push({
                type: 'start_return_home',
                timeMin: sim.timeMin,
                message: `↩ ${veh.id} đã bàn giao bệnh nhân tại trạm gần nhất ${deliveredCode} → Chặng 2: xe rỗng chạy về trạm gốc ${veh.homeStationCode} (${homePath.timeMin.toFixed(2)}p).`,
              });
              continue;
            }
          }

          // Trạm bàn giao chính là trạm gốc => Kết thúc chu trình & chuyển sang IDLE ngay!
          veh.currentStationNodeId = deliveredNodeId;
          veh.currentStationNumber = veh.deliverStationNumber;
          veh.currentStationCode = deliveredCode;
          veh.stage = VEHICLE_STAGE.IDLE;
          veh.isTwoLegNearest = false;
          veh.activeRoute = null;
          veh.targetAccidentNodeId = null;

          recomputeStationAvailability(stations, fleet);
          events.push({
            type: 'docked',
            timeMin: sim.timeMin,
            message: `${veh.id} đã bàn giao bệnh nhân tại trạm gốc ${deliveredCode} — chuyển sang Sẵn sàng.`,
          });
          anyReturnedHome = true;
        }
      }
      continue;
    }

    // CHẶNG 2: Xe rỗng từ trạm gần nhất chạy về đúng trạm gốc (homeStationNodeId)
    if (veh.stage === VEHICLE_STAGE.RETURNING_TO_HOME) {
      veh.routeElapsedMin += dtSimMin;
      const sample = sampleRoutePosition(veh.activeRoute, veh.routeElapsedMin);
      if (sample) {
        veh.x = sample.x;
        veh.y = sample.y;
        veh.angle = sample.angle;
        if (sample.finished) {
          veh.currentStationNodeId = veh.homeStationNodeId;
          veh.currentStationNumber = veh.homeStationNumber;
          veh.currentStationCode = veh.homeStationCode;
          veh.carryingVictim = false;
          veh.patientSecured = false;
          veh.readyForRTB = false;
          veh.isTwoLegNearest = false;
          veh.stage = VEHICLE_STAGE.IDLE;
          veh.activeRoute = null;
          veh.targetAccidentNodeId = null;

          recomputeStationAvailability(stations, fleet);
          events.push({
            type: 'docked',
            timeMin: sim.timeMin,
            message: `${veh.id} đã trở về đúng trạm gốc ${veh.homeStationCode} — chuyển sang Sẵn sàng.`,
          });
          anyReturnedHome = true;
        }
      }
    }
  }

  // Không cần hàng đợi thủ công: bất cứ khi nào có người bị thương chờ và có xe rảnh tối ưu, điều chở liền!
  const totalWaiting = accidents.reduce(
    (s, a) => s + (a.status === INCIDENT_STATUS.ACTIVE ? a.waitingPatients : 0),
    0
  );
  const hasIdleVehicle = fleet.some((v) => v.stage === VEHICLE_STAGE.IDLE);
  if (totalWaiting > 0 && hasIdleVehicle) {
    const nextWave = dispatchIdleVehicles({
      graph,
      fleet,
      stations,
      accidents,
      strategy: dispatchStrategy,
      returnStrategy,
      simTimeMin: sim.timeMin,
      isFollowUpWave: anyReturnedHome || sim.maxWave > 0,
    });
    for (const d of nextWave.dispatched) {
      sim.maxWave = Math.max(sim.maxWave, d.wave);
      events.push({
        type: 'wave_dispatch',
        timeMin: sim.timeMin,
        message: `🚑 ${d.vehicleId} xuất kích ngay từ ${d.fromStationCode} (${d.fromNodeLabel}) → đón nạn nhân tại ${d.toAccidentLabel} (${d.timeMin.toFixed(2)}p).`,
      });
    }
  }

  const anyActiveVehicle = fleet.some((v) => v.stage !== VEHICLE_STAGE.IDLE);
  const anyUnresolvedPatient = accidents.some(
    (a) => a.status === INCIDENT_STATUS.ACTIVE && a.remainingPatients > 0
  );
  const anyVehicleStillRescuingOrCarrying = fleet.some(
    (v) =>
      v.stage === VEHICLE_STAGE.EN_ROUTE ||
      v.stage === VEHICLE_STAGE.ON_SCENE ||
      (v.stage === VEHICLE_STAGE.DELIVERING_TO_NEAREST && v.carryingVictim)
  );

  // Thời gian giải cứu KẾT THÚC ngay khi nạn nhân cuối cùng được đưa đến bệnh viện/trạm cấp cứu!
  if (
    sim.running &&
    anyDeliveredPatient &&
    sim.rescueFinishTimeMin === null &&
    !anyUnresolvedPatient &&
    !anyVehicleStillRescuingOrCarrying &&
    sim.totalRescued > 0
  ) {
    sim.rescueFinishTimeMin = sim.timeMin;
    events.push({
      type: 'rescue_complete',
      timeMin: sim.rescueFinishTimeMin,
      message: `🏥 Đã đưa nạn nhân cuối cùng đến bệnh viện — Thời gian giải cứu: ${sim.rescueFinishTimeMin.toFixed(2)} phút!`,
    });
  }

  if (sim.running && !anyActiveVehicle && !anyUnresolvedPatient && sim.totalRescued > 0) {
    const finalRescueMin = sim.rescueFinishTimeMin !== null ? sim.rescueFinishTimeMin : sim.timeMin;
    sim.rescueFinishTimeMin = finalRescueMin;
    sim.running = false;
    sim.completed = true;
    const extraReturnNote =
      sim.timeMin - finalRescueMin > 0.05
        ? ` · Toàn bộ xe đã về trạm gốc (${sim.timeMin.toFixed(2)}p)`
        : '';
    events.push({
      type: 'mission_complete',
      timeMin: finalRescueMin,
      message: `✅ Hoàn tất cứu hộ: Thời gian giải cứu ${finalRescueMin.toFixed(2)} phút sau ${sim.maxWave} đợt${extraReturnNote}.`,
    });
  }

  return events;
}

export function recomputeStationAvailability(stations, fleet) {
  for (const st of stations) {
    st.available = fleet.filter(
      (v) => v.stage === VEHICLE_STAGE.IDLE && v.currentStationNodeId === st.nodeId
    ).length;
  }
}
