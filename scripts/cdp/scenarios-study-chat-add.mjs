// English study mode, five more features (docs/superpowers/specs/2026-12-10-study-five-features-design.md): Chat's selection bar with Add to words (the `w` button) and Quick translate's Add to notebook.
// Task 6 fills this file with the scenario `study-chat-add`. Task 1 only registers it in scenarios.mjs, so the five features each
// own a scenario file of their own and none edits another's. The study RPCs are stubbed in the page, as
// scenarios-study-surface.mjs does with installMock: a scenario never opens a real agent and never calls a model.

export default function (kit) {
    return [];
}
