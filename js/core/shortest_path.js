// shortest_path.js — Thuật toán Dijkstra tìm đường ngắn nhất theo thời gian & Phân tích liên thông / Euler
// Đồng nhất 1-1 với src/shortest_path.cpp

export class MinHeap {
  constructor() {
    this.data = [];
  }

  get size() {
    return this.data.length;
  }

  push(item) {
    this.data.push(item);
    this._bubbleUp(this.data.length - 1);
  }

  pop() {
    if (this.data.length === 0) return null;
    const top = this.data[0];
    const last = this.data.pop();
    if (this.data.length > 0) {
      this.data[0] = last;
      this._sinkDown(0);
    }
    return top;
  }

  _less(a, b) {
    if (a.d !== b.d) return a.d < b.d;
    return a.u < b.u;
  }

  _bubbleUp(idx) {
    let i = idx;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this._less(this.data[i], this.data[p])) break;
      [this.data[i], this.data[p]] = [this.data[p], this.data[i]];
      i = p;
    }
  }

  _sinkDown(idx) {
    let i = idx;
    const n = this.data.length;
    while (true) {
      let best = i;
      const l = i * 2 + 1;
      const r = i * 2 + 2;
      if (l < n && this._less(this.data[l], this.data[best])) best = l;
      if (r < n && this._less(this.data[r], this.data[best])) best = r;
      if (best === i) break;
      [this.data[i], this.data[best]] = [this.data[best], this.data[i]];
      i = best;
    }
  }
}

// Dijkstra bằng Min-Heap (lazy deletion) trên trọng số thời gian di chuyển (phút).
// Độ phức tạp: O((V + E) log V)
export function dijkstra(graph, sourceId) {
  const dist = new Map();
  const parentEdge = new Map();
  if (!graph.hasNode(sourceId)) {
    return { source: sourceId, dist, parentEdge };
  }

  dist.set(sourceId, 0);
  const pq = new MinHeap();
  pq.push({ d: 0, u: sourceId });

  while (pq.size > 0) {
    const { d, u } = pq.pop();
    if (d > (dist.get(u) ?? Infinity)) continue;

    for (const eid of graph.incidentEdges(u)) {
      const e = graph.edge(eid);
      if (!e) continue;
      const v = e.u === u ? e.v : e.u;
      const nd = d + e.timeMin;
      if (nd < (dist.get(v) ?? Infinity) - 1e-12) {
        dist.set(v, nd);
        parentEdge.set(v, eid);
        pq.push({ d: nd, u: v });
      }
    }
  }

  return { source: sourceId, dist, parentEdge };
}

export function pathFromTree(graph, tree, targetId) {
  if (!tree.dist.has(targetId)) {
    return {
      reachable: false,
      timeMin: Infinity,
      timeH: Infinity,
      lengthKm: 0,
      nodes: [],
      edges: [],
      path: [],
      legs: [],
    };
  }

  const nodeIds = [];
  const edgeIds = [];
  let cur = targetId;
  nodeIds.push(cur);
  let totalKm = 0;

  while (cur !== tree.source) {
    const eid = tree.parentEdge.get(cur);
    const e = graph.edge(eid);
    edgeIds.push(eid);
    totalKm += e.lengthKm;
    cur = e.u === cur ? e.v : e.u;
    nodeIds.push(cur);
  }

  nodeIds.reverse();
  edgeIds.reverse();

  const path = nodeIds.map((id) => {
    const n = graph.node(id);
    return { nodeId: id, label: n.label, x: n.x, y: n.y };
  });

  const legs = [];
  let cumulativeMin = 0;
  let cumulativeH = 0;
  for (let i = 0; i < edgeIds.length; i++) {
    const e = graph.edge(edgeIds[i]);
    const fromNode = graph.node(nodeIds[i]);
    const toNode = graph.node(nodeIds[i + 1]);
    cumulativeMin += e.timeMin;
    cumulativeH += e.timeH;
    legs.push({
      edgeId: e.id,
      from: nodeIds[i],
      to: nodeIds[i + 1],
      fromPos: { x: fromNode.x, y: fromNode.y },
      toPos: { x: toNode.x, y: toNode.y },
      type: e.type,
      typeName: e.typeName,
      speedKmh: e.speedKmh,
      lengthKm: e.lengthKm,
      timeMin: e.timeMin,
      timeH: e.timeH,
      cumulativeMin,
      cumulativeH,
    });
  }

  const timeMin = tree.dist.get(targetId);
  return {
    reachable: true,
    timeMin,
    timeH: timeMin / 60.0,
    lengthKm: totalKm,
    nodes: nodeIds,
    edges: edgeIds,
    path,
    legs,
  };
}

export function shortestPath(graph, sourceId, targetId) {
  if (!graph.hasNode(sourceId) || !graph.hasNode(targetId)) {
    return {
      reachable: false,
      timeMin: Infinity,
      timeH: Infinity,
      lengthKm: 0,
      nodes: [],
      edges: [],
      path: [],
      legs: [],
    };
  }
  return pathFromTree(graph, dijkstra(graph, sourceId), targetId);
}

// Ma trận khoảng cách thời gian (phút) toàn bộ các cặp đỉnh bằng N lần Dijkstra: O(V * (V + E) log V)
export function allPairsDijkstra(graph) {
  const nodes = graph.nodeList();
  const nodeIds = nodes.map((n) => n.id);
  const indexOf = new Map();
  nodeIds.forEach((id, idx) => indexOf.set(id, idx));
  const n = nodeIds.length;
  const timeMin = Array.from({ length: n }, () => Array(n).fill(Infinity));

  for (let i = 0; i < n; i++) {
    const tree = dijkstra(graph, nodeIds[i]);
    for (const [vid, d] of tree.dist.entries()) {
      const j = indexOf.get(vid);
      if (j !== undefined) timeMin[i][j] = d;
    }
  }

  return { nodeIds, indexOf, timeMin };
}

// Phân tích tính liên thông, bậc đỉnh & công thức Euler cho đồ thị phẳng: F = E - V + C + 1
export function analyzeGraph(graph) {
  const nodes = graph.nodeList();
  const edges = graph.edgeList();
  const V = nodes.length;
  const E = edges.length;

  let totalLengthKm = 0;
  for (const e of edges) totalLengthKm += e.lengthKm;

  if (V === 0) {
    return {
      vertices: 0,
      edges: 0,
      components: 0,
      faces: 1,
      oddDegreeCount: 0,
      isolatedCount: 0,
      totalLengthKm: 0,
      avgDegree: 0,
      isConnected: false,
      hasEulerCircuit: false,
      hasEulerPath: false,
      eulerStatusVi: 'Đồ thị rỗng',
      satisfiesPlanarBound: true,
      adjacencyList: [],
    };
  }

  const visited = new Set();
  let components = 0;
  for (const startNode of nodes) {
    if (visited.has(startNode.id)) continue;
    components += 1;
    const queue = [startNode.id];
    visited.add(startNode.id);
    while (queue.length > 0) {
      const u = queue.shift();
      for (const eid of graph.incidentEdges(u)) {
        const e = graph.edge(eid);
        const v = e.u === u ? e.v : e.u;
        if (!visited.has(v)) {
          visited.add(v);
          queue.push(v);
        }
      }
    }
  }

  let oddDegreeCount = 0;
  let isolatedCount = 0;
  const adjacencyList = nodes.map((n) => {
    const inc = graph.incidentEdges(n.id);
    if (inc.length === 0) isolatedCount += 1;
    if (inc.length % 2 !== 0) oddDegreeCount += 1;
    const neighbors = inc
      .map((eid) => {
        const e = graph.edge(eid);
        const otherId = e.u === n.id ? e.v : e.u;
        const otherNode = graph.node(otherId);
        return {
          nodeId: otherId,
          label: otherNode ? otherNode.label : String(otherId),
          edgeId: eid,
          typeName: e.typeName,
          speedKmh: e.speedKmh,
          lengthKm: e.lengthKm,
          timeMin: e.timeMin,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label));
    return {
      nodeId: n.id,
      label: n.label,
      isIntersection: n.isIntersection,
      degree: inc.length,
      neighbors,
    };
  });

  // Công thức Euler tổng quát trên mặt phẳng: V - E + F = C + 1  <=>  F = E - V + C + 1
  const faces = E - V + components + 1;
  const avgDegree = (2 * E) / V;
  const isConnected = components === 1;
  // Xét thành phần có cạnh cho tính chất Euler
  const nonIsolatedComponents = components - isolatedCount;
  const activeConnected = E > 0 && nonIsolatedComponents <= 1;
  const hasEulerCircuit = activeConnected && oddDegreeCount === 0;
  const hasEulerPath = activeConnected && (oddDegreeCount === 0 || oddDegreeCount === 2);

  let eulerStatusVi = 'Không có đường đi Euler';
  if (E === 0) eulerStatusVi = 'Chưa có cạnh nào';
  else if (!activeConnected) eulerStatusVi = 'Đồ thị không liên thông';
  else if (hasEulerCircuit) eulerStatusVi = 'Có chu trình Euler (mọi đỉnh bậc chẵn)';
  else if (hasEulerPath) eulerStatusVi = 'Có đường đi Euler (đúng 2 đỉnh bậc lẻ)';
  else eulerStatusVi = `Không Euler (${oddDegreeCount} đỉnh bậc lẻ)`;

  const satisfiesPlanarBound = V < 3 || E <= 3 * V - 6;

  return {
    vertices: V,
    edges: E,
    components,
    faces,
    oddDegreeCount,
    isolatedCount,
    totalLengthKm,
    avgDegree,
    isConnected,
    hasEulerCircuit,
    hasEulerPath,
    eulerStatusVi,
    satisfiesPlanarBound,
    adjacencyList,
  };
}
