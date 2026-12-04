# Makefile dự phòng (MinGW / GCC / Clang)
CXX      ?= g++
CXXFLAGS ?= -std=c++17 -O1 -g -Wall -Wextra -Wpedantic -Wshadow -Werror -Iinclude
BUILD    := build-make

SRCS  := $(wildcard src/*.cpp)
OBJS  := $(patsubst src/%.cpp,$(BUILD)/%.o,$(SRCS))
TESTS := test_phase1_graph test_phase2_intersection test_phase3_paths_stations test_phase4_dispatch test_engine_api
TEST_BINS := $(addprefix $(BUILD)/,$(TESTS))

.PHONY: all test demo clean

all: $(BUILD)/ambulance_cli $(TEST_BINS)

$(BUILD):
	mkdir -p $(BUILD)

$(BUILD)/%.o: src/%.cpp include/ambulance/*.hpp | $(BUILD)
	$(CXX) $(CXXFLAGS) -c $< -o $@

$(BUILD)/libambulance_core.a: $(OBJS)
	ar rcs $@ $^

$(BUILD)/ambulance_cli: apps/ambulance_cli.cpp $(BUILD)/libambulance_core.a
	$(CXX) $(CXXFLAGS) $< -L$(BUILD) -lambulance_core -o $@

$(BUILD)/test_%: tests/test_%.cpp tests/test_framework.hpp $(BUILD)/libambulance_core.a
	$(CXX) $(CXXFLAGS) $< -L$(BUILD) -lambulance_core -o $@

test: $(TEST_BINS)
	@for t in $(TEST_BINS); do ./$$t; done
	@echo "==> ALL TESTS PASSED"

demo: $(BUILD)/ambulance_cli
	./$(BUILD)/ambulance_cli

clean:
	rm -rf $(BUILD)
