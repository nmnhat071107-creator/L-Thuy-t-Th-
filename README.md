# Web - Mô phỏng điều phối xe cứu thương

Thư mục `web/` chứa giao diện trình duyệt cho dự án mô phỏng điều phối xe cứu thương.

## Cấu trúc

- `index.html`: trang chính.
- `css/styles.css`: kiểu dáng giao diện.
- `js/`: mã JavaScript cho giao diện và các chức năng phía trình duyệt.
- `mock/`: dữ liệu JSON mẫu được sinh từ lõi C++ để kiểm tra và phát triển giao diện.
- `wasm/`: thư mục đầu ra dự kiến khi biên dịch lõi C++ sang WebAssembly bằng Emscripten. Đây là thư mục sinh tự động, không cần đưa lên GitHub.

## Chạy giao diện

Mở thư mục này bằng một máy chủ web tĩnh trên máy cá nhân rồi truy cập trang được cung cấp. Không nên mở `index.html` trực tiếp bằng `file://`, vì trình duyệt có thể chặn việc tải các JavaScript module.

## Thuật toán C++ và WebAssembly

Dự án có lõi thuật toán C++ và các dữ liệu mẫu JSON do lõi này tạo ra. Các module trong `js/` phục vụ phần chạy trên trình duyệt; để thuật toán C++ thực sự chạy trong trình duyệt, cần biên dịch lõi C++ sang WebAssembly bằng Emscripten và kết nối module Wasm với giao diện JavaScript.

JavaScript vẫn cần thiết cho giao diện và tương tác với trình duyệt, kể cả khi phần tính toán được chuyển sang C++/WebAssembly.

## Dữ liệu mẫu

Các file trong `mock/` minh họa kết quả của những thao tác sau:

| File | Thao tác |
|---|---|
| `01_loadDemo.json` | `loadDemo()` |
| `02_placeStations.json` | `placeStations(3, 0)` |
| `03_setStationVehicles.json` | `setStationVehicles(<Trạm 2>, 2)` |
| `04_setAccident.json` | `setAccident(A, 3)`, sau đó `setAccident(J, 1)` |
| `05_runDispatch.json` | `runDispatch(0)`: điều phối 4 xe, có chi viện liên trạm |
| `06_runDispatch_shortage.json` | Điều phối lần tiếp theo khi thiếu xe (`shortage: true`) |
| `07_resetSimulation.json` | `resetSimulation()` |
| `08_shortestPath.json` | `shortestPath(Trạm 1, A)` |
| `09_error_example.json` | Ví dụ phản hồi lỗi (`ok: false`) |
| `10_getState.json` | `getState()` |

Lõi C++ có thể xuất dữ liệu mẫu vào thư mục này bằng lệnh:

```text
ambulance_cli --json-dir web/mock
```
