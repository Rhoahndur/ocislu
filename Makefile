CXX := clang++
FLAGS := -std=c++20 -Wall -Wextra -Wpedantic -O3
CORE := core/engine.hpp core/issues.def
WASM_FLAGS := --target=wasm32 -ffreestanding -fno-exceptions -fno-rtti -mbulk-memory
.PHONY: all test clean
all: build/engine.wasm

build:
	mkdir -p $@

build/engine.wasm: core/wasm.cpp $(CORE) | build
	$(CXX) $(FLAGS) $(WASM_FLAGS) -c $< -o $@

clean:
	rm -rf build Ocislu.html

build/engine-test: tests/engine.cpp $(CORE) | build
	$(CXX) $(FLAGS) $< -o $@

test: build/engine-test build/engine.wasm
	build/engine-test
