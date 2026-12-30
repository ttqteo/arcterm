// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's state: per owner and in memory (the selected tab, the open files with their history), plus the
// persisted preferences (the tab an unseen agent opens on, the widths, whether Files shows its tree beside an open file,
// how a markdown file shows).

import { isUnderRoot, toRel } from "@/app/cockpit/openfileroute";
import { openFileInCode } from "@/app/cockpit/openfilestore";
import { globalStore } from "@/app/store/jotaiStore";
import { openInCode } from "@/app/view/code/codestore";
import { atom, type PrimitiveAtom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import {
    backFromInitiative,
    closeFile,
    closeSummary,
    contextPanel,
    followFile,
    goBack,
    goForward,
    keepFile,
    openFile,
    openSummary,
    panelFor,
    previewFile,
    RAIL_APP_DEFAULT_PX,
    RAIL_BRAINSTORM_DEFAULT_PX,
    RAIL_FILES_DEFAULT_PX,
    RAIL_HAS_NONE,
    RAIL_WIDE_DEFAULT_PX,
    railSummaryShown,
    selectFile,
    selectTab,
    type FileRef,
    type PanelState,
    type RailHas,
    type RailShown,
    type RailTab,
    type ResizableTab,
} from "./agentrailtabs";
import type { AgentsViewModel } from "./agents";
import { jumpToAgent } from "./channelsprimitives";
import { isBoardOwner } from "./railowner";
import { railVisibleAtom } from "./railstore";
import { showTalkQuestion, TALK_TAB_START, type TalkTabState } from "./railtalktab";
import { railTreeRevealAtom } from "./railtreestore";

// the tab an agent not seen yet opens on: the last one chosen. Files and Transcript are never stored (a new agent has no
// file open, and may have no worktree or transcript); panelFor opens Overview for a value an earlier build stored
export const railTabDefaultAtom = atomWithStorage<RailTab>("agent.rail.tab", "overview", undefined, {
    getOnInit: true,
}) as PrimitiveAtom<RailTab>;

// the width Council, Ask, Summary, Changes and Transcript share. It was File's before File joined Files, and its key stays
// so a width the person dragged survives
export const railWideWidthAtom = atomWithStorage<number>("agent.rail.wideWidth", RAIL_WIDE_DEFAULT_PX, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<number>;

// the Files view's own remembered width (an open file beside the tree): dragging it leaves the shared wide width as it was
export const railFilesWidthAtom = atomWithStorage<number>("agent.rail.filesWidth", RAIL_FILES_DEFAULT_PX, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<number>;

// whether Files draws its tree beside an open file (its Hide file tree switch): one choice for every agent and board,
// kept across restarts. It only matters while a file is open and the panel has room (filesTreeShown).
export const railFilesTreeAtom = atomWithStorage<boolean>("agent.rail.filesTree", true, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;

export function toggleRailFilesTree(): void {
    globalStore.set(railFilesTreeAtom, !globalStore.get(railFilesTreeAtom));
}

// how the File tab shows a markdown file: rendered (Preview, where comments are made) or Monaco (Source); one choice
// for every agent
export const railMdModeAtom = atomWithStorage<"preview" | "source">("agent.rail.mdMode", "preview", undefined, {
    getOnInit: true,
}) as PrimitiveAtom<"preview" | "source">;

// the Preview or Source picked for one open of a file (its FileRef) where the saved choice does not decide
// (agentrailtabs.ts openMode): a ledger, and a paper a ledger opened at a line. A new wrapper per write redraws
export const railOpenViewsAtom = atom({ of: new WeakMap<FileRef, "preview" | "source">() });

export function setRailOpenView(ref: FileRef, view: "preview" | "source" | null): void {
    globalStore.set(railOpenViewsAtom, ({ of }) => {
        if (view == null) {
            of.delete(ref);
        } else {
            of.set(ref, view);
        }
        return { of };
    });
}

// whether a file opened from Files changed shows its Diff (the other views: railMdModeAtom). Every such open turns it
// back on, since showing the change is why that file was clicked; session-scoped like the panels
export const railDiffOnAtom = atom(true);

// the Brainstorm tab's own remembered width, wider than File's by default (RAIL_BRAINSTORM_DEFAULT_PX): dragging it leaves
// File's as it was
export const railBrainstormWidthAtom = atomWithStorage<number>(
    "agent.rail.brainstormWidth",
    RAIL_BRAINSTORM_DEFAULT_PX,
    undefined,
    { getOnInit: true }
) as PrimitiveAtom<number>;

// the App tab's own remembered width (a pinned app's page, RAIL_APP_DEFAULT_PX by default)
export const railAppWidthAtom = atomWithStorage<number>("agent.rail.appWidth", RAIL_APP_DEFAULT_PX, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<number>;

// the Page tab's own remembered width (the agent's localhost page), App's default
export const railPageWidthAtom = atomWithStorage<number>("agent.rail.pageWidth", RAIL_APP_DEFAULT_PX, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<number>;

// Transcript and the tabs that widen with the shared grip (Council, Ask, Summary, Changes) read and write the one
// remembered width; Files, Brainstorm, App and Page each read and write their own
export const railWidthAtoms: Record<ResizableTab, PrimitiveAtom<number>> = {
    wide: railWideWidthAtom,
    files: railFilesWidthAtom,
    transcript: railWideWidthAtom,
    brainstorm: railBrainstormWidthAtom,
    app: railAppWidthAtom,
    page: railPageWidthAtom,
};

// what the details rail draws now: whose rail it is and which tab (AgentDetailsRail sets it, and clears it while it still
// holds its own value). Chat reads it through railShows to know the rail holds the Brainstorm tab. Null while no details
// rail is drawn.
export const railShownAtom = atom<RailShown | null>(null) as PrimitiveAtom<RailShown | null>;

// the width while a grip is dragged: committed to that tab's width atom on release (one grip shows at a time)
export const railWideDragAtom = atom<number | null>(null) as PrimitiveAtom<number | null>;

// each panel under its owner's key (railowner.ts): an agent id, or a board's "board:<project>/<boardId>" while the board
// owns the panel
export const railPanelsAtom = atom<Record<string, PanelState>>({}) as PrimitiveAtom<Record<string, PanelState>>;

// every write here is the person's (a tab, a file, a key), so it ends a tab contextPanel picked: from then on the
// panel stays where they put it
function update(owner: string, fn: (p: PanelState) => PanelState): void {
    const panels = globalStore.get(railPanelsAtom);
    const { auto: _auto, ...next } = fn(panelFor(panels, owner, globalStore.get(railTabDefaultAtom)));
    globalStore.set(railPanelsAtom, { ...panels, [owner]: next });
}

// Stores the panel contextPanel picked for an agent the person has not set a tab on (the rail draws it at once; this
// keeps the store, which the keys and the other writes read, the same). Checked again here: the person may have set
// the panel since the render that asked.
export function applyContextPanel(agentId: string, has: RailHas): void {
    const panels = globalStore.get(railPanelsAtom);
    const next = contextPanel(panels[agentId], globalStore.get(railTabDefaultAtom), has);
    if (next != null) {
        globalStore.set(railPanelsAtom, { ...panels, [agentId]: next });
    }
}

export function selectRailTab(owner: string, tab: RailTab, has: RailHas): void {
    update(owner, (p) => selectTab(p, tab, has));
    if (tab === "overview") {
        globalStore.set(railTabDefaultAtom, tab);
    }
}

// Opens the rail on the agent's Decided tab, as its pair's conversation takes the centre. The caller knows the agent is in
// a pair; Decided's place in the strip depends on nothing else.
export function openRailDecided(agentId: string): void {
    update(agentId, (p) => selectTab(p, "decided", { ...RAIL_HAS_NONE, decided: true }));
    globalStore.set(railVisibleAtom, true);
}

// Opens the rail on the agent's App tab (a pinned app's page, the nav rail's pin), showing the rail when it is hidden.
// The caller has set the app (railappsstore.ts railAppAtom); App's place in the strip depends on nothing else.
export function openRailApp(agentId: string): void {
    update(agentId, (p) => selectTab(p, "app", { ...RAIL_HAS_NONE, app: true }));
    globalStore.set(railVisibleAtom, true);
}

// Opens the rail on the agent's Page tab (its localhost page), showing the rail when it is hidden. The caller has opened
// the page (pagestore.ts openPage); Page's place in the strip depends on nothing else.
export function openRailPage(agentId: string): void {
    update(agentId, (p) => selectTab(p, "page", { ...RAIL_HAS_NONE, page: true }));
    globalStore.set(railVisibleAtom, true);
}

// Opens the rail on the agent's Council tab (the `c` key, agent:council-chat). The caller has checked that the agent
// started a council; Council's place in the strip depends on nothing else, so everything else is false.
export function openRailCouncil(agentId: string): void {
    update(agentId, (p) => selectTab(p, "council", { ...RAIL_HAS_NONE, council: true }));
    globalStore.set(railVisibleAtom, true);
}

// Opens the rail on the agent's Ask tab (the side chat, Ask privately), showing the rail when it is hidden: Chat's `a` key
// and quote menu open it with the rail possibly folded away. The caller has staged the passage (setPendingQuote) or knows
// the agent has a thread; Ask's place in the strip depends on nothing else, so everything else is false.
export function openRailAsk(agentId: string): void {
    update(agentId, (p) => selectTab(p, "ask", { ...RAIL_HAS_NONE, ask: true }));
    globalStore.set(railVisibleAtom, true);
}

// the owner (an agent id, or a board's key: railowner.ts) whose Files tab should put the caret in its filter box when it
// next shows; the pane clears it
export const railFilterFocusAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// Opens the panel on the owner's Files tab with the caret in its filter box (Mod+Shift+F on the Agent surface), showing
// the panel when it is hidden. The caller has checked that the owner has a folder to list; Files' place in the strip
// depends on nothing else, so everything else is false.
export function openRailFiles(owner: string): void {
    update(owner, (p) => selectTab(p, "tree", { ...RAIL_HAS_NONE, tree: true }));
    globalStore.set(railVisibleAtom, true);
    globalStore.set(railFilterFocusAtom, owner);
}

// the agent whose Brainstorm tab should take focus when it next shows; the pane clears it, as the Initiative pane clears
// railInitiativeFocusAtom
export const railBrainstormFocusAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// The talk phase's switch (Question · Decided · Boards), per agent, for the brainstorm it was set for (railtalktab.ts).
// Kept here, outside the pane, so a tab switch (the pane unmounts) or a new question leaves it as it was, and so the
// doors below can show Question
export const railTalkTabAtom = atomFamily(
    (_agentId: string) => atom<TalkTabState>(TALK_TAB_START) as PrimitiveAtom<TalkTabState>
);

// Opens the rail on the agent's Brainstorm tab, on its Question view (a door asks for the question: Chat's line, the `b`
// key, the header, the tree's chip, Jarvis's links, the cell's button, the first open), which clears the Question dot.
// The caller has checked that a brainstorm is attached. `focus`: the tab takes the keyboard focus when it shows
// (railBrainstormFocusAtom), so its letter keys work at once; the first open of a brainstorm leaves the focus where it was.
export function openRailBrainstorm(agentId: string, focus = false): void {
    update(agentId, (p) => selectTab(p, "brainstorm", { ...RAIL_HAS_NONE, brainstorm: true }));
    globalStore.set(railVisibleAtom, true);
    const tab = railTalkTabAtom(agentId);
    globalStore.set(tab, showTalkQuestion(globalStore.get(tab)));
    if (focus) {
        globalStore.set(railBrainstormFocusAtom, agentId);
    }
}

// the Initiative tab section a caller asked to show, per agent; the pane clears it once it has unfolded it
export const railInitiativeSectionAtom = atom<Record<string, "plan">>({}) as PrimitiveAtom<Record<string, "plan">>;

// the agent whose Initiative pane should take focus when it next shows; the pane clears it
export const railInitiativeFocusAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// Opens the rail on the agent's Initiative tab (the ◇ chip, `i`, the header's "N to review" chip, "Review on the rail").
// The caller has checked that the agent is linked to an initiative. `section` unfolds that section and scrolls it into
// view (railInitiativeSectionAtom). The pane takes focus when it shows from here (railInitiativeFocusAtom), so its keys
// work at once.
export function openRailInitiative(agentId: string, section?: "plan"): void {
    update(agentId, (p) => selectTab(p, "initiative", { ...RAIL_HAS_NONE, initiative: true }));
    globalStore.set(railVisibleAtom, true);
    globalStore.set(railInitiativeFocusAtom, agentId);
    if (section != null) {
        globalStore.set(railInitiativeSectionAtom, {
            ...globalStore.get(railInitiativeSectionAtom),
            [agentId]: section,
        });
    }
}

// `i`: the Initiative tab when it is not on show (or the rail is hidden), else back to the tab before it. Reads the
// panel's stored tab, not shownTab: the caller has checked that the agent is linked, so a stored Initiative tab is the
// shown one.
export function toggleRailInitiative(agentId: string): void {
    const panel = panelFor(globalStore.get(railPanelsAtom), agentId, globalStore.get(railTabDefaultAtom));
    if (panel.tab === "initiative" && globalStore.get(railVisibleAtom)) {
        update(agentId, backFromInitiative);
        return;
    }
    openRailInitiative(agentId);
}

// Opens the Summary tab, the summary the agent's last compaction kept (Overview's Compacted line), and its x closes it
export function openRailSummary(agentId: string): void {
    update(agentId, openSummary);
    globalStore.set(railVisibleAtom, true);
}

export const closeRailSummary = (agentId: string) => update(agentId, closeSummary);

// the agent whose Summary tab Chat's Compacted divider opened with the rail hidden: the divider's second click hides it
// again, so the toggle leaves the rail as it found it
let summaryOpenedRail: string | null = null;

// Chat's Compacted divider: opens the rail on the Summary tab, and on one already shown closes that tab (and the rail,
// when the divider opened it)
export function toggleRailSummary(agentId: string): void {
    const visible = globalStore.get(railVisibleAtom);
    if (railSummaryShown(globalStore.get(railPanelsAtom)[agentId], visible)) {
        closeRailSummary(agentId);
        if (summaryOpenedRail === agentId) {
            globalStore.set(railVisibleAtom, false);
        }
        summaryOpenedRail = null;
        return;
    }
    summaryOpenedRail = visible ? null : agentId;
    openRailSummary(agentId);
}

// Shows `ref` in the owner's panel through `open` (a PanelState change that puts the panel on Files), and shows the panel.
// An agent owner is shown on the Agent surface too; a board's panel (railowner.ts) is already on screen with its board,
// and its key is no focus.
function showInPanel(model: AgentsViewModel, owner: string, ref: FileRef, open: (p: PanelState) => PanelState): void {
    update(owner, open);
    if (ref.diff != null) {
        globalStore.set(railDiffOnAtom, true);
    }
    globalStore.set(railVisibleAtom, true);
    if (!isBoardOwner(owner)) {
        jumpToAgent(model, owner);
    }
}

// Opens the file in the owner's panel, in a real tab of its own on Files, and shows the panel. `follow`: a link followed
// from the file on show, which moves that tab to it, with Back to return.
export function openFileInPanel(model: AgentsViewModel, owner: string, ref: FileRef, follow = false): void {
    showInPanel(model, owner, ref, (p) => (follow ? followFile(p, ref) : openFile(p, ref)));
}

// Shows a folder (`abs`, under the owner's tree root) in the owner's Files tree: Files on show with its tree, the folder
// opened and its row under the cursor (the tree pane takes railTreeRevealAtom)
export function openFolderInPanel(model: AgentsViewModel, owner: string, abs: string): void {
    globalStore.set(railTreeRevealAtom(owner), abs);
    globalStore.set(railFilesTreeAtom, true);
    update(owner, (p) => selectTab(p, "tree", { ...RAIL_HAS_NONE, tree: true }));
    globalStore.set(railVisibleAtom, true);
    if (!isBoardOwner(owner)) {
        jumpToAgent(model, owner);
    }
}

// A click on a file in the tree: opens it in the panel's preview tab, which the next such click replaces
// (agentrailtabs.ts previewFile)
export function previewFileInPanel(model: AgentsViewModel, owner: string, ref: FileRef): void {
    showInPanel(model, owner, ref, (p) => previewFile(p, ref));
}

// keeps a preview tab as a real one (a double click on its tab)
export const keepRailFile = (owner: string, id: number) => update(owner, (p) => keepFile(p, id));
// shows an open file's tab, in the Files view's row
export const selectRailFile = (owner: string, id: number) => update(owner, (p) => selectFile(p, id));

// closes a file's tab, the one on show when no id is given
export const closeRailFile = (owner: string, id?: number) => update(owner, (p) => closeFile(p, id));
export const railFileBack = (owner: string) => update(owner, goBack);
export const railFileForward = (owner: string) => update(owner, goForward);

// "Open in Code", and where a link goes when there is no panel: a file under its root opens in that project
export async function openRefInCode(model: AgentsViewModel, ref: FileRef): Promise<void> {
    if (ref.root != null && isUnderRoot(ref.root, ref.abs)) {
        await openInCode(model, { projectPath: ref.root, rel: toRel(ref.root, ref.abs), line: ref.line });
        return;
    }
    await openFileInCode(model, ref.abs, false, ref.line);
}
