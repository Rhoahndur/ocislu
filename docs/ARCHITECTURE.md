# Implementation notes

## Data path

1. The main thread keeps a local File reference and sends it to a dedicated worker. The worker inspects the header and footer for slicer, width, dialect and time hints. The rest of the data is read in blocks of up to 256 KiB. Blocks end on a complete line. The source index holds byte offsets so Unicode comments do not shift selection.
2. Apple Clang compiles a freestanding, single-translation-unit C++20 interpreter. Both the native CLI and WebAssembly build instantiate the same engine with different sinks. The CLI can discard each move immediately. The worker provides a fixed 1 MiB linear memory with a separate stack, parser, 8,192-record output batch and input window.
3. Each indexed segment is 56 bytes. A double stores cumulative seconds. Start and end XYZ, extrusion delta, requested speed and bead width use floats. Source line, logical layer and kind/feature flags use unsigned 32-bit integers. Parsing and physical coordinates use doubles before emission. There is no object per segment in JavaScript.
4. The worker transfers the finished index. Where resizable ArrayBuffers are available, the index grows by batch. On older engines fixed buffers are collected and joined. Uploads from large resizable buffers use a 4 MiB staging window. Cancel terminates the worker, discards its preview and restores the previous job.
5. Time, source line and print-order layer are monotone indexes. Lower-bound searches locate an instruction or a time. A single source line can span many segments, for example an arc or a retract recovery. Partial playback interpolates the active segment. The source pane reads only a small window of lines around the selection.
6. The renderer uses the same records as per-instance attributes. In the ID pass an RGB value encodes the segment number. A one-pixel scissor limits readback. During long forward playback the renderer retains completed geometry and depth separately from the interpolated tip. Orbit, zoom, filter changes, reverse seeks and a new upload invalidate the corresponding prefix. Unsupported framebuffer configurations fall back to drawing the visible range directly.

## Why this toolchain

The target Mac has Xcode's Clang with the wasm32 backend. The parser uses no C++ standard library in the worker. The single object compiled with explicit WebAssembly export names is directly instantiable on the tested Clang version. It imports memory, stack, table, math and two callbacks from the host. This is a narrow build contract. Adding another translation unit, static initialization or runtime dependencies may require a real WebAssembly linker. Run the native/Wasm parity tests when changing the compiler or core.

A command tokenizer alone cannot resolve a path. The state machine has to account for firmware-specific modes, G92 offsets, partial retraction recovery and ambiguous motion. The first version keeps the tokenizer and interpreter together, so they can be tested against the same fixtures without a package dependency. No third-party slicer source, profiles or models are bundled. The optional offscreen test uses an independently installed ANGLE build. Any future distribution of an embedded slicer or binary decoder needs its own dependency and license review.

## Interpretation boundaries

- Positions begin unknown. Commands before a known XYZ position can establish an anchor but cannot produce a connecting line. Unknown macros break the path and invalidate the absolute E reference. Relative movement cannot recover an unknown axis. Mode and offset changes inside arbitrary macros cannot be inferred.
- The [Marlin M82 notes](https://marlinfw.org/docs/gcode/M082.html) describe the G90/G91 mode reset. [Klipper's movement implementation](https://github.com/Klipper3d/klipper/blob/master/klippy/extras/gcode_move.py) combines the global and extrusion-relative modes. The interpreter models this difference. It does not load firmware configuration or execute arbitrary extensions.
- Explicit layer hints and changes in deposition Z drive layer numbering. Travel hops alone do not create layers. Sequential or sloping paths can make logical layers ambiguous. XY arcs accept I/J centers or signed R radii and interpolate Z. Other planes, multi-turn variants and implausible radii are flagged.
- [Prusa binary files](https://help.prusa3d.com/article/binary-g-code_646763), sliced archives and raw meshes require a different input stage. For this release the viewer asks for exported plain text instructions.
- Slicer time and nominal motion time come from different sources. Commands that have no known speed contribute no modeled duration. If the whole selection has zero modeled duration the timeline falls back to move progress at 20 segments per second before the playback multiplier.
- Printer bounds are rectangular and operate on indexed path endpoints. They are informational and do not model bed meshes, obstructions or full nozzle geometry.
