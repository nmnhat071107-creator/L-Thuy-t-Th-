// Test Phase 2: Thuật toán planar_insert (MERGE_RADIUS = 12px, EDGE_SNAP_RADIUS = 10px).
#include <random>

#include "ambulance/planar_insert.hpp"
#include "test_framework.hpp"

using namespace amb;

namespace {

double totalLength(const Graph& g) {
    double s = 0.0;
    for (int eid : g.edgeIds()) s += g.edge(eid).lengthKm;
    return s;
}

bool isPlanarEmbedding(const Graph& g, std::string* why) {
    const auto es = g.edgeIds();
    for (std::size_t i = 0; i < es.size(); ++i) {
        const Edge& e = g.edge(es[i]);
        const Point A = g.node(e.u).pos(), B = g.node(e.v).pos();
        for (int v : g.nodeIds()) {
            if (v != e.u && v != e.v && pointOnSegmentInterior(A, B, g.node(v).pos())) {
                *why = "node " + g.node(v).label + " nằm trên cạnh " + std::to_string(e.id);
                return false;
            }
        }
        for (std::size_t j = i + 1; j < es.size(); ++j) {
            const Edge& f = g.edge(es[j]);
            const auto r = intersectSegments(A, B, g.node(f.u).pos(), g.node(f.v).pos());
            if (r.relation == SegmentRelation::Proper || r.relation == SegmentRelation::CollinearOverlap) {
                *why = "cạnh " + std::to_string(e.id) + " và " + std::to_string(f.id) + " còn cắt nhau";
                return false;
            }
        }
    }
    return true;
}

}  // namespace

TEST_CASE(x_crossing_splits_into_four_edges) {
    Graph g;
    const int A = g.addNode(100, 100), B = g.addNode(300, 300);
    const int C = g.addNode(100, 300), D = g.addNode(300, 100);
    g.addRoad(A, B, RoadType::Main, 6.0);
    const AddRoadResult r = g.addRoad(C, D, RoadType::Highway, 4.0);

    CHECK(g.nodeCount() == 5);
    CHECK(g.edgeCount() == 4);
    CHECK(r.createdNodes.size() == 1);
    const int I = r.createdNodes[0];
    CHECK(g.node(I).isIntersection);
    CHECK(g.node(I).label == "I1");
    CHECK_NEAR(g.node(I).x, 200.0, 1e-6);
    CHECK_NEAR(g.node(I).y, 200.0, 1e-6);
    CHECK_NEAR(totalLength(g), 10.0, 1e-9);
    std::string why;
    CHECK(isPlanarEmbedding(g, &why));
}

TEST_CASE(merge_nearby_intersections_within_12px) {
    // Hai đường dọc cách nhau chỉ 8px (< MERGE_RADIUS = 12px); đường ngang cắt qua cả 2
    // => Phải gộp 2 giao điểm thành 1 giao lộ chung duy nhất và tách đủ cả 3 cạnh!
    Graph g;
    const int T1 = g.addNode(200, 50), B1 = g.addNode(200, 250);
    const int T2 = g.addNode(208, 50), B2 = g.addNode(208, 250);
    g.addRoad(T1, B1, RoadType::Local);
    g.addRoad(T2, B2, RoadType::Local);

    const int L = g.addNode(100, 150), R = g.addNode(300, 150);
    const AddRoadResult res = g.addRoad(L, R, RoadType::Highway);

    CHECK(res.createdNodes.size() == 1);  // Chỉ 1 giao lộ chung duy nhất được tạo!
    CHECK(res.mergedNodes.size() == 1);
    const int I = res.createdNodes[0];
    CHECK_NEAR(g.node(I).x, 204.0, 1e-6);
    CHECK_NEAR(g.node(I).y, 150.0, 1e-6);
    CHECK(g.incidentEdges(I).size() == 6);  // Gặp cả T1, B1, T2, B2, L, R
    CHECK(g.checkInvariants());
}

TEST_CASE(merge_intersection_to_existing_node_within_12px) {
    // Có sẵn nút P ở (200, 156); đường AB cắt CD tại (200, 150), cách P đúng 6px (<= 12px)
    // => Giao điểm phải gộp thẳng vào P, không tạo thêm giao lộ mới!
    Graph g;
    const int C = g.addNode(200, 50), D = g.addNode(200, 250);
    g.addRoad(C, D, RoadType::Main);
    const int P = g.addNode(200, 156);  // Gần đường CD (nếu ở 206, 150) -> test với P=(206, 150)
    (void)P;

    Graph g2;
    const int C2 = g2.addNode(200, 50), D2 = g2.addNode(200, 250);
    g2.addRoad(C2, D2, RoadType::Main);
    const int P2 = g2.addNode(206, 150);  // Cách (200, 150) đúng 6px
    const int A2 = g2.addNode(100, 150), B2 = g2.addNode(300, 150);
    const AddRoadResult res = g2.addRoad(A2, B2, RoadType::Highway);

    CHECK(res.createdNodes.empty());
    CHECK(res.mergedNodes.size() == 1);
    CHECK(res.mergedNodes[0] == P2);
    CHECK(g2.findEdge(C2, P2) != -1);
    CHECK(g2.findEdge(P2, D2) != -1);
    CHECK(g2.findEdge(A2, P2) != -1);
    CHECK(g2.findEdge(P2, B2) != -1);
    CHECK(g2.incidentEdges(P2).size() == 4);
    CHECK(g2.checkInvariants());
}

TEST_CASE(click_within_10px_of_edge_creates_t_junction_at_perpendicular_projection) {
    Graph g;
    const int A = g.addNode(100, 200), B = g.addNode(300, 200);
    g.addRoad(A, B, RoadType::Main);

    // Click tại (200, 208), cách cạnh AB đúng 8px (<= 10px)
    const SmartNodeResult sr = insertNodeSmart(g, 200, 208);
    CHECK(sr.createdNew);
    CHECK(sr.snappedToEdge);
    CHECK_NEAR(g.node(sr.nodeId).x, 200.0, 1e-6);
    CHECK_NEAR(g.node(sr.nodeId).y, 200.0, 1e-6);
    CHECK(g.findEdge(A, B) == -1);
    CHECK(g.findEdge(A, sr.nodeId) != -1);
    CHECK(g.findEdge(sr.nodeId, B) != -1);
    CHECK(g.checkInvariants());
}

TEST_CASE(stress_planar_insert_12px_keeps_invariants) {
    std::mt19937 rng(778899);
    Graph g;
    for (int i = 0; i < 16; ++i) {
        try {
            g.addNode(50.0 + (rng() % 700), 50.0 + (rng() % 500));
        } catch (const GraphError&) {
        }
    }
    int accepted = 0;
    for (int step = 0; step < 60; ++step) {
        const auto ids = g.nodeIds();
        const int u = ids[rng() % ids.size()];
        const int v = ids[rng() % ids.size()];
        try {
            g.addRoad(u, v, static_cast<RoadType>(rng() % 3));
            ++accepted;
        } catch (const GraphError&) {
        }
        std::string why;
        if (!g.checkInvariants(&why)) {
            CHECK(false);
            std::printf("    step %d: %s\n", step, why.c_str());
            return;
        }
    }
    CHECK(accepted > 15);
}

TEST_MAIN("Phase 2 - Planar Intersection & 12px Merge")
