// engine.hpp — API điều khiển trung tâm cho C++ CLI, Unit Test & WebAssembly
#pragma once

#include <functional>
#include <string>
#include <vector>

#include "ambulance/dispatch.hpp"
#include "ambulance/graph.hpp"
#include "ambulance/json_writer.hpp"
#include "ambulance/planar_insert.hpp"
#include "ambulance/station_placement.hpp"
#include "ambulance/stations.hpp"

namespace amb {

class Engine {
public:
    std::string getState() const;
    std::string clearAll();
    std::string loadDemo();
    std::string analyzeGraphJson() const;

    std::string addNode(double x, double y);
    std::string addNodeSmart(double x, double y, bool snapToEdge = true);
    std::string moveNode(int nodeId, double x, double y);
    std::string removeNode(int nodeId);

    std::string addRoad(int u, int v, int roadType, double lengthKm = 0.0, double speedKmh = 0.0);
    std::string removeEdge(int edgeId);
    std::string suggestLengthKm(int u, int v, double kmPerUnit = 1.0 / PX_PER_KM) const;

    std::string shortestPath(int source, int target) const;
    std::string distanceMatrix() const;
    std::string placeStations(int k, int objective = 0);
    std::string addStation(int nodeId, int vehicles = StationRegistry::DEFAULT_VEHICLES);
    std::string removeStation(int nodeId);
    std::string setStationVehicles(int nodeId, int vehicles);

    std::string setAccident(int nodeId, int victims);
    std::string removeAccident(int nodeId);
    std::string clearAccidents();
    std::string setRtbOptions(bool autoRtb, int rtbStrategy);
    std::string runDispatch(int strategy = 0, int rtbStrategy = 0, bool autoRtb = true);
    std::string resetSimulation();

    const Graph& graph() const { return graph_; }
    const StationRegistry& stations() const { return stations_; }
    const std::vector<Accident>& accidents() const { return accidents_; }

private:
    using Body = std::function<void(JsonWriter&)>;
    std::string respond(const std::string& action, bool withState, const Body& body) const;
    void writeState(JsonWriter& w) const;
    void writeNode(JsonWriter& w, int nodeId) const;
    void writeEdge(JsonWriter& w, int edgeId) const;
    void writePath(JsonWriter& w, const PathResult& p) const;
    void writePlan(JsonWriter& w, const DispatchPlan& plan) const;
    void writeAnalysis(JsonWriter& w, const GraphAnalysis& a) const;
    void syncAfterGraphChange();

    Graph graph_;
    StationRegistry stations_;
    std::vector<Accident> accidents_;
    DispatchOptions dispatchOptions_;
};

}  // namespace amb
