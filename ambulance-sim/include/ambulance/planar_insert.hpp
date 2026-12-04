// planar_insert.hpp — Thuật toán chèn cạnh & tự tách/gộp giao điểm phẳng (MERGE_RADIUS = 12px)
#pragma once

#include "ambulance/graph.hpp"

namespace amb {

// Bán kính gộp giao điểm gần nhau hoặc gần đỉnh có sẵn thành 1 giao lộ chung duy nhất.
constexpr double MERGE_RADIUS = 12.0;

// Bán kính tự động bắt vào thân cạnh có sẵn để tách thành ngã ba tại điểm chiếu vuông góc.
constexpr double EDGE_SNAP_RADIUS = 10.0;

struct PlanarInsertOptions {
    double mergeRadius = MERGE_RADIUS;       // Mặc định 12px
    double edgeSnapRadius = EDGE_SNAP_RADIUS; // Mặc định 10px
    bool autoSplit = true;
};

struct SmartNodeResult {
    int nodeId = -1;
    bool createdNew = false;
    bool snappedToEdge = false;
    bool mergedToExisting = false;
    int splitEdgeId = -1;
    std::vector<int> createdEdges;
};

// Thêm đỉnh thông minh tại (x, y):
//   - Nếu (x, y) cách thân một cạnh có sẵn <= edgeSnapRadius (10px), tự động chiếu vuông góc lên cạnh
//     và tách cạnh đó thành một ngã ba (hoặc tái sử dụng đầu mút nếu điểm chiếu rơi vào bán kính mergeRadius).
//   - Ngược lại tạo đỉnh mới tại (x, y).
SmartNodeResult insertNodeSmart(Graph& g, double x, double y, const PlanarInsertOptions& opts = {});

// Chèn đoạn đường mới a-b vào đồ thị phẳng G:
//   1. Phát hiện mọi đỉnh nằm gần/trên AB và mọi giao điểm với các cạnh hiện có.
//   2. Gộp các giao điểm nằm gần nhau hoặc gần đỉnh có sẵn trong bán kính MERGE_RADIUS (12px)
//      thành 1 đỉnh giao lộ chung duy nhất.
//   3. Kiểm tra nguyên tử (tránh cạnh chồng lấn thẳng hàng / trùng lặp) trước khi sửa đồ thị.
//   4. Tách tất cả các cạnh liên quan tại đúng các giao lộ vừa xác định và nối chuỗi cạnh mới.
// Độ phức tạp: O(V + E + k log k).
AddRoadResult planarInsertRoad(Graph& g, int a, int b, RoadType type, double lengthKm = 0.0,
                               double speedKmh = 0.0, const PlanarInsertOptions& opts = {});

}  // namespace amb
// planar_insert.hpp — Thuật toán chèn cạnh & tự tách/gộp giao điểm phẳng (MERGE_RADIUS = 12px)
#pragma once

#include "ambulance/graph.hpp"

namespace amb {

// Bán kính gộp các giao điểm gần nhau hoặc gần đỉnh có sẵn thành 1 đỉnh giao lộ chung duy nhất.
constexpr double MERGE_RADIUS = 12.0;

// Bán kính tự động bắt vào thân cạnh có sẵn để tách thành ngã ba tại điểm chiếu vuông góc.
constexpr double EDGE_SNAP_RADIUS = 10.0;

struct PlanarInsertOptions {
    double mergeRadius = MERGE_RADIUS;
    double edgeSnapRadius = EDGE_SNAP_RADIUS;
    bool autoSplit = true;
};

struct SmartNodeResult {
    int nodeId = -1;
    bool createdNew = false;
    bool snappedToEdge = false;
    bool mergedToExisting = false;
    int splitEdgeId = -1;
    std::vector<int> createdEdges;
};

// Thêm đỉnh thông minh tại (x, y): nếu cách thân cạnh có sẵn <= 10px thì tự tách thành ngã ba
// tại điểm chiếu vuông góc (hoặc gộp vào đầu mút nếu nằm trong 12px).
SmartNodeResult insertNodeSmart(Graph& g, double x, double y, const PlanarInsertOptions& opts = {});

// Chèn đường a-b vào đồ thị phẳng: phát hiện giao cắt, gộp trong MERGE_RADIUS = 12px,
// tách các cạnh liên quan tại đúng giao lộ chung và nối chuỗi đoạn đường mới.
AddRoadResult planarInsertRoad(Graph& g, int a, int b, RoadType type, double lengthKm = 0.0,
                               double speedKmh = 0.0, const PlanarInsertOptions& opts = {});

}  // namespace amb

