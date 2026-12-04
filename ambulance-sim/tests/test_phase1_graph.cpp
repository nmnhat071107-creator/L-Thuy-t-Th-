// Test Phase 1: Đồ thị phẳng, danh sách kề, 3 cấp đường (80/50/30 km/h), quy đổi 60px = 1km, t = (s/v)*60 phút.
#include <random>

#include "ambulance/graph.hpp"
#include "test_framework.hpp"

using namespace amb;

TEST_CASE(auto_label_A_to_Z_then_AA) {
    CHECK(excelStyleLabel(0) == "A");
    CHECK(excelStyleLabel(25) == "Z");
    CHECK(excelStyleLabel(26) == "AA");
    CHECK(excelStyleLabel(27) == "AB");

    Graph g;
    const int a = g.addNode(0, 0);
    const int b = g.addNode(100, 0);
    const int c = g.addNode(200, 0);
    CHECK(g.node(a).label == "A");
    CHECK(g.node(b).label == "B");
    CHECK(g.node(c).label == "C");
    CHECK(!g.node(a).isIntersection);
    int last = -1;
    for (int i = 0; i < 6; ++i) last = g.addNode(300.0 + 50.0 * i, 0);
    CHECK(g.node(last).label == "J");  // Tự động bỏ qua chữ "I"
}

TEST_CASE(road_types_and_euclid_60px_per_km) {
    CHECK_NEAR(PX_PER_KM, 60.0, 0);
    CHECK_NEAR(speedRange(RoadType::Local).defaultKmh, 30.0, 0);
    CHECK_NEAR(speedRange(RoadType::Main).defaultKmh, 50.0, 0);
    CHECK_NEAR(speedRange(RoadType::Highway).defaultKmh, 80.0, 0);
    CHECK(roadTypeName(RoadType::Local) == "local");
    CHECK(roadTypeName(RoadType::Main) == "main");
    CHECK(roadTypeName(RoadType::Highway) == "highway");

    Graph g;
    const int a = g.addNode(0, 0);
    const int b = g.addNode(60, 0);   // 60px = 1 km
    const int c = g.addNode(120, 0);  // 60px = 1 km
    const int d = g.addNode(180, 0);  // 60px = 1 km

    const int eLocal = g.addEdge(a, b, RoadType::Local);    // 1km / 30km/h * 60 = 2.0 phút
    const int eMain = g.addEdge(b, c, RoadType::Main);      // 1km / 50km/h * 60 = 1.2 phút
    const int eHigh = g.addEdge(c, d, RoadType::Highway);   // 1km / 80km/h * 60 = 0.75 phút

    CHECK_NEAR(g.edge(eLocal).lengthKm, 1.0, 1e-12);
    CHECK_NEAR(g.edge(eLocal).timeMin, 2.0, 1e-12);
    CHECK_NEAR(g.edge(eMain).timeMin, 1.2, 1e-12);
    CHECK_NEAR(g.edge(eHigh).timeMin, 0.75, 1e-12);
    CHECK_NEAR(g.edge(eHigh).timeH, 0.75 / 60.0, 1e-12);
}

TEST_CASE(move_node_recomputes_incident_edges) {
    Graph g;
    const int a = g.addNode(0, 0);
    const int b = g.addNode(60, 0);
    const int e = g.addEdge(a, b, RoadType::Main);  // 1km -> 1.2 phút
    CHECK_NEAR(g.edge(e).timeMin, 1.2, 1e-12);
    g.moveNode(b, 120, 0);  // 120px = 2km -> 2.4 phút
    CHECK_NEAR(g.edge(e).lengthKm, 2.0, 1e-12);
    CHECK_NEAR(g.edge(e).timeMin, 2.4, 1e-12);
    CHECK(g.checkInvariants());
}

TEST_CASE(remove_node_and_invalid_edges) {
    Graph g;
    const int a = g.addNode(0, 0);
    const int b = g.addNode(60, 0);
    const int c = g.addNode(120, 60);
    g.addEdge(a, b, RoadType::Local);
    g.addEdge(b, c, RoadType::Highway);
    CHECK_THROWS(g.addEdge(a, b, RoadType::Main));           // Trùng cạnh
    CHECK_THROWS(g.addEdge(a, a, RoadType::Main));           // Khuyên
    CHECK_THROWS(g.addEdge(a, c, RoadType::Highway, 1, 150)); // Ngoài dải tốc độ

    g.removeNode(b);
    CHECK(!g.hasNode(b));
    CHECK(g.edgeCount() == 0);
    CHECK(g.incidentEdges(a).empty());
    CHECK(g.incidentEdges(c).empty());
    CHECK(g.checkInvariants());
}

TEST_CASE(stress_random_graph_operations) {
    std::mt19937 rng(20261204);
    Graph g;
    for (int step = 0; step < 2000; ++step) {
        const int op = static_cast<int>(rng() % 10);
        const auto ids = g.nodeIds();
        try {
            if (op < 4 || ids.size() < 2) {
                g.addNode(static_cast<double>(rng() % 1000), static_cast<double>(rng() % 1000));
            } else if (op < 8) {
                g.addEdge(ids[rng() % ids.size()], ids[rng() % ids.size()], static_cast<RoadType>(rng() % 3));
            } else if (op == 8) {
                g.removeNode(ids[rng() % ids.size()]);
            } else {
                const auto es = g.edgeIds();
                if (!es.empty()) g.removeEdge(es[rng() % es.size()]);
            }
        } catch (const GraphError&) {
        }
        std::string why;
        if (!g.checkInvariants(&why)) {
            CHECK(false);
            std::printf("    step %d: %s\n", step, why.c_str());
            return;
        }
    }
    CHECK(g.nodeCount() > 0);
}

TEST_MAIN("Phase 1 - Core Planar Graph")
