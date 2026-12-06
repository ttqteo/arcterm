// cockpit-lead-stream: a kept run card keeps its lead's transcript stream
// (docs/superpowers/specs/2026-12-06-kael-sync-cockpit-picks-design.md, "5." a kept card keeps its stream). An idle lead past
// the 5-minute grace still streams while `runCardKept` (cardgridlayout.ts) keeps its run's card, and stops being streamed once
// the run finishes and its land settles. kit is scenarios.mjs's RUN_PICKS_KIT: JARVIS_KIT (arrangeFixtureRun,
// teardownFixtureRun, waitForDispatch) plus seedDag, fstWriteRun and the attention-cross-channel gate helpers (ATTN_TASKS,
// attnParkAtGate, ATTN_TICK_SETTLE_MS).
//
// No steps yet: the task that builds the stream rule adds its steps here.

export default function (kit) {
    return [];
}
