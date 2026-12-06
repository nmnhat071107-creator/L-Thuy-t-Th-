// station_placement.js — Thuật toán K-Center (Minimax) & K-Median đặt trạm cứu thương tối ưu
// Đồng nhất 1-1 với src/station_placement.cpp

import { allPairsDijkstra } from './shortest_path.js';

const TIE = 1e-9;

function combinations(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) {
    r = (r * (n - k + i)) / i;
  }
  return r;
}

function evaluateCenters(timeMin, centers) {
  const n = timeMin.length;
  let maxTime = 0;
  let sumTime = 0;
  for (let i = 0; i < n; i++) {
    let best = Infinity;
    for (const c of centers) {
      if (timeMin[c][i] < best) best = timeMin[c][i];
    }
    if (best > maxTime) maxTime = best;
    sumTime += best;
  }
  return { maxTime, sumTime };
}

function isBetter(a, b, objective) {
  if (objective === 'k-center') {
    if (a.maxTime < b.maxTime - TIE) return true;
    if (a.maxTime > b.maxTime + TIE) return false;
    return a.sumTime < b.sumTime - TIE;
  }
  if (a.sumTime < b.sumTime - TIE) return true;
  if (a.sumTime > b.sumTime + TIE) return false;
  return a.maxTime < b.maxTime - TIE;
}

// Vét cạn tổ hợp C(n, k) với mảng khoảng cách tầng layer[depth] — O(C(n,k) * n)
function bruteForcePlacement(timeMin, k, objective) {
  const n = timeMin.length;
  const layer = Array.from({ length: k + 1 }, () => Array(n).fill(Infinity));
  const current = [];
  let best = [];
  let bestScore = { maxTime: Infinity, sumTime: Infinity };

  function rec(start, depth) {
    if (depth === k) {
      let maxTime = 0;
      let sumTime = 0;
      for (let i = 0; i < n; i++) {
        const d = layer[depth][i];
        if (d > maxTime) maxTime = d;
        sumTime += d;
      }
      const score = { maxTime, sumTime };
      if (best.length === 0 || isBetter(score, bestScore, objective)) {
        best = [...current];
        bestScore = score;
      }
      return;
    }

    for (let c = start; c <= n - (k - depth); c++) {
      const row = timeMin[c];
      const prev = layer[depth];
      const next = layer[depth + 1];
      for (let i = 0; i < n; i++) {
        next[i] = row[i] < prev[i] ? row[i] : prev[i];
      }
      current.push(c);
      rec(c + 1, depth + 1);
      current.pop();
    }
  }

  rec(0, 0);
  return best;
}

function swapImprove(timeMin, centers, objective) {
  const n = timeMin.length;
  let cur = evaluateCenters(timeMin, centers);
  let improved = true;
  let rounds = 0;
  while (improved && rounds++ < 500) {
    improved = false;
    for (let pos = 0; pos < centers.length && !improved; pos++) {
      for (let cand = 0; cand < n && !improved; cand++) {
        if (centers.includes(cand)) continue;
        const old = centers[pos];
        centers[pos] = cand;
        const sc = evaluateCenters(timeMin, centers);
        if (isBetter(sc, cur, objective)) {
          cur = sc;
          improved = true;
        } else {
          centers[pos] = old;
        }
      }
    }
  }
}

// K-Center Gonzalez 2-xấp xỉ (Farthest-First Traversal) + Local Swap
function kCenterGonzalez(timeMin, k) {
  const n = timeMin.length;
  let first = 0;
  let bestEcc = Infinity;
  for (let i = 0; i < n; i++) {
    let ecc = 0;
    for (let j = 0; j < n; j++) {
      if (timeMin[i][j] > ecc) ecc = timeMin[i][j];
    }
    if (i === 0 || ecc < bestEcc - TIE) {
      bestEcc = ecc;
      first = i;
    }
  }

  const centers = [first];
  const nearest = [...timeMin[first]];

  while (centers.length < k) {
    let far = -1;
    for (let j = 0; j < n; j++) {
      if (centers.includes(j)) continue;
      if (far === -1 || nearest[j] > nearest[far] + TIE) far = j;
    }
    if (far === -1) break;
    centers.push(far);
    for (let j = 0; j < n; j++) {
      if (timeMin[far][j] < nearest[j]) nearest[j] = timeMin[far][j];
    }
  }

  if (k > 1) swapImprove(timeMin, centers, 'k-center');
  return centers;
}

function kMedianGreedySwap(timeMin, k) {
  const n = timeMin.length;
  const centers = [];
  const nearest = Array(n).fill(Infinity);
  while (centers.length < k) {
    let pick = -1;
    let pickSum = Infinity;
    for (let c = 0; c < n; c++) {
      if (centers.includes(c)) continue;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        sum += Math.min(nearest[i], timeMin[c][i]);
      }
      if (pick === -1 || sum < pickSum - TIE) {
        pick = c;
        pickSum = sum;
      }
    }
    if (pick === -1) break;
    centers.push(pick);
    for (let i = 0; i < n; i++) {
      nearest[i] = Math.min(nearest[i], timeMin[pick][i]);
    }
  }
  swapImprove(timeMin, centers, 'k-median');
  return centers;
}

export function placeStations(graph, k, objective = 'k-center', bruteForceBudget = 5e6) {
  const n = graph.nodeList().length;
  if (n === 0) throw new Error('Bản đồ chưa có giao lộ nào');
  const clampedK = Math.max(1, Math.min(n, Math.round(k)));

  const { nodeIds, timeMin } = allPairsDijkstra(graph);
  let centerIdx;
  let exact = false;
  let method = 'gonzalez+swap';

  if (combinations(n, clampedK) * n <= bruteForceBudget) {
    centerIdx = bruteForcePlacement(timeMin, clampedK, objective);
    exact = true;
    method = 'brute-force (Tối ưu chính xác)';
  } else if (objective === 'k-center') {
    centerIdx = kCenterGonzalez(timeMin, clampedK);
    method = 'Gonzalez 2-Approx + Swap';
  } else {
    centerIdx = kMedianGreedySwap(timeMin, clampedK);
    method = 'Greedy + Teitz–Bart';
  }

  const score = evaluateCenters(timeMin, centerIdx);
  const stationNodeIds = centerIdx.map((idx) => nodeIds[idx]);

  // Gán vùng phục vụ Voronoi trên đồ thị: mỗi đỉnh thuộc trạm có thời gian đến ngắn nhất
  const assignment = new Map();
  for (let i = 0; i < n; i++) {
    let bestStationNode = null;
    let bestT = Infinity;
    for (const cIdx of centerIdx) {
      if (timeMin[cIdx][i] < bestT) {
        bestT = timeMin[cIdx][i];
        bestStationNode = nodeIds[cIdx];
      }
    }
    assignment.set(nodeIds[i], { stationNodeId: bestStationNode, timeMin: bestT });
  }

  return {
    objective,
    k: clampedK,
    exact,
    method,
    stationNodeIds,
    maxMinutes: score.maxTime,
    avgMinutes: score.sumTime / n,
    assignment,
  };
}
