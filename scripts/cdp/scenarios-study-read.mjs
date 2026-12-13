// English study mode, Listen and the slow read (docs/superpowers/specs/2026-12-13-study-listen-slow-read-design.md,
// decision 2): the Study surface's Read tab (frontend/app/view/study/studyreadview.tsx), one long reply read one part at a
// time and then checked with a one- or two-sentence summary.
//
// This file is empty on purpose: the plan's Read tab task fills it as the scenario `study-read` (the studyread and
// studyreadcheck RPCs stubbed in the page with installMock, as scenarios-study-surface.mjs does, and window.speechSynthesis
// stubbed where a step reads aloud). It is registered in scenarios.mjs now so that task only has to add the steps.

export default function (kit) {
    return [];
}
