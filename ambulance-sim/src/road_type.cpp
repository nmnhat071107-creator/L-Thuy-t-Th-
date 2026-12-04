#include "ambulance/road_type.hpp"

#include <cmath>
#include <sstream>

#include "ambulance/graph.hpp"

namespace amb {

SpeedRange speedRange(RoadType type) {
    switch (type) {
        case RoadType::Local:   return {20.0, 40.0, 30.0};
        case RoadType::Main:    return {40.0, 65.0, 50.0};
        case RoadType::Highway: return {70.0, 110.0, 80.0};
    }
    return {0.0, 0.0, 0.0};
}

std::string roadTypeName(RoadType type) {
    switch (type) {
        case RoadType::Local:   return "local";
        case RoadType::Main:    return "main";
        case RoadType::Highway: return "highway";
    }
    return "unknown";
}

std::string roadTypeLabelVi(RoadType type) {
    switch (type) {
        case RoadType::Local:   return "Đường nhánh";
        case RoadType::Main:    return "Đường chính";
        case RoadType::Highway: return "Cao tốc";
    }
    return "Không rõ";
}

std::string roadTypeColor(RoadType type) {
    switch (type) {
        case RoadType::Local:   return "#64748b";
        case RoadType::Main:    return "#cbd5e1";
        case RoadType::Highway: return "#06b6d4";
    }
    return "#94a3b8";
}

bool roadTypeFromInt(int code, RoadType& out) {
    if (code < 0 || code > 2) return false;
    out = static_cast<RoadType>(code);
    return true;
}

bool roadTypeFromString(const std::string& name, RoadType& out) {
    if (name == "local") { out = RoadType::Local; return true; }
    if (name == "main") { out = RoadType::Main; return true; }
    if (name == "highway") { out = RoadType::Highway; return true; }
    return false;
}

bool isValidSpeed(RoadType type, double speedKmh) {
    const SpeedRange r = speedRange(type);
    const double tol = 1e-9;
    return std::isfinite(speedKmh) && speedKmh >= r.minKmh - tol && speedKmh <= r.maxKmh + tol;
}

double resolveSpeed(RoadType type, double speedKmh) {
    if (!(speedKmh > 0.0)) return speedRange(type).defaultKmh;
    if (!isValidSpeed(type, speedKmh)) {
        const SpeedRange r = speedRange(type);
        std::ostringstream msg;
        msg << "Vận tốc " << speedKmh << " km/h nằm ngoài dải [" << r.minKmh << ", " << r.maxKmh
            << "] của loại đường '" << roadTypeLabelVi(type) << "'";
        throw GraphError(msg.str());
    }
    return speedKmh;
}

double pixelsToKm(double distPx) {
    return distPx / PX_PER_KM;
}

double travelTimeMinutes(double lengthKm, double speedKmh) {
    return (lengthKm / speedKmh) * MINUTES_PER_HOUR;
}

double travelTimeHours(double lengthKm, double speedKmh) {
    return lengthKm / speedKmh;
}

}  // namespace amb
#include "ambulance/road_type.hpp"

#include <cmath>
#include <sstream>

#include "ambulance/graph.hpp"

namespace amb {

SpeedRange speedRange(RoadType type) {
    switch (type) {
        case RoadType::Local:   return {20.0, 40.0, 30.0};
        case RoadType::Main:    return {40.0, 65.0, 50.0};
        case RoadType::Highway: return {70.0, 110.0, 80.0};
    }
    return {0.0, 0.0, 0.0};
}

std::string roadTypeName(RoadType type) {
    switch (type) {
        case RoadType::Local:   return "local";
        case RoadType::Main:    return "main";
        case RoadType::Highway: return "highway";
    }
    return "unknown";
}

std::string roadTypeLabelVi(RoadType type) {
    switch (type) {
        case RoadType::Local:   return "Đường nhánh";
        case RoadType::Main:    return "Đường chính";
        case RoadType::Highway: return "Cao tốc";
    }
    return "Không rõ";
}

std::string roadTypeColor(RoadType type) {
    switch (type) {
        case RoadType::Local:   return "#64748b";
        case RoadType::Main:    return "#cbd5e1";
        case RoadType::Highway: return "#06b6d4";
    }
    return "#94a3b8";
}

bool roadTypeFromInt(int code, RoadType& out) {
    if (code < 0 || code > 2) return false;
    out = static_cast<RoadType>(code);
    return true;
}

bool roadTypeFromString(const std::string& name, RoadType& out) {
    if (name == "local") { out = RoadType::Local; return true; }
    if (name == "main") { out = RoadType::Main; return true; }
    if (name == "highway") { out = RoadType::Highway; return true; }
    return false;
}

bool isValidSpeed(RoadType type, double speedKmh) {
    const SpeedRange r = speedRange(type);
    const double tol = 1e-9;
    return std::isfinite(speedKmh) && speedKmh >= r.minKmh - tol && speedKmh <= r.maxKmh + tol;
}

double resolveSpeed(RoadType type, double speedKmh) {
    if (!(speedKmh > 0.0)) return speedRange(type).defaultKmh;
    if (!isValidSpeed(type, speedKmh)) {
        const SpeedRange r = speedRange(type);
        std::ostringstream msg;
        msg << "Vận tốc " << speedKmh << " km/h nằm ngoài dải [" << r.minKmh << ", " << r.maxKmh
            << "] của loại đường '" << roadTypeLabelVi(type) << "'";
        throw GraphError(msg.str());
    }
    return speedKmh;
}

double pixelsToKm(double distPx) {
    return distPx / PX_PER_KM;
}

double travelTimeMinutes(double lengthKm, double speedKmh) {
    return (lengthKm / speedKmh) * MINUTES_PER_HOUR;
}

double travelTimeHours(double lengthKm, double speedKmh) {
    return lengthKm / speedKmh;
}

}  // namespace amb

