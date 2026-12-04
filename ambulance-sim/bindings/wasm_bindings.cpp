// wasm_bindings.cpp — Cổng giao tiếp WebAssembly (Emscripten Embind) cho amb::Engine
#include <emscripten/bind.h>

#include "ambulance/engine.hpp"

EMSCRIPTEN_BINDINGS(ambulance_engine) {
    emscripten::class_<amb::Engine>("Engine")
        .constructor<>()
        .function("getState", &amb::Engine::getState)
        .function("clearAll", &amb::Engine::clearAll)
        .function("loadDemo", &amb::Engine::loadDemo)
        .function("analyzeGraphJson", &amb::Engine::analyzeGraphJson)
        .function("addNode", &amb::Engine::addNode)
        .function("addNodeSmart", &amb::Engine::addNodeSmart)
        .function("moveNode", &amb::Engine::moveNode)
        .function("removeNode", &amb::Engine::removeNode)
        .function("addRoad", &amb::Engine::addRoad)
        .function("removeEdge", &amb::Engine::removeEdge)
        .function("suggestLengthKm", &amb::Engine::suggestLengthKm)
        .function("shortestPath", &amb::Engine::shortestPath)
        .function("distanceMatrix", &amb::Engine::distanceMatrix)
        .function("placeStations", &amb::Engine::placeStations)
        .function("addStation", &amb::Engine::addStation)
        .function("removeStation", &amb::Engine::removeStation)
        .function("setStationVehicles", &amb::Engine::setStationVehicles)
        .function("setAccident", &amb::Engine::setAccident)
        .function("removeAccident", &amb::Engine::removeAccident)
        .function("clearAccidents", &amb::Engine::clearAccidents)
        .function("setRtbOptions", &amb::Engine::setRtbOptions)
        .function("runDispatch", &amb::Engine::runDispatch)
        .function("resetSimulation", &amb::Engine::resetSimulation);
}

