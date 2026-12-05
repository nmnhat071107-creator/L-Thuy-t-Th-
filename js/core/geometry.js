// geometry.js — Hình học phẳng 2D, quy đổi tỉ lệ (60px = 1km), 3 cấp đường & tìm giao điểm đoạn thẳng
// Đồng nhất 1-1 với src/geometry.cpp và src/road_type.cpp

export const EPS = 1e-6;
export const PX_PER_KM = 60.0;
export const KM_PER_PX = 1.0 / PX_PER_KM;
export const MINUTES_PER_HOUR = 60.0;

export const MERGE_RADIUS = 12.0;   // Bán kính gộp giao điểm & đỉnh gần nhau (12px)
export const TJUNC_RADIUS = 10.0;   // Bán kính tự tách ngã ba khi bấm gần thân cạnh (10px)
export const GRID_MINOR = 25;
export const GRID_MAJOR = 100;

export const ROAD_TYPES = {
  highway: {
    code: 2,
    key: 'highway',
    labelVi: 'Cao tốc',
    shortLabel: 'Cao tốc 80',
    speedKmh: 80,
    minKmh: 70,
    maxKmh: 100,
    color: '#E8D69B',       // Vàng kem ấm (Warm Cream/Sand Yellow)
    casingColor: '#B8A369', // Viền tối mảnh / đổ bóng nhẹ tách nền
    glow: 'rgba(232, 214, 155, 0.22)',
    width: 5.4,             // ~1.5x độ rộng đường chính
  },
  main: {
    code: 1,
    key: 'main',
    labelVi: 'Đường chính',
    shortLabel: 'Chính 50',
    speedKmh: 50,
    minKmh: 40,
    maxKmh: 65,
    color: '#cbd5e1',
    casingColor: '#334155',
    glow: 'rgba(203, 213, 225, 0.12)',
    width: 3.4,
  },
  local: {
    code: 0,
    key: 'local',
    labelVi: 'Đường nhánh',
    shortLabel: 'Nhánh 30',
    speedKmh: 30,
    minKmh: 20,
    maxKmh: 40,
    color: '#64748b',
    casingColor: '#1e293b',
    glow: 'transparent',
    width: 2.2,
  },
};

export function getRoadSpec(keyOrCode) {
  if (typeof keyOrCode === 'number') {
    if (keyOrCode === 2) return ROAD_TYPES.highway;
    if (keyOrCode === 1) return ROAD_TYPES.main;
    return ROAD_TYPES.local;
  }
  const k = String(keyOrCode || 'main').toLowerCase();
  if (k === 'highway') return ROAD_TYPES.highway;
  if (k === 'main' || k === 'arterial') return ROAD_TYPES.main;
  return ROAD_TYPES.local;
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function samePoint(a, b, eps = EPS) {
  return distance(a, b) < eps;
}

export function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

export function cross(a, b) {
  return a.x * b.y - a.y * b.x;
}

export function cross3(o, a, b) {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

export function signedDistanceToLine(a, b, p) {
  const len = distance(a, b);
  if (len < EPS) return distance(a, p);
  return cross3(a, b, p) / len;
}

export function projectParam(a, b, p) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < EPS * EPS) return 0;
  return ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2;
}

// Chiếu vuông góc P lên đoạn AB (kẹp lambda trong [0, 1]) — phục vụ tách ngã ba <= 10px & hit-test.
export function closestPointOnSegment(a, b, p) {
  const rawT = projectParam(a, b, p);
  const lambda = Math.max(0, Math.min(1, rawT));
  const point = {
    x: a.x + (b.x - a.x) * lambda,
    y: a.y + (b.y - a.y) * lambda,
  };
  return {
    point,
    lambda,
    rawLambda: rawT,
    dist: distance(p, point),
  };
}

export function pointOnSegmentInterior(a, b, p, tol = EPS) {
  const len = distance(a, b);
  if (len < EPS) return { hit: false, lambda: 0 };
  if (Math.abs(signedDistanceToLine(a, b, p)) > tol) return { hit: false, lambda: 0 };
  const lambda = projectParam(a, b, p);
  if (lambda * len <= tol || (1 - lambda) * len <= tol) return { hit: false, lambda: 0 };
  return { hit: true, lambda };
}

export function pointOnSegment(a, b, p, tol = EPS) {
  if (samePoint(a, p, tol) || samePoint(b, p, tol)) return true;
  return pointOnSegmentInterior(a, b, p, tol).hit;
}

function strictlyOpposite(u, v) {
  return (u > EPS && v < -EPS) || (u < -EPS && v > EPS);
}

// Kiểm tra quan hệ giao cắt giữa 2 đoạn thẳng AB và CD trong O(1).
export function intersectSegments(a, b, c, d) {
  const lenAB = distance(a, b);
  const lenCD = distance(c, d);
  if (lenAB < EPS || lenCD < EPS) {
    return { relation: 'none', point: { x: 0, y: 0 }, lambda: 0, mu: 0 };
  }

  const d1 = signedDistanceToLine(a, b, c);
  const d2 = signedDistanceToLine(a, b, d);
  const d3 = signedDistanceToLine(c, d, a);
  const d4 = signedDistanceToLine(c, d, b);

  // Thẳng hàng
  if (Math.abs(d1) <= EPS && Math.abs(d2) <= EPS) {
    const t1 = projectParam(a, b, c);
    const t2 = projectParam(a, b, d);
    const lo = Math.max(0, Math.min(t1, t2));
    const hi = Math.min(1, Math.max(t1, t2));
    const overlapLen = (hi - lo) * lenAB;
    if (overlapLen > EPS) {
      return { relation: 'collinear_overlap', point: { x: 0, y: 0 }, lambda: lo, mu: 0 };
    }
    if (overlapLen >= -EPS) {
      return {
        relation: 'touch',
        point: { x: a.x + (b.x - a.x) * lo, y: a.y + (b.y - a.y) * lo },
        lambda: lo,
        mu: 0,
      };
    }
    return { relation: 'none', point: { x: 0, y: 0 }, lambda: 0, mu: 0 };
  }

  // Cắt chéo thật sự tại phần trong của cả 2 đoạn (chữ X)
  if (strictlyOpposite(d1, d2) && strictlyOpposite(d3, d4)) {
    const mu = d1 / (d1 - d2);
    const lambda = d3 / (d3 - d4);
    return {
      relation: 'proper',
      point: { x: a.x + (b.x - a.x) * lambda, y: a.y + (b.y - a.y) * lambda },
      lambda,
      mu,
    };
  }

  // Chạm nhau tại đầu mút (chữ T / chữ V)
  if (pointOnSegment(a, b, c)) return { relation: 'touch', point: { ...c }, lambda: projectParam(a, b, c), mu: 0 };
  if (pointOnSegment(a, b, d)) return { relation: 'touch', point: { ...d }, lambda: projectParam(a, b, d), mu: 1 };
  if (pointOnSegment(c, d, a)) return { relation: 'touch', point: { ...a }, lambda: 0, mu: projectParam(c, d, a) };
  if (pointOnSegment(c, d, b)) return { relation: 'touch', point: { ...b }, lambda: 1, mu: projectParam(c, d, b) };

  return { relation: 'none', point: { x: 0, y: 0 }, lambda: 0, mu: 0 };
}

export function pixelsToKm(distPx) {
  return distPx * KM_PER_PX;
}

export function travelTimeHours(lengthKm, speedKmh) {
  return lengthKm / speedKmh;
}

export function travelTimeMinutes(lengthKm, speedKmh) {
  return (lengthKm / speedKmh) * MINUTES_PER_HOUR;
}

export function snapPointToGrid(x, y, step = GRID_MINOR) {
  return {
    x: Math.round(x / step) * step,
    y: Math.round(y / step) * step,
  };
}
