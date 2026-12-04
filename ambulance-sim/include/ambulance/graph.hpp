// graph.hpp — Đồ thị vô hướng phẳng G = (V, E) với danh sách kề và trọng số thời gian (phút)
#pragma once

#include <map>
#include <set>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "ambulance/geometry.hpp"
#include "ambulance/road_type.hpp"

namespace amb {

// Ngoại lệ nghiệp vụ chuẩn của lõi đồ thị (Engine bắt và chuyển thành JSON {"ok":false,"error":...}).
class GraphError : public std::runtime_error {
public:
    explicit GraphError(const std::string& msg) : std::runtime_error(msg) {}
};

struct Node {
    int id = -1;
    std::string label;           // A, B, ..., Z, AA, ... ; giao lộ tự sinh: I1, I2, ...
    double x = 0.0;
    double y = 0.0;
    bool isIntersection = false; // true nếu do thuật toán planar_insert tạo/tách giao lộ

    Point pos() const { return {x, y}; }
};

struct Edge {
    int id = -1;
    int u = -1;
    int v = -1;
    RoadType type = RoadType::Main;
    double speedKmh = 50.0;   // Vận tốc cấp đường (30 / 50 / 80 km/h)
    double lengthKm = 0.0;    // Quãng đường (km), mặc định từ 60px = 1 km
    double timeMin = 0.0;     // Trọng số chính: thời gian di chuyển (phút)
    double timeH = 0.0;       // Quy đổi ra giờ = timeMin / 60

    int other(int nodeId) const { return nodeId == u ? v : u; }
};

// Kết quả thao tác chèn đường có tự động tách & gộp giao điểm phẳng.
struct AddRoadResult {
    std::vector<int> createdEdges;   // Các đoạn đường mới tạo sau khi tách
    std::vector<int> createdNodes;   // Các giao lộ mới tạo (I1, I2, ...)
    std::vector<int> mergedNodes;    // Các đỉnh/giao lộ được gộp trong MERGE_RADIUS
    std::vector<int> removedEdges;   // Các cạnh cũ bị tách
};

// Đồ thị vô hướng G = (V, E) lưu theo danh sách kề adj_.
// ID của đỉnh và cạnh tăng dần, không tái sử dụng sau khi xóa.
class Graph {
public:
    // ---------- Thao tác cơ bản ----------
    int addNode(double x, double y);
    int addNode(double x, double y, const std::string& label, bool isIntersection = false);
    void moveNode(int nodeId, double x, double y);
    void removeNode(int nodeId);

    // Thêm cạnh trực tiếp (không tự tách giao điểm). lengthKm <= 0 => tính theo Euclid (60px = 1 km).
    int addEdge(int u, int v, RoadType type, double lengthKm = 0.0, double speedKmh = 0.0);
    void setEdgeRoadType(int edgeId, RoadType type, double speedKmh = 0.0);
    void removeEdge(int edgeId);

    // Tách cạnh edgeId tại đỉnh nodeId đã nằm trên (hoặc gộp về) cạnh đó.
    // Trả về cặp ID cạnh mới (nếu cạnh nối tới đầu mút đã tồn tại thì có thể tái sử dụng cạnh đó).
    std::pair<int, int> splitEdgeAt(int edgeId, int nodeId);

    // Chèn đường mới a-b có tự động phát hiện giao cắt, gộp trong MERGE_RADIUS (12px) và tách cạnh.
    AddRoadResult addRoad(int a, int b, RoadType type, double lengthKm = 0.0, double speedKmh = 0.0,
                          double mergeRadius = 12.0);

    // Sinh nhãn giao lộ kế tiếp (I1, I2, ...)
    std::string nextIntersectionLabel();

    // ---------- Truy vấn ----------
    bool hasNode(int nodeId) const;
    bool hasEdge(int edgeId) const;
    const Node& node(int nodeId) const;
    const Edge& edge(int edgeId) const;
    int findEdge(int u, int v) const;
    const std::set<int>& incidentEdges(int nodeId) const;

    // Tìm đỉnh gần (x, y) nhất trong bán kính radius (-1 nếu không có).
    int findNodeNear(double x, double y, double radius) const;

    // Tìm cạnh có điểm chiếu vuông góc gần (x, y) nhất trong bán kính maxDist (-1 nếu không có).
    int findNearestEdge(double x, double y, double maxDist, Point* projPointOut = nullptr) const;

    std::vector<int> nodeIds() const;
    std::vector<int> edgeIds() const;
    std::size_t nodeCount() const { return nodes_.size(); }
    std::size_t edgeCount() const { return edges_.size(); }

    // Kiểm tra bất biến cấu trúc đồ thị (không khuyên, không cạnh song song, không cạnh mồ côi).
    bool checkInvariants(std::string* why = nullptr) const;

    void clear();

private:
    std::string nextAutoLabel();
    void recomputeEdgeMetrics(Edge& e);

    std::map<int, Node> nodes_;
    std::map<int, Edge> edges_;
    std::map<int, std::set<int>> adj_;
    int nextNodeId_ = 0;
    int nextEdgeId_ = 0;
    int autoLabelCounter_ = 0;
    int intersectionCounter_ = 0;
};

// Sinh nhãn theo kiểu Excel: 0 -> A, ..., 25 -> Z, 26 -> AA (Graph tự bỏ qua "I").
std::string excelStyleLabel(int index);

}  // namespace amb
// graph.hpp — Đồ thị vô hướng phẳng G = (V, E) với danh sách kề và trọng số thời gian (phút)
#pragma once

#include <map>
#include <set>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#include "ambulance/geometry.hpp"
#include "ambulance/road_type.hpp"

namespace amb {

class GraphError : public std::runtime_error {
public:
    explicit GraphError(const std::string& msg) : std::runtime_error(msg) {}
};

struct Node {
    int id = -1;
    std::string label;           // A, B, ..., Z, AA, ... ; giao lộ tự sinh: I1, I2, ...
    double x = 0.0;
    double y = 0.0;
    bool isIntersection = false;

    Point pos() const { return {x, y}; }
};

struct Edge {
    int id = -1;
    int u = -1;
    int v = -1;
    RoadType type = RoadType::Main;
    double speedKmh = 50.0;   // 30 / 50 / 80 km/h
    double lengthKm = 0.0;    // Quãng đường (km), mặc định 60px = 1 km
    double timeMin = 0.0;     // Trọng số chính (phút)
    double timeH = 0.0;       // Quy đổi giờ

    int other(int nodeId) const { return nodeId == u ? v : u; }
};

struct AddRoadResult {
    std::vector<int> createdEdges;
    std::vector<int> createdNodes;   // Giao lộ mới tạo (I1, I2, ...)
    std::vector<int> mergedNodes;    // Đỉnh được gộp trong MERGE_RADIUS (12px)
    std::vector<int> removedEdges;
};

// Đồ thị vô hướng G = (V, E) dùng danh sách kề adj_.
// ID đỉnh và cạnh tăng dần, không tái sử dụng sau khi xóa.
class Graph {
public:
    int addNode(double x, double y);
    int addNode(double x, double y, const std::string& label, bool isIntersection = false);
    void moveNode(int nodeId, double x, double y);
    void removeNode(int nodeId);

    // Thêm cạnh trực tiếp (không tự tách giao điểm). lengthKm <= 0 => tự tính từ 60px = 1 km.
    int addEdge(int u, int v, RoadType type, double lengthKm = 0.0, double speedKmh = 0.0);
    void setEdgeRoadType(int edgeId, RoadType type, double speedKmh = 0.0);
    void removeEdge(int edgeId);

    std::pair<int, int> splitEdgeAt(int edgeId, int nodeId);

    // Chèn đường mới có tự động phát hiện giao cắt, gộp trong MERGE_RADIUS (12px) và tách cạnh.
    AddRoadResult addRoad(int a, int b, RoadType type, double lengthKm = 0.0, double speedKmh = 0.0,
                          double mergeRadius = 12.0);

    std::string nextIntersectionLabel();

    bool hasNode(int nodeId) const;
    bool hasEdge(int edgeId) const;
    const Node& node(int nodeId) const;
    const Edge& edge(int edgeId) const;
    int findEdge(int u, int v) const;
    const std::set<int>& incidentEdges(int nodeId) const;

    int findNodeNear(double x, double y, double radius) const;
    int findNearestEdge(double x, double y, double maxDist, Point* projPointOut = nullptr) const;

    std::vector<int> nodeIds() const;
    std::vector<int> edgeIds() const;
    std::size_t nodeCount() const { return nodes_.size(); }
    std::size_t edgeCount() const { return edges_.size(); }

    bool checkInvariants(std::string* why = nullptr) const;
    void clear();

private:
    std::string nextAutoLabel();
    void recomputeEdgeMetrics(Edge& e);

    std::map<int, Node> nodes_;
    std::map<int, Edge> edges_;
    std::map<int, std::set<int>> adj_;
    int nextNodeId_ = 0;
    int nextEdgeId_ = 0;
    int autoLabelCounter_ = 0;
    int intersectionCounter_ = 0;
};

std::string excelStyleLabel(int index);

}  // namespace amb

