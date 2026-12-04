// main.js — Khởi chạy hệ thống AMBULANCE-SIM, vòng lặp hoạt ảnh thời gian thực & điều phối sự kiện

import { AppState, TOOLS } from './state.js';
import { dist, projectPointOnSegment } from './core/geometry.js';
import { MERGE_RADIUS, EDGE_SNAP_RADIUS, previewPlanarRoad } from './core/planar_insert.js';
import { Camera } from './canvas/camera.js';
import { BackgroundImageManager } from './canvas/bg_image.js';
import { MapRenderer } from './canvas/renderer.js';
import { FloatingToolbarController } from './ui/toolbar.js';
import { PanelsController } from './ui/panels.js';

const canvas = document.getElementById('mapCanvas');
const mapStage = document.getElementById('mapStage');
const bgFileInput = document.getElementById('bgFileInput');
const dropOverlay = document.getElementById('dropOverlay');
const tooltipEl = document.getElementById('canvasTooltip');
const toastContainer = document.getElementById('toastContainer');

function showToast(msg, type = 'info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  toastContainer.appendChild(el);
  setTimeout(() => el.remove(), 3400);
}

const state = new AppState();
let renderer = null;
const camera = new Camera(canvas, () => renderer?.render());
const bgImage = new BackgroundImageManager(() => {
  toolbar?.renderBgControls();
  renderer?.render();
});
renderer = new MapRenderer(canvas, camera, state, bgImage);

const toolbar = new FloatingToolbarController(state, bgImage, camera, {
  onToast: showToast,
  onStartConnectFrom: (nodeId) => {
    state.connectSourceId = nodeId;
    renderer.render();
  },
});

const panels = new PanelsController(state, renderer, camera, {
  onUploadBgClick: () => bgFileInput.click(),
  onToast: showToast,
});

state.subscribe(() => {
  panels.renderAll();
  toolbar.render();
  renderer.render();
});

// Căn bản đồ mẫu vừa khung nhìn ngay lúc khởi động
camera.fitToPoints([...state.graph.nodes.values()]);

// ---- Up & Kéo thả ảnh nền bản đồ ----
bgFileInput.addEventListener('change', async () => {
  const file = bgFileInput.files?.[0];
  if (!file) return;
  try {
    await bgImage.loadFromFile(file, camera);
    showToast(`Đã tải ảnh nền "${file.name}" — Kéo ảnh để căn khớp lưới hoặc bấm Khóa ảnh`, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
  bgFileInput.value = '';
});

let dragCounter = 0;
mapStage.addEventListener('dragenter', (ev) => {
  if (ev.dataTransfer?.types?.includes('Files')) {
    ev.preventDefault();
    dragCounter++;
    dropOverlay.classList.remove('hidden');
  }
});
mapStage.addEventListener('dragover', (ev) => {
  if (ev.dataTransfer?.types?.includes('Files')) ev.preventDefault();
});
mapStage.addEventListener('dragleave', () => {
  dragCounter = Math.max(0, dragCounter - 1);
  if (dragCounter === 0) dropOverlay.classList.add('hidden');
});
mapStage.addEventListener('drop', async (ev) => {
  ev.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.add('hidden');
  const file = ev.dataTransfer?.files?.[0];
  if (file) {
    try {
      await bgImage.loadFromFile(file, camera);
      showToast(`Đã tải ảnh nền "${file.name}"`, 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }
});

// ---- Hit-testing tọa độ thế giới ----
function findNodeAtWorld(wx, wy, radiusWorld = 14) {
  const r = radiusWorld / Math.max(0.5, Math.min(1.4, camera.zoom));
  let best = null;
  let bestD = r;
  for (const n of state.graph.nodes.values()) {
    const d = Math.hypot(n.x - wx, n.y - wy);
    if (d <= bestD) {
      bestD = d;
      best = n;
    }
  }
  return best;
}

function findEdgeAtWorld(wx, wy, maxDistWorld = 10) {
  const p = { x: wx, y: wy };
  let best = null;
  let bestD = maxDistWorld;
  let bestProj = null;
  for (const e of state.graph.edges.values()) {
    const a = state.graph.nodes.get(e.u);
    const b = state.graph.nodes.get(e.v);
    const proj = projectPointOnSegment(a, b, p);
    if (proj.lambda > 1e-4 && proj.lambda < 1 - 1e-4 && proj.distance <= bestD) {
      bestD = proj.distance;
      best = e;
      bestProj = proj.point;
    }
  }
  return best ? { edge: best, point: bestProj, distance: bestD } : null;
}

function applySnap(wx, wy) {
  if (!state.snapToGrid) return { x: wx, y: wy };
  return { x: Math.round(wx / 25) * 25, y: Math.round(wy / 25) * 25 };
}

// ---- Tương tác Chuột trên Canvas ----
let interaction = null; // 'pan' | 'dragNode' | 'dragGroup' | 'dragBg' | 'marquee'
let lastScreen = { x: 0, y: 0 };
let dragUndoRecorded = false;
let spacePressed = false;

function getCanvasPoint(ev) {
  const rect = canvas.getBoundingClientRect();
  const sx = ev.clientX - rect.left;
  const sy = ev.clientY - rect.top;
  return { sx, sy, world: camera.screenToWorld(sx, sy) };
}

canvas.addEventListener('contextmenu', (ev) => {
  ev.preventDefault();
  if (state.connectSourceId !== null) {
    state.connectSourceId = null;
    renderer.connectPreview = null;
    renderer.render();
  }
});

canvas.addEventListener('mousedown', (ev) => {
  const { sx, sy, world } = getCanvasPoint(ev);
  lastScreen = { x: sx, y: sy };

  // Middle click hoặc Space+Left click -> Pan bản đồ
  if (ev.button === 1 || (ev.button === 0 && spacePressed)) {
    interaction = 'pan';
    canvas.style.cursor = 'grabbing';
    return;
  }
  if (ev.button !== 0) return;

  const hitNode = findNodeAtWorld(world.x, world.y, 14);
  const hitEdge = !hitNode ? findEdgeAtWorld(world.x, world.y, EDGE_SNAP_RADIUS) : null;

  // Nếu ảnh nền đang mở khóa và người dùng bấm kéo vào vùng ảnh (khi không bấm vào nút đồ thị)
  if (!hitNode && !hitEdge && state.activeTool === TOOLS.SELECT && !ev.shiftKey && bgImage.hitTest(world.x, world.y)) {
    interaction = 'dragBg';
    canvas.style.cursor = 'move';
    return;
  }

  switch (state.activeTool) {
    case TOOLS.SELECT: {
      if (ev.shiftKey) {
        if (hitNode) {
          if (state.selectedNodeIds.has(hitNode.id)) state.selectedNodeIds.delete(hitNode.id);
          else state.selectedNodeIds.add(hitNode.id);
          state.selectedEdgeId = null;
          state.emit('selection');
        } else {
          interaction = 'marquee';
          renderer.marqueeRect = { x1: world.x, y1: world.y, x2: world.x, y2: world.y };
        }
        return;
      }

      if (hitNode) {
        if (!state.selectedNodeIds.has(hitNode.id)) {
          state.selectedNodeIds.clear();
          state.selectedNodeIds.add(hitNode.id);
        }
        state.selectedEdgeId = null;
        dragUndoRecorded = false;
        interaction = state.selectedNodeIds.size > 1 ? 'dragGroup' : 'dragNode';
        state.emit('selection');
        return;
      }

      if (hitEdge) {
        state.selectedNodeIds.clear();
        state.selectedEdgeId = hitEdge.edge.id;
        state.emit('selection');
        return;
      }

      state.selectedNodeIds.clear();
      state.selectedEdgeId = null;
      state.emit('selection');
      interaction = 'pan';
      canvas.style.cursor = 'grabbing';
      break;
    }

    case TOOLS.ADD_NODE: {
      const snapped = applySnap(world.x, world.y);
      try {
        const res = state.addNodeSmartAt(snapped.x, snapped.y, { snapToEdge: state.autoSplit });
        const node = state.graph.nodes.get(res.nodeId);
        if (res.snappedToEdge) {
          showToast(`Tách cạnh tạo ngã ba ${node.label} tại điểm chiếu vuông góc`, 'success');
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
      break;
    }

    case TOOLS.CONNECT: {
      let targetNodeId = hitNode?.id ?? null;

      // Bấm <= 10px từ thân cạnh có sẵn => tự tách ngã ba tại điểm chiếu vuông góc
      if (targetNodeId === null && hitEdge && state.autoSplit) {
        try {
          const res = state.addNodeSmartAt(world.x, world.y, { snapToEdge: true });
          targetNodeId = res.nodeId;
          showToast(`Tự tách ngã ba ${state.graph.nodes.get(targetNodeId).label}`, 'success');
        } catch (err) {
          showToast(err.message, 'error');
          return;
        }
      } else if (targetNodeId === null) {
        // Bấm vùng trống ở chế độ Nối đường -> tạo luôn đỉnh mới tại điểm bấm
        const snapped = applySnap(world.x, world.y);
        try {
          const res = state.addNodeSmartAt(snapped.x, snapped.y, { snapToEdge: state.autoSplit });
          targetNodeId = res.nodeId;
        } catch (err) {
          showToast(err.message, 'error');
          return;
        }
      }

      if (state.connectSourceId === null) {
        state.connectSourceId = targetNodeId;
        renderer.render();
        return;
      }

      if (state.connectSourceId === targetNodeId) {
        state.connectSourceId = null;
        renderer.connectPreview = null;
        renderer.render();
        return;
      }

      try {
        const res = state.addRoad(state.connectSourceId, targetNodeId, state.roadType);
        if (res.createdNodes.length > 0 || res.mergedNodes.length > 0) {
          showToast(
            `Đã tự tách ${res.createdNodes.length} giao lộ & gộp ${res.mergedNodes.length} điểm trong bán kính ${MERGE_RADIUS}px`,
            'warn'
          );
        }
        state.connectSourceId = state.chainMode ? targetNodeId : null;
        renderer.connectPreview = null;
        renderer.render();
      } catch (err) {
        showToast(err.message, 'error');
      }
      break;
    }

    case TOOLS.STATION: {
      if (hitNode) {
        state.toggleStation(hitNode.id, 2);
      } else {
        showToast('Hãy bấm vào một đỉnh giao lộ để đặt / gỡ Trạm cứu thương', 'warn');
      }
      break;
    }

    case TOOLS.ACCIDENT: {
      if (hitNode) {
        state.setOrIncrementAccident(hitNode.id);
      } else {
        showToast('Hãy bấm vào một đỉnh để đặt / tăng số người bị thương (1..10)', 'warn');
      }
      break;
    }

    case TOOLS.SHORTEST_PATH: {
      if (hitNode) {
        state.pickPathNode(hitNode.id);
      } else {
        showToast('Hãy chọn lần lượt 2 đỉnh A và B trên bản đồ', 'warn');
      }
      break;
    }

    case TOOLS.DELETE: {
      if (hitNode) {
        state.removeNode(hitNode.id);
      } else if (hitEdge) {
        state.removeEdge(hitEdge.edge.id);
      }
      break;
    }
  }
});

canvas.addEventListener('mousemove', (ev) => {
  const { sx, sy, world } = getCanvasPoint(ev);
  const dxScreen = sx - lastScreen.x;
  const dyScreen = sy - lastScreen.y;
  lastScreen = { x: sx, y: sy };
  renderer.hoverWorldPos = world;

  if (interaction === 'pan') {
    camera.panByScreenDelta(dxScreen, dyScreen);
    return;
  }

  if (interaction === 'dragBg') {
    bgImage.moveByWorldDelta(dxScreen / camera.zoom, dyScreen / camera.zoom);
    return;
  }

  if (interaction === 'dragNode') {
    if (!dragUndoRecorded) {
      state.pushUndoSnapshot();
      dragUndoRecorded = true;
    }
    const id = [...state.selectedNodeIds][0];
    const snapped = applySnap(world.x, world.y);
    state.moveNode(id, snapped.x, snapped.y, { recordUndo: false });
    return;
  }

  if (interaction === 'dragGroup') {
    if (!dragUndoRecorded) {
      state.pushUndoSnapshot();
      dragUndoRecorded = true;
    }
    state.moveSelectedNodes(dxScreen / camera.zoom, dyScreen / camera.zoom);
    return;
  }

  if (interaction === 'marquee' && renderer.marqueeRect) {
    renderer.marqueeRect.x2 = world.x;
    renderer.marqueeRect.y2 = world.y;
    renderer.render();
    return;
  }

  // Hover detection & preview
  const hitNode = findNodeAtWorld(world.x, world.y, 14);
  const hitEdge = !hitNode ? findEdgeAtWorld(world.x, world.y, EDGE_SNAP_RADIUS) : null;
  renderer.hoverNodeId = hitNode?.id ?? null;
  renderer.hoverEdgeId = hitEdge?.edge?.id ?? null;

  // Xem trước tách ngã ba khi ở chế độ Thêm điểm hoặc Nối đường cách cạnh <= 10px
  if ((state.activeTool === TOOLS.ADD_NODE || state.activeTool === TOOLS.CONNECT) && !hitNode && hitEdge && state.autoSplit) {
    renderer.edgeSnapPreview = { edgeId: hitEdge.edge.id, point: hitEdge.point };
  } else {
    renderer.edgeSnapPreview = null;
  }

  // Xem trước nối đường & điểm cắt
  if (state.activeTool === TOOLS.CONNECT && state.connectSourceId !== null) {
    const srcNode = state.graph.nodes.get(state.connectSourceId);
    const target = hitNode ? hitNode.id : (renderer.edgeSnapPreview ? renderer.edgeSnapPreview.point : applySnap(world.x, world.y));
    const prev = previewPlanarRoad(state.graph, state.connectSourceId, target, state.roadType, {
      autoSplit: state.autoSplit,
      mergeRadius: MERGE_RADIUS,
    });
    if (srcNode && prev) {
      const toPos = typeof target === 'number' ? state.graph.nodes.get(target) : target;
      renderer.connectPreview = { fromNode: srcNode, toPos, ...prev };
    }
  } else {
    renderer.connectPreview = null;
  }

  // Tooltip
  if (hitNode) {
    const deg = state.graph.adj.get(hitNode.id)?.size ?? 0;
    const st = state.getStation(hitNode.id);
    const acc = state.getAccident(hitNode.id);
    let txt = `Đỉnh ${hitNode.label} (${Math.round(hitNode.x)}, ${Math.round(hitNode.y)}) · deg=${deg}`;
    if (st) txt += ` · Trạm S${st.number} (${st.capacity} xe)`;
    if (acc) txt += ` · ${acc.victims} bị thương`;
    tooltipEl.textContent = txt;
    tooltipEl.style.left = `${sx + 14}px`;
    tooltipEl.style.top = `${sy + 14}px`;
    tooltipEl.classList.remove('hidden');
  } else if (hitEdge) {
    const e = hitEdge.edge;
    tooltipEl.textContent = `${e.typeLabelVi} · ${e.lengthKm.toFixed(2)} km · ${e.speedKmh} km/h · ${e.timeMin.toFixed(2)} phút`;
    tooltipEl.style.left = `${sx + 14}px`;
    tooltipEl.style.top = `${sy + 14}px`;
    tooltipEl.classList.remove('hidden');
  } else {
    tooltipEl.classList.add('hidden');
  }

  renderer.render();
});

window.addEventListener('mouseup', () => {
  if (interaction === 'marquee' && renderer.marqueeRect) {
    const r = renderer.marqueeRect;
    const minX = Math.min(r.x1, r.x2), maxX = Math.max(r.x1, r.x2);
    const minY = Math.min(r.y1, r.y2), maxY = Math.max(r.y1, r.y2);
    state.selectedNodeIds.clear();
    for (const n of state.graph.nodes.values()) {
      if (n.x >= minX && n.x <= maxX && n.y >= minY && n.y <= maxY) {
        state.selectedNodeIds.add(n.id);
      }
    }
    renderer.marqueeRect = null;
    state.emit('selection');
  }
  interaction = null;
  canvas.style.cursor = 'default';
});

canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = ev.clientX - rect.left;
  const sy = ev.clientY - rect.top;
  const factor = ev.deltaY < 0 ? 1.12 : 1 / 1.12;
  camera.zoomAtScreenPoint(sx, sy, factor);
}, { passive: false });

// ---- Phím tắt bàn phím ----
window.addEventListener('keydown', (ev) => {
  if (ev.target.tagName === 'INPUT' || ev.target.tagName === 'SELECT' || ev.target.tagName === 'TEXTAREA') {
    return;
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
    ev.preventDefault();
    if (!state.undo()) showToast('Không còn thao tác để hoàn tác', 'warn');
    return;
  }
  if (ev.code === 'Space') {
    spacePressed = true;
    canvas.style.cursor = 'grab';
    return;
  }
  if (ev.key === 'Escape') {
    state.connectSourceId = null;
    renderer.connectPreview = null;
    state.selectedNodeIds.clear();
    state.selectedEdgeId = null;
    state.emit('selection');
    return;
  }
  if (ev.key === 'Delete' || ev.key === 'Backspace') {
    if (state.selectedNodeIds.size > 0) state.removeSelectedNodes();
    else if (state.selectedEdgeId !== null) state.removeEdge(state.selectedEdgeId);
    return;
  }

  const keyMap = {
    v: TOOLS.SELECT,
    n: TOOLS.ADD_NODE,
    e: TOOLS.CONNECT,
    s: TOOLS.STATION,
    a: TOOLS.ACCIDENT,
    p: TOOLS.SHORTEST_PATH,
    x: TOOLS.DELETE,
  };
  const nextTool = keyMap[ev.key.toLowerCase()];
  if (nextTool) toolbar.setTool(nextTool);
});

window.addEventListener('keyup', (ev) => {
  if (ev.code === 'Space') {
    spacePressed = false;
    canvas.style.cursor = 'default';
  }
});

// ---- Vòng lặp hoạt ảnh 60fps ----
let lastFrameTime = performance.now();
let lastUiRefresh = 0;

function tick(now) {
  const dtSec = Math.min(0.1, (now - lastFrameTime) / 1000);
  lastFrameTime = now;

  if (state.simRunning && !state.simPaused) {
    const wasRunning = state.simRunning;
    state.stepSimulation(dtSec);
    if (wasRunning && !state.simRunning) {
      panels.renderKpi();
      panels.renderRightPanel();
      renderer.render(now);
      showToast(`✔ Hoàn tất cứu hộ ${state.rescuedTotal} người bị thương & tất cả xe đã về trạm!`, 'success');
    } else if (now - lastUiRefresh > 120) {
      panels.renderKpi();
      panels.renderRightPanel();
      lastUiRefresh = now;
    }
  }

  if (state.simRunning || state.pulseEffects.length > 0 || state.highlightedPath || state.accidents.length > 0) {
    renderer.render(now);
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
