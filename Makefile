CXX := clang++
FLAGS := -std=c++20 -Wall -Wextra -Wpedantic -O3
CORE := core/engine.hpp core/issues.def
WASM_FLAGS := --target=wasm32 -ffreestanding -fno-exceptions -fno-rtti -mbulk-memory
.PHONY: all test clean
all: Ocislu.html build/ocislu

build:
	mkdir -p $@

build/engine.wasm: core/wasm.cpp $(CORE) | build
	$(CXX) $(FLAGS) $(WASM_FLAGS) -c $< -o $@

clean:
	rm -rf build Ocislu.html

build/engine-test: tests/engine.cpp $(CORE) | build
	$(CXX) $(FLAGS) $< -o $@

test: build/engine-test all
	build/engine-test
	node tests/import.mjs
	node tests/matrix.mjs
	node tests/printer.mjs
	node tests/print-jobs.mjs
	node tests/sundai.mjs
	node tests/playback.mjs
	node tests/render.mjs
	node tests/standalone.mjs

build/ocislu: core/cli.cpp $(CORE) | build
	$(CXX) $(FLAGS) $< -o $@

Ocislu.html: build/engine.wasm tools/build.mjs tools/shared.mjs $(wildcard web/*)
	node tools/build.mjs

.PHONY: bench sanitize
bench: all
	node tools/benchmark.mjs --write
	time build/ocislu build/million.gcode

sanitize: | build
	$(CXX) -std=c++20 -O1 -g -fsanitize=address,undefined tests/engine.cpp -o build/checked
	build/checked

.PHONY: graphics
graphics: all
	node tests/render.mjs
	python3 tests/offscreen.py "$(ANGLE_DIR)"

# macOS USB serial diagnostics are separate from the portable viewer.
.PHONY: serial test-serial
serial: build/cr10-check

build/cr10-check: tools/cr10-check.cpp | build
	$(CXX) $(FLAGS) $< -o $@

build/serial-test: tests/serial.cpp tools/cr10-check.cpp | build
	$(CXX) $(FLAGS) -pthread $< -o $@

test-serial: build/cr10-check build/serial-test
	build/cr10-check --self-test
	build/serial-test

.PHONY: sundai-model print-files
sundai-model:
	node tools/sundai-model.mjs

print-files:
	node tools/export-print-jobs.mjs
