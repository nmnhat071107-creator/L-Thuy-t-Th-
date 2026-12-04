#include "ambulance/engine.hpp"

#include <algorithm>

namespace amb {

std::string Engine::respond(const std::string& action, bool withState, const Body& body) const {
    JsonWriter result;
    try {
        result.beginObject();
        body(result);
        result.endObject();
    } catch (const std::exception& ex) {
        JsonWriter err;
        err.beginObject().field("ok", false).field("action", action).field("error", std::string(ex.what())).endObject();
        return err.str();
    }
    JsonWriter w;
    w.beginObject().field("ok", true).field("action", action);
    std::string out = w.str();
    out += ",\"result\":" + result.str();
    if (withState) {
        JsonWriter s;
        writeState(s);
        out += ",\"state\":" + s.str();
    }
    out += "}";
    return out;
}

void Engine::writeNode(JsonWriter& w, int nodeId) const {
    const Node& n = graph_.node(nodeId);
    int victims = 0;
    for (const Accident& a : accidents_) {
        if (a.nodeId == nodeId) victims = a.victims;
    }
    w.beginObject()
        .field("id", n.id)
        .field("label", n.label)
        .field("x", n.x)
        .field("y", n.y)
        .field("isIntersection", n.isIntersection)
        .field("isStation", stations_.has(nodeId))
        .field("accidentVictims", victims)
        .field("degree", static_cast<int>(graph_.incidentEdges(nodeId).size()))
        .endObject();
}

void Engine::writeEdge(JsonWriter& w, int edgeId) const {
    const Edge& e = graph_.edge(edgeId);
    w.beginObject()
        .field("id", e.id)
        .field("u", e.u)
        .field("v", e.v)
        .field("type", static_cast<int>(e.type))
        .field("typeName", roadTypeName(e.type))
        .field("typeLabelVi", roadTypeLabelVi(e.type))
        .field("color", roadTypeColor(e.type))
        .field("speedKmh", e.speedKmh)
        .field("lengthKm", e.lengthKm)
        .field("timeMin", e.timeMin)
        .field("minutes", e.timeMin)
        .field("timeH", e.timeH)
        .endObject();
}

void Engine::writeAnalysis(JsonWriter& w, const GraphAnalysis& a) const {
    w.beginObject()
        .field("vertexCount", a.vertexCount)
        .field("edgeCount", a.edgeCount)
        .field("connectedComponents", a.connectedComponents)
        .field("eulerFaces", a.eulerFaces)
        .field("isConnected", a.isConnected)
        .field("oddDegreeCount", a.oddDegreeCount)
        .field("minDegree", a.minDegree)
        .field("maxDegree", a.maxDegree)
        .field("avgDegree", a.avgDegree)
        .field("intersectionCount", a.intersectionCount)
        .field("planarInequalityOk", a.planarInequalityOk)
        .field("eulerStatus", a.eulerStatus)
        .field("eulerDescription", a.eulerDescription)
        .endObject();
}

void Engine::writeState(JsonWriter& w) const {
    w.beginObject();
    w.key("nodes").beginArray();
    for (int id : graph_.nodeIds()) writeNode(w, id);
    w.endArray();

    w.key("edges").beginArray();
    for (int id : graph_.edgeIds()) writeEdge(w, id);
    w.endArray();

    w.key("stations").beginArray();
    for (const Station& s : stations_.list()) {
        w.beginObject()
            .field("nodeId", s.nodeId)
            .field("number", s.number)
            .field("code", s.code())
            .field("name", s.name())
            .field("label", graph_.node(s.nodeId).label)
            .field("capacity", s.capacity)
            .field("available", s.available)
            .endObject();
    }
    w.endArray();

    w.key("accidents").beginArray();
    for (const Accident& a : accidents_) {
        w.beginObject()
            .field("nodeId", a.nodeId)
            .field("label", graph_.node(a.nodeId).label)
            .field("victims", a.victims)
            .endObject();
    }
    w.endArray();

    w.key("roadTypes").beginArray();
    for (int code = 0; code <= 2; ++code) {
        const auto t = static_cast<RoadType>(code);
        const SpeedRange r = speedRange(t);
        w.beginObject()
            .field("code", code)
            .field("name", roadTypeName(t))
            .field("labelVi", roadTypeLabelVi(t))
            .field("color", roadTypeColor(t))
            .field("minKmh", r.minKmh)
            .field("maxKmh", r.maxKmh)
            .field("defaultKmh", r.defaultKmh)
            .endObject();
    }
    w.endArray();

    w.key("limits")
        .beginObject()
        .field("pxPerKm", PX_PER_KM)
        .field("mergeRadiusPx", MERGE_RADIUS)
        .field("edgeSnapRadiusPx", EDGE_SNAP_RADIUS)
        .field("minVehiclesPerStation", StationRegistry::MIN_VEHICLES)
        .field("maxVehiclesPerStation", StationRegistry::MAX_VEHICLES)
        .field("epsilon", EPS)
        .endObject();

    w.field("totalVehicles", stations_.totalCapacity());
    w.field("availableVehicles", stations_.totalAvailable());
    w.field("autoRtb", dispatchOptions_.autoRtb);
    w.field("rtbStrategy", rtbStrategyName(dispatchOptions_.rtbStrategy));

    w.key("analysis");
    writeAnalysis(w, amb::analyzeGraph(graph_));
    w.endObject();
}

void Engine::writePath(JsonWriter& w, const PathResult& p) const {
    w.field("reachable", p.reachable);
    w.field("timeMin", p.timeMin);
    w.field("minutes", p.timeMin);
    w.field("timeH", p.timeH);
    w.field("lengthKm", p.lengthKm);

    w.key("path").beginArray();
    for (int id : p.nodes) {
        const Node& n = graph_.node(id);
        w.beginObject().field("nodeId", id).field("label", n.label).field("x", n.x).field("y", n.y).endObject();
    }
    w.endArray();

    w.key("legs").beginArray();
    double cumulativeMin = 0.0;
    double cumulativeH = 0.0;
    for (std::size_t i = 0; i < p.edges.size(); ++i) {
        const Edge& e = graph_.edge(p.edges[i]);
        cumulativeMin += e.timeMin;
        cumulativeH += e.timeH;
        w.beginObject()
            .field("edgeId", e.id)
            .field("from", p.nodes[i])
            .field("to", p.nodes[i + 1])
            .field("type", static_cast<int>(e.type))
            .field("typeName", roadTypeName(e.type))
            .field("speedKmh", e.speedKmh)
            .field("lengthKm", e.lengthKm)
            .field("timeMin", e.timeMin)
            .field("timeH", e.timeH)
            .field("cumulativeMin", cumulativeMin)
            .field("cumulativeH", cumulativeH)
            .endObject();
    }
    w.endArray();
}

void Engine::writePlan(JsonWriter& w, const DispatchPlan& plan) const {
    w.field("strategy", strategyName(plan.strategy));
    w.field("rtbStrategy", rtbStrategyName(plan.rtbStrategy));
    w.field("autoRtb", plan.autoRtb);
    w.field("shortage", plan.shortage);
    w.field("hasWaitingQueue", plan.hasWaitingQueue);
    w.field("waitingCountAfterWave1", plan.waitingCountAfterWave1);
    w.field("wavesCount", plan.wavesCount);
    w.field("totalVictims", plan.totalVictims);
    w.field("wave1Dispatched", plan.wave1Dispatched);
    w.field("totalDispatched", plan.totalDispatched);
    w.field("totalUnserved", plan.totalUnserved);
    w.field("totalTimeMin", plan.totalTimeMin);
    w.field("maxWave1TimeMin", plan.maxWave1TimeMin);
    w.field("makespanMin", plan.makespanMin);
    w.field("totalTimeH", plan.totalTimeH);
    w.field("maxTimeH", plan.maxTimeH);
    w.field("maxMinutes", plan.maxWave1TimeMin);

    w.key("warnings").beginArray();
    for (const std::string& s : plan.warnings) w.value(s);
    w.endArray();

    w.key("accidents").beginArray();
    for (const AccidentOutcome& a : plan.accidents) {
        w.beginObject()
            .field("nodeId", a.nodeId)
            .field("label", graph_.node(a.nodeId).label)
            .field("victims", a.victims)
            .field("wave1Assigned", a.wave1Assigned)
            .field("waitingAfterWave1", a.waitingAfterWave1)
            .field("assigned", a.totalAssigned)
            .field("unserved", a.unserved)
            .endObject();
    }
    w.endArray();

    w.key("routes").beginArray();
    for (const VehicleRoute& r : plan.routes) {
        w.beginObject()
            .field("vehicleId", r.vehicleId)
            .field("vehicleIndex", r.vehicleIndex)
            .field("wave", r.wave)
            .field("stationNode", r.stationNode)
            .field("stationCode", r.stationCode)
            .field("stationName", r.stationName)
            .field("stationLabel", graph_.node(r.stationNode).label)
            .field("accidentNode", r.accidentNode)
            .field("accidentLabel", graph_.node(r.accidentNode).label)
            .field("returnStationNode", r.returnStationNode)
            .field("returnStationCode", r.returnStationCode)
            .field("returnStationLabel", graph_.node(r.returnStationNode).label)
            .field("dispatchTimeMin", r.dispatchTimeMin)
            .field("arrivalSceneMin", r.arrivalSceneMin)
            .field("onSceneMinutes", r.onSceneMinutes)
            .field("departSceneMin", r.departSceneMin)
            .field("arrivalBaseMin", r.arrivalBaseMin);
        writePath(w, r.path);
        w.key("returnRoute").beginObject();
        writePath(w, r.returnPath);
        w.endObject();
        w.endObject();
    }
    w.endArray();
}

void Engine::syncAfterGraphChange() {
    stations_.syncWithGraph(graph_);
    accidents_.erase(std::remove_if(accidents_.begin(), accidents_.end(),
                                    [this](const Accident& a) { return !graph_.hasNode(a.nodeId); }),
                     accidents_.end());
}

std::string Engine::getState() const {
    JsonWriter w;
    w.beginObject().field("ok", true).field("action", "getState");
    std::string out = w.str();
    JsonWriter s;
    writeState(s);
    out += ",\"state\":" + s.str() + "}";
    return out;
}

std::string Engine::clearAll() {
    return respond("clearAll", true, [this](JsonWriter&) {
        graph_.clear();
        stations_.clear();
        accidents_.clear();
    });
}

std::string Engine::loadDemo() {
    return respond("loadDemo", true, [this](JsonWriter& w) {
        graph_.clear();
        stations_.clear();
        accidents_.clear();

        // Mạng lưới mẫu tỷ lệ 60px = 1km, có đường cao tốc chéo tự tách giao điểm phẳng (I1..I4)
        const double pts[10][2] = {
            {120, 120}, {420, 100}, {740, 140},
            {100, 320}, {400, 340}, {760, 320},
            {140, 540}, {420, 560}, {720, 520},
            {580, 220}
        };
        std::vector<int> id;
        for (const auto& p : pts) id.push_back(graph_.addNode(p[0], p[1]));

        struct R { int a, b; RoadType t; };
        const std::vector<R> roads = {
            {0, 1, RoadType::Main},    {1, 2, RoadType::Main},
            {3, 4, RoadType::Local},   {4, 5, RoadType::Local},
            {6, 7, RoadType::Main},    {7, 8, RoadType::Main},
            {0, 3, RoadType::Local},   {3, 6, RoadType::Local},
            {1, 4, RoadType::Local},   {4, 7, RoadType::Local},
            {2, 5, RoadType::Highway}, {5, 8, RoadType::Highway},
            {1, 9, RoadType::Main},    {9, 5, RoadType::Main},
            {0, 7, RoadType::Highway}, {6, 2, RoadType::Highway}
        };

        int created = 0;
        for (const R& r : roads) {
            const AddRoadResult res = graph_.addRoad(id[static_cast<std::size_t>(r.a)],
                                                     id[static_cast<std::size_t>(r.b)], r.t);
            created += static_cast<int>(res.createdNodes.size());
        }

        // Đặt sẵn 2 trạm tối ưu (mỗi trạm 2 xe => 4 xe cứu thương) & 1 điểm bị thương 5 người để test đợt 2+
        const PlacementResult pl = amb::placeStations(graph_, 2, PlacementObjective::KCenter);
        for (int sid : pl.stationNodeIds) {
            stations_.addStation(graph_, sid, 2);
        }
        // Chọn một đỉnh không phải trạm để mô phỏng tai nạn 5 nạn nhân (4 xe đợt 1, 1 người chờ đợt 2)
        int accNode = id[0];
        for (int nid : id) {
            if (!stations_.has(nid)) {
                accNode = nid;
                break;
            }
        }
        accidents_.push_back({accNode, 5});

        w.field("intersectionsCreated", created);
        w.field("pxPerKm", PX_PER_KM);
    });
}

std::string Engine::analyzeGraphJson() const {
    return respond("analyzeGraph", false, [this](JsonWriter& w) {
        w.key("analysis");
        writeAnalysis(w, amb::analyzeGraph(graph_));
    });
}

std::string Engine::addNode(double x, double y) {
    return respond("addNode", true, [this, x, y](JsonWriter& w) {
        const int id = graph_.addNode(x, y);
        w.key("node");
        writeNode(w, id);
    });
}

std::string Engine::addNodeSmart(double x, double y, bool snapToEdge) {
    return respond("addNodeSmart", true, [this, x, y, snapToEdge](JsonWriter& w) {
        PlanarInsertOptions opts;
        if (!snapToEdge) opts.edgeSnapRadius = -1.0;
        const SmartNodeResult sr = insertNodeSmart(graph_, x, y, opts);
        w.field("createdNew", sr.createdNew)
            .field("snappedToEdge", sr.snappedToEdge)
            .field("mergedToExisting", sr.mergedToExisting)
            .field("splitEdgeId", sr.splitEdgeId);
        w.key("node");
        writeNode(w, sr.nodeId);
    });
}

std::string Engine::moveNode(int nodeId, double x, double y) {
    return respond("moveNode", true, [this, nodeId, x, y](JsonWriter& w) {
        graph_.moveNode(nodeId, x, y);
        w.key("node");
        writeNode(w, nodeId);
    });
}

std::string Engine::removeNode(int nodeId) {
    return respond("removeNode", true, [this, nodeId](JsonWriter& w) {
        const int removedEdges = static_cast<int>(graph_.incidentEdges(nodeId).size());
        const bool wasStation = stations_.has(nodeId);
        graph_.removeNode(nodeId);
        syncAfterGraphChange();
        w.field("removedNodeId", nodeId).field("removedEdgeCount", removedEdges).field("wasStation", wasStation);
    });
}

std::string Engine::addRoad(int u, int v, int roadType, double lengthKm, double speedKmh) {
    return respond("addRoad", true, [this, u, v, roadType, lengthKm, speedKmh](JsonWriter& w) {
        RoadType t;
        if (!roadTypeFromInt(roadType, t)) throw GraphError("Loại đường phải là 0 (nhánh), 1 (chính) hoặc 2 (cao tốc)");
        const AddRoadResult r = graph_.addRoad(u, v, t, lengthKm, speedKmh, MERGE_RADIUS);
        auto writeIds = [&w](const char* k, const std::vector<int>& ids) {
            w.key(k).beginArray();
            for (int id : ids) w.value(id);
            w.endArray();
        };
        writeIds("createdEdges", r.createdEdges);
        writeIds("createdNodes", r.createdNodes);
        writeIds("mergedNodes", r.mergedNodes);
        writeIds("removedEdges", r.removedEdges);
    });
}

std::string Engine::removeEdge(int edgeId) {
    return respond("removeEdge", true, [this, edgeId](JsonWriter& w) {
        graph_.removeEdge(edgeId);
        w.field("removedEdgeId", edgeId);
    });
}

std::string Engine::suggestLengthKm(int u, int v, double kmPerUnit) const {
    return respond("suggestLengthKm", false, [this, u, v, kmPerUnit](JsonWriter& w) {
        if (!(kmPerUnit > 0.0)) throw GraphError("kmPerUnit phải > 0");
        const double len = distance(graph_.node(u).pos(), graph_.node(v).pos());
        w.field("canvasLength", len).field("lengthKm", len * kmPerUnit);
    });
}

std::string Engine::shortestPath(int source, int target) const {
    return respond("shortestPath", false, [this, source, target](JsonWriter& w) {
        writePath(w, amb::shortestPath(graph_, source, target));
    });
}

std::string Engine::distanceMatrix() const {
    return respond("distanceMatrix", false, [this](JsonWriter& w) {
        const DistanceMatrix m = allPairsDijkstra(graph_);
        w.key("nodeIds").beginArray();
        for (int id : m.nodeIds) w.value(id);
        w.endArray();
        w.key("labels").beginArray();
        for (int id : m.nodeIds) w.value(graph_.node(id).label);
        w.endArray();
        w.key("timeMin").beginArray();
        for (const auto& row : m.timeMin) {
            w.beginArray();
            for (double t : row) w.value(t);
            w.endArray();
        }
        w.endArray();
    });
}

std::string Engine::placeStations(int k, int objective) {
    return respond("placeStations", true, [this, k, objective](JsonWriter& w) {
        if (objective != 0 && objective != 1) {
            throw GraphError("objective phải là 0 (k-center) hoặc 1 (k-median)");
        }
        const auto obj = static_cast<PlacementObjective>(objective);
        const PlacementResult r = amb::placeStations(graph_, k, obj);
        stations_.clear();
        for (int id : r.stationNodeIds) stations_.addStation(graph_, id, StationRegistry::DEFAULT_VEHICLES);
        w.field("objective", obj == PlacementObjective::KCenter ? "k-center" : "k-median");
        w.field("k", k);
        w.field("method", r.method);
        w.field("exact", r.exact);
        w.field("maxTimeMin", r.maxTimeMin);
        w.field("avgTimeMin", r.avgTimeMin);
        w.field("maxTimeH", r.maxTimeH);
        w.field("avgTimeH", r.avgTimeH);
        w.key("stationNodeIds").beginArray();
        for (int id : r.stationNodeIds) w.value(id);
        w.endArray();
        w.key("assignment").beginArray();
        for (std::size_t i = 0; i < r.nodeIds.size(); ++i) {
            w.beginObject().field("nodeId", r.nodeIds[i]);
            if (r.assignedStation[i] >= 0) w.field("stationNode", r.assignedStation[i]);
            else w.key("stationNode").null();
            w.endObject();
        }
        w.endArray();
    });
}

std::string Engine::addStation(int nodeId, int vehicles) {
    return respond("addStation", true, [this, nodeId, vehicles](JsonWriter& w) {
        stations_.addStation(graph_, nodeId, vehicles);
        const Station& s = stations_.get(nodeId);
        w.field("nodeId", nodeId).field("code", s.code()).field("name", s.name());
    });
}

std::string Engine::removeStation(int nodeId) {
    return respond("removeStation", true, [this, nodeId](JsonWriter& w) {
        stations_.removeStation(nodeId);
        w.field("nodeId", nodeId);
    });
}

std::string Engine::setStationVehicles(int nodeId, int vehicles) {
    return respond("setStationVehicles", true, [this, nodeId, vehicles](JsonWriter& w) {
        stations_.setVehicles(nodeId, vehicles);
        w.field("nodeId", nodeId).field("capacity", vehicles);
    });
}

std::string Engine::setAccident(int nodeId, int victims) {
    return respond("setAccident", true, [this, nodeId, victims](JsonWriter& w) {
        if (!graph_.hasNode(nodeId)) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
        if (victims < 1) throw GraphError("Số người bị thương phải >= 1");
        for (Accident& a : accidents_) {
            if (a.nodeId == nodeId) {
                a.victims = victims;
                w.field("updated", true);
                return;
            }
        }
        accidents_.push_back({nodeId, victims});
        w.field("updated", false);
    });
}

std::string Engine::removeAccident(int nodeId) {
    return respond("removeAccident", true, [this, nodeId](JsonWriter& w) {
        const auto before = accidents_.size();
        accidents_.erase(std::remove_if(accidents_.begin(), accidents_.end(),
                                        [nodeId](const Accident& a) { return a.nodeId == nodeId; }),
                         accidents_.end());
        if (accidents_.size() == before) throw GraphError("Điểm này không có người bị thương");
        w.field("nodeId", nodeId);
    });
}

std::string Engine::clearAccidents() {
    return respond("clearAccidents", true, [this](JsonWriter&) { accidents_.clear(); });
}

std::string Engine::setRtbOptions(bool autoRtb, int rtbStrategy) {
    return respond("setRtbOptions", true, [this, autoRtb, rtbStrategy](JsonWriter& w) {
        if (rtbStrategy != 0 && rtbStrategy != 1) {
            throw GraphError("rtbStrategy phải là 0 (Home Station) hoặc 1 (Nearest Station)");
        }
        dispatchOptions_.autoRtb = autoRtb;
        dispatchOptions_.rtbStrategy = static_cast<RtbStrategy>(rtbStrategy);
        w.field("autoRtb", dispatchOptions_.autoRtb);
        w.field("rtbStrategy", rtbStrategyName(dispatchOptions_.rtbStrategy));
    });
}

std::string Engine::runDispatch(int strategy, int rtbStrategy, bool autoRtb) {
    return respond("runDispatch", true, [this, strategy, rtbStrategy, autoRtb](JsonWriter& w) {
        if (strategy != 0 && strategy != 1) {
            throw GraphError("strategy phải là 0 (greedy) hoặc 1 (min-cost-flow)");
        }
        if (rtbStrategy != 0 && rtbStrategy != 1) {
            throw GraphError("rtbStrategy phải là 0 (home) hoặc 1 (nearest)");
        }
        dispatchOptions_.strategy = static_cast<DispatchStrategy>(strategy);
        dispatchOptions_.rtbStrategy = static_cast<RtbStrategy>(rtbStrategy);
        dispatchOptions_.autoRtb = autoRtb;

        const DispatchPlan plan = dispatch(graph_, stations_, accidents_, dispatchOptions_);
        writePlan(w, plan);
    });
}

std::string Engine::resetSimulation() {
    return respond("resetSimulation", true, [this](JsonWriter&) {
        stations_.resetAvailability();
        accidents_.clear();
    });
}

}  // namespace amb
#include "ambulance/engine.hpp"

#include <algorithm>

namespace amb {

std::string Engine::respond(const std::string& action, bool withState, const Body& body) const {
    JsonWriter result;
    try {
        result.beginObject();
        body(result);
        result.endObject();
    } catch (const std::exception& ex) {
        JsonWriter err;
        err.beginObject().field("ok", false).field("action", action).field("error", std::string(ex.what())).endObject();
        return err.str();
    }
    JsonWriter w;
    w.beginObject().field("ok", true).field("action", action);
    std::string out = w.str();
    out += ",\"result\":" + result.str();
    if (withState) {
        JsonWriter s;
        writeState(s);
        out += ",\"state\":" + s.str();
    }
    out += "}";
    return out;
}

void Engine::writeNode(JsonWriter& w, int nodeId) const {
    const Node& n = graph_.node(nodeId);
    int victims = 0;
    for (const Accident& a : accidents_) {
        if (a.nodeId == nodeId) victims = a.victims;
    }
    w.beginObject()
        .field("id", n.id)
        .field("label", n.label)
        .field("x", n.x)
        .field("y", n.y)
        .field("isIntersection", n.isIntersection)
        .field("isStation", stations_.has(nodeId))
        .field("accidentVictims", victims)
        .field("degree", static_cast<int>(graph_.incidentEdges(nodeId).size()))
        .endObject();
}

void Engine::writeEdge(JsonWriter& w, int edgeId) const {
    const Edge& e = graph_.edge(edgeId);
    w.beginObject()
        .field("id", e.id)
        .field("u", e.u)
        .field("v", e.v)
        .field("type", static_cast<int>(e.type))
        .field("typeName", roadTypeName(e.type))
        .field("typeLabelVi", roadTypeLabelVi(e.type))
        .field("color", roadTypeColor(e.type))
        .field("speedKmh", e.speedKmh)
        .field("lengthKm", e.lengthKm)
        .field("timeMin", e.timeMin)
        .field("minutes", e.timeMin)
        .field("timeH", e.timeH)
        .endObject();
}

void Engine::writeAnalysis(JsonWriter& w, const GraphAnalysis& a) const {
    w.beginObject()
        .field("vertexCount", a.vertexCount)
        .field("edgeCount", a.edgeCount)
        .field("connectedComponents", a.connectedComponents)
        .field("eulerFaces", a.eulerFaces)
        .field("isConnected", a.isConnected)
        .field("oddDegreeCount", a.oddDegreeCount)
        .field("minDegree", a.minDegree)
        .field("maxDegree", a.maxDegree)
        .field("avgDegree", a.avgDegree)
        .field("intersectionCount", a.intersectionCount)
        .field("planarInequalityOk", a.planarInequalityOk)
        .field("eulerStatus", a.eulerStatus)
        .field("eulerDescription", a.eulerDescription)
        .endObject();
}

void Engine::writeState(JsonWriter& w) const {
    w.beginObject();
    w.key("nodes").beginArray();
    for (int id : graph_.nodeIds()) writeNode(w, id);
    w.endArray();

    w.key("edges").beginArray();
    for (int id : graph_.edgeIds()) writeEdge(w, id);
    w.endArray();

    w.key("stations").beginArray();
    for (const Station& s : stations_.list()) {
        w.beginObject()
            .field("nodeId", s.nodeId)
            .field("number", s.number)
            .field("code", s.code())
            .field("name", s.name())
            .field("label", graph_.node(s.nodeId).label)
            .field("capacity", s.capacity)
            .field("available", s.available)
            .endObject();
    }
    w.endArray();

    w.key("accidents").beginArray();
    for (const Accident& a : accidents_) {
        w.beginObject()
            .field("nodeId", a.nodeId)
            .field("label", graph_.node(a.nodeId).label)
            .field("victims", a.victims)
            .endObject();
    }
    w.endArray();

    w.key("roadTypes").beginArray();
    for (int code = 0; code <= 2; ++code) {
        const auto t = static_cast<RoadType>(code);
        const SpeedRange r = speedRange(t);
        w.beginObject()
            .field("code", code)
            .field("name", roadTypeName(t))
            .field("labelVi", roadTypeLabelVi(t))
            .field("color", roadTypeColor(t))
            .field("minKmh", r.minKmh)
            .field("maxKmh", r.maxKmh)
            .field("defaultKmh", r.defaultKmh)
            .endObject();
    }
    w.endArray();

    w.key("limits")
        .beginObject()
        .field("pxPerKm", PX_PER_KM)
        .field("mergeRadiusPx", MERGE_RADIUS)
        .field("edgeSnapRadiusPx", EDGE_SNAP_RADIUS)
        .field("minVehiclesPerStation", StationRegistry::MIN_VEHICLES)
        .field("maxVehiclesPerStation", StationRegistry::MAX_VEHICLES)
        .field("epsilon", EPS)
        .endObject();

    w.field("totalVehicles", stations_.totalCapacity());
    w.field("availableVehicles", stations_.totalAvailable());
    w.field("autoRtb", dispatchOptions_.autoRtb);
    w.field("rtbStrategy", rtbStrategyName(dispatchOptions_.rtbStrategy));

    w.key("analysis");
    writeAnalysis(w, amb::analyzeGraph(graph_));
    w.endObject();
}

void Engine::writePath(JsonWriter& w, const PathResult& p) const {
    w.field("reachable", p.reachable);
    w.field("timeMin", p.timeMin);
    w.field("minutes", p.timeMin);
    w.field("timeH", p.timeH);
    w.field("lengthKm", p.lengthKm);

    w.key("path").beginArray();
    for (int id : p.nodes) {
        const Node& n = graph_.node(id);
        w.beginObject().field("nodeId", id).field("label", n.label).field("x", n.x).field("y", n.y).endObject();
    }
    w.endArray();

    w.key("legs").beginArray();
    double cumulativeMin = 0.0;
    double cumulativeH = 0.0;
    for (std::size_t i = 0; i < p.edges.size(); ++i) {
        const Edge& e = graph_.edge(p.edges[i]);
        cumulativeMin += e.timeMin;
        cumulativeH += e.timeH;
        w.beginObject()
            .field("edgeId", e.id)
            .field("from", p.nodes[i])
            .field("to", p.nodes[i + 1])
            .field("type", static_cast<int>(e.type))
            .field("typeName", roadTypeName(e.type))
            .field("speedKmh", e.speedKmh)
            .field("lengthKm", e.lengthKm)
            .field("timeMin", e.timeMin)
            .field("timeH", e.timeH)
            .field("cumulativeMin", cumulativeMin)
            .field("cumulativeH", cumulativeH)
            .endObject();
    }
    w.endArray();
}

void Engine::writePlan(JsonWriter& w, const DispatchPlan& plan) const {
    w.field("strategy", strategyName(plan.strategy));
    w.field("rtbStrategy", rtbStrategyName(plan.rtbStrategy));
    w.field("autoRtb", plan.autoRtb);
    w.field("shortage", plan.shortage);
    w.field("hasWaitingQueue", plan.hasWaitingQueue);
    w.field("waitingCountAfterWave1", plan.waitingCountAfterWave1);
    w.field("wavesCount", plan.wavesCount);
    w.field("totalVictims", plan.totalVictims);
    w.field("wave1Dispatched", plan.wave1Dispatched);
    w.field("totalDispatched", plan.totalDispatched);
    w.field("totalUnserved", plan.totalUnserved);
    w.field("totalTimeMin", plan.totalTimeMin);
    w.field("maxWave1TimeMin", plan.maxWave1TimeMin);
    w.field("makespanMin", plan.makespanMin);
    w.field("totalTimeH", plan.totalTimeH);
    w.field("maxTimeH", plan.maxTimeH);
    w.field("maxMinutes", plan.maxWave1TimeMin);

    w.key("warnings").beginArray();
    for (const std::string& s : plan.warnings) w.value(s);
    w.endArray();

    w.key("accidents").beginArray();
    for (const AccidentOutcome& a : plan.accidents) {
        w.beginObject()
            .field("nodeId", a.nodeId)
            .field("label", graph_.node(a.nodeId).label)
            .field("victims", a.victims)
            .field("wave1Assigned", a.wave1Assigned)
            .field("waitingAfterWave1", a.waitingAfterWave1)
            .field("assigned", a.totalAssigned)
            .field("unserved", a.unserved)
            .endObject();
    }
    w.endArray();

    w.key("routes").beginArray();
    for (const VehicleRoute& r : plan.routes) {
        w.beginObject()
            .field("vehicleId", r.vehicleId)
            .field("vehicleIndex", r.vehicleIndex)
            .field("wave", r.wave)
            .field("stationNode", r.stationNode)
            .field("stationCode", r.stationCode)
            .field("stationName", r.stationName)
            .field("stationLabel", graph_.node(r.stationNode).label)
            .field("accidentNode", r.accidentNode)
            .field("accidentLabel", graph_.node(r.accidentNode).label)
            .field("returnStationNode", r.returnStationNode)
            .field("returnStationCode", r.returnStationCode)
            .field("returnStationLabel", graph_.node(r.returnStationNode).label)
            .field("dispatchTimeMin", r.dispatchTimeMin)
            .field("arrivalSceneMin", r.arrivalSceneMin)
            .field("onSceneMinutes", r.onSceneMinutes)
            .field("departSceneMin", r.departSceneMin)
            .field("arrivalBaseMin", r.arrivalBaseMin);
        writePath(w, r.path);
        w.key("returnRoute").beginObject();
        writePath(w, r.returnPath);
        w.endObject();
        w.endObject();
    }
    w.endArray();
}

void Engine::syncAfterGraphChange() {
    stations_.syncWithGraph(graph_);
    accidents_.erase(std::remove_if(accidents_.begin(), accidents_.end(),
                                    [this](const Accident& a) { return !graph_.hasNode(a.nodeId); }),
                     accidents_.end());
}

std::string Engine::getState() const {
    JsonWriter w;
    w.beginObject().field("ok", true).field("action", "getState");
    std::string out = w.str();
    JsonWriter s;
    writeState(s);
    out += ",\"state\":" + s.str() + "}";
    return out;
}

std::string Engine::clearAll() {
    return respond("clearAll", true, [this](JsonWriter&) {
        graph_.clear();
        stations_.clear();
        accidents_.clear();
    });
}

std::string Engine::loadDemo() {
    return respond("loadDemo", true, [this](JsonWriter& w) {
        graph_.clear();
        stations_.clear();
        accidents_.clear();

        const double pts[10][2] = {
            {120, 120}, {420, 100}, {740, 140},
            {100, 320}, {400, 340}, {760, 320},
            {140, 540}, {420, 560}, {720, 520},
            {580, 220}
        };
        std::vector<int> id;
        for (const auto& p : pts) id.push_back(graph_.addNode(p[0], p[1]));

        struct R { int a, b; RoadType t; };
        const std::vector<R> roads = {
            {0, 1, RoadType::Main},    {1, 2, RoadType::Main},
            {3, 4, RoadType::Local},   {4, 5, RoadType::Local},
            {6, 7, RoadType::Main},    {7, 8, RoadType::Main},
            {0, 3, RoadType::Local},   {3, 6, RoadType::Local},
            {1, 4, RoadType::Local},   {4, 7, RoadType::Local},
            {2, 5, RoadType::Highway}, {5, 8, RoadType::Highway},
            {1, 9, RoadType::Main},    {9, 5, RoadType::Main},
            {0, 7, RoadType::Highway}, {6, 2, RoadType::Highway}
        };

        int created = 0;
        for (const R& r : roads) {
            const AddRoadResult res = graph_.addRoad(id[static_cast<std::size_t>(r.a)],
                                                     id[static_cast<std::size_t>(r.b)], r.t);
            created += static_cast<int>(res.createdNodes.size());
        }

        const PlacementResult pl = amb::placeStations(graph_, 2, PlacementObjective::KCenter);
        for (int sid : pl.stationNodeIds) {
            stations_.addStation(graph_, sid, 2);
        }
        int accNode = id[0];
        for (int nid : id) {
            if (!stations_.has(nid)) {
                accNode = nid;
                break;
            }
        }
        accidents_.push_back({accNode, 5});

        w.field("intersectionsCreated", created);
        w.field("pxPerKm", PX_PER_KM);
    });
}

std::string Engine::analyzeGraphJson() const {
    return respond("analyzeGraph", false, [this](JsonWriter& w) {
        w.key("analysis");
        writeAnalysis(w, amb::analyzeGraph(graph_));
    });
}

std::string Engine::addNode(double x, double y) {
    return respond("addNode", true, [this, x, y](JsonWriter& w) {
        const int id = graph_.addNode(x, y);
        w.key("node");
        writeNode(w, id);
    });
}

std::string Engine::addNodeSmart(double x, double y, bool snapToEdge) {
    return respond("addNodeSmart", true, [this, x, y, snapToEdge](JsonWriter& w) {
        PlanarInsertOptions opts;
        if (!snapToEdge) opts.edgeSnapRadius = -1.0;
        const SmartNodeResult sr = insertNodeSmart(graph_, x, y, opts);
        w.field("createdNew", sr.createdNew)
            .field("snappedToEdge", sr.snappedToEdge)
            .field("mergedToExisting", sr.mergedToExisting)
            .field("splitEdgeId", sr.splitEdgeId);
        w.key("node");
        writeNode(w, sr.nodeId);
    });
}

std::string Engine::moveNode(int nodeId, double x, double y) {
    return respond("moveNode", true, [this, nodeId, x, y](JsonWriter& w) {
        graph_.moveNode(nodeId, x, y);
        w.key("node");
        writeNode(w, nodeId);
    });
}

std::string Engine::removeNode(int nodeId) {
    return respond("removeNode", true, [this, nodeId](JsonWriter& w) {
        const int removedEdges = static_cast<int>(graph_.incidentEdges(nodeId).size());
        const bool wasStation = stations_.has(nodeId);
        graph_.removeNode(nodeId);
        syncAfterGraphChange();
        w.field("removedNodeId", nodeId).field("removedEdgeCount", removedEdges).field("wasStation", wasStation);
    });
}

std::string Engine::addRoad(int u, int v, int roadType, double lengthKm, double speedKmh) {
    return respond("addRoad", true, [this, u, v, roadType, lengthKm, speedKmh](JsonWriter& w) {
        RoadType t;
        if (!roadTypeFromInt(roadType, t)) throw GraphError("Loại đường phải là 0 (nhánh), 1 (chính) hoặc 2 (cao tốc)");
        const AddRoadResult r = graph_.addRoad(u, v, t, lengthKm, speedKmh, MERGE_RADIUS);
        auto writeIds = [&w](const char* k, const std::vector<int>& ids) {
            w.key(k).beginArray();
            for (int id : ids) w.value(id);
            w.endArray();
        };
        writeIds("createdEdges", r.createdEdges);
        writeIds("createdNodes", r.createdNodes);
        writeIds("mergedNodes", r.mergedNodes);
        writeIds("removedEdges", r.removedEdges);
    });
}

std::string Engine::removeEdge(int edgeId) {
    return respond("removeEdge", true, [this, edgeId](JsonWriter& w) {
        graph_.removeEdge(edgeId);
        w.field("removedEdgeId", edgeId);
    });
}

std::string Engine::suggestLengthKm(int u, int v, double kmPerUnit) const {
    return respond("suggestLengthKm", false, [this, u, v, kmPerUnit](JsonWriter& w) {
        if (!(kmPerUnit > 0.0)) throw GraphError("kmPerUnit phải > 0");
        const double len = distance(graph_.node(u).pos(), graph_.node(v).pos());
        w.field("canvasLength", len).field("lengthKm", len * kmPerUnit);
    });
}

std::string Engine::shortestPath(int source, int target) const {
    return respond("shortestPath", false, [this, source, target](JsonWriter& w) {
        writePath(w, amb::shortestPath(graph_, source, target));
    });
}

std::string Engine::distanceMatrix() const {
    return respond("distanceMatrix", false, [this](JsonWriter& w) {
        const DistanceMatrix m = allPairsDijkstra(graph_);
        w.key("nodeIds").beginArray();
        for (int id : m.nodeIds) w.value(id);
        w.endArray();
        w.key("labels").beginArray();
        for (int id : m.nodeIds) w.value(graph_.node(id).label);
        w.endArray();
        w.key("timeMin").beginArray();
        for (const auto& row : m.timeMin) {
            w.beginArray();
            for (double t : row) w.value(t);
            w.endArray();
        }
        w.endArray();
    });
}

std::string Engine::placeStations(int k, int objective) {
    return respond("placeStations", true, [this, k, objective](JsonWriter& w) {
        if (objective != 0 && objective != 1) {
            throw GraphError("objective phải là 0 (k-center) hoặc 1 (k-median)");
        }
        const auto obj = static_cast<PlacementObjective>(objective);
        const PlacementResult r = amb::placeStations(graph_, k, obj);
        stations_.clear();
        for (int id : r.stationNodeIds) stations_.addStation(graph_, id, StationRegistry::DEFAULT_VEHICLES);
        w.field("objective", obj == PlacementObjective::KCenter ? "k-center" : "k-median");
        w.field("k", k);
        w.field("method", r.method);
        w.field("exact", r.exact);
        w.field("maxTimeMin", r.maxTimeMin);
        w.field("avgTimeMin", r.avgTimeMin);
        w.field("maxTimeH", r.maxTimeH);
        w.field("avgTimeH", r.avgTimeH);
        w.key("stationNodeIds").beginArray();
        for (int id : r.stationNodeIds) w.value(id);
        w.endArray();
        w.key("assignment").beginArray();
        for (std::size_t i = 0; i < r.nodeIds.size(); ++i) {
            w.beginObject().field("nodeId", r.nodeIds[i]);
            if (r.assignedStation[i] >= 0) w.field("stationNode", r.assignedStation[i]);
            else w.key("stationNode").null();
            w.endObject();
        }
        w.endArray();
    });
}

std::string Engine::addStation(int nodeId, int vehicles) {
    return respond("addStation", true, [this, nodeId, vehicles](JsonWriter& w) {
        stations_.addStation(graph_, nodeId, vehicles);
        const Station& s = stations_.get(nodeId);
        w.field("nodeId", nodeId).field("code", s.code()).field("name", s.name());
    });
}

std::string Engine::removeStation(int nodeId) {
    return respond("removeStation", true, [this, nodeId](JsonWriter& w) {
        stations_.removeStation(nodeId);
        w.field("nodeId", nodeId);
    });
}

std::string Engine::setStationVehicles(int nodeId, int vehicles) {
    return respond("setStationVehicles", true, [this, nodeId, vehicles](JsonWriter& w) {
        stations_.setVehicles(nodeId, vehicles);
        w.field("nodeId", nodeId).field("capacity", vehicles);
    });
}

std::string Engine::setAccident(int nodeId, int victims) {
    return respond("setAccident", true, [this, nodeId, victims](JsonWriter& w) {
        if (!graph_.hasNode(nodeId)) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
        if (victims < 1) throw GraphError("Số người bị thương phải >= 1");
        for (Accident& a : accidents_) {
            if (a.nodeId == nodeId) {
                a.victims = victims;
                w.field("updated", true);
                return;
            }
        }
        accidents_.push_back({nodeId, victims});
        w.field("updated", false);
    });
}

std::string Engine::removeAccident(int nodeId) {
    return respond("removeAccident", true, [this, nodeId](JsonWriter& w) {
        const auto before = accidents_.size();
        accidents_.erase(std::remove_if(accidents_.begin(), accidents_.end(),
                                        [nodeId](const Accident& a) { return a.nodeId == nodeId; }),
                         accidents_.end());
        if (accidents_.size() == before) throw GraphError("Điểm này không có người bị thương");
        w.field("nodeId", nodeId);
    });
}

std::string Engine::clearAccidents() {
    return respond("clearAccidents", true, [this](JsonWriter&) { accidents_.clear(); });
}

std::string Engine::setRtbOptions(bool autoRtb, int rtbStrategy) {
    return respond("setRtbOptions", true, [this, autoRtb, rtbStrategy](JsonWriter& w) {
        if (rtbStrategy != 0 && rtbStrategy != 1) {
            throw GraphError("rtbStrategy phải là 0 (Home Station) hoặc 1 (Nearest Station)");
        }
        dispatchOptions_.autoRtb = autoRtb;
        dispatchOptions_.rtbStrategy = static_cast<RtbStrategy>(rtbStrategy);
        w.field("autoRtb", dispatchOptions_.autoRtb);
        w.field("rtbStrategy", rtbStrategyName(dispatchOptions_.rtbStrategy));
    });
}

std::string Engine::runDispatch(int strategy, int rtbStrategy, bool autoRtb) {
    return respond("runDispatch", true, [this, strategy, rtbStrategy, autoRtb](JsonWriter& w) {
        if (strategy != 0 && strategy != 1) {
            throw GraphError("strategy phải là 0 (greedy) hoặc 1 (min-cost-flow)");
        }
        if (rtbStrategy != 0 && rtbStrategy != 1) {
            throw GraphError("rtbStrategy phải là 0 (home) hoặc 1 (nearest)");
        }
        dispatchOptions_.strategy = static_cast<DispatchStrategy>(strategy);
        dispatchOptions_.rtbStrategy = static_cast<RtbStrategy>(rtbStrategy);
        dispatchOptions_.autoRtb = autoRtb;

        const DispatchPlan plan = dispatch(graph_, stations_, accidents_, dispatchOptions_);
        writePlan(w, plan);
    });
}

std::string Engine::resetSimulation() {
    return respond("resetSimulation", true, [this](JsonWriter&) {
        stations_.resetAvailability();
        accidents_.clear();
    });
}

}  // namespace amb

