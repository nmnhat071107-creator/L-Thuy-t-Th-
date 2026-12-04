// planar_insert.js — Thuật toán chèn cạnh & tự tách/gộp giao điểm phẳng (MERGE_RADIUS = 12px)
// Đồng nhất 1-1 với src/planar_insert.cpp & src/road_type.cpp

import {
  EPS,
  PX_PER_KM,
  dist,
  samePoint,
  projectParam,
  projectPointOnSegment,
  pointOnSegmentInterior,
  intersectSegments,
} from './geometry.js';

export const MERGE_RADIUS = 12.0;
export const EDGE_SNAP_RADIUS = 10.0;

export const ROAD_TYPES = {
  local: { code: 0, name: 'local', labelVi: 'Đường nhánh', speedKmh: 30, minKmh: 20, maxKmh: 40, color: '#64748b', width: 2.2 },
  main: { code: 1, name: 'main', labelVi: 'Đường chính', speedKmh: 50, minKmh: 40, maxKmh: 65, color: '#cbd5e1', width: 3.2 },
  highway: { code: 2, name: 'highway', labelVi: 'Cao tốc', speedKmh: 80, minKmh: 70, maxKmh: 110, color: '#06b6d4', width: 4.5 },
};

export function resolveRoadType(typeOrCode) {
  if (typeof typeOrCode === 'string' && ROAD_TYPES[typeOrCode]) return ROAD_TYPES[typeOrCode];
  if (typeOrCode === 0) return ROAD_TYPES.local;
  if (typeOrCode === 1) return ROAD_TYPES.main;
  if (typeOrCode === 2) return ROAD_TYPES.highway;
  throw new Error('Cấp đường không hợp lệ');
}

export function pixelsToKm(px) {
  return px / PX_PER_KM;
}

export function travelTimeMinutes(lengthKm, speedKmh) {
  return (lengthKm / speedKmh) * 60.0;
}

export function excelStyleLabel(index) {
  let s = '';
  let n = index + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function nextAutoLabel(graph) {
  while (true) {
    const label = excelStyleLabel(graph.autoLabelCounter++);
    if (label === 'I') continue;
    const used = [...graph.nodes.values()].some((n) => n.label === label);
    if (!used) return label;
  }
}

export function nextIntersectionLabel(graph) {
  return `I${++graph.intersectionCounter}`;
}

export function findEdgeBetween(graph, u, v) {
  const adj = graph.adj.get(u);
  if (!adj) return -1;
  for (const eid of adj) {
    const e = graph.edges.get(eid);
    if (e && (e.u === v || e.v === v)) return eid;
  }
  return -1;
}

export function addRawNode(graph, x, y, label = null, isIntersection = false) {
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('Tọa độ không hợp lệ');
  const p = { x, y };
  for (const n of graph.nodes.values()) {
    if (samePoint(n, p)) {
      throw new Error(`Đã có điểm '${n.label}' tại vị trí này`);
    }
  }
  const id = graph.nextNodeId++;
  const node = {
    id,
    label: label ?? nextAutoLabel(graph),
    x,
    y,
    isIntersection,
  };
  graph.nodes.set(id, node);
  graph.adj.set(id, new Set());
  return id;
}

export function addRawEdge(graph, u, v, roadTypeKey, lengthKm = 0, speedKmh = 0) {
  const uNode = graph.nodes.get(u);
  const vNode = graph.nodes.get(v);
  if (!uNode || !vNode) throw new Error('Điểm đầu/cuối của cạnh không tồn tại');
  if (u === v) throw new Error('Không thể nối một điểm với chính nó');
  const rt = resolveRoadType(roadTypeKey);
  const spd = speedKmh > 0 ? speedKmh : rt.speedKmh;
  const km = lengthKm > 0 ? lengthKm : Math.max(1e-6, pixelsToKm(dist(uNode, vNode)));
  if (findEdgeBetween(graph, u, v) !== -1) {
    throw new Error(`Đã có đường nối ${uNode.label} - ${vNode.label}`);
  }
  const id = graph.nextEdgeId++;
  const timeMin = travelTimeMinutes(km, spd);
  const edge = {
    id,
    u,
    v,
    type: rt.code,
    typeName: rt.name,
    typeLabelVi: rt.labelVi,
    color: rt.color,
    speedKmh: spd,
    lengthKm: km,
    timeMin,
    minutes: timeMin,
    timeH: timeMin / 60.0,
  };
  graph.edges.set(id, edge);
  graph.adj.get(u).add(id);
  graph.adj.get(v).add(id);
  return id;
}

export function removeRawEdge(graph, edgeId) {
  const e = graph.edges.get(edgeId);
  if (!e) return;
  graph.adj.get(e.u)?.delete(edgeId);
  graph.adj.get(e.v)?.delete(edgeId);
  graph.edges.delete(edgeId);
}

export function recomputeIncidentEdges(graph, nodeId) {
  const adj = graph.adj.get(nodeId);
  if (!adj) return;
  for (const eid of adj) {
    const e = graph.edges.get(eid);
    const uNode = graph.nodes.get(e.u);
    const vNode = graph.nodes.get(e.v);
    e.lengthKm = Math.max(1e-6, pixelsToKm(dist(uNode, vNode)));
    e.timeMin = travelTimeMinutes(e.lengthKm, e.speedKmh);
    e.minutes = e.timeMin;
    e.timeH = e.timeMin / 60.0;
  }
}

export function splitEdgeAt(graph, edgeId, nodeId) {
  const e = graph.edges.get(edgeId);
  if (!e || nodeId === e.u || nodeId === e.v) return [edgeId, -1];
  const c = graph.nodes.get(e.u);
  const d = graph.nodes.get(e.v);
  const x = graph.nodes.get(nodeId);
  const lenCX = dist(c, x);
  const lenXD = dist(x, d);
  const sumLen = lenCX + lenXD;
  const ratio = sumLen > EPS ? lenCX / sumLen : 0.5;
  const s1 = Math.max(1e-6, e.lengthKm * ratio);
  const s2 = Math.max(1e-6, e.lengthKm - s1);

  removeRawEdge(graph, edgeId);
  let e1 = findEdgeBetween(graph, e.u, nodeId);
  if (e1 === -1) e1 = addRawEdge(graph, e.u, nodeId, e.typeName, s1, e.speedKmh);
  let e2 = findEdgeBetween(graph, nodeId, e.v);
  if (e2 === -1) e2 = addRawEdge(graph, nodeId, e.v, e.typeName, s2, e.speedKmh);
  return [e1, e2];
}

export function findNearestEdgeToPoint(graph, x, y, maxDist = EDGE_SNAP_RADIUS) {
  const p = { x, y };
  let bestId = -1;
  let bestDist = maxDist;
  let bestProj = null;
  for (const e of graph.edges.values()) {
    const a = graph.nodes.get(e.u);
    const b = graph.nodes.get(e.v);
    const proj = projectPointOnSegment(a, b, p);
    if (proj.lambda > 1e-6 && proj.lambda < 1.0 - 1e-6 && proj.distance <= bestDist) {
      bestDist = proj.distance;
      bestId = e.id;
      bestProj = proj.point;
    }
  }
  return bestId !== -1 ? { edgeId: bestId, point: bestProj, distance: bestDist } : null;
}

// Thêm đỉnh thông minh: nếu bấm cách thân cạnh <= 10px thì tự tách thành ngã ba tại điểm chiếu vuông góc
export function insertNodeSmart(graph, x, y, { snapToEdge = true, edgeSnapRadius = EDGE_SNAP_RADIUS, mergeRadius = MERGE_RADIUS } = {}) {
  if (snapToEdge) {
    const nearEdge = findNearestEdgeToPoint(graph, x, y, edgeSnapRadius);
    if (nearEdge) {
      const e = graph.edges.get(nearEdge.edgeId);
      const uPos = graph.nodes.get(e.u);
      const vPos = graph.nodes.get(e.v);
      const du = dist(nearEdge.point, uPos);
      const dv = dist(nearEdge.point, vPos);
      if (du <= mergeRadius || dv <= mergeRadius) {
        return {
          nodeId: du <= dv ? e.u : e.v,
          createdNew: false,
          snappedToEdge: false,
          mergedToExisting: true,
          splitEdgeId: -1,
          createdEdges: [],
        };
      }
      const newId = addRawNode(graph, nearEdge.point.x, nearEdge.point.y);
      const pieces = splitEdgeAt(graph, nearEdge.edgeId, newId);
      return {
        nodeId: newId,
        createdNew: true,
        snappedToEdge: true,
        mergedToExisting: false,
        splitEdgeId: nearEdge.edgeId,
        createdEdges: pieces.filter((id) => id !== -1),
      };
    }
  }

  const nodeId = addRawNode(graph, x, y);
  return {
    nodeId,
    createdNew: true,
    snappedToEdge: false,
    mergedToExisting: false,
    splitEdgeId: -1,
    createdEdges: [],
  };
}

// Xem trước các giao điểm sẽ cắt & gộp khi kéo đường nối A -> B (không làm thay đổi graph)
export function previewPlanarRoad(graph, aId, bPointOrId, roadTypeKey = 'main', { autoSplit = true, mergeRadius = MERGE_RADIUS } = {}) {
  const A = graph.nodes.get(aId);
  if (!A) return null;
  const isNodeB = typeof bPointOrId === 'number';
  const B = isNodeB ? graph.nodes.get(bPointOrId) : bPointOrId;
  if (!B) return null;

  const lenPx = dist(A, B);
  const lengthKm = pixelsToKm(lenPx);
  const rt = resolveRoadType(roadTypeKey);
  const timeMin = travelTimeMinutes(lengthKm, rt.speedKmh);

  const intersections = [];
  if (autoSplit && lenPx > EPS) {
    const raw = [];
    for (const e of graph.edges.values()) {
      const C = graph.nodes.get(e.u);
      const D = graph.nodes.get(e.v);
      const shares = e.u === aId || e.v === aId || (isNodeB && (e.u === bPointOrId || e.v === bPointOrId));
      if (shares) continue;
      const inter = intersectSegments(A, B, C, D);
      if (inter.relation === 'Proper') {
        raw.push({ lambda: inter.lambda, pos: inter.point });
      }
    }
    raw.sort((p, q) => p.lambda - q.lambda);
    for (const item of raw) {
      if (intersections.length === 0 || dist(item.pos, intersections[intersections.length - 1]) > mergeRadius) {
        intersections.push({ ...item.pos });
      }
    }
  }

  return { lengthKm, timeMin, speedKmh: rt.speedKmh, intersections };
}

// Chèn đường mới a-b vào đồ thị phẳng: tự tách và gộp giao điểm trong bán kính MERGE_RADIUS = 12px
export function planarInsertRoad(graph, a, b, roadTypeKey = 'main', lengthKm = 0, speedKmh = 0, { autoSplit = true, mergeRadius = MERGE_RADIUS } = {}) {
  const A = graph.nodes.get(a);
  const B = graph.nodes.get(b);
  if (!A || !B) throw new Error('Điểm đầu/cuối của đường không tồn tại');
  if (a === b) throw new Error('Không thể nối một điểm với chính nó');

  const lenAB = dist(A, B);
  if (lenAB < EPS) throw new Error('Hai điểm quá gần nhau để nối đường');

  const resolvedLengthKm = lengthKm > 0 ? lengthKm : pixelsToKm(lenAB);
  const rt = resolveRoadType(roadTypeKey);
  const speed = speedKmh > 0 ? speedKmh : rt.speedKmh;

  if (findEdgeBetween(graph, a, b) !== -1) {
    throw new Error(`Đã có đường nối ${A.label} - ${B.label}`);
  }

  const mergeR = Math.max(EPS, mergeRadius);
  const raw = [];
  const endpointSplits = [];

  for (const P of graph.nodes.values()) {
    if (P.id === a || P.id === b) continue;
    const lam = pointOnSegmentInterior(A, B, P);
    if (lam !== null) {
      raw.push({ lambda: lam, nodeId: P.id, pos: { x: P.x, y: P.y }, crossedEdge: -1 });
    } else if (autoSplit && mergeRadius > EPS) {
      const proj = projectPointOnSegment(A, B, P);
      if (proj.lambda > 1e-6 && proj.lambda < 1 - 1e-6 && proj.distance <= mergeR && dist(A, P) > mergeR && dist(B, P) > mergeR) {
        raw.push({ lambda: proj.lambda, nodeId: P.id, pos: { x: P.x, y: P.y }, crossedEdge: -1 });
      }
    }
  }

  for (const e of graph.edges.values()) {
    const C = graph.nodes.get(e.u);
    const D = graph.nodes.get(e.v);
    const inter = intersectSegments(A, B, C, D);
    if (inter.relation === 'CollinearOverlap') {
      throw new Error(`Đường mới chồng lấn (thẳng hàng) lên đường ${C.label} - ${D.label}`);
    }
    const sharesEndpoint = e.u === a || e.u === b || e.v === a || e.v === b;
    if (sharesEndpoint) continue;

    if (inter.relation === 'Proper' && autoSplit) {
      raw.push({ lambda: inter.lambda, nodeId: -1, pos: inter.point, crossedEdge: e.id });
    } else if (inter.relation === 'Touch' && autoSplit) {
      if (pointOnSegmentInterior(C, D, A) !== null) endpointSplits.push([e.id, a]);
      if (pointOnSegmentInterior(C, D, B) !== null) endpointSplits.push([e.id, b]);
    }
  }

  raw.sort((p, q) => p.lambda - q.lambda);

  const clusters = [];
  const clusterCenters = [];
  for (const cand of raw) {
    if (clusters.length > 0 && dist(cand.pos, clusterCenters[clusterCenters.length - 1]) <= mergeR) {
      const cl = clusters[clusters.length - 1];
      cl.push(cand);
      let sx = 0;
      let sy = 0;
      for (const item of cl) {
        sx += item.pos.x;
        sy += item.pos.y;
      }
      clusterCenters[clusterCenters.length - 1] = { x: sx / cl.length, y: sy / cl.length };
    } else {
      clusters.push([cand]);
      clusterCenters.push({ ...cand.pos });
    }
  }

  const splitPoints = [];
  for (let ci = 0; ci < clusters.length; ci++) {
    const cl = clusters[ci];
    const center = clusterCenters[ci];
    const distA = dist(center, A);
    const distB = dist(center, B);

    if (distA <= mergeR && distA <= distB) {
      for (const item of cl) {
        if (item.crossedEdge !== -1) endpointSplits.push([item.crossedEdge, a]);
      }
      continue;
    }
    if (distB <= mergeR) {
      for (const item of cl) {
        if (item.crossedEdge !== -1) endpointSplits.push([item.crossedEdge, b]);
      }
      continue;
    }

    let chosenNode = -1;
    let bestNodeDist = mergeR + 1.0;
    for (const item of cl) {
      if (item.nodeId !== -1) {
        const d = dist(item.pos, center);
        if (d < bestNodeDist) {
          bestNodeDist = d;
          chosenNode = item.nodeId;
        }
      }
    }
    if (chosenNode === -1) {
      for (const P of graph.nodes.values()) {
        if (P.id === a || P.id === b) continue;
        const d = dist(P, center);
        if (d <= mergeR && d < bestNodeDist) {
          bestNodeDist = d;
          chosenNode = P.id;
        }
      }
    }

    const sp = {
      lambda: 0,
      nodeId: -1,
      pos: center,
      hadMerge: false,
      mergedFromIntersections: false,
      crossedEdges: [],
    };

    if (chosenNode !== -1) {
      const cn = graph.nodes.get(chosenNode);
      sp.nodeId = chosenNode;
      sp.pos = { x: cn.x, y: cn.y };
      sp.lambda = Math.max(1e-6, Math.min(1 - 1e-6, projectParam(A, B, sp.pos)));
      let hasCross = false;
      for (const item of cl) {
        if (item.crossedEdge !== -1) {
          const ce = graph.edges.get(item.crossedEdge);
          if (ce && ce.u !== chosenNode && ce.v !== chosenNode) {
            if (!sp.crossedEdges.includes(item.crossedEdge)) sp.crossedEdges.push(item.crossedEdge);
            hasCross = true;
          }
        }
      }
      sp.hadMerge = hasCross || cl.length > 1;
      sp.mergedFromIntersections = hasCross;
    } else {
      let sx = 0;
      let sy = 0;
      let cnt = 0;
      for (const item of cl) {
        if (item.crossedEdge !== -1) {
          if (!sp.crossedEdges.includes(item.crossedEdge)) sp.crossedEdges.push(item.crossedEdge);
          sx += item.pos.x;
          sy += item.pos.y;
          cnt++;
        }
      }
      sp.pos = cnt > 0 ? { x: sx / cnt, y: sy / cnt } : center;
      sp.lambda = Math.max(1e-6, Math.min(1 - 1e-6, projectParam(A, B, sp.pos)));
      sp.hadMerge = cl.length > 1;
    }

    let mergedSame = false;
    if (sp.nodeId !== -1) {
      const prevSp = splitPoints.find((s) => s.nodeId === sp.nodeId);
      if (prevSp) {
        for (const ce of sp.crossedEdges) {
          if (!prevSp.crossedEdges.includes(ce)) prevSp.crossedEdges.push(ce);
        }
        prevSp.hadMerge = true;
        mergedSame = true;
      }
    }
    if (!mergedSame) splitPoints.push(sp);
  }

  splitPoints.sort((p, q) => p.lambda - q.lambda);

  // Kiểm tra nguyên tử trước khi thay đổi đồ thị
  let prevCheck = a;
  for (const sp of splitPoints) {
    if (sp.nodeId !== -1 && findEdgeBetween(graph, prevCheck, sp.nodeId) !== -1) {
      throw new Error(`Đường mới chồng lên đường có sẵn tại ${graph.nodes.get(sp.nodeId).label}`);
    }
    prevCheck = sp.nodeId;
  }
  if (prevCheck !== -1 && findEdgeBetween(graph, prevCheck, b) !== -1) {
    throw new Error(`Đường mới chồng lên đường có sẵn tại ${B.label}`);
  }

  const result = { createdEdges: [], createdNodes: [], mergedNodes: [], removedEdges: [] };

  for (const sp of splitPoints) {
    if (sp.nodeId === -1) {
      const label = nextIntersectionLabel(graph);
      sp.nodeId = addRawNode(graph, sp.pos.x, sp.pos.y, label, true);
      result.createdNodes.push(sp.nodeId);
      if (sp.hadMerge) result.mergedNodes.push(sp.nodeId);
    } else if (sp.mergedFromIntersections) {
      result.mergedNodes.push(sp.nodeId);
    }

    for (const crossedId of sp.crossedEdges) {
      const ce = graph.edges.get(crossedId);
      if (!ce || ce.u === sp.nodeId || ce.v === sp.nodeId) continue;
      const pieces = splitEdgeAt(graph, crossedId, sp.nodeId);
      result.removedEdges.push(crossedId);
      for (const p of pieces) {
        if (p !== -1) result.createdEdges.push(p);
      }
    }
  }

  const doneEp = new Set();
  for (const [eid, nodeId] of endpointSplits) {
    const key = `${eid}:${nodeId}`;
    if (doneEp.has(key)) continue;
    doneEp.add(key);
    const ce = graph.edges.get(eid);
    if (!ce || ce.u === nodeId || ce.v === nodeId) continue;
    const pieces = splitEdgeAt(graph, eid, nodeId);
    result.removedEdges.push(eid);
    for (const p of pieces) {
      if (p !== -1) result.createdEdges.push(p);
    }
  }

  let prevNode = a;
  let prevLambda = 0.0;
  let usedKm = 0.0;
  for (const sp of splitPoints) {
    const segRatio = Math.max(1e-6, sp.lambda - prevLambda);
    const piece = Math.max(1e-6, resolvedLengthKm * segRatio);
    if (prevNode !== sp.nodeId && findEdgeBetween(graph, prevNode, sp.nodeId) === -1) {
      result.createdEdges.push(addRawEdge(graph, prevNode, sp.nodeId, rt.name, piece, speed));
    }
    usedKm += piece;
    prevNode = sp.nodeId;
    prevLambda = sp.lambda;
  }
  const lastPiece = Math.max(1e-6, resolvedLengthKm - usedKm);
  if (prevNode !== b && findEdgeBetween(graph, prevNode, b) === -1) {
    result.createdEdges.push(addRawEdge(graph, prevNode, b, rt.name, lastPiece, speed));
  }

  return result;
}
