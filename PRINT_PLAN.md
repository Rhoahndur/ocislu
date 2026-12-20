# 3D print visualizer and simulator

**Proposal for review · December 2026**

Start with a local, browser-based viewer for single-nozzle filament printing (FDM/FFF). A user should be able to open a sliced file, see where plastic goes, and replay any part of the job before committing time and material. No printer connection or account required.

The first milestone should answer one product question. Can someone spot and explain a questionable move faster here than in their slicer? [PrusaSlicer already provides a standalone viewer](https://help.prusa3d.com/article/prusaslicer-g-code-viewer_193152). Our proposed advantage is a consistent inspection workflow across slicers, with a direct link from a visible path to the instruction that produced it and a clear indication of what the viewer could interpret.

## What the user sees

1. **Open a job.** Drop in local text G-code. Show the detected slicer, likely firmware dialect, units, and any assumptions. Ask for a machine profile only when needed for machine-specific checks.
2. **Inspect the whole print.** Orbit and zoom around the bed. Switch to top view, isolate the first layer or a range, and toggle travel paths. Color by movement type, requested speed, or feature where labeled.
3. **Watch it print.** Play, pause, change speed, step one move, jump to a layer, or drag the timeline. The nozzle follows the path and deposited lines accumulate behind it. Future geometry can be shown faintly for context.
4. **Investigate a move.** Select a segment to see its source line, XYZ position, extrusion change, and requested feed rate. Selecting a warning jumps to the affected instruction. Keep the 3D view, layer selection, timeline, and source pane synchronized.
5. **Review uncertainty.** Separate confirmed instructions from inferred layers, missing metadata, and unknown motion. Display the slicer's time estimate separately from calculated motion time.

**Example walkthrough** — Open a bracket with supports, isolate the first layer, then jump to the first bridge. Step through the last travel move and first extrusion. Check what is underneath by hiding the current layer. Repeat in a second slicer's export using the same controls.

## Compatibility targets

These are proposed test targets. Claim support only for export formats and profiles that pass the test suite.

| Ecosystem | Initial scope | Extension |
| --- | --- | --- |
| [PrusaSlicer](https://github.com/prusa3d/PrusaSlicer) | Plain text G-code and available layer and feature annotations | Decode [binary G-code](https://help.prusa3d.com/article/binary-g-code_646763) using libbgcode after feasibility review |
| [UltiMaker Cura](https://github.com/Ultimaker/CuraEngine) | Text G-code from standard filament profiles, including Cura layer and feature comments | Evaluate CuraEngine for slicing models locally |
| [OrcaSlicer](https://github.com/OrcaSlicer/OrcaSlicer/wiki/import_export) | Exported text G-code, including supported arc moves | Extract per-plate paths from sliced 3MF packages and evaluate [CLI slicing](https://github.com/OrcaSlicer/OrcaSlicer/wiki/cli_actions) |
| [Marlin](https://marlinfw.org/docs/gcode/G090.html) and [Klipper](https://www.klipper3d.org/G-Codes.html) | Separate interpretation rules for standard moves and extrusion modes | Profile-specific motion limits and known macro behavior |
| Other slicers and RepRapFirmware | Best-effort standard text moves with explicit coverage report | Add dialect fixtures before promising compatibility |
| [OctoPrint](https://docs.octoprint.org/en/main/api/job.html) and [Moonraker](https://moonraker.readthedocs.io/en/latest/external_api/printer/) | No connection needed | Read-only job progress overlay after matching the exact file. Reported file progress can lead physical movement |

A raw STL or unsliced 3MF needs a slicer plus printer, material, and process settings to produce a toolpath. If users primarily start from models, move one slicer integration ahead of broad format support. Do not infer a print sequence from the mesh alone.

## Simulation fidelity

| Level | What it answers | Validation |
| --- | --- | --- |
| 1 · Toolpath replay, first release | Where does the nozzle move, in what order, and when is material deposited? | Compare coordinates, extrusion events, layer transitions, and selected frames with known files and native previews |
| 2 · Machine timing, follow-up | How long might each section take on a specified printer? | Model acceleration, junction speeds, axis limits and waits. Compare against measured jobs per profile and publish error ranges |
| 3 · Physical behavior, research | Could sagging, curling, or a collision occur? | Start with one measurable failure mode and controlled tests. Material and machine calibration are prerequisites for predictive claims |

For level 1, advance moves using distance and commanded feed rate where known. Label this as nominal motion time. Mark heating, homing, macros, and other unknown durations. Render approximate bead widths using available settings. A preview cannot certify that a print will succeed.

## Delivery plan

Rough engineering effort for one experienced developer working on a standalone desktop-browser app. Re-estimate after the first milestone. Assumes sample files and access to slicer previews. Excludes hardware integration, physical validation, and embedded slicing.

| Milestone | Effort | Exit test |
| --- | --- | --- |
| 0 · Check the approach | 2–3 days | Slice the same supported bracket in all three slicers. Compare existing viewers, test a reusable parser against tricky moves, and document license and performance constraints before choosing dependencies |
| 1 · First working replay | 4–6 days | Open one text file locally. Render travel and extrusion, orbit, scrub, and select a move. Replaying and seeking to the same move give identical results |
| 2 · Three-slicer coverage | 5–8 days | Verify the fixture matrix below, including dialect changes, arcs, warnings, and partially understood files |
| 3 · Inspection and performance | 4–7 days | Complete layer and feature controls, timed playback, diagnostics, large-file tests, and a short usability trial |

**Planning range** — 15–24 developer days, about 3–5 working weeks. Review after milestone 0 and again after the first replay. If time is tight, defer feature coloring and detailed bead geometry before compromising path accuracy or warning visibility.

## Technical approach

- Parse local files incrementally in a browser worker. Detect binary and archive signatures early and give export guidance for unsupported inputs. Never execute macros, send machine commands, or upload files.
- Keep a state machine for position, units, coordinate offsets, feed rate, extrusion mode, and retraction balance. Cover G0/G1, common XY G2/G3 arcs, G90/G91, M82/M83, and G92. Test dialect-specific interactions. Preserve line references when subdividing arcs.
- Distinguish travel, retract, prime, and deposition. Track actual deposition height to avoid treating a Z-hop as a layer. Use comments as hints. Allow unknown features. Flag continuous spiral paths and sequential printing when layer inference is unreliable.
- If a command could change position in an unknown way, flag the affected interval and resume trusted geometry only when state is established. Never draw a fabricated connecting line. Reject unsupported multi-tool jobs clearly.
- Store moves in compact numeric arrays with layer, source, and cumulative time indexes. Use batched WebGL geometry and draw only the visible range. Benchmark thin paths first, then add bead detail where useful.
- Make bed limits optional and profile-dependent. Distinguish purge and parking moves from model deposition. Suppress bounds claims without a known origin and build volume.

## Release checks

- **Compatibility** — Keep 12 baseline exports covering three slicers, two firmware targets, and two models (a simple calibration part and a supported bracket). Record slicer versions, profiles, and expected first, middle, and final layer views. Compare each export with its own native preview.
- **Correctness** — Add hand-checked snippets for relative extrusion, coordinate resets, retract and recovery, Z-hops, arcs, missing comments, custom start macros, and malformed files. Require matching endpoints within 0.01 mm for supported linear commands and no silent loss of motion.
- **Responsiveness** — Proposed targets on a named reference laptop are first visible paths within 2 seconds, at least 30 fps while orbiting a million-move job, and seek response within 100 ms after indexing. Measure peak memory and verify cancellation during import.
- **Usefulness** — Ask five printer owners to locate a first-layer gap and trace a long travel move in both their usual viewer and the prototype. Record time and errors. Aim for four of five completing both tasks unaided and compare median times before expanding scope.

## Decisions for the first review

1. Do users arrive with sliced files or raw models? This determines whether slicing is on the critical path.
2. Which real printer and slicer profiles should anchor testing? Start with one Marlin and one Klipper setup if available.
3. Is the main outcome visual inspection, accurate duration, or predicting failed prints? The estimate covers visual inspection and nominal playback only.

Resin workflows, multi-material changes, direct printer control, and full thermal or mechanical simulation need separate plans.
