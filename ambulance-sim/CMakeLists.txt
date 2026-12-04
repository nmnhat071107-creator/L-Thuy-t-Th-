cmake_minimum_required(VERSION 3.16)
project(AmbulanceDispatchSim LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
  set(CMAKE_BUILD_TYPE Debug CACHE STRING "Build type" FORCE)
endif()

# ---------------- Lõi C++ (không phụ thuộc Web) ----------------
add_library(ambulance_core STATIC
  src/road_type.cpp
  src/geometry.cpp
  src/graph.cpp
  src/planar_insert.cpp
  src/shortest_path.cpp
  src/station_placement.cpp
  src/stations.cpp
  src/dispatch.cpp
  src/json_writer.cpp
  src/engine.cpp
)
target_include_directories(ambulance_core PUBLIC ${CMAKE_CURRENT_SOURCE_DIR}/include)

if(MSVC)
  target_compile_options(ambulance_core PUBLIC /W4 /WX /utf-8 /permissive-)
else()
  target_compile_options(ambulance_core PUBLIC -Wall -Wextra -Wpedantic -Wshadow -Werror)
endif()

# ---------------- Bản WebAssembly (Emscripten) ----------------
if(EMSCRIPTEN)
  add_executable(ambulance_wasm bindings/wasm_bindings.cpp)
  target_link_libraries(ambulance_wasm PRIVATE ambulance_core)
  target_link_options(ambulance_wasm PRIVATE
    -lembind
    -sMODULARIZE=1
    -sEXPORT_ES6=1
    -sEXPORT_NAME=createAmbulanceModule
    -sALLOW_MEMORY_GROWTH=1
    -sENVIRONMENT=web)
  set_target_properties(ambulance_wasm PROPERTIES
    OUTPUT_NAME "ambulance"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY ${CMAKE_CURRENT_SOURCE_DIR}/web/wasm)
  return()
endif()

# ---------------- CLI tạo JSON mẫu & kiểm tra nhanh ----------------
add_executable(ambulance_cli apps/ambulance_cli.cpp)
target_link_libraries(ambulance_cli PRIVATE ambulance_core)

# ---------------- Bộ kiểm thử đơn vị (Unit Tests) ----------------
enable_testing()
set(AMB_TESTS
  test_phase1_graph
  test_phase2_intersection
  test_phase3_paths_stations
  test_phase4_dispatch
  test_engine_api
)
foreach(t IN LISTS AMB_TESTS)
  add_executable(${t} tests/${t}.cpp)
  target_link_libraries(${t} PRIVATE ambulance_core)
  add_test(NAME ${t} COMMAND ${t})
endforeach()
