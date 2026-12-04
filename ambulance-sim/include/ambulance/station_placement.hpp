// station_placement.hpp — Thuật toán đặt k trạm cứu thương tối ưu K-Center (Minimax) & K-Median
#pragma once

#include <string>
#include <vector>

#include "ambulance/graph.hpp"
#include "ambulance/shortest_path.hpp"

namespace amb {

enum class PlacementObjective {
    KCenter = 0,  // Chính: Minimax (tối thiểu hóa thời gian phản ứng lớn nhất tới mọi đỉnh)
    KMedian = 1   // Phụ: Minisum (tối thiểu hóa thời gian trung bình toàn mạng lưới)
};

struct PlacementOptions {
    double bruteForceBudget = 2e7;
};

struct PlacementResult {
    std::vector<int> stationNodeIds;
    double maxTimeMin = INF;
    double avgTimeMin = INF;
    double maxTimeH = INF;
    double avgTimeH = INF;
    bool exact = false;
    std::string method;                // "brute-force" | "gonzalez+swap" | "greedy+teitz-bart"
    std::vector<int> nodeIds;
    std::vector<int> assignedStation;  // Đỉnh trạm gần nhất cho từng node (Voronoi trên đồ thị)
};

PlacementResult placeStations(const Graph& g, int k,
                              PlacementObjective objective = PlacementObjective::KCenter,
                              const PlacementOptions& options = {});

namespace placement {

struct Score {
    double maxTime = INF;
    double sumTime = INF;
};

Score evaluate(const DistanceMatrix& m, const std::vector<int>& centers);
double combinations(int n, int k);

std::vector<int> bruteForce(const DistanceMatrix& m, int k, PlacementObjective objective);
std::vector<int> kCenterGonzalez(const DistanceMatrix& m, int k);
std::vector<int> kMedianGreedySwap(const DistanceMatrix& m, int k);

}  // namespace placement

}  // namespace amb
