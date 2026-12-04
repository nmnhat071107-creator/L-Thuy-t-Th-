// stations.hpp — Quản lý trạm cứu thương (S1, S2, ...) & biên chế đội xe (AMB-01, AMB-02, ...)
#pragma once

#include <map>
#include <string>
#include <vector>

#include "ambulance/graph.hpp"

namespace amb {

enum class VehicleStatus {
    Idle = 0,             // Sẵn sàng tại trạm (IDLE)
    EnRoute = 1,          // Xuất kích đến hiện trường (EN_ROUTE)
    OnScene = 2,          // Sơ cứu tại hiện trường (ON_SCENE)
    ReturningToBase = 3   // Chạy về trạm cứu thương (RETURNING_TO_BASE)
};

std::string vehicleStatusName(VehicleStatus s);
std::string vehicleStatusLabelVi(VehicleStatus s);

struct Station {
    int nodeId = -1;
    int number = 0;      // 1, 2, ... -> tên S1, S2, ...
    int capacity = 2;    // Số xe biên chế tại trạm (1..10)
    int available = 2;   // Số xe hiện đang IDLE tại trạm

    std::string code() const { return "S" + std::to_string(number); }
    std::string name() const { return "Trạm S" + std::to_string(number); }
};

struct Vehicle {
    std::string id;          // "AMB-01", "AMB-02", ...
    int index = 0;           // 1, 2, ...
    int homeStationNode = -1;
    int currentStationNode = -1;
    VehicleStatus status = VehicleStatus::Idle;
    bool carryingVictim = false;
    int currentWave = 0;
    int targetAccidentNode = -1;
    int returnStationNode = -1;
};

class StationRegistry {
public:
    static constexpr int MIN_VEHICLES = 1;
    static constexpr int MAX_VEHICLES = 10;
    static constexpr int DEFAULT_VEHICLES = 2;

    void addStation(const Graph& g, int nodeId, int vehicles = DEFAULT_VEHICLES);
    void removeStation(int nodeId);
    void setVehicles(int nodeId, int vehicles);

    bool has(int nodeId) const { return stations_.count(nodeId) > 0; }
    const Station& get(int nodeId) const;
    std::vector<Station> list() const;  // Sắp theo number tăng dần
    std::size_t size() const { return stations_.size(); }

    int totalCapacity() const;
    int totalAvailable() const;

    // Sinh danh sách đội xe ban đầu (AMB-01..AMB-N) dựa trên biên chế các trạm.
    std::vector<Vehicle> buildFleet() const;

    void consume(int nodeId, int count);
    void release(int nodeId, int count);
    void resetAvailability();
    void syncWithGraph(const Graph& g);
    void clear();

private:
    static void validateVehicles(int vehicles);
    std::map<int, Station> stations_;  // nodeId -> Station
    int nextNumber_ = 1;
};

}  // namespace amb
// stations.hpp — Quản lý trạm cứu thương (S1, S2, ...) & biên chế đội xe (AMB-01, AMB-02, ...)
#pragma once

#include <map>
#include <string>
#include <vector>

#include "ambulance/graph.hpp"

namespace amb {

enum class VehicleStatus {
    Idle = 0,             // Sẵn sàng tại trạm (IDLE)
    EnRoute = 1,          // Xuất kích đến hiện trường (EN_ROUTE)
    OnScene = 2,          // Sơ cứu tại hiện trường (ON_SCENE)
    ReturningToBase = 3   // Chạy về trạm cứu thương (RETURNING_TO_BASE)
};

std::string vehicleStatusName(VehicleStatus s);
std::string vehicleStatusLabelVi(VehicleStatus s);

struct Station {
    int nodeId = -1;
    int number = 0;      // 1, 2, ... -> S1, S2, ...
    int capacity = 2;    // Số xe biên chế tại trạm (1..10)
    int available = 2;   // Số xe đang IDLE tại trạm

    std::string code() const { return "S" + std::to_string(number); }
    std::string name() const { return "Trạm S" + std::to_string(number); }
};

struct Vehicle {
    std::string id;          // "AMB-01", "AMB-02", ...
    int index = 0;
    int homeStationNode = -1;
    int currentStationNode = -1;
    VehicleStatus status = VehicleStatus::Idle;
    bool carryingVictim = false;
    int currentWave = 0;
    int targetAccidentNode = -1;
    int returnStationNode = -1;
};

class StationRegistry {
public:
    static constexpr int MIN_VEHICLES = 1;
    static constexpr int MAX_VEHICLES = 10;
    static constexpr int DEFAULT_VEHICLES = 2;

    void addStation(const Graph& g, int nodeId, int vehicles = DEFAULT_VEHICLES);
    void removeStation(int nodeId);
    void setVehicles(int nodeId, int vehicles);

    bool has(int nodeId) const { return stations_.count(nodeId) > 0; }
    const Station& get(int nodeId) const;
    std::vector<Station> list() const;
    std::size_t size() const { return stations_.size(); }

    int totalCapacity() const;
    int totalAvailable() const;

    std::vector<Vehicle> buildFleet() const;

    void consume(int nodeId, int count);
    void release(int nodeId, int count);
    void resetAvailability();
    void syncWithGraph(const Graph& g);
    void clear();

private:
    static void validateVehicles(int vehicles);
    std::map<int, Station> stations_;
    int nextNumber_ = 1;
};

}  // namespace amb

