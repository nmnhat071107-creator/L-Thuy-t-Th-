// road_type.hpp — Phân loại 3 cấp đường & công thức trọng số thời gian (60px = 1 km)
#pragma once

#include <string>

namespace amb {

// Quy ước tỷ lệ bản đồ: 60 pixel trên canvas = 1 km thực tế.
constexpr double PX_PER_KM = 60.0;
constexpr double MINUTES_PER_HOUR = 60.0;

// 3 cấp đường theo đặc tả:
//   - Local   (Đường nhánh): 30 km/h (xám tối)
//   - Main    (Đường chính): 50 km/h (trắng xám)
//   - Highway (Cao tốc):     80 km/h (xanh cyan)
enum class RoadType {
    Local = 0,    // Đường nhánh: 30 km/h
    Main = 1,     // Đường chính: 50 km/h
    Highway = 2   // Cao tốc:     80 km/h
};

struct SpeedRange {
    double minKmh;
    double maxKmh;
    double defaultKmh;
};

SpeedRange speedRange(RoadType type);

// Tên kỹ thuật ('local', 'main', 'highway') và tên hiển thị tiếng Việt.
std::string roadTypeName(RoadType type);
std::string roadTypeLabelVi(RoadType type);
std::string roadTypeColor(RoadType type);

bool roadTypeFromInt(int code, RoadType& out);
bool roadTypeFromString(const std::string& name, RoadType& out);

// Kiểm tra vận tốc có hợp lệ trong dải cho phép hay không.
bool isValidSpeed(RoadType type, double speedKmh);

// Nếu speedKmh <= 0 thì dùng vận tốc mặc định (30 / 50 / 80 km/h);
// nếu > 0 nhưng nằm ngoài dải hợp lệ thì ném GraphError.
double resolveSpeed(RoadType type, double speedKmh);

// Quy đổi khoảng cách pixel trên bản đồ (60px = 1 km) sang kilômét.
double pixelsToKm(double distPx);

// Công thức tính thời gian di chuyển (phút): t_min = (s / v_tb) * 60.
double travelTimeMinutes(double lengthKm, double speedKmh);

// Thời gian di chuyển (giờ): t_h = s / v_tb.
double travelTimeHours(double lengthKm, double speedKmh);

}  // namespace amb
// road_type.hpp — Phân loại 3 cấp đường & công thức trọng số thời gian (60px = 1 km)
#pragma once

#include <string>

namespace amb {

// Quy ước tỷ lệ bản đồ: 60 pixel trên canvas = 1 km thực tế.
constexpr double PX_PER_KM = 60.0;
constexpr double MINUTES_PER_HOUR = 60.0;

// 3 cấp đường theo đặc tả:
//   - Local   (Đường nhánh): 30 km/h (xám tối)
//   - Main    (Đường chính): 50 km/h (trắng xám)
//   - Highway (Cao tốc):     80 km/h (xanh cyan)
enum class RoadType {
    Local = 0,    // Đường nhánh: 30 km/h
    Main = 1,     // Đường chính: 50 km/h
    Highway = 2   // Cao tốc:     80 km/h
};

struct SpeedRange {
    double minKmh;
    double maxKmh;
    double defaultKmh;
};

SpeedRange speedRange(RoadType type);

std::string roadTypeName(RoadType type);
std::string roadTypeLabelVi(RoadType type);
std::string roadTypeColor(RoadType type);

bool roadTypeFromInt(int code, RoadType& out);
bool roadTypeFromString(const std::string& name, RoadType& out);

bool isValidSpeed(RoadType type, double speedKmh);
double resolveSpeed(RoadType type, double speedKmh);

// Quy đổi khoảng cách Euclid trên bản đồ (60px = 1 km) sang km.
double pixelsToKm(double distPx);

// Trọng số mỗi cạnh: thời gian di chuyển (phút) = (s / v_tb) * 60.
double travelTimeMinutes(double lengthKm, double speedKmh);

// Thời gian di chuyển quy đổi ra giờ = s / v_tb.
double travelTimeHours(double lengthKm, double speedKmh);

}  // namespace amb

