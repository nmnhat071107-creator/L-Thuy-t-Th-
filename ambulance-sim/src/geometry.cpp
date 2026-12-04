#include "ambulance/geometry.hpp"

#include <algorithm>
#include <cmath>

namespace amb {

Point operator+(Point a, Point b) { return {a.x + b.x, a.y + b.y}; }
Point operator-(Point a, Point b) { return {a.x - b.x, a.y - b.y}; }
Point operator*(Point a, double k) { return {a.x * k, a.y * k}; }

double dot(Point a, Point b) { return a.x * b.x + a.y * b.y; }
double cross(Point a, Point b) { return a.x * b.y - a.y * b.x; }
double cross(Point o, Point a, Point b) { return cross(a - o, b - o); }
double distance(Point a, Point b) { return std::hypot(a.x - b.x, a.y - b.y); }
bool samePoint(Point a, Point b) { return distance(a, b) < EPS; }

double signedDistanceToLine(Point a, Point b, Point p) {
    const double len = distance(a, b);
    if (len < EPS) return distance(a, p);
    return cross(a, b, p) / len;
}

double projectParam(Point a, Point b, Point p) {
    const Point ab = b - a;
    const double len2 = dot(ab, ab);
    if (len2 < EPS * EPS) return 0.0;
    return dot(p - a, ab) / len2;
}

SegmentProjection projectPointOnSegment(Point a, Point b, Point p) {
    const Point ab = b - a;
    const double len2 = dot(ab, ab);
    double lam = 0.0;
    if (len2 >= EPS * EPS) {
        lam = std::max(0.0, std::min(1.0, dot(p - a, ab) / len2));
    }
    const Point pt = a + ab * lam;
    return {pt, lam, distance(pt, p)};
}

double distancePointToSegment(Point a, Point b, Point p) {
    return projectPointOnSegment(a, b, p).distance;
}

bool pointOnSegmentInterior(Point a, Point b, Point p, double* lambdaOut) {
    const double len = distance(a, b);
    if (len < EPS) return false;
    if (std::fabs(signedDistanceToLine(a, b, p)) > EPS) return false;
    const double lam = projectParam(a, b, p);
    if (lam * len <= EPS || (1.0 - lam) * len <= EPS) return false;
    if (lambdaOut != nullptr) *lambdaOut = lam;
    return true;
}

bool pointOnSegment(Point a, Point b, Point p) {
    if (samePoint(a, p) || samePoint(b, p)) return true;
    return pointOnSegmentInterior(a, b, p, nullptr);
}

namespace {
bool strictlyOpposite(double u, double v) {
    return (u > EPS && v < -EPS) || (u < -EPS && v > EPS);
}
}  // namespace

SegmentIntersection intersectSegments(Point a, Point b, Point c, Point d) {
    SegmentIntersection res;
    const double lenAB = distance(a, b);
    const double lenCD = distance(c, d);
    if (lenAB < EPS || lenCD < EPS) return res;

    const double d1 = signedDistanceToLine(a, b, c);
    const double d2 = signedDistanceToLine(a, b, d);
    const double d3 = signedDistanceToLine(c, d, a);
    const double d4 = signedDistanceToLine(c, d, b);

    // Trường hợp 1: hai đoạn thẳng hàng
    if (std::fabs(d1) <= EPS && std::fabs(d2) <= EPS) {
        const double t1 = projectParam(a, b, c);
        const double t2 = projectParam(a, b, d);
        const double lo = std::max(0.0, std::min(t1, t2));
        const double hi = std::min(1.0, std::max(t1, t2));
        const double overlapLen = (hi - lo) * lenAB;
        if (overlapLen > EPS) {
            res.relation = SegmentRelation::CollinearOverlap;
        } else if (overlapLen >= -EPS) {
            res.relation = SegmentRelation::Touch;
            res.point = a + (b - a) * lo;
            res.lambda = lo;
        }
        return res;
    }

    // Trường hợp 2: cắt chéo thật sự tại phần trong (chữ X)
    if (strictlyOpposite(d1, d2) && strictlyOpposite(d3, d4)) {
        res.relation = SegmentRelation::Proper;
        res.mu = d1 / (d1 - d2);
        res.lambda = d3 / (d3 - d4);
        res.point = a + (b - a) * res.lambda;
        return res;
    }

    // Trường hợp 3: chạm nhau tại đầu mút (chữ T / chữ V)
    if (pointOnSegment(a, b, c)) { res.relation = SegmentRelation::Touch; res.point = c; return res; }
    if (pointOnSegment(a, b, d)) { res.relation = SegmentRelation::Touch; res.point = d; return res; }
    if (pointOnSegment(c, d, a)) { res.relation = SegmentRelation::Touch; res.point = a; return res; }
    if (pointOnSegment(c, d, b)) { res.relation = SegmentRelation::Touch; res.point = b; return res; }
    return res;
}

}  // namespace amb
#include "ambulance/geometry.hpp"

#include <algorithm>
#include <cmath>

namespace amb {

Point operator+(Point a, Point b) { return {a.x + b.x, a.y + b.y}; }
Point operator-(Point a, Point b) { return {a.x - b.x, a.y - b.y}; }
Point operator*(Point a, double k) { return {a.x * k, a.y * k}; }

double dot(Point a, Point b) { return a.x * b.x + a.y * b.y; }
double cross(Point a, Point b) { return a.x * b.y - a.y * b.x; }
double cross(Point o, Point a, Point b) { return cross(a - o, b - o); }
double distance(Point a, Point b) { return std::hypot(a.x - b.x, a.y - b.y); }
bool samePoint(Point a, Point b) { return distance(a, b) < EPS; }

double signedDistanceToLine(Point a, Point b, Point p) {
    const double len = distance(a, b);
    if (len < EPS) return distance(a, p);
    return cross(a, b, p) / len;
}

double projectParam(Point a, Point b, Point p) {
    const Point ab = b - a;
    const double len2 = dot(ab, ab);
    if (len2 < EPS * EPS) return 0.0;
    return dot(p - a, ab) / len2;
}

SegmentProjection projectPointOnSegment(Point a, Point b, Point p) {
    const Point ab = b - a;
    const double len2 = dot(ab, ab);
    double lam = 0.0;
    if (len2 >= EPS * EPS) {
        lam = std::max(0.0, std::min(1.0, dot(p - a, ab) / len2));
    }
    const Point pt = a + ab * lam;
    return {pt, lam, distance(pt, p)};
}

double distancePointToSegment(Point a, Point b, Point p) {
    return projectPointOnSegment(a, b, p).distance;
}

bool pointOnSegmentInterior(Point a, Point b, Point p, double* lambdaOut) {
    const double len = distance(a, b);
    if (len < EPS) return false;
    if (std::fabs(signedDistanceToLine(a, b, p)) > EPS) return false;
    const double lam = projectParam(a, b, p);
    if (lam * len <= EPS || (1.0 - lam) * len <= EPS) return false;
    if (lambdaOut != nullptr) *lambdaOut = lam;
    return true;
}

bool pointOnSegment(Point a, Point b, Point p) {
    if (samePoint(a, p) || samePoint(b, p)) return true;
    return pointOnSegmentInterior(a, b, p, nullptr);
}

namespace {
bool strictlyOpposite(double u, double v) {
    return (u > EPS && v < -EPS) || (u < -EPS && v > EPS);
}
}  // namespace

SegmentIntersection intersectSegments(Point a, Point b, Point c, Point d) {
    SegmentIntersection res;
    const double lenAB = distance(a, b);
    const double lenCD = distance(c, d);
    if (lenAB < EPS || lenCD < EPS) return res;

    const double d1 = signedDistanceToLine(a, b, c);
    const double d2 = signedDistanceToLine(a, b, d);
    const double d3 = signedDistanceToLine(c, d, a);
    const double d4 = signedDistanceToLine(c, d, b);

    if (std::fabs(d1) <= EPS && std::fabs(d2) <= EPS) {
        const double t1 = projectParam(a, b, c);
        const double t2 = projectParam(a, b, d);
        const double lo = std::max(0.0, std::min(t1, t2));
        const double hi = std::min(1.0, std::max(t1, t2));
        const double overlapLen = (hi - lo) * lenAB;
        if (overlapLen > EPS) {
            res.relation = SegmentRelation::CollinearOverlap;
        } else if (overlapLen >= -EPS) {
            res.relation = SegmentRelation::Touch;
            res.point = a + (b - a) * lo;
            res.lambda = lo;
        }
        return res;
    }

    if (strictlyOpposite(d1, d2) && strictlyOpposite(d3, d4)) {
        res.relation = SegmentRelation::Proper;
        res.mu = d1 / (d1 - d2);
        res.lambda = d3 / (d3 - d4);
        res.point = a + (b - a) * res.lambda;
        return res;
    }

    if (pointOnSegment(a, b, c)) { res.relation = SegmentRelation::Touch; res.point = c; return res; }
    if (pointOnSegment(a, b, d)) { res.relation = SegmentRelation::Touch; res.point = d; return res; }
    if (pointOnSegment(c, d, a)) { res.relation = SegmentRelation::Touch; res.point = a; return res; }
    if (pointOnSegment(c, d, b)) { res.relation = SegmentRelation::Touch; res.point = b; return res; }
    return res;
}

}  // namespace amb

