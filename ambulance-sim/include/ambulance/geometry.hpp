// geometry.hpp — Hình học 2D phẳng: khoảng cách, chiếu vuông góc, giao điểm đoạn thẳng
#pragma once

namespace amb {

constexpr double EPS = 1e-6;  // Sai số số thực chuẩn cho hình học phẳng

struct Point {
    double x = 0.0;
    double y = 0.0;
};

Point operator+(Point a, Point b);
Point operator-(Point a, Point b);
Point operator*(Point a, double k);

double dot(Point a, Point b);
double cross(Point a, Point b);            // a.x*b.y - a.y*b.x
double cross(Point o, Point a, Point b);    // (a-o) x (b-o)
double distance(Point a, Point b);
bool samePoint(Point a, Point b);          // khoảng cách < EPS

// Khoảng cách có dấu từ P tới đường thẳng AB (dương nếu P nằm bên trái hướng A->B).
double signedDistanceToLine(Point a, Point b, Point p);

// Tham số chiếu tuyến tính của P lên đường thẳng AB: H = A + lambda * (B - A).
double projectParam(Point a, Point b, Point p);

// Kết quả chiếu vuông góc P lên đoạn thẳng AB (lambda được kẹp vào [0, 1]).
struct SegmentProjection {
    Point point;
    double lambda = 0.0;
    double distance = 0.0;
};

SegmentProjection projectPointOnSegment(Point a, Point b, Point p);
double distancePointToSegment(Point a, Point b, Point p);

// Kiểm tra P có nằm ở phần trong của đoạn AB (cách 2 đầu mút > EPS).
bool pointOnSegmentInterior(Point a, Point b, Point p, double* lambdaOut = nullptr);

// Kiểm tra P có nằm trên đoạn AB (bao gồm cả đầu mút).
bool pointOnSegment(Point a, Point b, Point p);

enum class SegmentRelation {
    None,              // Không giao nhau
    Proper,            // Cắt chéo thật sự tại phần trong của cả 2 đoạn (chữ X)
    Touch,             // Chạm nhau tại đầu mút (chữ T, chữ V, nối dài)
    CollinearOverlap   // Thẳng hàng và chồng lấn một đoạn có độ dài > EPS
};

struct SegmentIntersection {
    SegmentRelation relation = SegmentRelation::None;
    Point point;
    double lambda = 0.0;  // Tham số giao điểm dọc theo AB
    double mu = 0.0;      // Tham số giao điểm dọc theo CD
};

// Tính giao điểm 2 đoạn thẳng AB và CD trong O(1).
SegmentIntersection intersectSegments(Point a, Point b, Point c, Point d);

}  // namespace amb
// geometry.hpp — Hình học 2D phẳng: khoảng cách, chiếu vuông góc, giao điểm đoạn thẳng
#pragma once

namespace amb {

constexpr double EPS = 1e-6;  // Sai số số thực chuẩn cho hình học phẳng

struct Point {
    double x = 0.0;
    double y = 0.0;
};

Point operator+(Point a, Point b);
Point operator-(Point a, Point b);
Point operator*(Point a, double k);

double dot(Point a, Point b);
double cross(Point a, Point b);            // a.x*b.y - a.y*b.x
double cross(Point o, Point a, Point b);    // (a-o) x (b-o)
double distance(Point a, Point b);
bool samePoint(Point a, Point b);          // khoảng cách < EPS

// Khoảng cách có dấu từ P tới đường thẳng AB.
double signedDistanceToLine(Point a, Point b, Point p);

// Tham số chiếu tuyến tính của P lên đường thẳng AB: H = A + lambda * (B - A).
double projectParam(Point a, Point b, Point p);

struct SegmentProjection {
    Point point;
    double lambda = 0.0;
    double distance = 0.0;
};

// Chiếu vuông góc P lên đoạn thẳng AB (lambda kẹp vào [0, 1]).
SegmentProjection projectPointOnSegment(Point a, Point b, Point p);
double distancePointToSegment(Point a, Point b, Point p);

// P nằm ở phần trong của đoạn AB (cách 2 đầu mút > EPS).
bool pointOnSegmentInterior(Point a, Point b, Point p, double* lambdaOut = nullptr);

// P nằm trên đoạn AB (bao gồm cả đầu mút).
bool pointOnSegment(Point a, Point b, Point p);

enum class SegmentRelation {
    None,              // Không giao nhau
    Proper,            // Cắt chéo thật sự tại phần trong của cả 2 đoạn (chữ X)
    Touch,             // Chạm nhau tại đầu mút (chữ T, chữ V, nối dài)
    CollinearOverlap   // Thẳng hàng và chồng lấn đoạn có độ dài > EPS
};

struct SegmentIntersection {
    SegmentRelation relation = SegmentRelation::None;
    Point point;
    double lambda = 0.0;
    double mu = 0.0;
};

// Giao điểm 2 đoạn thẳng AB và CD trong O(1).
SegmentIntersection intersectSegments(Point a, Point b, Point c, Point d);

}  // namespace amb

