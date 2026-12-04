// Test Engine API: JSON output & end-to-end demo scenario (4 xe, 5 nạn nhân, giao lộ I1..I4)
#include <cctype>
#include <string>

#include "ambulance/engine.hpp"
#include "test_framework.hpp"

using namespace amb;

namespace {

class JsonChecker {
public:
    explicit JsonChecker(const std::string& s) : s_(s) {}
    bool valid() {
        skipWs();
        if (!value()) return false;
        skipWs();
        return i_ == s_.size();
    }

private:
    void skipWs() { while (i_ < s_.size() && std::isspace(static_cast<unsigned char>(s_[i_]))) ++i_; }
    bool lit(const char* w) {
        const std::string t(w);
        if (s_.compare(i_, t.size(), t) != 0) return false;
        i_ += t.size();
        return true;
    }
    bool str() {
        if (s_[i_] != '"') return false;
        ++i_;
        while (i_ < s_.size() && s_[i_] != '"') {
            if (static_cast<unsigned char>(s_[i_]) < 0x20) return false;
            if (s_[i_] == '\\') ++i_;
            ++i_;
        }
        if (i_ >= s_.size()) return false;
        ++i_;
        return true;
    }
    bool num() {
        const std::size_t st = i_;
        if (s_[i_] == '-') ++i_;
        while (i_ < s_.size() && (std::isdigit(static_cast<unsigned char>(s_[i_])) || s_[i_] == '.' ||
                                  s_[i_] == 'e' || s_[i_] == 'E' || s_[i_] == '+' || s_[i_] == '-'))
            ++i_;
        return i_ > st;
    }
    bool value() {
        skipWs();
        if (i_ >= s_.size()) return false;
        const char c = s_[i_];
        if (c == '{') {
            ++i_;
            skipWs();
            if (s_[i_] == '}') { ++i_; return true; }
            while (true) {
                skipWs();
                if (!str()) return false;
                skipWs();
                if (s_[i_++] != ':') return false;
                if (!value()) return false;
                skipWs();
                if (s_[i_] == ',') { ++i_; continue; }
                if (s_[i_] == '}') { ++i_; return true; }
                return false;
            }
        }
        if (c == '[') {
            ++i_;
            skipWs();
            if (s_[i_] == ']') { ++i_; return true; }
            while (true) {
                if (!value()) return false;
                skipWs();
                if (s_[i_] == ',') { ++i_; continue; }
                if (s_[i_] == ']') { ++i_; return true; }
                return false;
            }
        }
        if (c == '"') return str();
        if (c == 't') return lit("true");
        if (c == 'f') return lit("false");
        if (c == 'n') return lit("null");
        return num();
    }
    const std::string& s_;
    std::size_t i_ = 0;
};

bool isValidJson(const std::string& s) { return JsonChecker(s).valid(); }
bool isOk(const std::string& s) { return s.rfind("{\"ok\":true", 0) == 0; }
bool isErr(const std::string& s) { return s.rfind("{\"ok\":false", 0) == 0 && s.find("\"error\":") != std::string::npos; }
bool has(const std::string& s, const std::string& sub) { return s.find(sub) != std::string::npos; }

}  // namespace

TEST_CASE(engine_demo_and_multiwave_dispatch_json) {
    Engine e;
    const std::string demo = e.loadDemo();
    CHECK(isOk(demo) && isValidJson(demo));
    CHECK(has(demo, "\"pxPerKm\":60"));
    CHECK(has(demo, "\"mergeRadiusPx\":12"));
    CHECK(has(demo, "\"eulerFaces\":"));
    CHECK(e.stations().size() == 2);
    CHECK(e.stations().totalCapacity() == 4);

    const std::string plan = e.runDispatch(0, 0, true);
    CHECK(isOk(plan) && isValidJson(plan));
    CHECK(has(plan, "\"totalVictims\":5"));
    CHECK(has(plan, "\"wave1Dispatched\":4"));
    CHECK(has(plan, "\"waitingCountAfterWave1\":1"));
    CHECK(has(plan, "\"wavesCount\":2"));
    CHECK(has(plan, "\"totalDispatched\":5"));
    CHECK(has(plan, "\"returnRoute\":{"));

    const std::string reset = e.resetSimulation();
    CHECK(isOk(reset) && has(reset, "\"availableVehicles\":4"));
}

TEST_CASE(engine_smart_node_and_move_node_and_errors) {
    Engine e;
    CHECK(isErr(e.removeNode(999)));
    CHECK(isOk(e.addNode(100, 100)));
    CHECK(isOk(e.addNode(300, 100)));
    CHECK(isOk(e.addRoad(0, 1, 2, 0.0, 0.0)));
    CHECK(isOk(e.addNodeSmart(200, 107, true)));  // Cách cạnh 7px <= 10px => tự tách ngã ba
    CHECK(e.graph().nodeCount() == 3);
    CHECK(e.graph().edgeCount() == 2);
    CHECK(isOk(e.moveNode(2, 200, 120)));
    CHECK(isOk(e.clearAll()) && e.graph().nodeCount() == 0);
}

TEST_MAIN("Engine API - JSON Contract")
