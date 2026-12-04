// ambulance_cli.cpp — Chạy kịch bản demo & xuất JSON mẫu chuẩn hóa cho web/mock/
#include <cstdio>
#include <fstream>
#include <string>

#include "ambulance/engine.hpp"

using namespace amb;

namespace {

void writeFile(const std::string& dir, const std::string& name, const std::string& content) {
    if (dir.empty()) return;
    const std::string path = dir + "/" + name;
    std::ofstream out(path, std::ios::binary);
    if (!out) {
        std::fprintf(stderr, "Không ghi được %s\n", path.c_str());
        return;
    }
    out << content << "\n";
    std::printf("  -> Đã ghi %s\n", path.c_str());
}

}  // namespace

int main(int argc, char** argv) {
    std::string jsonDir;
    for (int i = 1; i < argc; ++i) {
        if (std::string(argv[i]) == "--json-dir" && i + 1 < argc) {
            jsonDir = argv[++i];
        }
    }

    Engine e;
    const std::string demoJson = e.loadDemo();
    writeFile(jsonDir, "01_loadDemo.json", demoJson);

    const std::string dispatchJson = e.runDispatch(0, 0, true);
    writeFile(jsonDir, "05_runDispatch.json", dispatchJson);

    std::printf("=== AMBULANCE-SIM CLI ===\n");
    std::printf("Đồ thị: |V|=%zu, |E|=%zu, Trạm=%zu, Tổng xe=%d\n",
                e.graph().nodeCount(), e.graph().edgeCount(),
                e.stations().size(), e.stations().totalCapacity());
    return 0;
}
