// Test Phase 4: Điều phối 1 xe = 1 nạn nhân, tự động đón đợt 2+ (4 xe vs 5 người) & hồi trạm RTB.
#include "ambulance/dispatch.hpp"
#include "test_framework.hpp"

using namespace amb;

TEST_CASE(strict_1_vehicle_1_victim_and_auto_wave2_4_cars_5_victims) {
    // 2 trạm S1 (2 xe) + S2 (2 xe) => Tổng 4 xe cứu thương (AMB-01..04).
    // Điểm tai nạn X có 5 người bị thương!
    // Đợt 1 điều 4 xe -> còn 1 người chờ đợt sau; ngay khi xe RTB sớm nhất trả nạn nhân xong,
    // hệ thống tự động xuất kích đợt 2 đón người thứ 5.
    Graph g;
    const int X = g.addNode(200, 200);
    const int S1 = g.addNode(140, 200);  // 60px = 1km cao tốc 80km/h => 0.75 phút
    const int S2 = g.addNode(380, 200);  // 180px = 3km cao tốc 80km/h => 2.25 phút
    g.addEdge(S1, X, RoadType::Highway);
    g.addEdge(S2, X, RoadType::Highway);

    StationRegistry reg;
    reg.addStation(g, S1, 2);  // AMB-01, AMB-02
    reg.addStation(g, S2, 2);  // AMB-03, AMB-04

    DispatchOptions opts;
    opts.onSceneMinutes = 0.5;
    opts.rtbStrategy = RtbStrategy::HomeStation;
    opts.autoRtb = true;

    const DispatchPlan plan = planDispatch(g, reg, {{X, 5}}, opts);

    CHECK(plan.totalVictims == 5);
    CHECK(plan.wave1Dispatched == 4);
    CHECK(plan.waitingCountAfterWave1 == 1);
    CHECK(plan.hasWaitingQueue);
    CHECK(plan.shortage);
    CHECK(plan.totalDispatched == 5);
    CHECK(plan.totalUnserved == 0);
    CHECK(plan.wavesCount == 2);
    CHECK(plan.routes.size() == 5);

    // Đợt 2 (route[4]) phải là xe từ S1 (về trạm sớm nhất: 0.75 + 0.5 + 0.75 = 2.0 phút)
    const VehicleRoute& wave2 = plan.routes[4];
    CHECK(wave2.wave == 2);
    CHECK(wave2.stationNode == S1);
    CHECK_NEAR(wave2.dispatchTimeMin, 2.0, 1e-9);
    CHECK_NEAR(wave2.arrivalSceneMin, 2.75, 1e-9);
    CHECK_NEAR(wave2.arrivalBaseMin, 4.0, 1e-9);
}

TEST_CASE(rtb_nearest_station_vs_home_station) {
    // S1 ở xa X (3 phút), S2 ở ngay sát X (0.5 phút).
    // Nếu S1 xuất kích đến X (vì S2 đã hết xe hoặc 1 xe S1 đi), khi về:
    //   - HomeStation: quay lại S1 (3.0 phút)
    //   - NearestStation: chạy về S2 gần nhất (0.5 phút)
    Graph g;
    const int X = g.addNode(200, 200);
    const int S1 = g.addNode(0, 200);    // 200px
    const int S2 = g.addNode(230, 200);  // 30px
    g.addEdge(S1, X, RoadType::Main);
    g.addEdge(X, S2, RoadType::Highway);

    StationRegistry reg;
    reg.addStation(g, S1, 1);
    reg.addStation(g, S2, 1);

    DispatchOptions homeOpts;
    homeOpts.rtbStrategy = RtbStrategy::HomeStation;
    const DispatchPlan pHome = planDispatch(g, reg, {{X, 2}}, homeOpts);

    DispatchOptions nearOpts;
    nearOpts.rtbStrategy = RtbStrategy::NearestStation;
    const DispatchPlan pNear = planDispatch(g, reg, {{X, 2}}, nearOpts);

    // Trong pHome, xe từ S1 quay về S1; trong pNear, xe từ S1 quay về S2 gần hơn!
    int s1ReturnHome = -1, s1ReturnNear = -1;
    for (const auto& r : pHome.routes) if (r.stationNode == S1) s1ReturnHome = r.returnStationNode;
    for (const auto& r : pNear.routes) if (r.stationNode == S1) s1ReturnNear = r.returnStationNode;
    CHECK(s1ReturnHome == S1);
    CHECK(s1ReturnNear == S2);
    CHECK(pNear.makespanMin < pHome.makespanMin);
}

TEST_CASE(unreachable_accident_reports_unserved_warning) {
    Graph g;
    const int S1 = g.addNode(0, 0);
    const int X = g.addNode(500, 500);  // Cô lập
    StationRegistry reg;
    reg.addStation(g, S1, 2);
    const DispatchPlan p = planDispatch(g, reg, {{X, 2}});
    CHECK(p.shortage);
    CHECK(p.totalDispatched == 0);
    CHECK(p.totalUnserved == 2);
    CHECK(!p.warnings.empty());
}

TEST_MAIN("Phase 4 - Multi-Wave Dispatch & RTB")
