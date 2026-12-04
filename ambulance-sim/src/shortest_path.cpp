#include "ambulance/shortest_path.hpp"

#include <algorithm>
#include <functional>
#include <queue>
#include <unordered_set>
#include <utility>

namespace amb {

double ShortestPathTree::distanceTo(int nodeId) const {
    auto it = dist.find(nodeId);
    return it == dist.end() ? INF : it->second;
}

ShortestPathTree dijkstra(const Graph& g, int source) {
    if (!g.hasNode(source)) throw GraphError("Không tồn tại điểm nguồn " + std::to_string(source));
    ShortestPathTree tree;
    tree.source = source;
    tree.dist[source] = 0.0;

    using Item = std::pair<double, int>;
    std::priority_queue<Item, std::vector<Item>, std::greater<Item>> pq;
    pq.push({0.0, source});

    while (!pq.empty()) {
        const auto [d, u] = pq.top();
        pq.pop();
        if (d > tree.dist[u]) continue;
        for (int eid : g.incidentEdges(u)) {
            const Edge& e = g.edge(eid);
            const int v = e.other(u);
            const double nd = d + e.timeMin;
            auto it = tree.dist.find(v);
            if (it == tree.dist.end() || nd < it->second) {
                tree.dist[v] = nd;
                tree.parentEdge[v] = eid;
                pq.push({nd, v});
            }
        }
    }
    return tree;
}

PathResult pathFromTree(const Graph& g, const ShortestPathTree& tree, int target) {
    PathResult res;
    if (!tree.reachable(target)) return res;
    res.reachable = true;
    res.timeMin = tree.distanceTo(target);
    res.timeH = res.timeMin / MINUTES_PER_HOUR;
    int cur = target;
    res.nodes.push_back(cur);
    while (cur != tree.source) {
        const int eid = tree.parentEdge.at(cur);
        const Edge& e = g.edge(eid);
        res.edges.push_back(eid);
        res.lengthKm += e.lengthKm;
        cur = e.other(cur);
        res.nodes.push_back(cur);
    }
    std::reverse(res.nodes.begin(), res.nodes.end());
    std::reverse(res.edges.begin(), res.edges.end());
    return res;
}

PathResult reversePath(const PathResult& p) {
    PathResult r = p;
    std::reverse(r.nodes.begin(), r.nodes.end());
    std::reverse(r.edges.begin(), r.edges.end());
    return r;
}

PathResult shortestPath(const Graph& g, int source, int target) {
    if (!g.hasNode(target)) throw GraphError("Không tồn tại điểm đích " + std::to_string(target));
    return pathFromTree(g, dijkstra(g, source), target);
}

namespace {
DistanceMatrix emptyMatrix(const Graph& g) {
    DistanceMatrix m;
    m.nodeIds = g.nodeIds();
    const std::size_t n = m.nodeIds.size();
    for (std::size_t i = 0; i < n; ++i) m.indexOf[m.nodeIds[i]] = static_cast<int>(i);
    m.timeMin.assign(n, std::vector<double>(n, INF));
    return m;
}
}  // namespace

DistanceMatrix allPairsDijkstra(const Graph& g) {
    DistanceMatrix m = emptyMatrix(g);
    for (std::size_t i = 0; i < m.size(); ++i) {
        const ShortestPathTree tree = dijkstra(g, m.nodeIds[i]);
        for (const auto& kv : tree.dist) {
            m.timeMin[i][static_cast<std::size_t>(m.indexOf.at(kv.first))] = kv.second;
        }
    }
    return m;
}

DistanceMatrix floydWarshall(const Graph& g) {
    DistanceMatrix m = emptyMatrix(g);
    const std::size_t n = m.size();
    for (std::size_t i = 0; i < n; ++i) m.timeMin[i][i] = 0.0;
    for (int eid : g.edgeIds()) {
        const Edge& e = g.edge(eid);
        const auto i = static_cast<std::size_t>(m.indexOf.at(e.u));
        const auto j = static_cast<std::size_t>(m.indexOf.at(e.v));
        m.timeMin[i][j] = std::min(m.timeMin[i][j], e.timeMin);
        m.timeMin[j][i] = std::min(m.timeMin[j][i], e.timeMin);
    }
    for (std::size_t k = 0; k < n; ++k) {
        for (std::size_t i = 0; i < n; ++i) {
            for (std::size_t j = 0; j < n; ++j) {
                if (m.timeMin[i][k] + m.timeMin[k][j] < m.timeMin[i][j]) {
                    m.timeMin[i][j] = m.timeMin[i][k] + m.timeMin[k][j];
                }
            }
        }
    }
    return m;
}

GraphAnalysis analyzeGraph(const Graph& g) {
    GraphAnalysis res;
    const std::vector<int> ids = g.nodeIds();
    res.vertexCount = static_cast<int>(ids.size());
    res.edgeCount = static_cast<int>(g.edgeCount());

    if (res.vertexCount == 0) {
        res.connectedComponents = 0;
        res.eulerFaces = 1;
        res.isConnected = false;
        res.eulerStatus = "Empty";
        res.eulerDescription = "Đồ thị rỗng (chưa có đỉnh)";
        return res;
    }

    std::unordered_set<int> visited;
    int nonTrivialComponents = 0;
    for (int start : ids) {
        if (visited.count(start)) continue;
        ++res.connectedComponents;
        bool hasEdgesInComp = false;
        std::queue<int> q;
        q.push(start);
        visited.insert(start);
        while (!q.empty()) {
            const int u = q.front();
            q.pop();
            if (!g.incidentEdges(u).empty()) hasEdgesInComp = true;
            for (int eid : g.incidentEdges(u)) {
                const int v = g.edge(eid).other(u);
                if (!visited.count(v)) {
                    visited.insert(v);
                    q.push(v);
                }
            }
        }
        if (hasEdgesInComp) ++nonTrivialComponents;
    }

    res.isConnected = (res.connectedComponents == 1);
    res.eulerFaces = res.edgeCount - res.vertexCount + res.connectedComponents + 1;
    res.planarInequalityOk = (res.vertexCount < 3) || (res.edgeCount <= 3 * res.vertexCount - 6);

    int sumDeg = 0;
    res.minDegree = static_cast<int>(g.incidentEdges(ids[0]).size());
    res.maxDegree = res.minDegree;
    for (int id : ids) {
        const int deg = static_cast<int>(g.incidentEdges(id).size());
        sumDeg += deg;
        res.minDegree = std::min(res.minDegree, deg);
        res.maxDegree = std::max(res.maxDegree, deg);
        if (deg % 2 != 0) ++res.oddDegreeCount;
        if (g.node(id).isIntersection) ++res.intersectionCount;
    }
    res.avgDegree = static_cast<double>(sumDeg) / static_cast<double>(res.vertexCount);

    if (res.edgeCount == 0) {
        res.eulerStatus = "None";
        res.eulerDescription = "Đồ thị chưa có cạnh nào";
    } else if (nonTrivialComponents > 1) {
        res.eulerStatus = "None";
        res.eulerDescription = "Không có đường đi/chu trình Euler (các cạnh không liên thông)";
    } else if (res.oddDegreeCount == 0) {
        res.eulerStatus = "EulerCircuit";
        res.eulerDescription = "Có Chu trình Euler (liên thông, 0 đỉnh bậc lẻ)";
    } else if (res.oddDegreeCount == 2) {
        res.eulerStatus = "EulerPath";
        res.eulerDescription = "Có Đường đi Euler (liên thông, đúng 2 đỉnh bậc lẻ)";
    } else {
        res.eulerStatus = "None";
        res.eulerDescription = "Không có đường đi Euler (có " + std::to_string(res.oddDegreeCount) + " đỉnh bậc lẻ)";
    }

    return res;
}

}  // namespace amb
