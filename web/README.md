# web/ — phần giao diện (Phase 5)

Thư mục này dành cho bạn làm Web. Đọc **`../docs/HUONG_DAN_WEB.md`** trước.

- `mock/`: JSON thật do lõi C++ sinh ra (`ambulance_cli --json-dir web/mock`). Dùng để dựng UI trước khi có Wasm.
- `wasm/`: sinh tự động khi build bằng Emscripten (`ambulance.js`, `ambulance.wasm`). Không commit thư mục này.
- `index.html`, `style.css`, `js/`: bạn tạo.

| File mock | Sinh từ lời gọi |
|---|---|
| `01_loadDemo.json` | `loadDemo()` |
| `02_placeStations.json` | `placeStations(3, 0)` |
| `03_setStationVehicles.json` | `setStationVehicles(<Trạm 2>, 2)` |
| `04_setAccident.json` | `setAccident(A, 3)` rồi `setAccident(J, 1)` |
| `05_runDispatch.json` | `runDispatch(0)`: 4 xe, có chi viện liên trạm |
| `06_runDispatch_shortage.json` | điều phối lần 2 khi thiếu xe (`shortage: true`) |
| `07_resetSimulation.json` | `resetSimulation()` |
| `08_shortestPath.json` | `shortestPath(Trạm 1, A)` |
| `09_error_example.json` | ví dụ lỗi (`ok: false`) |
| `10_getState.json` | `getState()` |
