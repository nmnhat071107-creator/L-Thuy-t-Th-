// planar_insert.js — Đồ thị phẳng G=(V,E), tách ngã ba <= 10px & tự tách/gộp giao điểm phẳng bán kính 12px
// Đồng nhất 1-1 với src/graph.cpp và src/planar_insert.cpp

import {
  EPS,
  MERGE_RADIUS,
  TJUNC_RADIUS,
  getRoadSpec,
  distance,
  samePoint,
  projectParam,
  closestPointOnSegment,
  pointOnSegmentInterior,
  intersectSegments,
  pixelsToKm,
  travelTimeHours,
  travelTimeMinutes,
} from './geometry.js';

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

export class PlanarGraph {
  constructor() {
    this.nodes = new Map(); // id -> { id, label, x, y, isIntersection }
    this.edges = new Map(); // id -> { id, u, v, type, typeName, speedKmh, lengthKm, timeH, timeMin }
    this.adj = new Map();   // nodeId -> Set<edgeId>
    this.nextNodeId = 0;
    this.nextEdgeId = 0;
    this.autoLabelCounter = 0;
    this.intersectionCounter = 0;
  }

  nextAutoLabel() {
    while (true) {
      const label = excelStyleLabel(this.autoLabelCounter++);
      if (label === 'I') continue; // Tránh trùng ký hiệu giao lộ I1, I2...
      let used = false;
      for (const n of this.nodes.values()) {
        if (n.label === label) {
          used = true;
          break;
        }
      }
      if (!used) return label;
    }
  }

  nextIntersectionLabel() {
    this.intersectionCounter += 1;
    return `I${this.intersectionCounter}`;
  }

  hasNode(id) {
    return this.nodes.has(id);
  }

  hasEdge(id) {
    return this.edges.has(id);
  }

  node(id) {
    return this.nodes.get(id) || null;
  }

  edge(id) {
    return this.edges.get(id) || null;
  }

  degree(nodeId) {
    const s = this.adj.get(nodeId);
    return s ? s.size : 0;
  }

  incidentEdges(nodeId) {
    const s = this.adj.get(nodeId);
    return s ? Array.from(s) : [];
  }

  nodeList() {
    return Array.from(this.nodes.values()).sort((a, b) => a.id - b.id);
  }

  edgeList() {
    return Array.from(this.edges.values()).sort((a, b) => a.id - b.id);
  }

  findEdge(u, v) {
    const inc = this.adj.get(u);
    if (!inc) return -1;
    for (const eid of inc) {
      const e = this.edges.get(eid);
      if (e && ((e.u === u && e.v === v) || (e.u === v && e.v === u))) {
        return eid;
      }
    }
    return -1;
  }

  findNodeNear(p, radius = MERGE_RADIUS, excludeIds = null) {
    let bestId = -1;
    let bestDist = radius;
    for (const n of this.nodes.values()) {
      if (excludeIds && excludeIds.has(n.id)) continue;
      const d = distance(n, p);
      if (d <= bestDist) {
        bestDist = d;
        bestId = n.id;
      }
    }
    return bestId;
  }

  addNode(x, y, label = null, isIntersection = false) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error('Tọa độ đỉnh không hợp lệ');
    }
    for (const n of this.nodes.values()) {
      if (samePoint(n, { x, y }, 0.5)) {
        throw new Error(`Đã có đỉnh '${n.label}' tại vị trí này`);
      }
    }
    const id = this.nextNodeId++;
    const nodeObj = {
      id,
      label: label || this.nextAutoLabel(),
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      isIntersection: Boolean(isIntersection),
    };
    this.nodes.set(id, nodeObj);
    this.adj.set(id, new Set());
    return id;
  }

  moveNode(nodeId, x, y, recalcEdges = true) {
    const n = this.nodes.get(nodeId);
    if (!n) throw new Error(`Không tồn tại đỉnh id ${nodeId}`);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error('Tọa độ X, Y không hợp lệ');
    }
    n.x = Math.round(x * 100) / 100;
    n.y = Math.round(y * 100) / 100;
    if (recalcEdges) {
      const inc = this.adj.get(nodeId);
      if (inc) {
        for (const eid of inc) {
          const e = this.edges.get(eid);
          if (!e) continue;
          const nu = this.nodes.get(e.u);
          const nv = this.nodes.get(e.v);
          const distPx = distance(nu, nv);
          e.lengthKm = Math.max(0.01, pixelsToKm(distPx));
          e.timeH = travelTimeHours(e.lengthKm, e.speedKmh);
          e.timeMin = travelTimeMinutes(e.lengthKm, e.speedKmh);
        }
      }
    }
  }

  removeNode(nodeId) {
    if (!this.nodes.has(nodeId)) return 0;
    const inc = Array.from(this.adj.get(nodeId) || []);
    for (const eid of inc) {
      this.removeEdge(eid);
    }
    this.adj.delete(nodeId);
    this.nodes.delete(nodeId);
    return inc.length;
  }

  addEdge(u, v, roadKey = 'main', lengthKm = 0, speedKmh = 0, name = '') {
    if (!this.nodes.has(u) || !this.nodes.has(v)) {
      throw new Error('Đỉnh đầu hoặc đỉnh cuối không tồn tại');
    }
    if (u === v) {
      throw new Error('Không thể nối một đỉnh với chính nó');
    }
    const existing = this.findEdge(u, v);
    if (existing !== -1) {
      throw new Error(`Đã có đoạn đường nối ${this.node(u).label} – ${this.node(v).label}`);
    }
    const spec = getRoadSpec(roadKey);
    const spd = speedKmh > 0 ? speedKmh : spec.speedKmh;
    const nu = this.nodes.get(u);
    const nv = this.nodes.get(v);
    const km = lengthKm > 0 ? lengthKm : Math.max(0.01, pixelsToKm(distance(nu, nv)));

    const id = this.nextEdgeId++;
    const edgeObj = {
      id,
      u,
      v,
      type: spec.code,
      typeName: spec.key,
      labelVi: spec.labelVi,
      name: String(name || '').trim(),
      speedKmh: spd,
      lengthKm: km,
      timeH: travelTimeHours(km, spd),
      timeMin: travelTimeMinutes(km, spd),
    };
    this.edges.set(id, edgeObj);
    this.adj.get(u).add(id);
    this.adj.get(v).add(id);
    return id;
  }

  setEdgeName(edgeId, name = '') {
    const e = this.edges.get(edgeId);
    if (!e) return false;
    e.name = String(name || '').trim();
    return true;
  }

  setEdgeRoadType(edgeId, roadKey) {
    const e = this.edges.get(edgeId);
    if (!e) return false;
    const spec = getRoadSpec(roadKey);
    e.type = spec.code;
    e.typeName = spec.key;
    e.labelVi = spec.labelVi;
    e.speedKmh = spec.speedKmh;
    e.timeH = travelTimeHours(e.lengthKm, e.speedKmh);
    e.timeMin = travelTimeMinutes(e.lengthKm, e.speedKmh);
    return true;
  }

  setEdgeLengthKm(edgeId, lengthKm) {
    const e = this.edges.get(edgeId);
    if (!e) return false;
    const km = Number(lengthKm);
    if (!Number.isFinite(km) || km <= 0) return false;
    e.lengthKm = Math.max(0.01, Math.round(km * 1000) / 1000);
    e.customLength = true;
    e.timeH = travelTimeHours(e.lengthKm, e.speedKmh);
    e.timeMin = travelTimeMinutes(e.lengthKm, e.speedKmh);
    return true;
  }

  // Tìm chuỗi các cạnh liên tiếp cùng loại đường & gần thẳng hàng để đặt tên cho cả tuyến
  getCorridorEdgeIds(startEdgeId) {
    const startEdge = this.edges.get(startEdgeId);
    if (!startEdge) return [];
    const result = new Set([startEdgeId]);
    const queue = [startEdgeId];

    const edgeDir = (eid, fromNodeId) => {
      const e = this.edges.get(eid);
      const otherId = e.u === fromNodeId ? e.v : e.u;
      const a = this.nodes.get(fromNodeId);
      const b = this.nodes.get(otherId);
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      return { x: dx / len, y: dy / len };
    };

    while (queue.length > 0) {
      const curId = queue.shift();
      const cur = this.edges.get(curId);
      for (const pivotId of [cur.u, cur.v]) {
        const incomingDir = edgeDir(curId, pivotId); // hướng đi ra khỏi pivot về cạnh hiện tại
        let bestNext = -1;
        let bestAlign = 0.72; // cos(~44°) — ưu tiên đoạn thẳng hàng nhất cùng loại đường
        for (const candId of this.incidentEdges(pivotId)) {
          if (candId === curId || result.has(candId)) continue;
          const cand = this.edges.get(candId);
          if (!cand || cand.typeName !== cur.typeName) continue;
          const outDir = edgeDir(candId, pivotId);
          // Thẳng hàng ngược chiều với incomingDir => dot gần -1
          const align = -(incomingDir.x * outDir.x + incomingDir.y * outDir.y);
          if (align > bestAlign) {
            bestAlign = align;
            bestNext = candId;
          }
        }
        if (bestNext !== -1) {
          result.add(bestNext);
          queue.push(bestNext);
        }
      }
    }
    return Array.from(result);
  }

  removeEdge(edgeId) {
    const e = this.edges.get(edgeId);
    if (!e) return false;
    if (this.adj.has(e.u)) this.adj.get(e.u).delete(edgeId);
    if (this.adj.has(e.v)) this.adj.get(e.v).delete(edgeId);
    this.edges.delete(edgeId);
    return true;
  }

  splitEdgeAt(edgeId, nodeId, recalcFromCoords = true) {
    const e = this.edges.get(edgeId);
    if (!e) return [-1, -1];
    if (nodeId === e.u || nodeId === e.v) return [edgeId, -1];

    const c = this.nodes.get(e.u);
    const d = this.nodes.get(e.v);
    const x = this.nodes.get(nodeId);
    const lenCX = distance(c, x);
    const lenXD = distance(x, d);

    let s1;
    let s2;
    if (recalcFromCoords || lenCX + lenXD < EPS) {
      s1 = Math.max(0.01, pixelsToKm(lenCX));
      s2 = Math.max(0.01, pixelsToKm(lenXD));
    } else {
      s1 = Math.max(0.005, (e.lengthKm * lenCX) / (lenCX + lenXD));
      s2 = Math.max(0.005, e.lengthKm - s1);
    }

    this.removeEdge(edgeId);
    const e1 = this.findEdge(e.u, nodeId) === -1
      ? this.addEdge(e.u, nodeId, e.typeName, s1, e.speedKmh, e.name || '')
      : this.findEdge(e.u, nodeId);
    const e2 = this.findEdge(nodeId, e.v) === -1
      ? this.addEdge(nodeId, e.v, e.typeName, s2, e.speedKmh, e.name || '')
      : this.findEdge(nodeId, e.v);
    return [e1, e2];
  }

  clear() {
    this.nodes.clear();
    this.edges.clear();
    this.adj.clear();
    this.nextNodeId = 0;
    this.nextEdgeId = 0;
    this.autoLabelCounter = 0;
    this.intersectionCounter = 0;
  }

  serialize() {
    return {
      nextNodeId: this.nextNodeId,
      nextEdgeId: this.nextEdgeId,
      autoLabelCounter: this.autoLabelCounter,
      intersectionCounter: this.intersectionCounter,
      nodes: this.nodeList().map((n) => ({ ...n })),
      edges: this.edgeList().map((e) => ({ ...e })),
    };
  }

  restore(snap) {
    this.clear();
    this.nextNodeId = snap.nextNodeId ?? 0;
    this.nextEdgeId = snap.nextEdgeId ?? 0;
    this.autoLabelCounter = snap.autoLabelCounter ?? 0;
    this.intersectionCounter = snap.intersectionCounter ?? 0;
    for (const n of snap.nodes || []) {
      this.nodes.set(n.id, { ...n });
      this.adj.set(n.id, new Set());
    }
    for (const e of snap.edges || []) {
      this.edges.set(e.id, { ...e });
      this.adj.get(e.u)?.add(e.id);
      this.adj.get(e.v)?.add(e.id);
    }
  }
}

// Tìm điểm chiếu vuông góc trên cạnh gần nhất trong bán kính <= 10px (phục vụ tự tách ngã ba)
export function findEdgeSnap(graph, p, maxRadius = TJUNC_RADIUS, endpointExcludeRadius = MERGE_RADIUS) {
  let best = { hit: false, edgeId: -1, point: { x: p.x, y: p.y }, lambda: 0, distPx: maxRadius + 1 };
  for (const e of graph.edges.values()) {
    const a = graph.node(e.u);
    const b = graph.node(e.v);
    if (!a || !b) continue;
    const cp = closestPointOnSegment(a, b, p);
    if (cp.dist > maxRadius) continue;
    if (distance(cp.point, a) <= endpointExcludeRadius || distance(cp.point, b) <= endpointExcludeRadius) {
      continue;
    }
    if (cp.dist < best.distPx) {
      best = {
        hit: true,
        edgeId: e.id,
        point: cp.point,
        lambda: cp.lambda,
        distPx: cp.dist,
      };
    }
  }
  return best;
}

// Thêm đỉnh mới có tự bắt vào đỉnh gần <= 12px hoặc tách ngã ba khi cách thân cạnh <= 10px
export function addNodeWithSnap(graph, x, y, opts = {}) {
  const mergeRadius = opts.mergeRadius ?? MERGE_RADIUS;
  const tJunctionRadius = opts.tJunctionRadius ?? TJUNC_RADIUS;
  const autoSplit = opts.autoSplit !== false;

  const p = { x, y };
  const nearId = graph.findNodeNear(p, mergeRadius);
  if (nearId !== -1) {
    return {
      nodeId: nearId,
      created: false,
      reusedExisting: true,
      snappedToEdge: false,
      splitEdgeId: -1,
      createdEdges: [],
    };
  }

  if (autoSplit) {
    const snap = findEdgeSnap(graph, p, tJunctionRadius, mergeRadius);
    if (snap.hit) {
      const nid = graph.addNode(snap.point.x, snap.point.y, null, false);
      const [e1, e2] = graph.splitEdgeAt(snap.edgeId, nid, true);
      const createdEdges = [];
      if (e1 !== -1) createdEdges.push(e1);
      if (e2 !== -1) createdEdges.push(e2);
      return {
        nodeId: nid,
        created: true,
        reusedExisting: false,
        snappedToEdge: true,
        splitEdgeId: snap.edgeId,
        createdEdges,
      };
    }
  }

  const nid = graph.addNode(x, y, null, false);
  return {
    nodeId: nid,
    created: true,
    reusedExisting: false,
    snappedToEdge: false,
    splitEdgeId: -1,
    createdEdges: [],
  };
}

// Xem trước (không sửa đồ thị) khoảng cách, thời gian & các điểm cắt/gộp dự kiến khi đang kéo nối đường
export function previewRoadPlanar(graph, aId, targetPoint, targetNodeId = -1, roadKey = 'main', opts = {}) {
  const a = graph.node(aId);
  if (!a) return null;
  const spec = getRoadSpec(roadKey);
  const b = targetNodeId !== -1 && graph.hasNode(targetNodeId) ? graph.node(targetNodeId) : targetPoint;
  const distPx = distance(a, b);
  const lengthKm = pixelsToKm(distPx);
  const timeMin = travelTimeMinutes(lengthKm, spec.speedKmh);
  const mergeR = opts.mergeRadius ?? MERGE_RADIUS;
  const autoSplit = opts.autoSplit !== false;

  const previewCuts = [];
  let blockedReason = null;

  if (targetNodeId === aId || distPx < 2) {
    blockedReason = 'Chọn điểm đích khác điểm đầu';
  } else if (targetNodeId !== -1 && graph.findEdge(aId, targetNodeId) !== -1) {
    blockedReason = `Đã có đường ${a.label} – ${graph.node(targetNodeId).label}`;
  }

  if (autoSplit && distPx >= 2) {
    const rawCuts = [];
    for (const e of graph.edges.values()) {
      if (e.u === aId || e.v === aId || e.u === targetNodeId || e.v === targetNodeId) continue;
      const c = graph.node(e.u);
      const d = graph.node(e.v);
      const inter = intersectSegments(a, b, c, d);
      if (inter.relation === 'collinear_overlap') {
        blockedReason = `Chồng lấn thẳng hàng với đường ${c.label} – ${d.label}`;
      } else if (inter.relation === 'proper') {
        if (distance(inter.point, a) <= mergeR || distance(inter.point, b) <= mergeR) continue;
        const nearNode = graph.findNodeNear(inter.point, mergeR);
        if (nearNode !== -1) {
          const nn = graph.node(nearNode);
          rawCuts.push({ x: nn.x, y: nn.y, mergedNodeId: nearNode });
        } else {
          rawCuts.push({ x: inter.point.x, y: inter.point.y, mergedNodeId: -1 });
        }
      }
    }
    // Gộp các điểm cắt gần nhau <= 12px
    for (const rc of rawCuts) {
      const existing = previewCuts.find((pc) => distance(pc, rc) <= mergeR);
      if (existing) {
        if (existing.mergedNodeId === -1 && rc.mergedNodeId !== -1) {
          existing.x = rc.x;
          existing.y = rc.y;
          existing.mergedNodeId = rc.mergedNodeId;
        } else if (existing.mergedNodeId === -1 && rc.mergedNodeId === -1) {
          existing.x = (existing.x + rc.x) * 0.5;
          existing.y = (existing.y + rc.y) * 0.5;
        }
        existing.clustered = true;
      } else {
        previewCuts.push({ ...rc, clustered: false });
      }
    }
  }

  return {
    distPx,
    lengthKm,
    timeMin,
    speedKmh: spec.speedKmh,
    roadSpec: spec,
    cuts: previewCuts,
    blockedReason,
  };
}

// Chèn đoạn đường mới trên đồ thị phẳng: tự phát hiện giao điểm, gộp trong MERGE_RADIUS = 12px & tách cạnh.
// Độ phức tạp: O(V + E + k log k) với k là số giao điểm dọc theo đoạn AB.
export function insertRoadPlanar(graph, aId, bId, roadKey = 'main', opts = {}) {
  if (!graph.hasNode(aId) || !graph.hasNode(bId)) {
    throw new Error('Điểm đầu hoặc điểm cuối không tồn tại');
  }
  if (aId === bId) {
    throw new Error('Không thể nối một điểm với chính nó');
  }
  if (graph.findEdge(aId, bId) !== -1) {
    throw new Error(`Đã có đoạn đường nối ${graph.node(aId).label} – ${graph.node(bId).label}`);
  }

  const autoSplit = opts.autoSplit !== false;
  const mergeR = Math.max(EPS, opts.mergeRadius ?? MERGE_RADIUS);
  const spec = getRoadSpec(roadKey);
  const speed = opts.speedKmh > 0 ? opts.speedKmh : spec.speedKmh;

  const A = graph.node(aId);
  const B = graph.node(bId);

  if (!autoSplit) {
    const eid = graph.addEdge(aId, bId, spec.key, 0, speed);
    return {
      createdEdges: [eid],
      createdNodes: [],
      mergedNodes: [],
      removedEdges: [],
      highlightPoints: [],
    };
  }

  const points = [];
  const endpointSplits = [];

  // 1) Các đỉnh có sẵn nằm dọc phần trong đoạn AB
  for (const p of graph.nodes.values()) {
    if (p.id === aId || p.id === bId) continue;
    const check = pointOnSegmentInterior(A, B, p, 2.5);
    if (check.hit && distance(A, p) > mergeR && distance(B, p) > mergeR) {
      points.push({
        lambda: check.lambda,
        nodeId: p.id,
        pos: { x: p.x, y: p.y },
        crossedEdges: [],
      });
    }
  }

  // 2) Dò giao điểm với mọi cạnh đang có
  for (const e of graph.edges.values()) {
    const C = graph.node(e.u);
    const D = graph.node(e.v);
    const inter = intersectSegments(A, B, C, D);

    if (inter.relation === 'collinear_overlap') {
      throw new Error(`Đường mới chồng lấn thẳng hàng lên đường ${C.label} – ${D.label}`);
    }

    const sharesEndpoint = e.u === aId || e.u === bId || e.v === aId || e.v === bId;
    if (sharesEndpoint) continue;

    if (inter.relation === 'proper') {
      if (distance(inter.point, A) <= mergeR) {
        endpointSplits.push({ edgeId: e.id, nodeId: aId });
        continue;
      }
      if (distance(inter.point, B) <= mergeR) {
        endpointSplits.push({ edgeId: e.id, nodeId: bId });
        continue;
      }
      const nearNode = graph.findNodeNear(inter.point, mergeR);
      if (nearNode !== -1) {
        const nn = graph.node(nearNode);
        points.push({
          lambda: Math.max(0, Math.min(1, projectParam(A, B, nn))),
          nodeId: nearNode,
          pos: { x: nn.x, y: nn.y },
          crossedEdges: [e.id],
        });
      } else {
        points.push({
          lambda: inter.lambda,
          nodeId: -1,
          pos: { x: inter.point.x, y: inter.point.y },
          crossedEdges: [e.id],
        });
      }
    } else if (inter.relation === 'touch') {
      if (pointOnSegmentInterior(C, D, A, 1.5).hit) endpointSplits.push({ edgeId: e.id, nodeId: aId });
      if (pointOnSegmentInterior(C, D, B, 1.5).hit) endpointSplits.push({ edgeId: e.id, nodeId: bId });
    }
  }

  // 3) Sắp theo lambda & gộp các giao điểm nằm gần nhau <= MERGE_RADIUS (12px) thành 1 đỉnh giao lộ duy nhất
  points.sort((p, q) => p.lambda - q.lambda);
  const merged = [];
  for (const sp of points) {
    let grouped = false;
    for (const ex of merged) {
      if (distance(ex.pos, sp.pos) <= mergeR) {
        if (ex.nodeId === -1 && sp.nodeId !== -1) {
          ex.nodeId = sp.nodeId;
          ex.pos = { ...sp.pos };
          ex.lambda = sp.lambda;
        } else if (ex.nodeId === -1 && sp.nodeId === -1) {
          ex.pos = { x: (ex.pos.x + sp.pos.x) * 0.5, y: (ex.pos.y + sp.pos.y) * 0.5 };
          ex.lambda = Math.max(0, Math.min(1, projectParam(A, B, ex.pos)));
        }
        ex.crossedEdges.push(...sp.crossedEdges);
        grouped = true;
        break;
      }
    }
    if (!grouped) {
      merged.push({
        lambda: sp.lambda,
        nodeId: sp.nodeId,
        pos: { ...sp.pos },
        crossedEdges: [...sp.crossedEdges],
      });
    }
  }

  // Sau khi tính trung điểm cụm, kiểm tra lại với đỉnh có sẵn trong bán kính 12px
  for (const sp of merged) {
    if (sp.nodeId === -1) {
      const near = graph.findNodeNear(sp.pos, mergeR);
      if (near !== -1 && near !== aId && near !== bId) {
        const nn = graph.node(near);
        sp.nodeId = near;
        sp.pos = { x: nn.x, y: nn.y };
        sp.lambda = Math.max(0, Math.min(1, projectParam(A, B, sp.pos)));
      }
    }
  }
  merged.sort((p, q) => p.lambda - q.lambda);

  // 4) Thực thi tạo đỉnh giao lộ, tách cạnh bị cắt và nối chuỗi cạnh mới
  const result = {
    createdEdges: [],
    createdNodes: [],
    mergedNodes: [],
    removedEdges: [],
    highlightPoints: [],
  };

  const alreadySplit = new Set();
  for (const sp of merged) {
    if (sp.nodeId === -1) {
      sp.nodeId = graph.addNode(sp.pos.x, sp.pos.y, graph.nextIntersectionLabel(), true);
      result.createdNodes.push(sp.nodeId);
      const nObj = graph.node(sp.nodeId);
      result.highlightPoints.push({ x: nObj.x, y: nObj.y, label: nObj.label, merged: sp.crossedEdges.length > 1 });
    } else if (sp.crossedEdges.length > 0) {
      result.mergedNodes.push(sp.nodeId);
      const nObj = graph.node(sp.nodeId);
      result.highlightPoints.push({ x: nObj.x, y: nObj.y, label: nObj.label, merged: true });
    }

    for (const eid of sp.crossedEdges) {
      if (alreadySplit.has(eid) || !graph.hasEdge(eid)) continue;
      const ce = graph.edge(eid);
      if (sp.nodeId === ce.u || sp.nodeId === ce.v) continue;
      const [e1, e2] = graph.splitEdgeAt(eid, sp.nodeId, true);
      alreadySplit.add(eid);
      result.removedEdges.push(eid);
      if (e1 !== -1) result.createdEdges.push(e1);
      if (e2 !== -1) result.createdEdges.push(e2);
    }
  }

  for (const es of endpointSplits) {
    if (alreadySplit.has(es.edgeId) || !graph.hasEdge(es.edgeId)) continue;
    const ce = graph.edge(es.edgeId);
    if (es.nodeId === ce.u || es.nodeId === ce.v) continue;
    const [e1, e2] = graph.splitEdgeAt(es.edgeId, es.nodeId, true);
    alreadySplit.add(es.edgeId);
    result.removedEdges.push(es.edgeId);
    result.mergedNodes.push(es.nodeId);
    const nObj = graph.node(es.nodeId);
    result.highlightPoints.push({ x: nObj.x, y: nObj.y, label: nObj.label, merged: true });
    if (e1 !== -1) result.createdEdges.push(e1);
    if (e2 !== -1) result.createdEdges.push(e2);
  }

  // Nối chuỗi aId -> sp_1 -> ... -> sp_m -> bId
  const roadName = String(opts.name || '').trim();
  const customKm = Number(opts.lengthKm) > 0 ? Number(opts.lengthKm) : 0;
  const newChainPairs = [];
  let prev = aId;
  for (const sp of merged) {
    if (sp.nodeId === prev || sp.nodeId === bId) continue;
    if (graph.findEdge(prev, sp.nodeId) === -1) {
      newChainPairs.push([prev, sp.nodeId]);
    }
    prev = sp.nodeId;
  }
  if (prev !== bId && graph.findEdge(prev, bId) === -1) {
    newChainPairs.push([prev, bId]);
  }

  let totalChainPx = 0;
  if (customKm > 0) {
    for (const [u, v] of newChainPairs) {
      totalChainPx += distance(graph.node(u), graph.node(v));
    }
  }
  for (const [u, v] of newChainPairs) {
    let segKm = 0;
    if (customKm > 0 && totalChainPx > EPS) {
      segKm = Math.max(0.01, (customKm * distance(graph.node(u), graph.node(v))) / totalChainPx);
    }
    const eid = graph.addEdge(u, v, spec.key, segKm, speed, roadName);
    if (customKm > 0 && graph.hasEdge(eid)) {
      graph.edge(eid).customLength = true;
    }
    result.createdEdges.push(eid);
  }

  return result;
}
