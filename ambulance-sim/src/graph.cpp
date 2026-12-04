#include "ambulance/graph.hpp"
#include "ambulance/planar_insert.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace amb {

std::string excelStyleLabel(int index) {
    std::string s;
    int n = index + 1;
    while (n > 0) {
        const int r = (n - 1) % 26;
        s.push_back(static_cast<char>('A' + r));
        n = (n - 1) / 26;
    }
    std::reverse(s.begin(), s.end());
    return s;
}

std::string Graph::nextAutoLabel() {
    while (true) {
        std::string label = excelStyleLabel(autoLabelCounter_++);
        if (label == "I") continue;  // Tránh nhầm với giao lộ I1, I2, ...
        bool used = false;
        for (const auto& kv : nodes_) {
            if (kv.second.label == label) {
                used = true;
                break;
            }
        }
        if (!used) return label;
    }
}

std::string Graph::nextIntersectionLabel() {
    return "I" + std::to_string(++intersectionCounter_);
}

void Graph::recomputeEdgeMetrics(Edge& e) {
    e.timeMin = travelTimeMinutes(e.lengthKm, e.speedKmh);
    e.timeH = travelTimeHours(e.lengthKm, e.speedKmh);
}

int Graph::addNode(double x, double y) {
    return addNode(x, y, nextAutoLabel(), false);
}

int Graph::addNode(double x, double y, const std::string& label, bool isIntersection) {
    if (!std::isfinite(x) || !std::isfinite(y)) throw GraphError("Tọa độ điểm không hợp lệ");
    const Point p{x, y};
    for (const auto& kv : nodes_) {
        if (samePoint(kv.second.pos(), p)) {
            throw GraphError("Đã có điểm '" + kv.second.label + "' tại vị trí này");
        }
    }
    Node n;
    n.id = nextNodeId_++;
    n.label = label;
    n.x = x;
    n.y = y;
    n.isIntersection = isIntersection;
    nodes_[n.id] = n;
    adj_[n.id];
    return n.id;
}

void Graph::moveNode(int nodeId, double x, double y) {
    if (!hasNode(nodeId)) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    if (!std::isfinite(x) || !std::isfinite(y)) throw GraphError("Tọa độ điểm không hợp lệ");
    const Point p{x, y};
    for (const auto& kv : nodes_) {
        if (kv.first != nodeId && samePoint(kv.second.pos(), p)) {
            throw GraphError("Trùng tọa độ với điểm '" + kv.second.label + "'");
        }
    }
    Node& n = nodes_.at(nodeId);
    n.x = x;
    n.y = y;
    // Cập nhật lại độ dài km (theo 60px = 1km) và trọng số thời gian cho các cạnh kề
    for (int eid : adj_.at(nodeId)) {
        Edge& e = edges_.at(eid);
        const double distPx = distance(nodes_.at(e.u).pos(), nodes_.at(e.v).pos());
        e.lengthKm = std::max(1e-6, pixelsToKm(distPx));
        recomputeEdgeMetrics(e);
    }
}

// Xóa đỉnh và toàn bộ cạnh kề. Độ phức tạp O(deg(v) * log E).
void Graph::removeNode(int nodeId) {
    if (!hasNode(nodeId)) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    const std::set<int> incident = adj_.at(nodeId);
    for (int e : incident) removeEdge(e);
    adj_.erase(nodeId);
    nodes_.erase(nodeId);
}

int Graph::addEdge(int u, int v, RoadType type, double lengthKm, double speedKmh) {
    if (!hasNode(u) || !hasNode(v)) throw GraphError("Điểm đầu/cuối của cạnh không tồn tại");
    if (u == v) throw GraphError("Không thể nối một điểm với chính nó");
    double resolvedLen = lengthKm;
    if (resolvedLen <= 0.0) {
        resolvedLen = pixelsToKm(distance(node(u).pos(), node(v).pos()));
    }
    if (!std::isfinite(resolvedLen) || resolvedLen <= 0.0) {
        throw GraphError("Quãng đường s phải là số dương (km)");
    }
    const double speed = resolveSpeed(type, speedKmh);
    if (findEdge(u, v) != -1) {
        throw GraphError("Đã có đường nối " + node(u).label + " - " + node(v).label);
    }
    Edge e;
    e.id = nextEdgeId_++;
    e.u = u;
    e.v = v;
    e.type = type;
    e.speedKmh = speed;
    e.lengthKm = resolvedLen;
    recomputeEdgeMetrics(e);
    edges_[e.id] = e;
    adj_[u].insert(e.id);
    adj_[v].insert(e.id);
    return e.id;
}

void Graph::setEdgeRoadType(int edgeId, RoadType type, double speedKmh) {
    auto it = edges_.find(edgeId);
    if (it == edges_.end()) throw GraphError("Không tồn tại cạnh có id " + std::to_string(edgeId));
    const double speed = resolveSpeed(type, speedKmh);
    it->second.type = type;
    it->second.speedKmh = speed;
    recomputeEdgeMetrics(it->second);
}

void Graph::removeEdge(int edgeId) {
    auto it = edges_.find(edgeId);
    if (it == edges_.end()) throw GraphError("Không tồn tại cạnh có id " + std::to_string(edgeId));
    adj_[it->second.u].erase(edgeId);
    adj_[it->second.v].erase(edgeId);
    edges_.erase(it);
}

std::pair<int, int> Graph::splitEdgeAt(int edgeId, int nodeId) {
    const Edge e = edge(edgeId);
    if (nodeId == e.u || nodeId == e.v) {
        return {edgeId, -1};
    }
    const Point c = node(e.u).pos();
    const Point d = node(e.v).pos();
    const Point x = node(nodeId).pos();
    const double lenCX = distance(c, x);
    const double lenXD = distance(x, d);
    const double sumLen = lenCX + lenXD;
    const double ratio = sumLen > EPS ? (lenCX / sumLen) : 0.5;
    const double s1 = std::max(1e-6, e.lengthKm * ratio);
    const double s2 = std::max(1e-6, e.lengthKm - s1);
    removeEdge(edgeId);

    int e1 = findEdge(e.u, nodeId);
    if (e1 == -1) e1 = addEdge(e.u, nodeId, e.type, s1, e.speedKmh);

    int e2 = findEdge(nodeId, e.v);
    if (e2 == -1) e2 = addEdge(nodeId, e.v, e.type, s2, e.speedKmh);

    return {e1, e2};
}

AddRoadResult Graph::addRoad(int a, int b, RoadType type, double lengthKm, double speedKmh, double mergeRadius) {
    PlanarInsertOptions opts;
    opts.mergeRadius = mergeRadius;
    return planarInsertRoad(*this, a, b, type, lengthKm, speedKmh, opts);
}

bool Graph::hasNode(int nodeId) const { return nodes_.count(nodeId) > 0; }
bool Graph::hasEdge(int edgeId) const { return edges_.count(edgeId) > 0; }

const Node& Graph::node(int nodeId) const {
    auto it = nodes_.find(nodeId);
    if (it == nodes_.end()) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    return it->second;
}

const Edge& Graph::edge(int edgeId) const {
    auto it = edges_.find(edgeId);
    if (it == edges_.end()) throw GraphError("Không tồn tại cạnh có id " + std::to_string(edgeId));
    return it->second;
}

int Graph::findEdge(int u, int v) const {
    auto it = adj_.find(u);
    if (it == adj_.end()) return -1;
    for (int e : it->second) {
        if (edges_.at(e).other(u) == v) return e;
    }
    return -1;
}

const std::set<int>& Graph::incidentEdges(int nodeId) const {
    auto it = adj_.find(nodeId);
    if (it == adj_.end()) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    return it->second;
}

int Graph::findNodeNear(double x, double y, double radius) const {
    const Point p{x, y};
    int bestId = -1;
    double bestDist = radius;
    for (const auto& kv : nodes_) {
        const double d = distance(kv.second.pos(), p);
        if (d <= bestDist) {
            bestDist = d;
            bestId = kv.first;
        }
    }
    return bestId;
}

int Graph::findNearestEdge(double x, double y, double maxDist, Point* projPointOut) const {
    const Point p{x, y};
    int bestId = -1;
    double bestDist = maxDist;
    Point bestProj{};
    for (const auto& kv : edges_) {
        const Edge& e = kv.second;
        const Point a = nodes_.at(e.u).pos();
        const Point b = nodes_.at(e.v).pos();
        const SegmentProjection proj = projectPointOnSegment(a, b, p);
        if (proj.lambda > 1e-6 && proj.lambda < 1.0 - 1e-6 && proj.distance <= bestDist) {
            bestDist = proj.distance;
            bestId = e.id;
            bestProj = proj.point;
        }
    }
    if (bestId != -1 && projPointOut != nullptr) {
        *projPointOut = bestProj;
    }
    return bestId;
}

std::vector<int> Graph::nodeIds() const {
    std::vector<int> ids;
    ids.reserve(nodes_.size());
    for (const auto& kv : nodes_) ids.push_back(kv.first);
    return ids;
}

std::vector<int> Graph::edgeIds() const {
    std::vector<int> ids;
    ids.reserve(edges_.size());
    for (const auto& kv : edges_) ids.push_back(kv.first);
    return ids;
}

bool Graph::checkInvariants(std::string* why) const {
    auto fail = [why](const std::string& msg) {
        if (why != nullptr) *why = msg;
        return false;
    };
    if (adj_.size() != nodes_.size()) return fail("adj_ và nodes_ lệch kích thước");
    std::set<std::pair<int, int>> seenPairs;
    for (const auto& kv : edges_) {
        const Edge& e = kv.second;
        if (e.id != kv.first) return fail("id cạnh không khớp khóa");
        if (!hasNode(e.u) || !hasNode(e.v)) return fail("cạnh mồ côi " + std::to_string(e.id));
        if (e.u == e.v) return fail("khuyên tại cạnh " + std::to_string(e.id));
        if (!adj_.at(e.u).count(e.id) || !adj_.at(e.v).count(e.id)) {
            return fail("cạnh " + std::to_string(e.id) + " thiếu trong danh sách kề");
        }
        const auto key = std::make_pair(std::min(e.u, e.v), std::max(e.u, e.v));
        if (!seenPairs.insert(key).second) return fail("cạnh song song " + std::to_string(e.id));
        if (!(e.lengthKm > 0.0) || !(e.timeMin > 0.0) || !(e.timeH > 0.0)) {
            return fail("trọng số không dương");
        }
        const double expectedMin = travelTimeMinutes(e.lengthKm, e.speedKmh);
        if (std::fabs(e.timeMin - expectedMin) > 1e-9) return fail("timeMin != s / v * 60");
    }
    for (const auto& kv : adj_) {
        if (!hasNode(kv.first)) return fail("adj_ chứa đỉnh không tồn tại");
        for (int e : kv.second) {
            auto it = edges_.find(e);
            if (it == edges_.end()) return fail("adj_ trỏ tới cạnh đã xóa");
            if (it->second.u != kv.first && it->second.v != kv.first) {
                return fail("adj_ chứa cạnh không kề");
            }
        }
    }
    return true;
}

void Graph::clear() {
    nodes_.clear();
    edges_.clear();
    adj_.clear();
    nextNodeId_ = 0;
    nextEdgeId_ = 0;
    autoLabelCounter_ = 0;
    intersectionCounter_ = 0;
}

}  // namespace amb
#include "ambulance/graph.hpp"
#include "ambulance/planar_insert.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace amb {

std::string excelStyleLabel(int index) {
    std::string s;
    int n = index + 1;
    while (n > 0) {
        const int r = (n - 1) % 26;
        s.push_back(static_cast<char>('A' + r));
        n = (n - 1) / 26;
    }
    std::reverse(s.begin(), s.end());
    return s;
}

std::string Graph::nextAutoLabel() {
    while (true) {
        std::string label = excelStyleLabel(autoLabelCounter_++);
        if (label == "I") continue;
        bool used = false;
        for (const auto& kv : nodes_) {
            if (kv.second.label == label) {
                used = true;
                break;
            }
        }
        if (!used) return label;
    }
}

std::string Graph::nextIntersectionLabel() {
    return "I" + std::to_string(++intersectionCounter_);
}

void Graph::recomputeEdgeMetrics(Edge& e) {
    e.timeMin = travelTimeMinutes(e.lengthKm, e.speedKmh);
    e.timeH = travelTimeHours(e.lengthKm, e.speedKmh);
}

int Graph::addNode(double x, double y) {
    return addNode(x, y, nextAutoLabel(), false);
}

int Graph::addNode(double x, double y, const std::string& label, bool isIntersection) {
    if (!std::isfinite(x) || !std::isfinite(y)) throw GraphError("Tọa độ điểm không hợp lệ");
    const Point p{x, y};
    for (const auto& kv : nodes_) {
        if (samePoint(kv.second.pos(), p)) {
            throw GraphError("Đã có điểm '" + kv.second.label + "' tại vị trí này");
        }
    }
    Node n;
    n.id = nextNodeId_++;
    n.label = label;
    n.x = x;
    n.y = y;
    n.isIntersection = isIntersection;
    nodes_[n.id] = n;
    adj_[n.id];
    return n.id;
}

void Graph::moveNode(int nodeId, double x, double y) {
    if (!hasNode(nodeId)) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    if (!std::isfinite(x) || !std::isfinite(y)) throw GraphError("Tọa độ điểm không hợp lệ");
    const Point p{x, y};
    for (const auto& kv : nodes_) {
        if (kv.first != nodeId && samePoint(kv.second.pos(), p)) {
            throw GraphError("Trùng tọa độ với điểm '" + kv.second.label + "'");
        }
    }
    Node& n = nodes_.at(nodeId);
    n.x = x;
    n.y = y;
    for (int eid : adj_.at(nodeId)) {
        Edge& e = edges_.at(eid);
        const double distPx = distance(nodes_.at(e.u).pos(), nodes_.at(e.v).pos());
        e.lengthKm = std::max(1e-6, pixelsToKm(distPx));
        recomputeEdgeMetrics(e);
    }
}

void Graph::removeNode(int nodeId) {
    if (!hasNode(nodeId)) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    const std::set<int> incident = adj_.at(nodeId);
    for (int e : incident) removeEdge(e);
    adj_.erase(nodeId);
    nodes_.erase(nodeId);
}

int Graph::addEdge(int u, int v, RoadType type, double lengthKm, double speedKmh) {
    if (!hasNode(u) || !hasNode(v)) throw GraphError("Điểm đầu/cuối của cạnh không tồn tại");
    if (u == v) throw GraphError("Không thể nối một điểm với chính nó");
    double resolvedLen = lengthKm;
    if (resolvedLen <= 0.0) {
        resolvedLen = pixelsToKm(distance(node(u).pos(), node(v).pos()));
    }
    if (!std::isfinite(resolvedLen) || resolvedLen <= 0.0) {
        throw GraphError("Quãng đường s phải là số dương (km)");
    }
    const double speed = resolveSpeed(type, speedKmh);
    if (findEdge(u, v) != -1) {
        throw GraphError("Đã có đường nối " + node(u).label + " - " + node(v).label);
    }
    Edge e;
    e.id = nextEdgeId_++;
    e.u = u;
    e.v = v;
    e.type = type;
    e.speedKmh = speed;
    e.lengthKm = resolvedLen;
    recomputeEdgeMetrics(e);
    edges_[e.id] = e;
    adj_[u].insert(e.id);
    adj_[v].insert(e.id);
    return e.id;
}

void Graph::setEdgeRoadType(int edgeId, RoadType type, double speedKmh) {
    auto it = edges_.find(edgeId);
    if (it == edges_.end()) throw GraphError("Không tồn tại cạnh có id " + std::to_string(edgeId));
    const double speed = resolveSpeed(type, speedKmh);
    it->second.type = type;
    it->second.speedKmh = speed;
    recomputeEdgeMetrics(it->second);
}

void Graph::removeEdge(int edgeId) {
    auto it = edges_.find(edgeId);
    if (it == edges_.end()) throw GraphError("Không tồn tại cạnh có id " + std::to_string(edgeId));
    adj_[it->second.u].erase(edgeId);
    adj_[it->second.v].erase(edgeId);
    edges_.erase(it);
}

std::pair<int, int> Graph::splitEdgeAt(int edgeId, int nodeId) {
    const Edge e = edge(edgeId);
    if (nodeId == e.u || nodeId == e.v) {
        return {edgeId, -1};
    }
    const Point c = node(e.u).pos();
    const Point d = node(e.v).pos();
    const Point x = node(nodeId).pos();
    const double lenCX = distance(c, x);
    const double lenXD = distance(x, d);
    const double sumLen = lenCX + lenXD;
    const double ratio = sumLen > EPS ? (lenCX / sumLen) : 0.5;
    const double s1 = std::max(1e-6, e.lengthKm * ratio);
    const double s2 = std::max(1e-6, e.lengthKm - s1);
    removeEdge(edgeId);

    int e1 = findEdge(e.u, nodeId);
    if (e1 == -1) e1 = addEdge(e.u, nodeId, e.type, s1, e.speedKmh);

    int e2 = findEdge(nodeId, e.v);
    if (e2 == -1) e2 = addEdge(nodeId, e.v, e.type, s2, e.speedKmh);

    return {e1, e2};
}

AddRoadResult Graph::addRoad(int a, int b, RoadType type, double lengthKm, double speedKmh, double mergeRadius) {
    PlanarInsertOptions opts;
    opts.mergeRadius = mergeRadius;
    return planarInsertRoad(*this, a, b, type, lengthKm, speedKmh, opts);
}

bool Graph::hasNode(int nodeId) const { return nodes_.count(nodeId) > 0; }
bool Graph::hasEdge(int edgeId) const { return edges_.count(edgeId) > 0; }

const Node& Graph::node(int nodeId) const {
    auto it = nodes_.find(nodeId);
    if (it == nodes_.end()) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    return it->second;
}

const Edge& Graph::edge(int edgeId) const {
    auto it = edges_.find(edgeId);
    if (it == edges_.end()) throw GraphError("Không tồn tại cạnh có id " + std::to_string(edgeId));
    return it->second;
}

int Graph::findEdge(int u, int v) const {
    auto it = adj_.find(u);
    if (it == adj_.end()) return -1;
    for (int e : it->second) {
        if (edges_.at(e).other(u) == v) return e;
    }
    return -1;
}

const std::set<int>& Graph::incidentEdges(int nodeId) const {
    auto it = adj_.find(nodeId);
    if (it == adj_.end()) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    return it->second;
}

int Graph::findNodeNear(double x, double y, double radius) const {
    const Point p{x, y};
    int bestId = -1;
    double bestDist = radius;
    for (const auto& kv : nodes_) {
        const double d = distance(kv.second.pos(), p);
        if (d <= bestDist) {
            bestDist = d;
            bestId = kv.first;
        }
    }
    return bestId;
}

int Graph::findNearestEdge(double x, double y, double maxDist, Point* projPointOut) const {
    const Point p{x, y};
    int bestId = -1;
    double bestDist = maxDist;
    Point bestProj{};
    for (const auto& kv : edges_) {
        const Edge& e = kv.second;
        const Point a = nodes_.at(e.u).pos();
        const Point b = nodes_.at(e.v).pos();
        const SegmentProjection proj = projectPointOnSegment(a, b, p);
        if (proj.lambda > 1e-6 && proj.lambda < 1.0 - 1e-6 && proj.distance <= bestDist) {
            bestDist = proj.distance;
            bestId = e.id;
            bestProj = proj.point;
        }
    }
    if (bestId != -1 && projPointOut != nullptr) {
        *projPointOut = bestProj;
    }
    return bestId;
}

std::vector<int> Graph::nodeIds() const {
    std::vector<int> ids;
    ids.reserve(nodes_.size());
    for (const auto& kv : nodes_) ids.push_back(kv.first);
    return ids;
}

std::vector<int> Graph::edgeIds() const {
    std::vector<int> ids;
    ids.reserve(edges_.size());
    for (const auto& kv : edges_) ids.push_back(kv.first);
    return ids;
}

bool Graph::checkInvariants(std::string* why) const {
    auto fail = [why](const std::string& msg) {
        if (why != nullptr) *why = msg;
        return false;
    };
    if (adj_.size() != nodes_.size()) return fail("adj_ và nodes_ lệch kích thước");
    std::set<std::pair<int, int>> seenPairs;
    for (const auto& kv : edges_) {
        const Edge& e = kv.second;
        if (e.id != kv.first) return fail("id cạnh không khớp khóa");
        if (!hasNode(e.u) || !hasNode(e.v)) return fail("cạnh mồ côi " + std::to_string(e.id));
        if (e.u == e.v) return fail("khuyên tại cạnh " + std::to_string(e.id));
        if (!adj_.at(e.u).count(e.id) || !adj_.at(e.v).count(e.id)) {
            return fail("cạnh " + std::to_string(e.id) + " thiếu trong danh sách kề");
        }
        const auto key = std::make_pair(std::min(e.u, e.v), std::max(e.u, e.v));
        if (!seenPairs.insert(key).second) return fail("cạnh song song " + std::to_string(e.id));
        if (!(e.lengthKm > 0.0) || !(e.timeMin > 0.0) || !(e.timeH > 0.0)) {
            return fail("trọng số không dương");
        }
        const double expectedMin = travelTimeMinutes(e.lengthKm, e.speedKmh);
        if (std::fabs(e.timeMin - expectedMin) > 1e-9) return fail("timeMin != s / v * 60");
    }
    for (const auto& kv : adj_) {
        if (!hasNode(kv.first)) return fail("adj_ chứa đỉnh không tồn tại");
        for (int e : kv.second) {
            auto it = edges_.find(e);
            if (it == edges_.end()) return fail("adj_ trỏ tới cạnh đã xóa");
            if (it->second.u != kv.first && it->second.v != kv.first) {
                return fail("adj_ chứa cạnh không kề");
            }
        }
    }
    return true;
}

void Graph::clear() {
    nodes_.clear();
    edges_.clear();
    adj_.clear();
    nextNodeId_ = 0;
    nextEdgeId_ = 0;
    autoLabelCounter_ = 0;
    intersectionCounter_ = 0;
}

}  // namespace amb

