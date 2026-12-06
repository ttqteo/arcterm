// conductor-waiting: the items a conductor's brakes put in Needs you (the check-in, the done report, the paused
// conductor) and the answers they take (docs/superpowers/specs/2026-12-05-kael-sync-conductor-brakes-design.md).
// kit is scenarios.mjs's JARVIS_KIT. Filled by the waiting items' task; this module is registered so every task that
// fills one lands in its own file.

export default function (kit) {
    return [];
}
