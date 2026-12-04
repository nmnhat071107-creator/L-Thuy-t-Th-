// shortest_path.hpp — Dijkstra tìm đường đi ngắn nhất (phút) & phân tích liên thông/Euler
#pragma once

#include <limits>
#include <string>
#include <unordered_map>
#include <vector>

#include "ambulance/graph.hpp"

namespace amb {

constexpr double INF = std::numeric_limits<double>::infinity();

struct ShortestPathTree {
    int source = -1;
    std::unordered_map<int, double> dist;      // Thời gian ngắn nhất (phút)
    std::unordered_map<int, int> parentEdge;   // Cạnh cha trên cây đường đi ngắn nhất

    double distanceTo(int nodeId) const;
    bool reachable(int nodeId) const { return dist.count(nodeId) > 0; }
};

struct PathResult {
    bool reachable = false;
    double timeMin = INF;       // Tổng thời gian di chuyển (phút)
    double timeH = INF;         // Tổng thời gian quy đổi (giờ)
    double lengthKm = 0.0;      // Tổng quãng đường (km)
    std::vector<int> nodes;     // Dãy đỉnh từ nguồn tới đích
    std::vector<int> edges;     // Dãy cạnh tương ứng
};

// Thuật toán Dijkstra dùng min-heap + lazy deletion theo trọng số timeMin (phút).
// Độ phức tạp: O((V + E) log V).
ShortestPathTree dijkstra(const Graph& g, int source);

PathResult pathFromTree(const Graph& g, const ShortestPathTree& tree, int target);
PathResult reversePath(const PathResult& p);
PathResult shortestPath(const Graph& g, int source, int target);

// Ma trận thời gian ngắn nhất giữa mọi cặp đỉnh (đơn vị: phút).
struct DistanceMatrix {
    std::vector<int> nodeIds;
    std::unordered_map<int, int> indexOf;
    std::vector<std::vector<double>> timeMin;

    std::size_t size() const { return nodeIds.size(); }
    double at(int uId, int vId) const { return timeMin[static_cast<std::size_t>(indexOf.at(uId))][static_cast<std::size_t>(indexOf.at(vId))]; }
};

DistanceMatrix allPairsDijkstra(const Graph& g);
DistanceMatrix floydWarshall(const Graph& g);  // Dùng để đối chứng kiểm thử

// Phân tích lý thuyết đồ thị: tính liên thông, bậc đỉnh, công thức Euler F = E - V + C + 1
// và kiểm tra điều kiện tồn tại đường đi / chu trình Euler.
struct GraphAnalysis {
    int vertexCount = 0;           // |V|
    int edgeCount = 0;             // |E|
    int connectedComponents = 0;   // C
    int eulerFaces = 1;            // F = E - V + C + 1 (đồ thị phẳng)
    bool isConnected = false;      // C == 1 (khi V > 0)
    int oddDegreeCount = 0;
    int minDegree = 0;
    int maxDegree = 0;
    double avgDegree = 0.0;
    int intersectionCount = 0;
    bool planarInequalityOk = true; // E <= 3V - 6 (khi V >= 3)
    std::string eulerStatus;       // "EulerCircuit" | "EulerPath" | "None" | "Empty"
    std::string eulerDescription;  // Mô tả tiếng Việt chi tiết
};

GraphAnalysis analyzeGraph(const Graph& g);

}  // namespace amb
// shortest_path.hpp — Dijkstra tìm đường đi ngắn nhất (phút) & phân tích liên thông/Euler
#pragma once

#include <limits>
#include <string>
#include <unordered_map>
#include <vector>

#include "ambulance/graph.hpp"

namespace amb {

constexpr double INF = std::numeric_limits<double>::infinity();

struct ShortestPathTree {
    int source = -1;
    std::unordered_map<int, double> dist;      // Thời gian ngắn nhất (phút)
    std::unordered_map<int, int> parentEdge;

    double distanceTo(int nodeId) const;
    bool reachable(int nodeId) const { return dist.count(nodeId) > 0; }
};

struct PathResult {
    bool reachable = false;
    double timeMin = INF;       // Tổng thời gian di chuyển (phút)
    double timeH = INF;         // Tổng thời gian quy đổi (giờ)
    double lengthKm = 0.0;      // Tổng quãng đường (km)
    std::vector<int> nodes;
    std::vector<int> edges;
};

// Thuật toán Dijkstra dùng min-heap + lazy deletion theo trọng số timeMin (phút).
// Độ phức tạp: O((V + E) log V).
ShortestPathTree dijkstra(const Graph& g, int source);

PathResult pathFromTree(const Graph& g, const ShortestPathTree& tree, int target);
PathResult reversePath(const PathResult& p);
PathResult shortestPath(const Graph& g, int source, int target);

struct DistanceMatrix {
    std::vector<int> nodeIds;
    std::unordered_map<int, int> indexOf;
    std::vector<std::vector<double>> timeMin;

    std::size_t size() const { return nodeIds.size(); }
    double at(int uId, int vId) const {
        return timeMin[static_cast<std::size_t>(indexOf.at(uId))][static_cast<std::size_t>(indexOf.at(vId))];
    }
};

DistanceMatrix allPairsDijkstra(const Graph& g);
DistanceMatrix floydWarshall(const Graph& g);

// Phân tích tính liên thông, bậc đỉnh, công thức Euler F = E - V + C + 1 và đường đi/chu trình Euler.
struct GraphAnalysis {
    int vertexCount = 0;           // |V|
    int edgeCount = 0;             // |E|
    int connectedComponents = 0;   // C
    int eulerFaces = 1;            // F = E - V + C + 1
    bool isConnected = false;
    int oddDegreeCount = 0;
    int minDegree = 0;
    int maxDegree = 0;
    double avgDegree = 0.0;
    int intersectionCount = 0;
    bool planarInequalityOk = true; // E <= 3V - 6 (khi V >= 3)
    std::string eulerStatus;       // "EulerCircuit" | "EulerPath" | "None" | "Empty"
    std::string eulerDescription;
};

GraphAnalysis analyzeGraph(const Graph& g);

}  // namespace amb

