// planar_faces.js — Nhận diện tự động các vùng đa giác khép kín (Closed Faces) trên đồ thị phẳng
// Sử dụng cấu trúc Half-Edge (DCEL) sắp xếp theo góc cực quanh từng đỉnh & tô 3 sắc độ xanh lá.

export const CLOSED_FACE_PALETTE = {
  darkForest: '#164229', // Xanh lá đậm rêu — ô diện tích lớn / công viên / vùng đệm
  mutedSage: '#547D5B',  // Xanh lá xám dịu — điểm nhấn xen kẽ
  deepEmerald: '#17522E', // Xanh lá chuẩn đậm — ô tiêu chuẩn
};

/**
 * Trích xuất tất cả các miền đa giác khép kín hữu hạn (bounded interior faces)
 * từ đồ thị phẳng G = (V, E) bằng thuật toán duyệt Half-Edge (DCEL).
 */
export function extractClosedFaces(graph) {
  if (!graph || graph.edges.size < 3 || graph.nodes.size < 3) return [];

  // 1) Xây dựng danh sách nửa cạnh (half-edges) đi ra từ mỗi đỉnh, sắp theo góc atan2 tăng dần
  const outgoing = new Map(); // nodeId -> Array<{ key, u, v, angle }>
  for (const n of graph.nodes.values()) {
    outgoing.set(n.id, []);
  }

  for (const e of graph.edges.values()) {
    const nu = graph.node(e.u);
    const nv = graph.node(e.v);
    if (!nu || !nv || e.u === e.v) continue;

    const angUV = Math.atan2(nv.y - nu.y, nv.x - nu.x);
    const angVU = Math.atan2(nu.y - nv.y, nu.x - nv.x);
    outgoing.get(e.u).push({ key: `${e.u}->${e.v}`, u: e.u, v: e.v, angle: angUV });
    outgoing.get(e.v).push({ key: `${e.v}->${e.u}`, u: e.v, v: e.u, angle: angVU });
  }

  // Sắp xếp theo góc tăng dần và lập chỉ mục tra cứu nhanh
  const indexMap = new Map(); // "u->v" -> index trong outgoing.get(u)
  for (const [nid, list] of outgoing.entries()) {
    list.sort((a, b) => a.angle - b.angle);
    list.forEach((he, idx) => {
      indexMap.set(he.key, idx);
    });
  }

  // 2) Duyệt mọi nửa cạnh chưa thăm để tìm các chu trình miền (face cycles)
  const visited = new Set();
  const rawFaces = [];

  for (const list of outgoing.values()) {
    for (const startHe of list) {
      if (visited.has(startHe.key)) continue;

      const cycleNodeIds = [];
      let cur = startHe;
      let guard = 0;
      const maxSteps = graph.edges.size * 2 + 4;
      let closed = false;

      while (cur && guard++ < maxSteps) {
        if (visited.has(cur.key)) {
          if (cur.key === startHe.key) closed = true;
          break;
        }
        visited.add(cur.key);
        cycleNodeIds.push(cur.u);

        // Tại đỉnh đích cur.v, tìm cạnh ngược (cur.v -> cur.u) rồi rẽ sang cạnh kế tiếp theo chiều âm
        // (trong hệ tọa độ Canvas Y-hướng-xuống, bước (idx - 1 + deg) % deg bao quanh miền trong với diện tích dương)
        const vList = outgoing.get(cur.v);
        if (!vList || vList.length === 0) break;
        const twinKey = `${cur.v}->${cur.u}`;
        const twinIdx = indexMap.get(twinKey);
        if (twinIdx === undefined) break;

        const nextIdx = (twinIdx - 1 + vList.length) % vList.length;
        cur = vList[nextIdx];
      }

      if (!closed || cycleNodeIds.length < 3) continue;

      // Tính diện tích có dấu theo công thức Shoelace
      const pts = [];
      for (const nid of cycleNodeIds) {
        const n = graph.node(nid);
        if (n) pts.push({ x: n.x, y: n.y, id: nid });
      }
      if (pts.length < 3) continue;

      let twiceSignedArea = 0;
      let cx = 0;
      let cy = 0;
      for (let i = 0; i < pts.length; i++) {
        const p1 = pts[i];
        const p2 = pts[(i + 1) % pts.length];
        const cross = p1.x * p2.y - p2.x * p1.y;
        twiceSignedArea += cross;
        cx += (p1.x + p2.x) * cross;
        cy += (p1.y + p2.y) * cross;
      }

      const signedArea = twiceSignedArea * 0.5;
      // Loại miền ngoài vô hạn (signedArea <= 0) và các vòng suy biến quá nhỏ
      if (signedArea <= 120) continue;

      const uniqueCount = new Set(cycleNodeIds).size;
      if (uniqueCount < 3) continue;

      const centroidX = cx / (3 * twiceSignedArea);
      const centroidY = cy / (3 * twiceSignedArea);
      rawFaces.push({
        nodeIds: cycleNodeIds,
        points: pts,
        area: signedArea,
        centroid: { x: centroidX, y: centroidY },
        color: CLOSED_FACE_PALETTE.deepEmerald,
      });
    }
  }

  if (rawFaces.length === 0) return [];

  // 3) Phân bổ 3 tông màu xanh lá hài hòa theo diện tích & vị trí ổn định
  const sortedByArea = [...rawFaces].sort((a, b) => b.area - a.area);
  const largeThresholdIdx = Math.max(0, Math.floor(sortedByArea.length * 0.32) - 1);
  const largeAreaCut = sortedByArea[largeThresholdIdx]?.area ?? Infinity;

  // Sắp theo tọa độ tâm để phân bổ xen kẽ ổn định, tránh nhảy màu khi vẽ
  rawFaces.sort((a, b) => Math.round(a.centroid.y / 60) - Math.round(b.centroid.y / 60) || a.centroid.x - b.centroid.x);

  rawFaces.forEach((face, idx) => {
    if (face.area >= largeAreaCut && rawFaces.length >= 3) {
      face.color = CLOSED_FACE_PALETTE.darkForest; // #164229 cho ô lớn / vùng đệm
    } else if (idx % 3 === 1) {
      face.color = CLOSED_FACE_PALETTE.mutedSage;  // #547D5B tạo điểm nhấn nhẹ xen kẽ
    } else {
      face.color = CLOSED_FACE_PALETTE.deepEmerald; // #17522E cho ô tiêu chuẩn
    }
  });

  return rawFaces;
}
