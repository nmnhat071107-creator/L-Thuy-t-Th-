#include "ambulance/dispatch.hpp"

#include <algorithm>
#include <cstdio>
#include <map>
#include <set>
#include <tuple>
#include <unordered_map>

namespace amb {

std::string strategyName(DispatchStrategy s) {
    return s == DispatchStrategy::MinCostFlow ? "min-cost-flow" : "greedy";
}

std::string rtbStrategyName(RtbStrategy r) {
    return r == RtbStrategy::NearestStation ? "nearest" : "home";
}

void validateAccidents(const Graph& g, const std::vector<Accident>& accidents) {
    if (accidents.empty()) throw GraphError("Chưa chọn điểm bị thương nào");
    std::set<int> seen;
    for (const Accident& a : accidents) {
        if (!g.hasNode(a.nodeId)) throw GraphError("Điểm bị thương không tồn tại: " + std::to_string(a.nodeId));
        if (!seen.insert(a.nodeId).second) throw GraphError("Trùng điểm bị thương " + g.node(a.nodeId).label);
        if (a.victims < 1) throw GraphError("Số người bị thương tại mỗi điểm phải >= 1");
    }
}

namespace {

struct SimVehicle {
    std::string id;
    int index = 0;
    int homeStationNode = -1;
    int homeStationNumber = 0;
    int currentStationNode = -1;
    int currentStationNumber = 0;
    double readyTimeMin = 0.0;
    int lastWave = 0;
};

using Matrix = std::vector<std::vector<double>>;
using Alloc = std::vector<std::vector<int>>;

Alloc allocateGreedyWave1(const Matrix& time, std::vector<int> avail, std::vector<int> need) {
    const std::size_t S = time.size(), A = need.size();
    Alloc cnt(S, std::vector<int>(A, 0));
    std::vector<std::tuple<double, std::size_t, std::size_t>> pairs;
    for (std::size_t s = 0; s < S; ++s) {
        for (std::size_t a = 0; a < A; ++a) {
            if (time[s][a] < INF) pairs.emplace_back(time[s][a], s, a);
        }
    }
    std::sort(pairs.begin(), pairs.end());
    for (const auto& [t, s, a] : pairs) {
        (void)t;
        const int take = std::min(need[a], avail[s]);
        if (take <= 0) continue;
        cnt[s][a] += take;
        need[a] -= take;
        avail[s] -= take;
    }
    return cnt;
}

struct FlowEdge {
    int to;
    int cap;
    double cost;
    int rev;
};

class MinCostFlow {
public:
    explicit MinCostFlow(int n) : g_(static_cast<std::size_t>(n)) {}

    int addEdge(int from, int to, int cap, double cost) {
        auto& gf = g_[static_cast<std::size_t>(from)];
        auto& gt = g_[static_cast<std::size_t>(to)];
        gf.push_back({to, cap, cost, static_cast<int>(gt.size())});
        gt.push_back({from, 0, -cost, static_cast<int>(gf.size()) - 1});
        return static_cast<int>(gf.size()) - 1;
    }

    void run(int source, int sink) {
        const std::size_t n = g_.size();
        while (true) {
            std::vector<double> dist(n, INF);
            std::vector<int> prevNode(n, -1), prevEdge(n, -1);
            dist[static_cast<std::size_t>(source)] = 0.0;
            for (std::size_t iter = 0; iter + 1 < n; ++iter) {
                bool changed = false;
                for (std::size_t u = 0; u < n; ++u) {
                    if (dist[u] == INF) continue;
                    for (std::size_t i = 0; i < g_[u].size(); ++i) {
                        const FlowEdge& e = g_[u][i];
                        const auto v = static_cast<std::size_t>(e.to);
                        if (e.cap > 0 && dist[u] + e.cost < dist[v] - 1e-12) {
                            dist[v] = dist[u] + e.cost;
                            prevNode[v] = static_cast<int>(u);
                            prevEdge[v] = static_cast<int>(i);
                            changed = true;
                        }
                    }
                }
                if (!changed) break;
            }
            const auto t = static_cast<std::size_t>(sink);
            if (dist[t] == INF) break;
            int push = 1 << 30;
            for (std::size_t v = t; v != static_cast<std::size_t>(source);) {
                const auto u = static_cast<std::size_t>(prevNode[v]);
                push = std::min(push, g_[u][static_cast<std::size_t>(prevEdge[v])].cap);
                v = u;
            }
            for (std::size_t v = t; v != static_cast<std::size_t>(source);) {
                const auto u = static_cast<std::size_t>(prevNode[v]);
                FlowEdge& e = g_[u][static_cast<std::size_t>(prevEdge[v])];
                e.cap -= push;
                g_[v][static_cast<std::size_t>(e.rev)].cap += push;
                v = u;
            }
        }
    }

    int flowOn(int from, int idx) const {
        const FlowEdge& e = g_[static_cast<std::size_t>(from)][static_cast<std::size_t>(idx)];
        return g_[static_cast<std::size_t>(e.to)][static_cast<std::size_t>(e.rev)].cap;
    }

private:
    std::vector<std::vector<FlowEdge>> g_;
};

Alloc allocateMinCostFlowWave1(const Matrix& time, const std::vector<int>& avail, const std::vector<int>& need) {
    const int S = static_cast<int>(time.size()), A = static_cast<int>(need.size());
    const int source = 0, sink = S + A + 1;
    MinCostFlow mcf(S + A + 2);
    std::vector<std::vector<int>> edgeIdx(static_cast<std::size_t>(S), std::vector<int>(static_cast<std::size_t>(A), -1));
    for (int s = 0; s < S; ++s) mcf.addEdge(source, 1 + s, avail[static_cast<std::size_t>(s)], 0.0);
    for (int s = 0; s < S; ++s) {
        for (int a = 0; a < A; ++a) {
            const double t = time[static_cast<std::size_t>(s)][static_cast<std::size_t>(a)];
            if (t < INF) {
                edgeIdx[static_cast<std::size_t>(s)][static_cast<std::size_t>(a)] =
                    mcf.addEdge(1 + s, 1 + S + a, need[static_cast<std::size_t>(a)], t);
            }
        }
    }
    for (int a = 0; a < A; ++a) mcf.addEdge(1 + S + a, sink, need[static_cast<std::size_t>(a)], 0.0);
    mcf.run(source, sink);

    Alloc cnt(static_cast<std::size_t>(S), std::vector<int>(static_cast<std::size_t>(A), 0));
    for (int s = 0; s < S; ++s) {
        for (int a = 0; a < A; ++a) {
            const int idx = edgeIdx[static_cast<std::size_t>(s)][static_cast<std::size_t>(a)];
            if (idx >= 0) cnt[static_cast<std::size_t>(s)][static_cast<std::size_t>(a)] = mcf.flowOn(1 + s, idx);
        }
    }
    return cnt;
}

int chooseReturnStation(const std::vector<Station>& stations, const ShortestPathTree& accTree,
                        int homeStationNode, RtbStrategy rtb) {
    if (rtb == RtbStrategy::HomeStation) {
        return homeStationNode;
    }
    int bestNode = homeStationNode;
    double bestDist = accTree.distanceTo(homeStationNode);
    for (const Station& s : stations) {
        const double d = accTree.distanceTo(s.nodeId);
        if (d < bestDist - 1e-9) {
            bestDist = d;
            bestNode = s.nodeId;
        }
    }
    return bestNode;
}

}  // namespace

DispatchPlan planDispatch(const Graph& g, const StationRegistry& stations,
                          const std::vector<Accident>& accidents, const DispatchOptions& options) {
    validateAccidents(g, accidents);
    DispatchPlan plan;
    plan.strategy = options.strategy;
    plan.rtbStrategy = options.rtbStrategy;
    plan.autoRtb = options.autoRtb;

    const std::vector<Station> st = stations.list();
    const std::size_t S = st.size();
    const std::size_t A = accidents.size();
    if (S == 0) plan.warnings.push_back("Chưa có trạm cứu thương nào trên bản đồ");

    std::unordered_map<int, std::size_t> stationIdxOfNode;
    for (std::size_t s = 0; s < S; ++s) stationIdxOfNode[st[s].nodeId] = s;

    std::vector<ShortestPathTree> accTrees;
    accTrees.reserve(A);
    for (const Accident& acc : accidents) accTrees.push_back(dijkstra(g, acc.nodeId));

    std::vector<SimVehicle> fleet;
    int globalVehicleIdx = 0;
    for (std::size_t s = 0; s < S; ++s) {
        for (int k = 0; k < st[s].capacity; ++k) {
            ++globalVehicleIdx;
            if (k >= st[s].available) continue;
            char buf[16];
            std::snprintf(buf, sizeof(buf), "AMB-%02d", globalVehicleIdx);
            SimVehicle sv;
            sv.id = buf;
            sv.index = globalVehicleIdx;
            sv.homeStationNode = st[s].nodeId;
            sv.homeStationNumber = st[s].number;
            sv.currentStationNode = st[s].nodeId;
            sv.currentStationNumber = st[s].number;
            sv.readyTimeMin = 0.0;
            sv.lastWave = 0;
            fleet.push_back(sv);
        }
    }

    Matrix time(S, std::vector<double>(A, INF));
    std::vector<int> avail(S), need(A);
    for (std::size_t s = 0; s < S; ++s) {
        avail[s] = st[s].available;
        bool reachAny = false;
        for (std::size_t a = 0; a < A; ++a) {
            time[s][a] = accTrees[a].distanceTo(st[s].nodeId);
            reachAny = reachAny || (time[s][a] < INF);
        }
        if (!reachAny && st[s].available > 0) {
            plan.warnings.push_back(st[s].name() + " (" + g.node(st[s].nodeId).label +
                                    ") không có đường tới điểm bị thương nào");
        }
    }
    for (std::size_t a = 0; a < A; ++a) {
        need[a] = accidents[a].victims;
        plan.totalVictims += need[a];
        AccidentOutcome out;
        out.nodeId = accidents[a].nodeId;
        out.victims = accidents[a].victims;
        plan.accidents.push_back(out);
    }

    auto emitSortie = [&](SimVehicle& sv, std::size_t accIdx, int waveNum) {
        const PathResult outbound = reversePath(pathFromTree(g, accTrees[accIdx], sv.currentStationNode));
        const int retNode = chooseReturnStation(st, accTrees[accIdx], sv.homeStationNode, options.rtbStrategy);
        const int retNumber = st[stationIdxOfNode.at(retNode)].number;
        const PathResult retPath = pathFromTree(g, accTrees[accIdx], retNode);

        VehicleRoute r;
        r.vehicleId = sv.id;
        r.vehicleIndex = sv.index;
        r.wave = waveNum;
        r.stationNode = sv.currentStationNode;
        r.stationNumber = sv.currentStationNumber;
        r.stationCode = "S" + std::to_string(sv.currentStationNumber);
        r.stationName = "Trạm " + r.stationCode;
        r.accidentNode = accidents[accIdx].nodeId;
        r.accidentIndex = static_cast<int>(accIdx);
        r.returnStationNode = retNode;
        r.returnStationNumber = retNumber;
        r.returnStationCode = "S" + std::to_string(retNumber);

        r.dispatchTimeMin = sv.readyTimeMin;
        r.arrivalSceneMin = r.dispatchTimeMin + outbound.timeMin;
        r.onSceneMinutes = options.onSceneMinutes;
        r.departSceneMin = r.arrivalSceneMin + r.onSceneMinutes;
        r.arrivalBaseMin = r.departSceneMin + retPath.timeMin;
        r.path = outbound;
        r.returnPath = retPath;

        sv.readyTimeMin = r.arrivalBaseMin;
        sv.currentStationNode = retNode;
        sv.currentStationNumber = retNumber;
        sv.lastWave = waveNum;

        plan.routes.push_back(r);
        plan.accidents[accIdx].totalAssigned += 1;
        if (waveNum == 1) plan.accidents[accIdx].wave1Assigned += 1;
        plan.totalDispatched += 1;
        if (waveNum == 1) {
            plan.wave1Dispatched += 1;
            plan.maxWave1TimeMin = std::max(plan.maxWave1TimeMin, r.arrivalSceneMin);
        }
        plan.wavesCount = std::max(plan.wavesCount, waveNum);
        plan.totalTimeMin += outbound.timeMin;
        plan.makespanMin = std::max(plan.makespanMin, r.arrivalBaseMin);
    };

    const Alloc cnt = (options.strategy == DispatchStrategy::MinCostFlow)
                          ? allocateMinCostFlowWave1(time, avail, need)
                          : allocateGreedyWave1(time, avail, need);

    std::vector<std::tuple<double, std::size_t, std::size_t>> wave1Order;
    for (std::size_t s = 0; s < S; ++s) {
        for (std::size_t a = 0; a < A; ++a) {
            if (cnt[s][a] > 0) wave1Order.emplace_back(time[s][a], s, a);
        }
    }
    std::sort(wave1Order.begin(), wave1Order.end());

    std::vector<std::vector<std::size_t>> vehiclesAtStation(S);
    for (std::size_t vi = 0; vi < fleet.size(); ++vi) {
        vehiclesAtStation[stationIdxOfNode.at(fleet[vi].currentStationNode)].push_back(vi);
    }
    std::vector<std::size_t> nextFleetCursor(S, 0);

    for (const auto& [t, s, a] : wave1Order) {
        (void)t;
        for (int k = 0; k < cnt[s][a]; ++k) {
            const std::size_t vi = vehiclesAtStation[s][nextFleetCursor[s]++];
            emitSortie(fleet[vi], a, 1);
            need[a] -= 1;
        }
    }

    int waitingAfterW1 = 0;
    for (std::size_t a = 0; a < A; ++a) {
        plan.accidents[a].waitingAfterWave1 = need[a];
        waitingAfterW1 += need[a];
    }
    plan.waitingCountAfterWave1 = waitingAfterW1;
    if (waitingAfterW1 > 0) {
        plan.shortage = true;
        plan.hasWaitingQueue = true;
        plan.warnings.push_back("Đợt 1 thiếu xe: còn " + std::to_string(waitingAfterW1) +
                                " nạn nhân giữ trạng thái chờ xe đợt sau");
    }

    while (true) {
        int remaining = 0;
        for (int w : need) remaining += w;
        if (remaining <= 0) break;

        double minReady = INF;
        for (const SimVehicle& sv : fleet) {
            bool canReach = false;
            for (std::size_t a = 0; a < A; ++a) {
                if (need[a] > 0 && accTrees[a].distanceTo(sv.currentStationNode) < INF) {
                    canReach = true;
                    break;
                }
            }
            if (canReach && sv.readyTimeMin < minReady) {
                minReady = sv.readyTimeMin;
            }
        }
        if (!(minReady < INF)) break;

        std::size_t bestVi = fleet.size();
        std::size_t bestAcc = A;
        double bestTravelMin = INF;
        for (std::size_t vi = 0; vi < fleet.size(); ++vi) {
            if (fleet[vi].readyTimeMin > minReady + 1e-9) continue;
            for (std::size_t a = 0; a < A; ++a) {
                if (need[a] <= 0) continue;
                const double d = accTrees[a].distanceTo(fleet[vi].currentStationNode);
                if (d < bestTravelMin - 1e-9) {
                    bestTravelMin = d;
                    bestVi = vi;
                    bestAcc = a;
                }
            }
        }
        if (bestVi >= fleet.size() || bestAcc >= A) break;

        const int nextWave = fleet[bestVi].lastWave + 1;
        emitSortie(fleet[bestVi], bestAcc, nextWave);
        need[bestAcc] -= 1;
    }

    for (std::size_t a = 0; a < A; ++a) {
        plan.accidents[a].unserved = need[a];
        plan.totalUnserved += need[a];
        if (need[a] > 0) {
            plan.shortage = true;
            plan.warnings.push_back("KHÔNG THỂ TIẾP CẬN: điểm " + g.node(accidents[a].nodeId).label +
                                    " còn " + std::to_string(need[a]) + " nạn nhân không có đường đi từ trạm nào");
        }
    }

    plan.totalTimeH = plan.totalTimeMin / MINUTES_PER_HOUR;
    plan.maxTimeH = plan.maxWave1TimeMin / MINUTES_PER_HOUR;
    return plan;
}

DispatchPlan planDispatch(const Graph& g, const StationRegistry& stations,
                          const std::vector<Accident>& accidents, DispatchStrategy strategy) {
    DispatchOptions opts;
    opts.strategy = strategy;
    return planDispatch(g, stations, accidents, opts);
}

void commitDispatch(StationRegistry& stations, const DispatchPlan& plan) {
    for (const VehicleRoute& r : plan.routes) {
        if (r.wave == 1) {
            stations.consume(r.stationNode, 1);
        }
    }
}

DispatchPlan dispatch(const Graph& g, StationRegistry& stations,
                      const std::vector<Accident>& accidents, const DispatchOptions& options) {
    DispatchPlan plan = planDispatch(g, stations, accidents, options);
    commitDispatch(stations, plan);
    return plan;
}

DispatchPlan dispatch(const Graph& g, StationRegistry& stations,
                      const std::vector<Accident>& accidents, DispatchStrategy strategy) {
    DispatchOptions opts;
    opts.strategy = strategy;
    return dispatch(g, stations, accidents, opts);
}

}  // namespace amb
