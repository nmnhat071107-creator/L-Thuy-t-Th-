// shortest_path.js — Thuật toán Dijkstra & phân tích tính liên thông / Euler (F = E - V + C + 1)
// Đồng nhất 1-1 với src/shortest_path.cpp

export const INF = Number.POSITIVE_INFINITY;

class MinHeap {
  constructor() {
    this.data = [];
  }
  get size() {
    return this.data.length;
  }
  push(item) {
    this.data.push(item);
    this._up(this.data.length - 1);
  }
  pop() {
    const top = this.data[0];
    const last = this.data.pop();
    if (this.data.length > 0) {
      this.data[0] = last;
      this._down(0);
    }
    return top;
  }
  _up(i) {
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.data[p][0] <= this.data[i][0]) break;
      [this.data[p], this.data[i]] = [this.data[i], this.data[p]];
      i = p;
    }
  }
  _down(i) {
    const n = this.data.length;
    while (true) {
      let best = i;
      const l = 2 * i + 1;
      const r = 2 * i + 2;
      if (l < n && this.data[l][0] < this.data[best][0]) best = l;
      if (r < n && this.data[r][0] < this.data[best][0]) best = r;
      if (best === i) break;
      [this.data[i], this.data[best]] = [this.data[best], this.data[i]];
      i = best;
    }
  }
}

// Thuật toán Dijkstra với MinHeap + lazy deletion theo trọng số timeMin (phút).
// Độ phức tạp: O((V + E) log V)
export function dijkstra(graph, sourceId) {
  if (!graph.nodes.has(sourceId)) {
    throw new Error(`Không tồn tại điểm nguồn ${sourceId}`);
  }
  const dist = new Map();
  const parentEdge = new Map();
  dist.set(sourceId, 0.0);

  const pq = new MinHeap();
  pq.push([0.0, sourceId]);

  while (pq.size > 0) {
    const [d, u] = pq.pop();
    if (d > dist.get(u)) continue;
    const adj = graph.adj.get(u);
    if (!adj) continue;
    for (const eid of adj) {
      const e = graph.edges.get(eid);
      if (!e) continue;
      const v = e.u === u ? e.v : e.u;
      const nd = d + e.timeMin;
      const prev = dist.get(v);
      if (prev === undefined || nd < prev) {
        dist.set(v, nd);
        parentEdge.set(v, eid);
        pq.push([nd, v]);
      }
    }
  }

  return {
    source: sourceId,
    dist,
    parentEdge,
    distanceTo(id) {
      const v = dist.get(id);
      return v === undefined ? INF : v;
    },
    reachable(id) {
      return dist.has(id);
    },
  };
}

export function pathFromTree(graph, tree, targetId) {
  if (!tree.reachable(targetId)) {
    return { reachable: false, timeMin: INF, timeH: INF, lengthKm: 0, nodes: [], edges: [], legs: [] };
  }
  const timeMin = tree.distanceTo(targetId);
  const nodes = [];
  const edges = [];
  let lengthKm = 0;
  let cur = targetId;
  nodes.push(cur);
  while (cur !== tree.source) {
    const eid = tree.parentEdge.get(cur);
    const e = graph.edges.get(eid);
    edges.push(eid);
    lengthKm += e.lengthKm;
    cur = e.u === cur ? e.v : e.u;
    nodes.push(cur);
  }
  nodes.reverse();
  edges.reverse();

  let cumMin = 0;
  const legs = edges.map((eid, idx) => {
    const e = graph.edges.get(eid);
    cumMin += e.timeMin;
    return {
      edgeId: eid,
      from: nodes[idx],
      to: nodes[idx + 1],
      type: e.type,
      typeName: e.typeName,
      speedKmh: e.speedKmh,
      lengthKm: e.lengthKm,
      timeMin: e.timeMin,
      timeH: e.timeH,
      cumulativeMin: cumMin,
      cumulativeH: cumMin / 60.0,
    };
  });

  return {
    reachable: true,
    timeMin,
    timeH: timeMin / 60.0,
    lengthKm,
    nodes,
    edges,
    legs,
  };
}

export function reversePath(graph, p) {
  if (!p.reachable) return p;
  const nodes = [...p.nodes].reverse();
  const edges = [...p.edges].reverse();
  let cumMin = 0;
  const legs = edges.map((eid, idx) => {
    const e = graph.edges.get(eid);
    cumMin += e.timeMin;
    return {
      edgeId: eid,
      from: nodes[idx],
      to: nodes[idx + 1],
      type: e.type,
      typeName: e.typeName,
      speedKmh: e.speedKmh,
      lengthKm: e.lengthKm,
      timeMin: e.timeMin,
      timeH: e.timeH,
      cumulativeMin: cumMin,
      cumulativeH: cumMin / 60.0,
    };
  });
  return {
    reachable: true,
    timeMin: p.timeMin,
    timeH: p.timeH,
    lengthKm: p.lengthKm,
    nodes,
    edges,
    legs,
  };
}

export function shortestPath(graph, sourceId, targetId) {
  if (!graph.nodes.has(targetId)) {
    throw new Error(`Không tồn tại điểm đích ${targetId}`);
  }
  return pathFromTree(graph, dijkstra(graph, sourceId), targetId);
}

export function allPairsDijkstra(graph) {
  const nodeIds = [...graph.nodes.keys()].sort((a, b) => a - b);
  const indexOf = new Map();
  nodeIds.forEach((id, i) => indexOf.set(id, i));
  const n = nodeIds.length;
  const timeMin = Array.from({ length: n }, () => new Array(n).fill(INF));

  for (let i = 0; i < n; i++) {
    const tree = dijkstra(graph, nodeIds[i]);
    for (const [vid, d] of tree.dist.entries()) {
      timeMin[i][indexOf.get(vid)] = d;
    }
  }
  return { nodeIds, indexOf, timeMin };
}

// Phân tích tính liên thông, bậc đỉnh, điều kiện Euler & công thức Euler F = E - V + C + 1
export function analyzeGraph(graph) {
  const ids = [...graph.nodes.keys()].sort((a, b) => a - b);
  const V = ids.length;
  const E = graph.edges.size;

  if (V === 0) {
    return {
      vertexCount: 0,
      edgeCount: 0,
      connectedComponents: 0,
      eulerFaces: 1,
      isConnected: false,
      oddDegreeCount: 0,
      oddVertices: [],
      minDegree: 0,
      maxDegree: 0,
      avgDegree: 0,
      intersectionCount: 0,
      planarInequalityOk: true,
      eulerStatus: 'Empty',
      eulerDescription: 'Đồ thị rỗng (chưa có đỉnh nào)',
    };
  }

  const visited = new Set();
  let C = 0;
  let nonTrivialComponents = 0;

  for (const start of ids) {
    if (visited.has(start)) continue;
    C++;
    let hasEdge = false;
    const queue = [start];
    visited.add(start);
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      const adj = graph.adj.get(u);
      if (adj && adj.size > 0) hasEdge = true;
      if (!adj) continue;
      for (const eid of adj) {
        const e = graph.edges.get(eid);
        const v = e.u === u ? e.v : e.u;
        if (!visited.has(v)) {
          visited.add(v);
          queue.push(v);
        }
      }
    }
    if (hasEdge) nonTrivialComponents++;
  }

  let sumDeg = 0;
  let minDegree = Infinity;
  let maxDegree = 0;
  let oddDegreeCount = 0;
  const oddVertices = [];
  let intersectionCount = 0;

  for (const id of ids) {
    const deg = graph.adj.get(id)?.size ?? 0;
    sumDeg += deg;
    minDegree = Math.min(minDegree, deg);
    maxDegree = Math.max(maxDegree, deg);
    if (deg % 2 !== 0) {
      oddDegreeCount++;
      oddVertices.push(graph.nodes.get(id).label);
    }
    if (graph.nodes.get(id).isIntersection) intersectionCount++;
  }

  const eulerFaces = E - V + C + 1;
  const isConnected = C === 1;
  const planarInequalityOk = V < 3 || E <= 3 * V - 6;

  let eulerStatus = 'None';
  let eulerDescription = '';
  if (E === 0) {
    eulerDescription = 'Đồ thị chưa có cạnh nối';
  } else if (nonTrivialComponents > 1) {
    eulerDescription = `Không có đường đi/chu trình Euler (${nonTrivialComponents} cụm cạnh tách rời)`;
  } else if (oddDegreeCount === 0) {
    eulerStatus = 'EulerCircuit';
    eulerDescription = 'Có Chu trình Euler (liên thông, 0 đỉnh bậc lẻ)';
  } else if (oddDegreeCount === 2) {
    eulerStatus = 'EulerPath';
    eulerDescription = `Có Đường đi Euler (liên thông, 2 đỉnh bậc lẻ: ${oddVertices.join(', ')})`;
  } else {
    eulerDescription = `Không có đường đi Euler (${oddDegreeCount} đỉnh bậc lẻ: ${oddVertices.slice(0, 6).join(', ')}${oddVertices.length > 6 ? '...' : ''})`;
  }

  return {
    vertexCount: V,
    edgeCount: E,
    connectedComponents: C,
    eulerFaces,
    isConnected,
    oddDegreeCount,
    oddVertices,
    minDegree: minDegree === Infinity ? 0 : minDegree,
    maxDegree,
    avgDegree: sumDeg / V,
    intersectionCount,
    planarInequalityOk,
    eulerStatus,
    eulerDescription,
  };
}
