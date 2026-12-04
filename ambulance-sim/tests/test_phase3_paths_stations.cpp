// Test Phase 3: Dijkstra (phút), phân tích Euler F = E - V + C + 1, K-Center Minimax đặt trạm.
#include <random>

#include "ambulance/shortest_path.hpp"
#include "ambulance/station_placement.hpp"
#include "ambulance/stations.hpp"
#include "test_framework.hpp"

using namespace amb;

TEST_CASE(dijkstra_prefers_highway_over_shorter_local) {
    // A -> B đường nhánh 120px (2km, 30km/h) = 4.0 phút
    // A -> C -> B cao tốc 90px + 90px (3km, 80km/h) = 2.25 phút (nhanh hơn!)
    Graph g;
    const int A = g.addNode(0, 0), B = g.addNode(120, 0), C = g.addNode(60, 67);
    g.addEdge(A, B, RoadType::Local, 2.0);
    g.addEdge(A, C, RoadType::Highway, 1.5);
    g.addEdge(C, B, RoadType::Highway, 1.5);

    const PathResult p = shortestPath(g, A, B);
    CHECK(p.reachable);
    CHECK_NEAR(p.timeMin, 2.25, 1e-9);
    CHECK_NEAR(p.lengthKm, 3.0, 1e-9);
    CHECK(p.nodes == std::vector<int>({A, C, B}));
}

TEST_CASE(stress_dijkstra_matches_floyd_warshall) {
    std::mt19937 rng(4242);
    for (int iter = 0; iter < 100; ++iter) {
        Graph g;
        const int n = 4 + static_cast<int>(rng() % 14);
        std::vector<int> ids;
        for (int i = 0; i < n; ++i) ids.push_back(g.addNode(i * 40.0, (i * 23) % 150));
        for (int i = 1; i < n; ++i) {
            g.addEdge(ids[static_cast<std::size_t>(i)], ids[rng() % static_cast<unsigned>(i)],
                      static_cast<RoadType>(rng() % 3));
        }
        for (int k = 0; k < n; ++k) {
            try {
                g.addEdge(ids[rng() % ids.size()], ids[rng() % ids.size()], static_cast<RoadType>(rng() % 3));
            } catch (const GraphError&) {
            }
        }
        const DistanceMatrix a = allPairsDijkstra(g);
        const DistanceMatrix b = floydWarshall(g);
        for (std::size_t i = 0; i < a.size(); ++i) {
            for (std::size_t j = 0; j < a.size(); ++j) {
                CHECK_NEAR(a.timeMin[i][j], b.timeMin[i][j], 1e-9);
            }
        }
    }
}

TEST_CASE(euler_formula_and_connectivity_analysis) {
    // Tam giác A-B-C: V=3, E=3, C=1 => F = 3 - 3 + 1 + 1 = 2 miền; bậc đều = 2 => Chu trình Euler
    Graph g;
    const int A = g.addNode(0, 0), B = g.addNode(100, 0), C = g.addNode(50, 80);
    g.addEdge(A, B, RoadType::Main);
    g.addEdge(B, C, RoadType::Main);
    g.addEdge(C, A, RoadType::Main);
    const GraphAnalysis an = analyzeGraph(g);
    CHECK(an.vertexCount == 3);
    CHECK(an.edgeCount == 3);
    CHECK(an.connectedComponents == 1);
    CHECK(an.eulerFaces == 2);
    CHECK(an.isConnected);
    CHECK(an.oddDegreeCount == 0);
    CHECK(an.eulerStatus == "EulerCircuit");

    // Thêm dây C-D: 2 đỉnh bậc lẻ (C bậc 3, D bậc 1) => Đường đi Euler
    const int D = g.addNode(50, 160);
    g.addEdge(C, D, RoadType::Local);
    const GraphAnalysis an2 = analyzeGraph(g);
    CHECK(an2.oddDegreeCount == 2);
    CHECK(an2.eulerStatus == "EulerPath");
    CHECK(an2.eulerFaces == 4 - 4 + 1 + 1);
}

TEST_CASE(k_center_minimax_placement) {
    Graph g;
    std::vector<int> ids;
    for (int i = 0; i < 7; ++i) ids.push_back(g.addNode(i * 60.0, 0));
    for (int i = 0; i + 1 < 7; ++i) g.addEdge(ids[static_cast<std::size_t>(i)], ids[static_cast<std::size_t>(i + 1)], RoadType::Main);

    const PlacementResult r1 = placeStations(g, 1, PlacementObjective::KCenter);
    CHECK(r1.exact);
    CHECK(r1.stationNodeIds == std::vector<int>({ids[3]}));  // Tâm đồ thị
    CHECK_NEAR(r1.maxTimeMin, 3.6, 1e-9);                    // 3 cạnh * 1.2 phút
}

TEST_MAIN("Phase 3 - Dijkstra, Euler & K-Center")
