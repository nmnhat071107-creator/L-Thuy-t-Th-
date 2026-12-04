#include "ambulance/stations.hpp"

#include <algorithm>
#include <cstdio>

namespace amb {

std::string vehicleStatusName(VehicleStatus s) {
    switch (s) {
        case VehicleStatus::Idle:            return "IDLE";
        case VehicleStatus::EnRoute:         return "EN_ROUTE";
        case VehicleStatus::OnScene:         return "ON_SCENE";
        case VehicleStatus::ReturningToBase: return "RETURNING_TO_BASE";
    }
    return "IDLE";
}

std::string vehicleStatusLabelVi(VehicleStatus s) {
    switch (s) {
        case VehicleStatus::Idle:            return "Sẵn sàng tại trạm";
        case VehicleStatus::EnRoute:         return "Xuất kích đến hiện trường";
        case VehicleStatus::OnScene:         return "Sơ cứu tại hiện trường";
        case VehicleStatus::ReturningToBase: return "Chạy về trạm cứu thương";
    }
    return "Không rõ";
}

void StationRegistry::validateVehicles(int vehicles) {
    if (vehicles < MIN_VEHICLES || vehicles > MAX_VEHICLES) {
        throw GraphError("Số xe mỗi trạm phải từ " + std::to_string(MIN_VEHICLES) + " đến " +
                         std::to_string(MAX_VEHICLES));
    }
}

void StationRegistry::addStation(const Graph& g, int nodeId, int vehicles) {
    if (!g.hasNode(nodeId)) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    if (has(nodeId)) throw GraphError("Điểm " + g.node(nodeId).label + " đã là trạm cứu thương");
    validateVehicles(vehicles);
    Station s;
    s.nodeId = nodeId;
    s.number = nextNumber_++;
    s.capacity = vehicles;
    s.available = vehicles;
    stations_[nodeId] = s;
}

void StationRegistry::removeStation(int nodeId) {
    if (!has(nodeId)) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm cứu thương");
    stations_.erase(nodeId);
}

void StationRegistry::setVehicles(int nodeId, int vehicles) {
    validateVehicles(vehicles);
    auto it = stations_.find(nodeId);
    if (it == stations_.end()) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm");
    it->second.capacity = vehicles;
    it->second.available = vehicles;
}

const Station& StationRegistry::get(int nodeId) const {
    auto it = stations_.find(nodeId);
    if (it == stations_.end()) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm");
    return it->second;
}

std::vector<Station> StationRegistry::list() const {
    std::vector<Station> out;
    out.reserve(stations_.size());
    for (const auto& kv : stations_) out.push_back(kv.second);
    std::sort(out.begin(), out.end(), [](const Station& a, const Station& b) { return a.number < b.number; });
    return out;
}

int StationRegistry::totalCapacity() const {
    int total = 0;
    for (const auto& kv : stations_) total += kv.second.capacity;
    return total;
}

int StationRegistry::totalAvailable() const {
    int total = 0;
    for (const auto& kv : stations_) total += kv.second.available;
    return total;
}

std::vector<Vehicle> StationRegistry::buildFleet() const {
    std::vector<Vehicle> fleet;
    int globalIdx = 0;
    for (const Station& s : list()) {
        for (int k = 0; k < s.capacity; ++k) {
            ++globalIdx;
            char buf[16];
            std::snprintf(buf, sizeof(buf), "AMB-%02d", globalIdx);
            Vehicle v;
            v.id = buf;
            v.index = globalIdx;
            v.homeStationNode = s.nodeId;
            v.currentStationNode = s.nodeId;
            v.status = VehicleStatus::Idle;
            fleet.push_back(v);
        }
    }
    return fleet;
}

void StationRegistry::consume(int nodeId, int count) {
    auto it = stations_.find(nodeId);
    if (it == stations_.end()) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm");
    if (count < 0 || count > it->second.available) throw GraphError(it->second.name() + " không đủ xe");
    it->second.available -= count;
}

void StationRegistry::release(int nodeId, int count) {
    auto it = stations_.find(nodeId);
    if (it == stations_.end()) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm");
    if (count < 0) return;
    it->second.available = std::min(it->second.capacity, it->second.available + count);
}

void StationRegistry::resetAvailability() {
    for (auto& kv : stations_) kv.second.available = kv.second.capacity;
}

void StationRegistry::syncWithGraph(const Graph& g) {
    for (auto it = stations_.begin(); it != stations_.end();) {
        if (!g.hasNode(it->first)) it = stations_.erase(it);
        else ++it;
    }
}

void StationRegistry::clear() {
    stations_.clear();
    nextNumber_ = 1;
}

}  // namespace amb
#include "ambulance/stations.hpp"

#include <algorithm>
#include <cstdio>

namespace amb {

std::string vehicleStatusName(VehicleStatus s) {
    switch (s) {
        case VehicleStatus::Idle:            return "IDLE";
        case VehicleStatus::EnRoute:         return "EN_ROUTE";
        case VehicleStatus::OnScene:         return "ON_SCENE";
        case VehicleStatus::ReturningToBase: return "RETURNING_TO_BASE";
    }
    return "IDLE";
}

std::string vehicleStatusLabelVi(VehicleStatus s) {
    switch (s) {
        case VehicleStatus::Idle:            return "Sẵn sàng tại trạm";
        case VehicleStatus::EnRoute:         return "Xuất kích đến hiện trường";
        case VehicleStatus::OnScene:         return "Sơ cứu tại hiện trường";
        case VehicleStatus::ReturningToBase: return "Chạy về trạm cứu thương";
    }
    return "Không rõ";
}

void StationRegistry::validateVehicles(int vehicles) {
    if (vehicles < MIN_VEHICLES || vehicles > MAX_VEHICLES) {
        throw GraphError("Số xe mỗi trạm phải từ " + std::to_string(MIN_VEHICLES) + " đến " +
                         std::to_string(MAX_VEHICLES));
    }
}

void StationRegistry::addStation(const Graph& g, int nodeId, int vehicles) {
    if (!g.hasNode(nodeId)) throw GraphError("Không tồn tại điểm có id " + std::to_string(nodeId));
    if (has(nodeId)) throw GraphError("Điểm " + g.node(nodeId).label + " đã là trạm cứu thương");
    validateVehicles(vehicles);
    Station s;
    s.nodeId = nodeId;
    s.number = nextNumber_++;
    s.capacity = vehicles;
    s.available = vehicles;
    stations_[nodeId] = s;
}

void StationRegistry::removeStation(int nodeId) {
    if (!has(nodeId)) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm cứu thương");
    stations_.erase(nodeId);
}

void StationRegistry::setVehicles(int nodeId, int vehicles) {
    validateVehicles(vehicles);
    auto it = stations_.find(nodeId);
    if (it == stations_.end()) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm");
    it->second.capacity = vehicles;
    it->second.available = vehicles;
}

const Station& StationRegistry::get(int nodeId) const {
    auto it = stations_.find(nodeId);
    if (it == stations_.end()) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm");
    return it->second;
}

std::vector<Station> StationRegistry::list() const {
    std::vector<Station> out;
    out.reserve(stations_.size());
    for (const auto& kv : stations_) out.push_back(kv.second);
    std::sort(out.begin(), out.end(), [](const Station& a, const Station& b) { return a.number < b.number; });
    return out;
}

int StationRegistry::totalCapacity() const {
    int total = 0;
    for (const auto& kv : stations_) total += kv.second.capacity;
    return total;
}

int StationRegistry::totalAvailable() const {
    int total = 0;
    for (const auto& kv : stations_) total += kv.second.available;
    return total;
}

std::vector<Vehicle> StationRegistry::buildFleet() const {
    std::vector<Vehicle> fleet;
    int globalIdx = 0;
    for (const Station& s : list()) {
        for (int k = 0; k < s.capacity; ++k) {
            ++globalIdx;
            char buf[16];
            std::snprintf(buf, sizeof(buf), "AMB-%02d", globalIdx);
            Vehicle v;
            v.id = buf;
            v.index = globalIdx;
            v.homeStationNode = s.nodeId;
            v.currentStationNode = s.nodeId;
            v.status = VehicleStatus::Idle;
            fleet.push_back(v);
        }
    }
    return fleet;
}

void StationRegistry::consume(int nodeId, int count) {
    auto it = stations_.find(nodeId);
    if (it == stations_.end()) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm");
    if (count < 0 || count > it->second.available) throw GraphError(it->second.name() + " không đủ xe");
    it->second.available -= count;
}

void StationRegistry::release(int nodeId, int count) {
    auto it = stations_.find(nodeId);
    if (it == stations_.end()) throw GraphError("Điểm " + std::to_string(nodeId) + " không phải trạm");
    if (count < 0) return;
    it->second.available = std::min(it->second.capacity, it->second.available + count);
}

void StationRegistry::resetAvailability() {
    for (auto& kv : stations_) kv.second.available = kv.second.capacity;
}

void StationRegistry::syncWithGraph(const Graph& g) {
    for (auto it = stations_.begin(); it != stations_.end();) {
        if (!g.hasNode(it->first)) it = stations_.erase(it);
        else ++it;
    }
}

void StationRegistry::clear() {
    stations_.clear();
    nextNumber_ = 1;
}

}  // namespace amb

