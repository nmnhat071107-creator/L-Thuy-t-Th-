// dispatch.hpp — Điều phối đa trạm (1 xe = 1 nạn nhân), đa đợt (Wave 2+) & hồi trạm RTB
#pragma once

#include <string>
#include <vector>

#include "ambulance/graph.hpp"
#include "ambulance/shortest_path.hpp"
#include "ambulance/stations.hpp"

namespace amb {

struct Accident {
    int nodeId = -1;
    int victims = 1;
};

enum class DispatchStrategy {
    GreedyNearest = 0,
    MinCostFlow = 1
};

enum class RtbStrategy {
    HomeStation = 0,    // Về trạm gốc (Home Station)
    NearestStation = 1  // Về trạm gần nhất (Nearest Station)
};

struct DispatchOptions {
    DispatchStrategy strategy = DispatchStrategy::GreedyNearest;
    RtbStrategy rtbStrategy = RtbStrategy::HomeStation;
    bool autoRtb = true;
    double onSceneMinutes = 0.4;
};

struct VehicleRoute {
    std::string vehicleId;     // "AMB-01", "AMB-02", ...
    int vehicleIndex = 0;
    int wave = 1;              // Đợt điều phối (1, 2, 3, ...)

    int stationNode = -1;
    int stationNumber = 0;
    std::string stationCode;   // "S1", "S2", ...
    std::string stationName;   // "Trạm S1"

    int accidentNode = -1;
    int accidentIndex = 0;

    int returnStationNode = -1;
    int returnStationNumber = 0;
    std::string returnStationCode;

    double dispatchTimeMin = 0.0;
    double arrivalSceneMin = 0.0;
    double onSceneMinutes = 0.4;
    double departSceneMin = 0.0;
    double arrivalBaseMin = 0.0;

    PathResult path;           // Lộ trình xuất kích (stationNode -> accidentNode)
    PathResult returnPath;     // Lộ trình hồi trạm RTB (accidentNode -> returnStationNode)
};

struct AccidentOutcome {
    int nodeId = -1;
    int victims = 0;
    int wave1Assigned = 0;
    int waitingAfterWave1 = 0;
    int totalAssigned = 0;
    int unserved = 0;
};

struct DispatchPlan {
    DispatchStrategy strategy = DispatchStrategy::GreedyNearest;
    RtbStrategy rtbStrategy = RtbStrategy::HomeStation;
    bool autoRtb = true;

    std::vector<VehicleRoute> routes;
    std::vector<AccidentOutcome> accidents;

    bool shortage = false;
    bool hasWaitingQueue = false;
    int waitingCountAfterWave1 = 0;
    int wavesCount = 0;
    int totalVictims = 0;
    int totalDispatched = 0;
    int wave1Dispatched = 0;
    int totalUnserved = 0;

    double totalTimeMin = 0.0;
    double maxWave1TimeMin = 0.0;
    double makespanMin = 0.0;
    double totalTimeH = 0.0;
    double maxTimeH = 0.0;

    std::vector<std::string> warnings;
};

std::string strategyName(DispatchStrategy s);
std::string rtbStrategyName(RtbStrategy r);

void validateAccidents(const Graph& g, const std::vector<Accident>& accidents);

DispatchPlan planDispatch(const Graph& g, const StationRegistry& stations,
                          const std::vector<Accident>& accidents,
                          const DispatchOptions& options = {});

DispatchPlan planDispatch(const Graph& g, const StationRegistry& stations,
                          const std::vector<Accident>& accidents, DispatchStrategy strategy);

void commitDispatch(StationRegistry& stations, const DispatchPlan& plan);

DispatchPlan dispatch(const Graph& g, StationRegistry& stations,
                      const std::vector<Accident>& accidents,
                      const DispatchOptions& options = {});

DispatchPlan dispatch(const Graph& g, StationRegistry& stations,
                      const std::vector<Accident>& accidents, DispatchStrategy strategy);

}  // namespace amb
