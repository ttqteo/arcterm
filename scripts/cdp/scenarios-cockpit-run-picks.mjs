// cockpit-run-picks: what a run's card in the Cockpit's cards view says and keeps
// (docs/superpowers/specs/2026-12-06-kael-sync-cockpit-picks-design.md, "3." the wait's owner, "4." the card says whose
// turn and stays while its land is under way, "6." a live worker row's diff stat). kit is scenarios.mjs's RUN_PICKS_KIT:
// JARVIS_KIT (arrangeFixtureRun, teardownFixtureRun, waitForDispatch) plus seedDag, fstWriteRun and the attention-cross-channel
// gate helpers (ATTN_TASKS, attnParkAtGate, ATTN_TICK_SETTLE_MS).
//
// No steps yet: the tasks that build each pick add theirs here. The attention list is never written by hand (the poller
// reloads it); a wait comes from a real fixture run, and the roster has one writer per scenario (the fixture run's roster
// file or setRoster, never both).

export default function (kit) {
    return [];
}
