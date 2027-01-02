// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Some binding `when(ctx)` predicates (bindings.ts) read state KeyContext does not carry — e.g. the
// Diff surface's compare/filter posture — because ctx is only what the dispatcher needs and a
// predicate is free to read anything live via globalStore. The dispatcher never goes stale from this:
// it re-derives ctx and re-evaluates every predicate on every keydown. A reactive consumer that only
// re-renders on atom subscriptions — the hints footer — has nothing to subscribe to for that state.
//
// Rather than have the footer enumerate those atoms itself (coupling it to whatever a predicate
// happens to read today, so the same staleness returns the next time a predicate is added over a new
// one), watch them here, once, and expose a single version counter. New predicate-only state joins
// PREDICATE_ATOMS below; the footer never changes. Subscribing to the atom itself, not wrapping its
// setters, means every writer is covered automatically — including one outside the atom's own module
// (filessurface.tsx flips diffScopeAtom directly when the picker jumps to a different agent, without
// going through comparestore.ts's enterCompare/leaveCompare). See docs/open-issues.md, "Hints-footer
// staleness".
//
// PREDICATE_ATOMS is hand-maintained — it has to be, since deriving it automatically would mean
// changing every when(ctx) predicate to read through a tracked `get` instead of globalStore.get, which
// is a much larger change than this bug warrants. The risk that creates (an atom added to a predicate
// without a matching entry here) is caught mechanically, not by memory: store.test.ts's "PREDICATE_ATOMS
// completeness" test evaluates every registered predicate's when() over a full KeyContext sweep with
// globalStore.get instrumented, and fails if a predicate reads an atom this list doesn't have, or if
// this list has an atom no predicate reads. Keep that test passing rather than trusting this comment.

import { escapeMenusOpenAtom } from "@/app/hook/useEscapeClose";
import { globalStore } from "@/app/store/jotaiStore";
import { centerModeAtom } from "@/app/view/agents/agentcenter";
import { getProcExitAtom } from "@/app/view/agents/agentcontrollerstore";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { brainstormAtom } from "@/app/view/agents/brainstormstore";
import { canvasGalleryAtom } from "@/app/view/agents/canvasgallerystore";
import { canvasStateAtom } from "@/app/view/agents/canvasstore";
import { chatFocusReadIdsAtom, docFocusReadOnAtom } from "@/app/view/agents/chatfocusreadstore";
import { liveJudgeAtom } from "@/app/view/agents/chatsuggeststore";
import { compareOnAtom } from "@/app/view/agents/comparestore";
import { councilChatNavAtom } from "@/app/view/agents/councilchatnav";
import { docReviewStateAtom } from "@/app/view/agents/docreviewstore";
import { historyFiltersAtom } from "@/app/view/agents/githistorystore";
import { agentGridAtom } from "@/app/view/agents/gridstore";
import { activeReviewKeyAtom, lineReviewsAtom } from "@/app/view/agents/linecommentstore";
import { peerWorkingAtom } from "@/app/view/agents/peerblockstore";
import { changesShownAtom } from "@/app/view/agents/railchangesstore";
import { dockedTerminalAtom, terminalFullscreenAtom } from "@/app/view/agents/railstore";
import { renamingRowAtom } from "@/app/view/agents/rowrenameatom";
import { focusSubagentAtom } from "@/app/view/agents/subagentsstore";
import { tabSwitcherAtom } from "@/app/view/agents/tabswitcherstore";
import { usageLensAtom, usageWorkItemAtom, usageWorkScopeAtom } from "@/app/view/agents/usagestore";
import { codeTreeFocusedAtom } from "@/app/view/code/codestore";
import { autonomyPanelOpenAtom } from "@/app/view/jarvis/autonomyladder";
import { councilSheetAtom } from "@/app/view/jarvis/councilsheetstore";
import { chunkViewOpenAtom, initiativeSheetOpenAtom, sheetChunkMoveAtom } from "@/app/view/jarvis/initiativesheetstore";
import {
    briefCursorInitiativeAtom,
    briefPeekRecordAtom,
    chunkMoveAtom,
    trackerMenuAtom,
} from "@/app/view/jarvis/jarvisstore";
import { petPeekOpenAtom } from "@/app/view/jarvis/petstore";
import { reviewModeAtom } from "@/app/view/jarvis/reviewstore";
import { runReviewOpenAtom } from "@/app/view/jarvis/runreviewstore";
import { libraryConvViewAtom, libraryTabAtom } from "@/app/view/library/librarystore";
import { dagModalStateAtom } from "@/app/view/orchestrate/dagmodalstate";
import { atom, type Atom, type PrimitiveAtom } from "jotai";
import { listNavAtom } from "./listnav";

export const whenVersionAtom = atom(0) as PrimitiveAtom<number>;

// Every atom reachable from a when(ctx) predicate's evaluation in bindings.ts, direct or through a
// shared helper (e.g. onJarvis, inCompare, inTree) — audited against every `globalStore.get(...)` call
// site in that file and cross-checked by the completeness test described above.
export const PREDICATE_ATOMS: Atom<unknown>[] = [
    compareOnAtom, // buildFilesBindings: on/inCompare/inHistory/filtering, surface:back-home
    historyFiltersAtom, // buildFilesBindings: filtering, surface:back-home
    lineReviewsAtom, // buildFilesBindings: files:review-send
    activeReviewKeyAtom, // buildFilesBindings: files:review-send
    chunkMoveAtom, // buildJarvisBindings: jarvis:chunk-up / jarvis:chunk-down
    briefCursorInitiativeAtom, // buildJarvisBindings: jarvis:pin-initiative
    councilSheetAtom, // buildListNavBindings: active (the council sheet holds the page's j/k)
    sheetChunkMoveAtom, // buildJarvisBindings: jarvis:chunk-up / jarvis:chunk-down while the initiative sheet is open
    initiativeSheetOpenAtom, // buildInitiativeSheetBindings: j/k/Enter; buildListNavBindings: active; jarvis:chunk-up/down
    chunkViewOpenAtom, // buildInitiativeSheetBindings: the chunk view's s, 1–6 and Escape
    trackerMenuAtom, // buildJarvisBindings: jarvis:close-tracker-menu, jarvis:review-exit, surface:back-home
    autonomyPanelOpenAtom, // surface:back-home
    petPeekOpenAtom, // surface:back-home
    briefPeekRecordAtom, // surface:back-home
    dagModalStateAtom, // surface:back-home
    codeTreeFocusedAtom, // buildCodeBindings: inTree
    listNavAtom, // buildListNavBindings: active
    renamingRowAtom, // buildAgentBindings: subagent:back
    focusSubagentAtom, // buildAgentBindings: subagent:back, agent:back, agent:brainstorm-back, agent:leave-center
    terminalFullscreenAtom, // buildAgentBindings: agent:fold-list
    centerModeAtom, // buildAgentBindings: agentNav / agentNavStrict (every Agent key), agent:back, agent:leave-center; the council keys (onCouncil)
    canvasGalleryAtom, // buildAgentBindings: the canvases:* keys; libraryOpen (surface:back-home, library:back); buildGlobalBindings: surface:next / prev
    libraryTabAtom, // the canvases:* keys (onGallery), libraryOpen, library:tab-*, surface:next / prev
    libraryConvViewAtom, // libraryOpen: surface:back-home, library:back, the council keys (onCouncil)
    tabSwitcherAtom, // buildGlobalBindings: switcher:cancel, and switcher:next / prev under the open switcher
    dockedTerminalAtom, // buildAgentBindings: agent:terminal-panel
    changesShownAtom, // buildAgentBindings: agent:changes-next / -prev / -whitespace
    reviewModeAtom, // buildJarvisBindings: jarvis:review and the review keys; buildListNavBindings: active; surface:back-home
    runReviewOpenAtom, // buildJarvisBindings: the To review sheet's t, l, Delete and Escape
    peerWorkingAtom, // buildAgentBindings: agent:peer-interrupt, which agent:leave-center stands down to
    councilChatNavAtom, // buildCouncilBindings: every council:* key; buildAgentBindings: agent:leave-center; library:back
    escapeMenusOpenAtom, // surface:back-home and usage:back: a hand-rolled dropdown (Code's project picker) owns Escape
    usageLensAtom, // usage:back, and surface:back-home stands down to it
    usageWorkScopeAtom, // usage:back, surface:back-home
    usageWorkItemAtom, // usage:back, surface:back-home
    chatFocusReadIdsAtom, // buildAgentBindings: agent:focus-read-*
    docFocusReadOnAtom, // the same, in a markdown Preview
    liveJudgeAtom, // buildAgentBindings: agent:chat-judge
    agentGridAtom, // buildAgentBindings: agent:layout-* and agent:swap-cells (gridlayoutstore.canApplyLayout)
];

function bumpWhenVersion() {
    globalStore.set(whenVersionAtom, (v) => v + 1);
}

for (const predicateAtom of PREDICATE_ATOMS) {
    globalStore.sub(predicateAtom, bumpWhenVersion);
}

// The canvas, review and brainstorm predicates (buildAgentBindings, and the surface/agent switches in
// buildGlobalBindings) read the focused agent's canvasStateAtom, docReviewStateAtom, brainstormAtom and its block's
// exit atom: one atom per agent, picked by a model-owned focus id, so none can be a static PREDICATE_ATOMS entry. This
// follows the focus and re-subscribes, reading the block id from the roster once per focus; the completeness test
// counts these atoms and the roster as covered here. Returns the unsubscribe.
export function watchFocusedAgent(model: AgentsViewModel): () => void {
    let unsubAgent = () => {};
    const follow = () => {
        unsubAgent();
        const id = globalStore.get(model.focusIdAtom);
        if (id) {
            const agent = globalStore.get(model.agentsAtom).find((a) => a.id === id);
            const unsubs = [
                globalStore.sub(canvasStateAtom(id), bumpWhenVersion),
                globalStore.sub(docReviewStateAtom(id), bumpWhenVersion),
                globalStore.sub(brainstormAtom(id), bumpWhenVersion),
                globalStore.sub(getProcExitAtom(agent?.blockId ?? ""), bumpWhenVersion),
            ];
            unsubAgent = () => unsubs.forEach((u) => u());
        } else {
            unsubAgent = () => {};
        }
        bumpWhenVersion();
    };
    const unsubFocus = globalStore.sub(model.focusIdAtom, follow);
    follow();
    return () => {
        unsubFocus();
        unsubAgent();
    };
}
