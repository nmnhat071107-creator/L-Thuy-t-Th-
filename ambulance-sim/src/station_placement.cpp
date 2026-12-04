#include "ambulance/station_placement.hpp"

#include <algorithm>
#include <cmath>
#include <functional>

namespace amb {
namespace placement {

namespace {
constexpr double TIE = 1e-12;

bool better(const Score& a, const Score& b, PlacementObjective objective) {
    if (objective == PlacementObjective::KCenter) {
        if (a.maxTime < b.maxTime - TIE) return true;
        if (a.maxTime > b.maxTime + TIE) return false;
        return a.sumTime < b.sumTime - TIE;
    }
    if (a.sumTime < b.sumTime - TIE) return true;
    if (a.sumTime > b.sumTime + TIE) return false;
    return a.maxTime < b.maxTime - TIE;
}
}  // namespace

Score evaluate(const DistanceMatrix& m, const std::vector<int>& centers) {
    Score s;
    s.maxTime = 0.0;
    s.sumTime = 0.0;
    for (std::size_t i = 0; i < m.size(); ++i) {
        double best = INF;
        for (int c : centers) best = std::min(best, m.timeMin[static_cast<std::size_t>(c)][i]);
        s.maxTime = std::max(s.maxTime, best);
        s.sumTime += best;
    }
    return s;
}

double combinations(int n, int k) {
    if (k < 0 || k > n) return 0.0;
    double r = 1.0;
    for (int i = 1; i <= k; ++i) r = r * (n - k + i) / i;
    return r;
}

std::vector<int> bruteForce(const DistanceMatrix& m, int k, PlacementObjective objective) {
    const int n = static_cast<int>(m.size());
    const auto un = static_cast<std::size_t>(n);
    std::vector<std::vector<double>> layer(static_cast<std::size_t>(k) + 1, std::vector<double>(un, INF));
    std::vector<int> current, best;
    Score bestScore;

    std::function<void(int, int)> rec = [&](int start, int depth) {
        const auto d = static_cast<std::size_t>(depth);
        if (depth == k) {
            Score s;
            s.maxTime = 0.0;
            s.sumTime = 0.0;
            for (std::size_t i = 0; i < un; ++i) {
                s.maxTime = std::max(s.maxTime, layer[d][i]);
                s.sumTime += layer[d][i];
            }
            if (best.empty() || better(s, bestScore, objective)) {
                best = current;
                bestScore = s;
            }
            return;
        }
        for (int c = start; c <= n - (k - depth); ++c) {
            const auto& row = m.timeMin[static_cast<std::size_t>(c)];
            for (std::size_t i = 0; i < un; ++i) layer[d + 1][i] = std::min(layer[d][i], row[i]);
            current.push_back(c);
            rec(c + 1, depth + 1);
            current.pop_back();
        }
    };
    rec(0, 0);
    return best;
}

namespace {
void swapImprove(const DistanceMatrix& m, std::vector<int>& centers, PlacementObjective objective) {
    const int n = static_cast<int>(m.size());
    Score cur = evaluate(m, centers);
    bool improved = true;
    int rounds = 0;
    while (improved && rounds++ < 1000) {
        improved = false;
        for (std::size_t pos = 0; pos < centers.size() && !improved; ++pos) {
            for (int cand = 0; cand < n && !improved; ++cand) {
                if (std::find(centers.begin(), centers.end(), cand) != centers.end()) continue;
                const int old = centers[pos];
                centers[pos] = cand;
                const Score s = evaluate(m, centers);
                if (better(s, cur, objective)) {
                    cur = s;
                    improved = true;
                } else {
                    centers[pos] = old;
                }
            }
        }
    }
}
}  // namespace

std::vector<int> kCenterGonzalez(const DistanceMatrix& m, int k) {
    const std::size_t n = m.size();
    std::size_t first = 0;
    double bestEcc = INF;
    for (std::size_t i = 0; i < n; ++i) {
        double ecc = 0.0;
        for (std::size_t j = 0; j < n; ++j) ecc = std::max(ecc, m.timeMin[i][j]);
        if (i == 0 || ecc < bestEcc - TIE) {
            bestEcc = ecc;
            first = i;
        }
    }
    std::vector<int> centers{static_cast<int>(first)};
    std::vector<double> nearest = m.timeMin[first];
    while (static_cast<int>(centers.size()) < k) {
        std::size_t far = n;
        for (std::size_t j = 0; j < n; ++j) {
            if (std::find(centers.begin(), centers.end(), static_cast<int>(j)) != centers.end()) continue;
            if (far == n || nearest[j] > nearest[far] + TIE) far = j;
        }
        centers.push_back(static_cast<int>(far));
        for (std::size_t j = 0; j < n; ++j) nearest[j] = std::min(nearest[j], m.timeMin[far][j]);
    }
    if (k > 1) swapImprove(m, centers, PlacementObjective::KCenter);
    return centers;
}

std::vector<int> kMedianGreedySwap(const DistanceMatrix& m, int k) {
    const std::size_t n = m.size();
    std::vector<int> centers;
    std::vector<double> nearest(n, INF);
    while (static_cast<int>(centers.size()) < k) {
        std::size_t pick = n;
        double pickSum = INF;
        for (std::size_t c = 0; c < n; ++c) {
            if (std::find(centers.begin(), centers.end(), static_cast<int>(c)) != centers.end()) continue;
            double sum = 0.0;
            for (std::size_t i = 0; i < n; ++i) sum += std::min(nearest[i], m.timeMin[c][i]);
            if (pick == n || sum < pickSum - TIE) {
                pick = c;
                pickSum = sum;
            }
        }
        centers.push_back(static_cast<int>(pick));
        for (std::size_t i = 0; i < n; ++i) nearest[i] = std::min(nearest[i], m.timeMin[pick][i]);
    }
    swapImprove(m, centers, PlacementObjective::KMedian);
    return centers;
}

}  // namespace placement

PlacementResult placeStations(const Graph& g, int k, PlacementObjective objective,
                              const PlacementOptions& options) {
    const int n = static_cast<int>(g.nodeCount());
    if (n == 0) throw GraphError("Bản đồ chưa có điểm nào");
    if (k < 1 || k > n) {
        throw GraphError("Số trạm k phải nằm trong [1, " + std::to_string(n) + "]");
    }
    const DistanceMatrix m = allPairsDijkstra(g);

    PlacementResult res;
    std::vector<int> centers;
    if (placement::combinations(n, k) * n <= options.bruteForceBudget) {
        centers = placement::bruteForce(m, k, objective);
        res.exact = true;
        res.method = "brute-force";
    } else if (objective == PlacementObjective::KCenter) {
        centers = placement::kCenterGonzalez(m, k);
        res.method = "gonzalez+swap";
    } else {
        centers = placement::kMedianGreedySwap(m, k);
        res.method = "greedy+teitz-bart";
    }

    const placement::Score score = placement::evaluate(m, centers);
    res.maxTimeMin = score.maxTime;
    res.avgTimeMin = score.sumTime / static_cast<double>(n);
    res.maxTimeH = std::isfinite(res.maxTimeMin) ? (res.maxTimeMin / MINUTES_PER_HOUR) : INF;
    res.avgTimeH = std::isfinite(res.avgTimeMin) ? (res.avgTimeMin / MINUTES_PER_HOUR) : INF;

    for (int c : centers) res.stationNodeIds.push_back(m.nodeIds[static_cast<std::size_t>(c)]);
    res.nodeIds = m.nodeIds;
    for (std::size_t i = 0; i < m.size(); ++i) {
        int bestStation = -1;
        double bestTime = INF;
        for (int c : centers) {
            if (m.timeMin[static_cast<std::size_t>(c)][i] < bestTime) {
                bestTime = m.timeMin[static_cast<std::size_t>(c)][i];
                bestStation = m.nodeIds[static_cast<std::size_t>(c)];
            }
        }
        res.assignedStation.push_back(bestStation);
    }
    return res;
}

}  // namespace amb
