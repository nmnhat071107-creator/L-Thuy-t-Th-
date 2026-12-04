// planar_insert.cpp — Thuật toán chèn cạnh & tự tách/gộp giao điểm phẳng (MERGE_RADIUS = 12px)
#include "ambulance/planar_insert.hpp"

#include <algorithm>
#include <cmath>
#include <set>
#include <vector>

namespace amb {

namespace {

struct RawCandidate {
    double lambda = 0.0;
    int nodeId = -1;     // >= 0 nếu là node có sẵn, -1 nếu là giao điểm mới
    Point pos;
    int crossedEdge = -1;
};

struct SplitPoint {
    double lambda = 0.0;
    int nodeId = -1;
    Point pos;
    bool hadMerge = false;
    bool mergedFromIntersections = false;
    std::vector<int> crossedEdges;
};

void addUnique(std::vector<int>& vec, int val) {
    if (std::find(vec.begin(), vec.end(), val) == vec.end()) {
        vec.push_back(val);
    }
}

}  // namespace

SmartNodeResult insertNodeSmart(Graph& g, double x, double y, const PlanarInsertOptions& opts) {
    SmartNodeResult res;
    if (!std::isfinite(x) || !std::isfinite(y)) {
        throw GraphError("Tọa độ điểm không hợp lệ");
    }
    const Point click{x, y};

    // Nếu bấm rất gần cạnh có sẵn (<= edgeSnapRadius = 10px), tách cạnh đó thành ngã ba
    // tại điểm chiếu vuông góc (hoặc gộp về đầu mút nếu nằm trong mergeRadius = 12px).
    Point proj{};
    const int nearEdgeId = g.findNearestEdge(x, y, opts.edgeSnapRadius, &proj);
    if (nearEdgeId != -1) {
        const Edge e = g.edge(nearEdgeId);
        const Point uPos = g.node(e.u).pos();
        const Point vPos = g.node(e.v).pos();
        const double du = distance(proj, uPos);
        const double dv = distance(proj, vPos);
        const double mergeR = std::max(EPS, opts.mergeRadius);

        if (du <= mergeR || dv <= mergeR) {
            res.nodeId = (du <= dv) ? e.u : e.v;
            res.mergedToExisting = true;
            return res;
        }

        const int newId = g.addNode(proj.x, proj.y);
        const auto pieces = g.splitEdgeAt(nearEdgeId, newId);
        res.nodeId = newId;
        res.createdNew = true;
        res.snappedToEdge = true;
        res.splitEdgeId = nearEdgeId;
        if (pieces.first != -1) res.createdEdges.push_back(pieces.first);
        if (pieces.second != -1) res.createdEdges.push_back(pieces.second);
        return res;
    }

    res.nodeId = g.addNode(click.x, click.y);
    res.createdNew = true;
    return res;
}

AddRoadResult planarInsertRoad(Graph& g, int a, int b, RoadType type, double lengthKm,
                               double speedKmh, const PlanarInsertOptions& opts) {
    if (!g.hasNode(a) || !g.hasNode(b)) throw GraphError("Điểm đầu/cuối của đường không tồn tại");
    if (a == b) throw GraphError("Không thể nối một điểm với chính nó");

    const Point A = g.node(a).pos();
    const Point B = g.node(b).pos();
    const double lenAB = distance(A, B);
    if (lenAB < EPS) throw GraphError("Hai điểm quá gần nhau để nối đường");

    double resolvedLengthKm = lengthKm;
    if (resolvedLengthKm <= 0.0) {
        resolvedLengthKm = pixelsToKm(lenAB);
    }
    if (!std::isfinite(resolvedLengthKm) || resolvedLengthKm <= 0.0) {
        throw GraphError("Quãng đường s phải là số dương (km)");
    }
    const double speed = resolveSpeed(type, speedKmh);
    if (g.findEdge(a, b) != -1) {
        throw GraphError("Đã có đường nối " + g.node(a).label + " - " + g.node(b).label);
    }

    const double mergeR = std::max(EPS, opts.mergeRadius);
    std::vector<RawCandidate> raw;
    std::vector<std::pair<int, int>> endpointSplits;  // (edgeId, endpointNode a/b)

    // Bước 1: Tìm các đỉnh có sẵn nằm trên/gần phần trong đoạn AB
    for (int pid : g.nodeIds()) {
        if (pid == a || pid == b) continue;
        const Point P = g.node(pid).pos();
        double lam = 0.0;
        if (pointOnSegmentInterior(A, B, P, &lam)) {
            raw.push_back({lam, pid, P, -1});
        } else if (opts.autoSplit && opts.mergeRadius > EPS) {
            const SegmentProjection proj = projectPointOnSegment(A, B, P);
            if (proj.lambda > 1e-6 && proj.lambda < 1.0 - 1e-6 &&
                proj.distance <= mergeR &&
                distance(A, P) > mergeR && distance(B, P) > mergeR) {
                raw.push_back({proj.lambda, pid, P, -1});
            }
        }
    }

    // Bước 2: Phát hiện giao điểm giữa AB và toàn bộ cạnh CD hiện có
    for (int eid : g.edgeIds()) {
        const Edge& e = g.edge(eid);
        const Point C = g.node(e.u).pos();
        const Point D = g.node(e.v).pos();
        const SegmentIntersection inter = intersectSegments(A, B, C, D);

        if (inter.relation == SegmentRelation::CollinearOverlap) {
            throw GraphError("Đường mới chồng lấn (thẳng hàng) lên đường " +
                             g.node(e.u).label + " - " + g.node(e.v).label);
        }
        const bool sharesEndpoint = (e.u == a || e.u == b || e.v == a || e.v == b);
        if (sharesEndpoint) continue;

        if (inter.relation == SegmentRelation::Proper && opts.autoSplit) {
            raw.push_back({inter.lambda, -1, inter.point, eid});
        } else if (inter.relation == SegmentRelation::Touch && opts.autoSplit) {
            if (pointOnSegmentInterior(C, D, A)) endpointSplits.push_back({eid, a});
            if (pointOnSegmentInterior(C, D, B)) endpointSplits.push_back({eid, b});
        }
    }

    // Bước 3: Sắp theo lambda và gom nhóm các giao điểm nằm trong MERGE_RADIUS (12px)
    std::sort(raw.begin(), raw.end(),
              [](const RawCandidate& p, const RawCandidate& q) { return p.lambda < q.lambda; });

    std::vector<std::vector<RawCandidate>> clusters;
    std::vector<Point> clusterCenters;
    for (const RawCandidate& cand : raw) {
        if (!clusters.empty() && distance(cand.pos, clusterCenters.back()) <= mergeR) {
            clusters.back().push_back(cand);
            double sx = 0.0, sy = 0.0;
            for (const RawCandidate& item : clusters.back()) {
                sx += item.pos.x;
                sy += item.pos.y;
            }
            const double cnt = static_cast<double>(clusters.back().size());
            clusterCenters.back() = {sx / cnt, sy / cnt};
        } else {
            clusters.push_back({cand});
            clusterCenters.push_back(cand.pos);
        }
    }

    // Chuyển từng cụm thành 1 điểm chia duy nhất (hoặc gộp về đỉnh đầu/cuối a, b)
    std::vector<SplitPoint> splitPoints;
    for (std::size_t ci = 0; ci < clusters.size(); ++ci) {
        const auto& cl = clusters[ci];
        const Point center = clusterCenters[ci];

        const double distA = distance(center, A);
        const double distB = distance(center, B);

        // Nếu giao điểm rơi vào bán kính gộp quanh đầu mút a hoặc b => gộp thẳng vào a hoặc b
        if (distA <= mergeR && distA <= distB) {
            for (const RawCandidate& item : cl) {
                if (item.crossedEdge != -1) endpointSplits.push_back({item.crossedEdge, a});
            }
            continue;
        }
        if (distB <= mergeR) {
            for (const RawCandidate& item : cl) {
                if (item.crossedEdge != -1) endpointSplits.push_back({item.crossedEdge, b});
            }
            continue;
        }

        // Tìm đỉnh có sẵn nằm trong bán kính mergeR quanh cụm này (ưu tiên đỉnh gần tâm cụm nhất)
        int chosenNode = -1;
        double bestNodeDist = mergeR + 1.0;
        for (const RawCandidate& item : cl) {
            if (item.nodeId != -1) {
                const double d = distance(item.pos, center);
                if (d < bestNodeDist) {
                    bestNodeDist = d;
                    chosenNode = item.nodeId;
                }
            }
        }
        if (chosenNode == -1) {
            for (int pid : g.nodeIds()) {
                if (pid == a || pid == b) continue;
                const double d = distance(g.node(pid).pos(), center);
                if (d <= mergeR && d < bestNodeDist) {
                    bestNodeDist = d;
                    chosenNode = pid;
                }
            }
        }

        SplitPoint sp;
        if (chosenNode != -1) {
            sp.nodeId = chosenNode;
            sp.pos = g.node(chosenNode).pos();
            sp.lambda = std::max(1e-6, std::min(1.0 - 1e-6, projectParam(A, B, sp.pos)));
            bool hasCross = false;
            for (const RawCandidate& item : cl) {
                if (item.crossedEdge != -1) {
                    const Edge& ce = g.edge(item.crossedEdge);
                    if (ce.u != chosenNode && ce.v != chosenNode) {
                        addUnique(sp.crossedEdges, item.crossedEdge);
                        hasCross = true;
                    }
                }
            }
            sp.hadMerge = hasCross || (cl.size() > 1);
            sp.mergedFromIntersections = hasCross;
        } else {
            // Tạo giao lộ chung duy nhất tại trọng tâm các giao điểm trong cụm
            double sx = 0.0, sy = 0.0;
            int cnt = 0;
            for (const RawCandidate& item : cl) {
                if (item.crossedEdge != -1) {
                    addUnique(sp.crossedEdges, item.crossedEdge);
                    sx += item.pos.x;
                    sy += item.pos.y;
                    ++cnt;
                }
            }
            sp.pos = (cnt > 0) ? Point{sx / cnt, sy / cnt} : center;
            sp.lambda = std::max(1e-6, std::min(1.0 - 1e-6, projectParam(A, B, sp.pos)));
            sp.hadMerge = (cl.size() > 1);
        }

        // Nếu nodeId đã có trong splitPoints, gộp crossedEdges vào đó để không tách trùng
        bool mergedSame = false;
        if (sp.nodeId != -1) {
            for (SplitPoint& prevSp : splitPoints) {
                if (prevSp.nodeId == sp.nodeId) {
                    for (int ce : sp.crossedEdges) addUnique(prevSp.crossedEdges, ce);
                    prevSp.hadMerge = true;
                    mergedSame = true;
                    break;
                }
            }
        }
        if (!mergedSame) {
            splitPoints.push_back(sp);
        }
    }

    std::sort(splitPoints.begin(), splitPoints.end(),
              [](const SplitPoint& p, const SplitPoint& q) { return p.lambda < q.lambda; });

    // Bước 4: Kiểm tra nguyên tử trước khi thay đổi đồ thị
    {
        int prev = a;
        for (const SplitPoint& sp : splitPoints) {
            if (sp.nodeId != -1 && g.findEdge(prev, sp.nodeId) != -1) {
                throw GraphError("Đường mới chồng lên đường có sẵn tại " + g.node(sp.nodeId).label);
            }
            prev = sp.nodeId;
        }
        if (prev != -1 && g.findEdge(prev, b) != -1) {
            throw GraphError("Đường mới chồng lên đường có sẵn tại " + g.node(b).label);
        }
    }

    // Bước 5: Thực thi tách cạnh cũ, tạo/gộp giao lộ và nối chuỗi cạnh mới
    AddRoadResult result;
    for (SplitPoint& sp : splitPoints) {
        if (sp.nodeId == -1) {
            const std::string label = g.nextIntersectionLabel();
            sp.nodeId = g.addNode(sp.pos.x, sp.pos.y, label, true);
            result.createdNodes.push_back(sp.nodeId);
            if (sp.hadMerge) result.mergedNodes.push_back(sp.nodeId);
        } else if (sp.mergedFromIntersections) {
            result.mergedNodes.push_back(sp.nodeId);
        }

        for (int crossed : sp.crossedEdges) {
            if (!g.hasEdge(crossed)) continue;
            const Edge ce = g.edge(crossed);
            if (ce.u == sp.nodeId || ce.v == sp.nodeId) continue;
            const auto pieces = g.splitEdgeAt(crossed, sp.nodeId);
            result.removedEdges.push_back(crossed);
            if (pieces.first != -1) result.createdEdges.push_back(pieces.first);
            if (pieces.second != -1) result.createdEdges.push_back(pieces.second);
        }
    }

    std::set<std::pair<int, int>> doneEndpointSplits;
    for (const auto& es : endpointSplits) {
        if (!g.hasEdge(es.first)) continue;
        if (!doneEndpointSplits.insert(es).second) continue;
        const Edge ce = g.edge(es.first);
        if (ce.u == es.second || ce.v == es.second) continue;
        const auto pieces = g.splitEdgeAt(es.first, es.second);
        result.removedEdges.push_back(es.first);
        if (pieces.first != -1) result.createdEdges.push_back(pieces.first);
        if (pieces.second != -1) result.createdEdges.push_back(pieces.second);
    }

    int prevNode = a;
    double prevLambda = 0.0;
    double usedKm = 0.0;
    for (const SplitPoint& sp : splitPoints) {
        const double segRatio = std::max(1e-6, sp.lambda - prevLambda);
        const double piece = std::max(1e-6, resolvedLengthKm * segRatio);
        if (prevNode != sp.nodeId && g.findEdge(prevNode, sp.nodeId) == -1) {
            result.createdEdges.push_back(g.addEdge(prevNode, sp.nodeId, type, piece, speed));
        }
        usedKm += piece;
        prevNode = sp.nodeId;
        prevLambda = sp.lambda;
    }
    const double lastPiece = std::max(1e-6, resolvedLengthKm - usedKm);
    if (prevNode != b && g.findEdge(prevNode, b) == -1) {
        result.createdEdges.push_back(g.addEdge(prevNode, b, type, lastPiece, speed));
    }

    return result;
}

}  // namespace amb
// planar_insert.cpp — Thuật toán chèn cạnh & tự tách/gộp giao điểm phẳng (MERGE_RADIUS = 12px)
#include "ambulance/planar_insert.hpp"

#include <algorithm>
#include <cmath>
#include <set>
#include <vector>

namespace amb {

namespace {

struct RawCandidate {
    double lambda = 0.0;
    int nodeId = -1;
    Point pos;
    int crossedEdge = -1;
};

struct SplitPoint {
    double lambda = 0.0;
    int nodeId = -1;
    Point pos;
    bool hadMerge = false;
    bool mergedFromIntersections = false;
    std::vector<int> crossedEdges;
};

void addUnique(std::vector<int>& vec, int val) {
    if (std::find(vec.begin(), vec.end(), val) == vec.end()) {
        vec.push_back(val);
    }
}

}  // namespace

SmartNodeResult insertNodeSmart(Graph& g, double x, double y, const PlanarInsertOptions& opts) {
    SmartNodeResult res;
    if (!std::isfinite(x) || !std::isfinite(y)) {
        throw GraphError("Tọa độ điểm không hợp lệ");
    }
    const Point click{x, y};

    Point proj{};
    const int nearEdgeId = g.findNearestEdge(x, y, opts.edgeSnapRadius, &proj);
    if (nearEdgeId != -1) {
        const Edge e = g.edge(nearEdgeId);
        const Point uPos = g.node(e.u).pos();
        const Point vPos = g.node(e.v).pos();
        const double du = distance(proj, uPos);
        const double dv = distance(proj, vPos);
        const double mergeR = std::max(EPS, opts.mergeRadius);

        if (du <= mergeR || dv <= mergeR) {
            res.nodeId = (du <= dv) ? e.u : e.v;
            res.mergedToExisting = true;
            return res;
        }

        const int newId = g.addNode(proj.x, proj.y);
        const auto pieces = g.splitEdgeAt(nearEdgeId, newId);
        res.nodeId = newId;
        res.createdNew = true;
        res.snappedToEdge = true;
        res.splitEdgeId = nearEdgeId;
        if (pieces.first != -1) res.createdEdges.push_back(pieces.first);
        if (pieces.second != -1) res.createdEdges.push_back(pieces.second);
        return res;
    }

    res.nodeId = g.addNode(click.x, click.y);
    res.createdNew = true;
    return res;
}

AddRoadResult planarInsertRoad(Graph& g, int a, int b, RoadType type, double lengthKm,
                               double speedKmh, const PlanarInsertOptions& opts) {
    if (!g.hasNode(a) || !g.hasNode(b)) throw GraphError("Điểm đầu/cuối của đường không tồn tại");
    if (a == b) throw GraphError("Không thể nối một điểm với chính nó");

    const Point A = g.node(a).pos();
    const Point B = g.node(b).pos();
    const double lenAB = distance(A, B);
    if (lenAB < EPS) throw GraphError("Hai điểm quá gần nhau để nối đường");

    double resolvedLengthKm = lengthKm;
    if (resolvedLengthKm <= 0.0) {
        resolvedLengthKm = pixelsToKm(lenAB);
    }
    if (!std::isfinite(resolvedLengthKm) || resolvedLengthKm <= 0.0) {
        throw GraphError("Quãng đường s phải là số dương (km)");
    }
    const double speed = resolveSpeed(type, speedKmh);
    if (g.findEdge(a, b) != -1) {
        throw GraphError("Đã có đường nối " + g.node(a).label + " - " + g.node(b).label);
    }

    const double mergeR = std::max(EPS, opts.mergeRadius);
    std::vector<RawCandidate> raw;
    std::vector<std::pair<int, int>> endpointSplits;

    for (int pid : g.nodeIds()) {
        if (pid == a || pid == b) continue;
        const Point P = g.node(pid).pos();
        double lam = 0.0;
        if (pointOnSegmentInterior(A, B, P, &lam)) {
            raw.push_back({lam, pid, P, -1});
        } else if (opts.autoSplit && opts.mergeRadius > EPS) {
            const SegmentProjection proj = projectPointOnSegment(A, B, P);
            if (proj.lambda > 1e-6 && proj.lambda < 1.0 - 1e-6 &&
                proj.distance <= mergeR &&
                distance(A, P) > mergeR && distance(B, P) > mergeR) {
                raw.push_back({proj.lambda, pid, P, -1});
            }
        }
    }

    for (int eid : g.edgeIds()) {
        const Edge& e = g.edge(eid);
        const Point C = g.node(e.u).pos();
        const Point D = g.node(e.v).pos();
        const SegmentIntersection inter = intersectSegments(A, B, C, D);

        if (inter.relation == SegmentRelation::CollinearOverlap) {
            throw GraphError("Đường mới chồng lấn (thẳng hàng) lên đường " +
                             g.node(e.u).label + " - " + g.node(e.v).label);
        }
        const bool sharesEndpoint = (e.u == a || e.u == b || e.v == a || e.v == b);
        if (sharesEndpoint) continue;

        if (inter.relation == SegmentRelation::Proper && opts.autoSplit) {
            raw.push_back({inter.lambda, -1, inter.point, eid});
        } else if (inter.relation == SegmentRelation::Touch && opts.autoSplit) {
            if (pointOnSegmentInterior(C, D, A)) endpointSplits.push_back({eid, a});
            if (pointOnSegmentInterior(C, D, B)) endpointSplits.push_back({eid, b});
        }
    }

    std::sort(raw.begin(), raw.end(),
              [](const RawCandidate& p, const RawCandidate& q) { return p.lambda < q.lambda; });

    std::vector<std::vector<RawCandidate>> clusters;
    std::vector<Point> clusterCenters;
    for (const RawCandidate& cand : raw) {
        if (!clusters.empty() && distance(cand.pos, clusterCenters.back()) <= mergeR) {
            clusters.back().push_back(cand);
            double sx = 0.0, sy = 0.0;
            for (const RawCandidate& item : clusters.back()) {
                sx += item.pos.x;
                sy += item.pos.y;
            }
            const double cnt = static_cast<double>(clusters.back().size());
            clusterCenters.back() = {sx / cnt, sy / cnt};
        } else {
            clusters.push_back({cand});
            clusterCenters.push_back(cand.pos);
        }
    }

    std::vector<SplitPoint> splitPoints;
    for (std::size_t ci = 0; ci < clusters.size(); ++ci) {
        const auto& cl = clusters[ci];
        const Point center = clusterCenters[ci];

        const double distA = distance(center, A);
        const double distB = distance(center, B);

        if (distA <= mergeR && distA <= distB) {
            for (const RawCandidate& item : cl) {
                if (item.crossedEdge != -1) endpointSplits.push_back({item.crossedEdge, a});
            }
            continue;
        }
        if (distB <= mergeR) {
            for (const RawCandidate& item : cl) {
                if (item.crossedEdge != -1) endpointSplits.push_back({item.crossedEdge, b});
            }
            continue;
        }

        int chosenNode = -1;
        double bestNodeDist = mergeR + 1.0;
        for (const RawCandidate& item : cl) {
            if (item.nodeId != -1) {
                const double d = distance(item.pos, center);
                if (d < bestNodeDist) {
                    bestNodeDist = d;
                    chosenNode = item.nodeId;
                }
            }
        }
        if (chosenNode == -1) {
            for (int pid : g.nodeIds()) {
                if (pid == a || pid == b) continue;
                const double d = distance(g.node(pid).pos(), center);
                if (d <= mergeR && d < bestNodeDist) {
                    bestNodeDist = d;
                    chosenNode = pid;
                }
            }
        }

        SplitPoint sp;
        if (chosenNode != -1) {
            sp.nodeId = chosenNode;
            sp.pos = g.node(chosenNode).pos();
            sp.lambda = std::max(1e-6, std::min(1.0 - 1e-6, projectParam(A, B, sp.pos)));
            bool hasCross = false;
            for (const RawCandidate& item : cl) {
                if (item.crossedEdge != -1) {
                    const Edge& ce = g.edge(item.crossedEdge);
                    if (ce.u != chosenNode && ce.v != chosenNode) {
                        addUnique(sp.crossedEdges, item.crossedEdge);
                        hasCross = true;
                    }
                }
            }
            sp.hadMerge = hasCross || (cl.size() > 1);
            sp.mergedFromIntersections = hasCross;
        } else {
            double sx = 0.0, sy = 0.0;
            int cnt = 0;
            for (const RawCandidate& item : cl) {
                if (item.crossedEdge != -1) {
                    addUnique(sp.crossedEdges, item.crossedEdge);
                    sx += item.pos.x;
                    sy += item.pos.y;
                    ++cnt;
                }
            }
            sp.pos = (cnt > 0) ? Point{sx / cnt, sy / cnt} : center;
            sp.lambda = std::max(1e-6, std::min(1.0 - 1e-6, projectParam(A, B, sp.pos)));
            sp.hadMerge = (cl.size() > 1);
        }

        bool mergedSame = false;
        if (sp.nodeId != -1) {
            for (SplitPoint& prevSp : splitPoints) {
                if (prevSp.nodeId == sp.nodeId) {
                    for (int ce : sp.crossedEdges) addUnique(prevSp.crossedEdges, ce);
                    prevSp.hadMerge = true;
                    mergedSame = true;
                    break;
                }
            }
        }
        if (!mergedSame) {
            splitPoints.push_back(sp);
        }
    }

    std::sort(splitPoints.begin(), splitPoints.end(),
              [](const SplitPoint& p, const SplitPoint& q) { return p.lambda < q.lambda; });

    {
        int prev = a;
        for (const SplitPoint& sp : splitPoints) {
            if (sp.nodeId != -1 && g.findEdge(prev, sp.nodeId) != -1) {
                throw GraphError("Đường mới chồng lên đường có sẵn tại " + g.node(sp.nodeId).label);
            }
            prev = sp.nodeId;
        }
        if (prev != -1 && g.findEdge(prev, b) != -1) {
            throw GraphError("Đường mới chồng lên đường có sẵn tại " + g.node(b).label);
        }
    }

    AddRoadResult result;
    for (SplitPoint& sp : splitPoints) {
        if (sp.nodeId == -1) {
            const std::string label = g.nextIntersectionLabel();
            sp.nodeId = g.addNode(sp.pos.x, sp.pos.y, label, true);
            result.createdNodes.push_back(sp.nodeId);
            if (sp.hadMerge) result.mergedNodes.push_back(sp.nodeId);
        } else if (sp.mergedFromIntersections) {
            result.mergedNodes.push_back(sp.nodeId);
        }

        for (int crossed : sp.crossedEdges) {
            if (!g.hasEdge(crossed)) continue;
            const Edge ce = g.edge(crossed);
            if (ce.u == sp.nodeId || ce.v == sp.nodeId) continue;
            const auto pieces = g.splitEdgeAt(crossed, sp.nodeId);
            result.removedEdges.push_back(crossed);
            if (pieces.first != -1) result.createdEdges.push_back(pieces.first);
            if (pieces.second != -1) result.createdEdges.push_back(pieces.second);
        }
    }

    std::set<std::pair<int, int>> doneEndpointSplits;
    for (const auto& es : endpointSplits) {
        if (!g.hasEdge(es.first)) continue;
        if (!doneEndpointSplits.insert(es).second) continue;
        const Edge ce = g.edge(es.first);
        if (ce.u == es.second || ce.v == es.second) continue;
        const auto pieces = g.splitEdgeAt(es.first, es.second);
        result.removedEdges.push_back(es.first);
        if (pieces.first != -1) result.createdEdges.push_back(pieces.first);
        if (pieces.second != -1) result.createdEdges.push_back(pieces.second);
    }

    int prevNode = a;
    double prevLambda = 0.0;
    double usedKm = 0.0;
    for (const SplitPoint& sp : splitPoints) {
        const double segRatio = std::max(1e-6, sp.lambda - prevLambda);
        const double piece = std::max(1e-6, resolvedLengthKm * segRatio);
        if (prevNode != sp.nodeId && g.findEdge(prevNode, sp.nodeId) == -1) {
            result.createdEdges.push_back(g.addEdge(prevNode, sp.nodeId, type, piece, speed));
        }
        usedKm += piece;
        prevNode = sp.nodeId;
        prevLambda = sp.lambda;
    }
    const double lastPiece = std::max(1e-6, resolvedLengthKm - usedKm);
    if (prevNode != b && g.findEdge(prevNode, b) == -1) {
        result.createdEdges.push_back(g.addEdge(prevNode, b, type, lastPiece, speed));
    }

    return result;
}

}  // namespace amb

