// The brainstorm's talk phase in the right rail: the question is drawn in the rail's Brainstorm tab, not in the center
// (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md, plan
// docs/superpowers/plans/2026-12-14-brainstorm-in-right-rail.md). The scenarios of this file are written against the
// plan's "Shared contract" selectors:
//
//   brainstorm-rail-tab    the tab's width and grip, the question in [data-brainstorm-talk], the keys, the design opened from
//                          the tab, the folds, and the header's, the tree's and Alt+C's doors (Task 7)
//   brainstorm-rail-chat   Chat's pointer line [data-chat-bscard-rail] and the Confirm card (Task 7)
//
// `kit` is scenarios.mjs's BS_KIT. Task 6 holds the file's place and the kit's talk-phase helpers it will use: bsShowTalk
// (the rail on the agent's Brainstorm tab), bsOpenDesignFromTab (the talk view's link to the design), bsCloseRail,
// bsRailTab (the shown rail tab's key, null while the rail is hidden) and the talk-aware bsRead (its `talk` field says
// whether the question was read from [data-brainstorm-talk]).

export default function (_kit) {
    return [];
}
