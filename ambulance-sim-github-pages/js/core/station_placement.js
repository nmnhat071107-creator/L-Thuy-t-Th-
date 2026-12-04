// station_placement.js — Thuật toán K-Center (Minimax) & K-Median đặt trạm cứu thương tối ưu
// Đồng nhất 1-1 với src/station_placement.cpp

import { INF, allPairsDijkstra } from './shortest_path.js';

const TIE = 1e-12;
const BRUTE_FORCE_BUDGET = 2e7;

function betterScore(a, b, objective) {
  if (objective === 'k-center') {
    if (a.maxTime < b.maxTime - TIE) return true;
    if (a.maxTime > b.maxTime + TIE) return false;
    return a.sumTime < b.sumTime - TIE;
  }
  if (a.sumTime < b.sumTime - TIE) return true;
  if (a.sumTime > b.sumTime + TIE) return false;
  return a.maxTime < b.maxTime - TIE;
}

export function evaluateCenters(matrix, centers) {
  let maxTime = 0;
  let sumTime = 0;
  const n = matrix.nodeIds.length;
  for (let i = 0; i < n; i++) {
    let best = INF;
    for (const c of centers) {
      best = Math.min(best, matrix.timeMin[c][i]);
    }
    maxTime = Math.max(maxTime, best);
    sumTime += best;
  }
  return { maxTime, sumTime };
}

export function combinations(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
  return r;
}

function bruteForcePlacement(matrix, k, objective) {
  const n = matrix.nodeIds.length;
  const layer = Array.from({ length: k + 1 }, () => new Array(n).fill(INF));
  const current = [];
  let best = [];
  let bestScore = { maxTime: INF, sumTime: INF };

  function rec(start, depth) {
    if (depth === k) {
      let maxTime = 0;
      let sumTime = 0;
      for (let i = 0; i < n; i++) {
        const d = layer[depth][i];
        if (d > maxTime) maxTime = d;
        sumTime += d;
      }
      const s = { maxTime, sumTime };
      if (best.length === 0 || betterScore(s, bestScore, objective)) {
        best = [...current];
        bestScore = s;
      }
      return;
    }
    for (let c = start; c <= n - (k - depth); c++) {
      const row = matrix.timeMin[c];
      for (let i = 0; i < n; i++) {
        layer[depth + 1][i] = Math.min(layer[depth][i], row[i]);
      }
      current.push(c);
      rec(c + 1, depth + 1);
      current.pop();
    }
  }

  rec(0, 0);
  return best;
}

function swapImprove(matrix, centers, objective) {
  const n = matrix.nodeIds.length;
  let cur = evaluateCenters(matrix, centers);
  let improved = true;
  let rounds = 0;
  while (improved && rounds++ < 1000) {
    improved = false;
    for (let pos = 0; pos < centers.length && !improved; pos++) {
      for (let cand = 0; cand < n && !improved; cand++) {
        if (centers.includes(cand)) continue;
        const old = centers[pos];
        centers[pos] = cand;
        const s = evaluateCenters(matrix, centers);
        if (betterScore(s, cur, objective)) {
          cur = s;
          improved = true;
        } else {
          centers[pos] = old;
        }
      }
    }
  }
}

function kCenterGonzalez(matrix, k) {
  const n = matrix.nodeIds.length;
  let first = 0;
  let bestEcc = INF;
  for (let i = 0; i < n; i++) {
    let ecc = 0;
    for (let j = 0; j < n; j++) ecc = Math.max(ecc, matrix.timeMin[i][j]);
    if (i === 0 || ecc < bestEcc - TIE) {
      bestEcc = ecc;
      first = i;
    }
  }
  const centers = [first];
  const nearest = [...matrix.timeMin[first]];
  while (centers.length < k) {
    let far = -1;
    for (let j = 0; j < n; j++) {
      if (centers.includes(j)) continue;
      if (far === -1 || nearest[j] > nearest[far] + TIE) far = j;
    }
    centers.push(far);
    for (let j = 0; j < n; j++) {
      nearest[j] = Math.min(nearest[j], matrix.timeMin[far][j]);
    }
  }
  if (k > 1) swapImprove(matrix, centers, 'k-center');
  return centers;
}

function kMedianGreedySwap(matrix, k) {
  const n = matrix.nodeIds.length;
  const centers = [];
  const nearest = new Array(n).fill(INF);
  while (centers.length < k) {
    let pick = -1;
    let pickSum = INF;
    for (let c = 0; c < n; c++) {
      if (centers.includes(c)) continue;
      let sum = 0;
      for (let i = 0; i < n; i++) sum += Math.min(nearest[i], matrix.timeMin[c][i]);
      if (pick === -1 || sum < pickSum - TIE) {
        pick = c;
        pickSum = sum;
      }
    }
    centers.push(pick);
    for (let i = 0; i < n; i++) nearest[i] = Math.min(nearest[i], matrix.timeMin[pick][i]);
  }
  swapImprove(matrix, centers, 'k-median');
  return centers;
}

export function placeStationsOptimal(graph, k, objective = 'k-center') {
  const n = graph.nodes.size;
  if (n === 0) throw new Error('Bản đồ chưa có điểm nào');
  if (k < 1 || k > n) throw new Error(`Số trạm k phải nằm trong [1, ${n}]`);

  const matrix = allPairsDijkstra(graph);
  let centers;
  let exact = false;
  let method;

  if (combinations(n, k) * n <= BRUTE_FORCE_BUDGET) {
    centers = bruteForcePlacement(matrix, k, objective);
    exact = true;
    method = 'brute-force';
  } else if (objective === 'k-center') {
    centers = kCenterGonzalez(matrix, k);
    method = 'gonzalez+swap';
  } else {
    centers = kMedianGreedySwap(matrix, k);
    method = 'greedy+teitz-bart';
  }

  const score = evaluateCenters(matrix, centers);
  const stationNodeIds = centers.map((c) => matrix.nodeIds[c]);
  const assignment = matrix.nodeIds.map((nodeId, i) => {
    let bestStation = null;
    let bestTime = INF;
    for (const c of centers) {
      if (matrix.timeMin[c][i] < bestTime) {
        bestTime = matrix.timeMin[c][i];
        bestStation = matrix.nodeIds[c];
      }
    }
    return { nodeId, stationNode: bestStation, timeMin: bestTime };
  });

  return {
    objective,
    k,
    exact,
    method,
    maxTimeMin: score.maxTime,
    avgTimeMin: score.sumTime / n,
    maxTimeH: Number.isFinite(score.maxTime) ? score.maxTime / 60.0 : INF,
    avgTimeH: Number.isFinite(score.sumTime) ? score.sumTime / n / 60.0 : INF,
    stationNodeIds,
    assignment,
  };
}
