// geometry.js — Hình học 2D phẳng (đồng nhất 1-1 với src/geometry.cpp)

export const EPS = 1e-6;
export const PX_PER_KM = 60.0;

export function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function samePoint(a, b) {
  return dist(a, b) < EPS;
}

export function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

export function cross(a, b) {
  return a.x * b.y - a.y * b.x;
}

export function crossO(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

export function signedDistanceToLine(a, b, p) {
  const len = dist(a, b);
  if (len < EPS) return dist(a, p);
  return crossO(a, b, p) / len;
}

export function projectParam(a, b, p) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < EPS * EPS) return 0.0;
  return ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
}

// Chiếu vuông góc điểm P lên đoạn thẳng AB (lambda kẹp trong [0, 1])
export function projectPointOnSegment(a, b, p) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  let lam = 0.0;
  if (len2 >= EPS * EPS) {
    lam = Math.max(0.0, Math.min(1.0, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2));
  }
  const pt = { x: a.x + abx * lam, y: a.y + aby * lam };
  return { point: pt, lambda: lam, distance: dist(pt, p) };
}

export function distancePointToSegment(a, b, p) {
  return projectPointOnSegment(a, b, p).distance;
}

export function pointOnSegmentInterior(a, b, p) {
  const len = dist(a, b);
  if (len < EPS) return null;
  if (Math.abs(signedDistanceToLine(a, b, p)) > EPS) return null;
  const lam = projectParam(a, b, p);
  if (lam * len <= EPS || (1.0 - lam) * len <= EPS) return null;
  return lam;
}

export function pointOnSegment(a, b, p) {
  if (samePoint(a, p) || samePoint(b, p)) return true;
  return pointOnSegmentInterior(a, b, p) !== null;
}

function strictlyOpposite(u, v) {
  return (u > EPS && v < -EPS) || (u < -EPS && v > EPS);
}

// Quan hệ giao cắt 2 đoạn thẳng AB và CD: 'None' | 'Proper' | 'Touch' | 'CollinearOverlap'
export function intersectSegments(a, b, c, d) {
  const lenAB = dist(a, b);
  const lenCD = dist(c, d);
  if (lenAB < EPS || lenCD < EPS) {
    return { relation: 'None', point: null, lambda: 0, mu: 0 };
  }

  const d1 = signedDistanceToLine(a, b, c);
  const d2 = signedDistanceToLine(a, b, d);
  const d3 = signedDistanceToLine(c, d, a);
  const d4 = signedDistanceToLine(c, d, b);

  if (Math.abs(d1) <= EPS && Math.abs(d2) <= EPS) {
    const t1 = projectParam(a, b, c);
    const t2 = projectParam(a, b, d);
    const lo = Math.max(0.0, Math.min(t1, t2));
    const hi = Math.min(1.0, Math.max(t1, t2));
    const overlapLen = (hi - lo) * lenAB;
    if (overlapLen > EPS) {
      return { relation: 'CollinearOverlap', point: null, lambda: lo, mu: 0 };
    }
    if (overlapLen >= -EPS) {
      return {
        relation: 'Touch',
        point: { x: a.x + (b.x - a.x) * lo, y: a.y + (b.y - a.y) * lo },
        lambda: lo,
        mu: 0,
      };
    }
    return { relation: 'None', point: null, lambda: 0, mu: 0 };
  }

  if (strictlyOpposite(d1, d2) && strictlyOpposite(d3, d4)) {
    const mu = d1 / (d1 - d2);
    const lam = d3 / (d3 - d4);
    return {
      relation: 'Proper',
      point: { x: a.x + (b.x - a.x) * lam, y: a.y + (b.y - a.y) * lam },
      lambda: lam,
      mu: mu,
    };
  }

  if (pointOnSegment(a, b, c)) return { relation: 'Touch', point: c, lambda: 0, mu: 0 };
  if (pointOnSegment(a, b, d)) return { relation: 'Touch', point: d, lambda: 0, mu: 1 };
  if (pointOnSegment(c, d, a)) return { relation: 'Touch', point: a, lambda: 0, mu: 0 };
  if (pointOnSegment(c, d, b)) return { relation: 'Touch', point: b, lambda: 1, mu: 0 };
  return { relation: 'None', point: null, lambda: 0, mu: 0 };
}
