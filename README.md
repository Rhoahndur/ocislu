# Ocislu

Inspect sliced filament prints at the level of individual nozzle moves. Ocislu is a local toolpath viewer and nominal replay simulator for desktop browsers, designed for development on an Apple silicon MacBook Air.

The project targets single-nozzle text G-code from PrusaSlicer, Cura and OrcaSlicer. A C++20 core shares the motion model between native tests and a WebAssembly worker. WebGL renders the print. Files stay on the computer. Ocislu never sends instructions to a printer.

See the [implementation plan](PRINT_PLAN.md) for milestones, compatibility goals and the distinction between motion replay and physical prediction.
# ocislu
