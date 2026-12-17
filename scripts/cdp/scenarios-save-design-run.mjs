// New run on a saved design: the button on the Later section's row and on the chunk panel, the launcher it opens filled in,
// and where the run stands until then
// (docs/superpowers/specs/2026-12-17-save-to-initiative-design.md, plan 2026-12-17-save-to-initiative.md Task 4).
//
// This file registers `save-design-run`. Task 1 only makes it exist and hands it the kit it is spread with in
// scenarios.mjs ({ ...JARVIS_KIT, ...RUN_START_KIT }); Task 4 fills in the steps (R-later, R-panel, R-goal, R-plan, R-tab,
// R-tab-gone, R-close, R-started, R-cancelled, R-queued, R-unqueued, R-spec-gone, R-board-gone), so no task edits
// scenarios.mjs.

export default function (_kit) {
    return [];
}
