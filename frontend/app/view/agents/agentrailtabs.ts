// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent surface's right panel: which tab an agent's panel shows, the files open in it (each a tab of the Files view's
// own row, with Back/Forward), and the panel's widths (docs/superpowers/specs/2026-10-06-agent-rail-tabs-design.md and
// docs/superpowers/specs/2026-12-14-rail-files-split-design.md). Pure: no React, no Wave runtime.

import { isUnderRoot, toRel } from "@/app/cockpit/openfileroute";
import { isLedgerPath } from "@/app/view/research/ledgerpath";
import { normalizeRepoPath } from "@/util/paths";
import { AGENT_TREE_PX } from "./rowfields";

// "tree" is the Files tab, the agent's worktree with the files open beside it (docs/superpowers/specs/2026-10-08-rail-worktree-files-design.md,
// 2026-12-14-rail-files-split-design.md); it is "tree" because "files" already names the Files changed count. It is in
// the strip while the owner has a worktree to list or a file open. "changes" is the Changes tab: the Files changed list on
// a tab of its own, every file of it rather than Overview's first few. "transcript" is the agent's conversation, drawn
// beside its terminal (docs/superpowers/specs/2026-10-29-rail-transcript-tab-design.md). "council" is the chat of the
// council the agent started (railcouncil.ts), there only while it has one (canvas rail-council-chat, board B).
// "brainstorm" is the brainstorm attached to the agent: its question, Decided so far and Boards while it asks, else its
// timeline (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md); a wide tab with a width of its own.
// "initiative" is the agent's linked initiative, each there only while the agent has the thing
// (docs/superpowers/specs/2026-11-20-agent-rail-brainstorm-initiative-tabs-design.md).
// "decided" is what the agent's pair has settled, there only while the agent is in a pair, as the working agent or as a
// judge (raildecidedpane.tsx; docs/superpowers/specs/2026-11-25-agent-pair-judge-design.md).
// "summary" is the summary the agent's last compaction kept, opened from Overview's Compacted line and there until its x
// closes it (railcompactionline.tsx)
// "ask" is the side chat (Ask privately, railaskpane.tsx): questions about a passage of Chat that the agent is never sent,
// there only while the agent's block has a thread or a passage waiting to be asked about
// (docs/superpowers/specs/2026-12-08-ask-in-side-chat-design.md). Like Council it keeps the rail's own 300px.
// "study" is English study mode's Today and Notebook (docs/superpowers/specs/2026-12-09-english-study-mode-design.md):
// there for every Claude agent, fixed at the rail's 300px.
// "app" is a pinned app's page (the nav rail's pin, railappsstore.ts railAppAtom), beside the agent's Chat: one app for
// every agent's panel, there while it is pinned, closed by its x; a wide tab with a width of its own.
// "page" is the agent's own localhost page (pagestore.ts), there while it has one open, closed by its x; a wide tab with
// a width of its own (docs/superpowers/specs/2026-12-28-localhost-panel-design.md).
export type RailTab =
    | "overview"
    | "tree"
    | "changes"
    | "decided"
    | "transcript"
    | "ask"
    | "council"
    | "brainstorm"
    | "initiative"
    | "summary"
    | "study"
    | "app"
    | "page";

/** What the panel's owner has that a tab needs: whether it is an agent at all (Overview and Changes read an agent's work;
 *  a board's panel, railowner.ts, has neither), a worktree to list (and no subagent interior open), its own transcript,
 *  a side chat, a council it started, an attached brainstorm, a linked initiative, a pair it is in, and whether it is
 *  an agent English study mode covers (hasStudyTab). */
export type RailHas = {
    agent: boolean;
    tree: boolean;
    transcript: boolean;
    ask: boolean;
    council: boolean;
    brainstorm: boolean;
    initiative: boolean;
    decided: boolean;
    study: boolean;
    app: boolean;
    page: boolean;
};

export const RAIL_HAS_NONE: RailHas = {
    agent: false,
    tree: false,
    transcript: false,
    ask: false,
    council: false,
    brainstorm: false,
    initiative: false,
    decided: false,
    study: false,
    app: false,
    page: false,
};

/** Whether the Study tab shows for an agent: every Claude agent (the harness unset means Claude, as everywhere in the
 *  rail), not a plain terminal. The tab is the toggle's own readout, so it does not wait on the toggle being on. */
export function hasStudyTab(agent: { agent?: string | null; kind?: string | null }): boolean {
    return (agent.agent || "claude") === "claude" && agent.kind !== "terminal";
}

// a file opened into the panel: its absolute path, the directory it was resolved against, and the line to show
export interface FileRef {
    abs: string;
    root: string | null;
    line?: number;
    reread?: number; // set on each open of a file that changes under it (a background task's output), to read it again
    // a background task's output: it opens following live (the Live toggle) and wrapped, with no Open in Code (a
    // temp file, nothing to edit); absent, an ordinary file
    live?: boolean;
    // what the tab calls it in place of the file name: a background task's output file is a meaningless id, so a log
    // opened from Servers says its ports and command, one from Background tasks the task's label
    title?: string;
    // opened from Files changed: the repository path git knows it by, and the commit that list is measured from ("" is
    // HEAD). Set, the tab offers Diff, against the same base as the list's +N -N. `cwd`: the folder git reads it from,
    // `rel` then relative to it (a Chat turn's file card, whose file may sit in another work tree); absent, `root`.
    // `end`: the commit the list ends at (an agent's own edits, base..end), so the Diff reads that commit's copy instead
    // of the working copy, which may hold another writer's later change; absent, the working copy
    diff?: { rel: string; base: string; cwd?: string; end?: string };
}

export type FileView = "preview" | "source" | "diff";

// The views an open file offers: a markdown file renders (Preview) or not (Source), and a file opened from Files changed
// adds Diff. Anything else has nothing to choose between, so it gets no control.
export function fileViews(markdown: boolean, diffable: boolean): FileView[] {
    if (!diffable) {
        return markdown ? ["preview", "source"] : [];
    }
    return markdown ? ["preview", "source", "diff"] : ["source", "diff"];
}

// diffOn is the reader's last choice between Diff and the rest; a markdown file's other two follow its own mode
export function currentFileView(
    markdown: boolean,
    diffable: boolean,
    mdMode: "preview" | "source",
    diffOn: boolean
): FileView {
    if (diffable && diffOn) {
        return "diff";
    }
    return markdown ? mdMode : "source";
}

// Which of Preview and Source an open of a file shows: the view picked for this open (agentrailstore.ts); else, for a
// ledger, which keeps no saved choice, Ledger, or Source when opened at a line; else the saved markdown choice
export function openMode(
    ref: FileRef,
    picked: "preview" | "source" | undefined,
    saved: "preview" | "source"
): "preview" | "source" {
    if (picked != null) {
        return picked;
    }
    if (isLedgerPath(ref.abs)) {
        return ref.line == null ? "preview" : "source";
    }
    return saved;
}

export interface FileHistory {
    back: FileRef[];
    current: FileRef | null;
    forward: FileRef[];
}

// an open file's tab: its history, and an id the Files view's row and its close button know it by while tabs come and go.
// `preview`: a tab a click in the tree opened (its name in italics); the next click in the tree replaces its file, and it
// becomes a real tab (the key is dropped) when the person keeps it, opens the same file from Chat or Changes, or follows a
// link from it. At most one tab is a preview tab.
export interface FileTab extends FileHistory {
    id: number;
    preview?: boolean;
}

export interface PanelState {
    tab: RailTab;
    prevTab: RailTab; // the tab before this one: Summary and Initiative close back to it
    // the open files in the order they opened, `active` the one Files shows. Opening one more than FILE_TABS_MAX closes
    // the oldest (a preview tab counts as one)
    files: FileTab[];
    active: number;
    summary?: boolean; // the Summary tab is open
    // the tab was picked by what the agent has (contextPanel), not by the person: it follows that until the person
    // touches the panel, and every store write clears it
    auto?: boolean;
}

export const FILE_TABS_MAX = 5;

export const RAIL_OVERVIEW_PX = 300;
export const RAIL_WIDE_DEFAULT_PX = 520;
export const RAIL_WIDE_MIN_PX = 360;
// the Files view's own width: a file beside the tree reads at about this width (default 780px, draggable), and the tree
// takes a fixed strip of it, RAIL_FILES_TREE_PX, on the right
export const RAIL_FILES_DEFAULT_PX = 780;
export const RAIL_FILES_TREE_PX = 250;
// the panel's own left border: CollapsibleRail's aside has `border-l` (collapsiblerail.tsx) and is border-box, so the
// content gets the panel's width less this
export const RAIL_BORDER_PX = 1;
// the Brainstorm tab opens wider than the shared wide tabs: a question with its options and reasons reads at about this
// width
export const RAIL_BRAINSTORM_DEFAULT_PX = 600;
// a pinned app's page opens wider still: most web pages lay out for a desktop width
export const RAIL_APP_DEFAULT_PX = 640;
// Chat's min-width beside a wide panel: narrower than DESIGN.md's stage-min (640), so a file can be read wide (the
// person's ask, 2026-11-22); at 420px Chat still reads
export const CHAT_MIN_PX = 420;
// the folded tree's strip (agenttreeslot.tsx), which stays when the tree folds
export const TREE_STRIP_PX = 20;

export function panelFor(panels: Record<string, PanelState>, agentId: string, defaultTab: RailTab): PanelState {
    // Only Overview and Changes are ever the stored default: Files needs a cwd it may not have, and an unseen agent has
    // no file open; Transcript needs a transcript, Ask a side chat, Council a council, Brainstorm a brainstorm,
    // Initiative an initiative and Decided a pair. An unseen agent that has a brainstorm, a pair or an initiative opens
    // on it through contextPanel. Nor is Study: an agent opens on Overview. A value an earlier build stored (the File tab
    // that no longer exists, or Files) opens Overview too, hence the check by what is kept, not by what is dropped
    return (
        panels[agentId] ?? {
            tab: defaultTab === "overview" || defaultTab === "changes" ? defaultTab : "overview",
            prevTab: "overview",
            files: [],
            active: 0,
        }
    );
}

// the tab what the agent has asks for: Brainstorm while a brainstorm is attached (the work going on now), else Decided
// while it is in a judge pair (what the pair agreed and what waits on the person), else Initiative while it is linked,
// else none
function contextTab(has: RailHas): RailTab | null {
    if (has.brainstorm) {
        return "brainstorm";
    }
    if (has.decided) {
        return "decided";
    }
    return has.initiative ? "initiative" : null;
}

// The panel to show and store when what the agent has picks its tab: for a panel the person has not set (none stored,
// or one this rule stored), Brainstorm, Decided or Initiative once the agent has one. null when nothing changes: a panel the
// person set, an agent with neither, or the panel already there. A panel this rule set keeps its tab when the thing goes
// (shownTab draws Overview), like a stored tab does.
export function contextPanel(stored: PanelState | undefined, defaultTab: RailTab, has: RailHas): PanelState | null {
    if (stored != null && !stored.auto) {
        return null;
    }
    const want = contextTab(has);
    const base = stored ?? panelFor({}, "", defaultTab);
    if (want == null || base.tab === want) {
        return null;
    }
    return { ...base, tab: want, prevTab: base.tab, auto: true };
}

// the file tab Files shows, or null while no file is open
export function activeFile(p: PanelState): FileTab | null {
    return p.files[p.active] ?? null;
}

// has.agent: the owner is an agent, whose Overview and Changes lead the strip (a board's panel starts at Files).
// has.tree: the agent has a cwd to list and is not showing a subagent's interior; Files is in the strip while it is true
// or a file is open (a subagent's interior with a file open still reaches it). has.transcript: the agent itself has a
// transcript file (its own, so it stays true while a subagent's interior is open). has.ask: the agent's block has a side
// chat, or a passage waiting to be asked about. has.council: the agent started a council. has.brainstorm: a brainstorm is
// attached. has.initiative: the agent is linked to an initiative. has.decided: the agent is in a pair. has.study: a
// Claude agent, whose Study tab comes last
export function visibleTabs(p: PanelState, has: RailHas): RailTab[] {
    const tabs: RailTab[] = has.agent ? ["overview"] : [];
    if (has.tree || p.files.length > 0) {
        tabs.push("tree");
    }
    if (has.agent) {
        tabs.push("changes");
    }
    if (has.decided) {
        tabs.push("decided");
    }
    if (has.transcript) {
        tabs.push("transcript");
    }
    if (has.ask) {
        tabs.push("ask");
    }
    if (has.council) {
        tabs.push("council");
    }
    if (has.brainstorm) {
        tabs.push("brainstorm");
    }
    if (has.initiative) {
        tabs.push("initiative");
    }
    if (p.summary) {
        tabs.push("summary");
    }
    if (has.study) {
        tabs.push("study");
    }
    if (has.app) {
        tabs.push("app");
    }
    if (has.page) {
        tabs.push("page");
    }
    return tabs;
}

// the tab a panel draws: Files with no worktree to list (the cwd is not resolved yet, or a subagent's interior is open)
// and no file open falls back to Overview, while the stored tab stays Files for when the worktree is back; Transcript does
// the same with no transcript, Ask with no side chat, Council with no council, Brainstorm with no brainstorm, Initiative
// with no linked initiative, Decided with no pair and Study on an agent English study mode does not cover. A panel that
// is no agent's (a board's) has no Overview or Changes: its home is Files.
export function shownTab(p: PanelState, has: RailHas): RailTab {
    return ((p.tab === "overview" || p.tab === "changes") && !has.agent) ||
        (p.tab === "tree" && !has.tree && p.files.length === 0) ||
        (p.tab === "transcript" && !has.transcript) ||
        (p.tab === "ask" && !has.ask) ||
        (p.tab === "council" && !has.council) ||
        (p.tab === "brainstorm" && !has.brainstorm) ||
        (p.tab === "initiative" && !has.initiative) ||
        (p.tab === "decided" && !has.decided) ||
        (p.tab === "study" && !has.study) ||
        (p.tab === "app" && !has.app) ||
        (p.tab === "page" && !has.page) ||
        (p.tab === "summary" && !p.summary)
        ? homeTab(has)
        : p.tab;
}

// where a panel falls back to when its tab is not there: an agent's Overview, a board's Files
function homeTab(has: RailHas): RailTab {
    return has.agent ? "overview" : "tree";
}

// Opens the Summary tab and shows it; again on an open one only shows it
export function openSummary(p: PanelState): PanelState {
    return { ...p, summary: true, tab: "summary", prevTab: p.tab === "summary" ? p.prevTab : p.tab };
}

/** What the agent surface's details rail draws now: whose rail it is (an agent id, or a board's owner key) and the tab it
 *  shows. AgentDetailsRail publishes it (railShownAtom) so Chat can tell what the rail holds. */
export type RailShown = { owner: string; tab: RailTab };

/** Pure: whether the rail now draws `owner`'s `tab`: it is visible, and what it draws is that owner's panel on that tab.
 *  `shown` is null while no rail is drawn (hidden by the surface, or replaced by a board's panel, a pair or the
 *  brainstorm's slot). */
export function railShows(shown: RailShown | null, railVisible: boolean, owner: string, tab: RailTab): boolean {
    return railVisible && shown != null && shown.owner === owner && shown.tab === tab;
}

/** Pure: whether the rail shows the agent's Summary tab now (Chat's Compacted divider reads as pressed). */
export function railSummaryShown(panel: PanelState | undefined, railVisible: boolean): boolean {
    return railVisible && panel?.summary === true && panel.tab === "summary";
}

// Closes the Summary tab; on show, the panel returns to the tab it was opened from
export function closeSummary(p: PanelState): PanelState {
    if (!p.summary) {
        return p;
    }
    const back = p.prevTab === "summary" ? "overview" : p.prevTab;
    return {
        ...p,
        summary: false,
        tab: p.tab === "summary" ? back : p.tab,
        prevTab: p.prevTab === "summary" ? "overview" : p.prevTab,
    };
}

export function selectTab(p: PanelState, tab: RailTab, has: RailHas): PanelState {
    if (p.tab === tab || !visibleTabs(p, has).includes(tab)) {
        return p;
    }
    return { ...p, tab, prevTab: p.tab };
}

/** `i` on a shown Initiative tab: back to the tab before it, set directly (not through selectTab, which would refuse a
 *  conditional tab without knowing what the agent has); shownTab falls back to Overview if that tab is gone. */
export function backFromInitiative(p: PanelState): PanelState {
    const back = p.prevTab === "initiative" ? "overview" : p.prevTab;
    return { ...p, tab: back, prevTab: "initiative" };
}

function samePath(x: string, y: string): boolean {
    return normalizeRepoPath(x) === normalizeRepoPath(y);
}

// Every file lives on Files: showing one puts the panel on it (and remembers the tab it came from), whichever tab it was on.
function showFile(p: PanelState, files: FileTab[], active: number): PanelState {
    return { ...p, tab: "tree", prevTab: p.tab === "tree" ? p.prevTab : p.tab, files, active };
}

function withActive(p: PanelState, tab: FileTab): FileTab[] {
    return p.files.map((f, i) => (i === p.active ? tab : f));
}

function tabShowing(p: PanelState, abs: string): number {
    return p.files.findIndex((f) => f.current != null && samePath(f.current.abs, abs));
}

// a tab with its preview mark dropped: the key goes, it is not set false, so a real tab has the shape it always had
function real(f: FileTab): FileTab {
    const { preview: _preview, ...rest } = f;
    return rest;
}

function newFileId(p: PanelState): number {
    return p.files.reduce((m, f) => Math.max(m, f.id), 0) + 1;
}

// Opens a file in a real tab of its own, or brings back the tab already showing it (at the new line; a preview tab showing
// it turns real). One past FILE_TABS_MAX closes the oldest tab, a preview tab counting as one. A preview tab showing
// another file stays beside it.
export function openFile(p: PanelState, ref: FileRef): PanelState {
    const i = tabShowing(p, ref.abs);
    if (i >= 0) {
        return showFile(
            p,
            p.files.map((f, j) => (j === i ? real({ ...f, current: ref }) : f)),
            i
        );
    }
    const files = [...p.files, { id: newFileId(p), back: [], current: ref, forward: [] }].slice(-FILE_TABS_MAX);
    return showFile(p, files, files.length - 1);
}

// A click on a file in the tree: it opens in the preview tab, which the next such click replaces. A tab already showing the
// file is brought forward as it is (a real tab stays real, a preview tab stays a preview), but a ledger's takes the new
// ref, so the click is a new open and shows Ledger again (openMode). Else the preview tab, if there is one, takes the file
// in its place in the row with no Back or Forward (another file, not a followed link); else a new preview tab opens at the
// end of the row. One past FILE_TABS_MAX closes the oldest tab.
export function previewFile(p: PanelState, ref: FileRef): PanelState {
    const shown = tabShowing(p, ref.abs);
    if (shown >= 0) {
        const files = isLedgerPath(ref.abs)
            ? p.files.map((f, j) => (j === shown ? { ...f, current: ref } : f))
            : p.files;
        return showFile(p, files, shown);
    }
    const at = p.files.findIndex((f) => f.preview === true);
    if (at >= 0) {
        const files = p.files.map((f, j) =>
            j === at ? { id: f.id, back: [], current: ref, forward: [], preview: true } : f
        );
        return showFile(p, files, at);
    }
    const files = [...p.files, { id: newFileId(p), back: [], current: ref, forward: [], preview: true }].slice(
        -FILE_TABS_MAX
    );
    return showFile(p, files, files.length - 1);
}

// Keeps a preview tab as a real one (a double click on its tab or on its file in the tree); a real tab is as it was
export function keepFile(p: PanelState, id: number): PanelState {
    const i = p.files.findIndex((f) => f.id === id);
    if (i < 0 || p.files[i].preview !== true) {
        return p;
    }
    return { ...p, files: p.files.map((f, j) => (j === i ? real(f) : f)) };
}

// Follows a link from the file on show: the same tab moves to it, with Back to return, and turns real (it now holds
// history a tree click would throw away). A file another tab already shows brings that tab forward instead, so no file has
// two tabs; with no file open it opens one.
export function followFile(p: PanelState, ref: FileRef): PanelState {
    const f = activeFile(p);
    const shown = tabShowing(p, ref.abs);
    if (f?.current == null || (shown >= 0 && shown !== p.active)) {
        return openFile(p, ref);
    }
    const next: FileTab = samePath(f.current.abs, ref.abs)
        ? real({ ...f, current: ref })
        : { id: f.id, back: [...f.back, f.current], current: ref, forward: [] };
    return showFile(p, withActive(p, next), p.active);
}

export function goBack(p: PanelState): PanelState {
    const f = activeFile(p);
    if (f == null || f.back.length === 0 || f.current == null) {
        return p;
    }
    const { back, current, forward } = f;
    return {
        ...p,
        files: withActive(p, {
            id: f.id,
            back: back.slice(0, -1),
            current: back[back.length - 1],
            forward: [current, ...forward],
        }),
    };
}

export function goForward(p: PanelState): PanelState {
    const f = activeFile(p);
    if (f == null || f.forward.length === 0 || f.current == null) {
        return p;
    }
    const { back, current, forward } = f;
    return {
        ...p,
        files: withActive(p, { id: f.id, back: [...back, current], current: forward[0], forward: forward.slice(1) }),
    };
}

// Shows a file's tab and puts the panel on Files (a file in the row is picked there, or from a path menu elsewhere)
export function selectFile(p: PanelState, id: number): PanelState {
    const i = p.files.findIndex((f) => f.id === id);
    if (i < 0 || (p.tab === "tree" && p.active === i)) {
        return p;
    }
    return showFile(p, p.files, i);
}

// Closes a file's tab, the one on show by default. Its right neighbour takes its place, else its left. It never changes
// the stored tab: the last file closed leaves the panel on Files, with its empty state (an owner with no worktree to list
// then shows Overview, shownTab).
export function closeFile(p: PanelState, id: number | undefined = activeFile(p)?.id): PanelState {
    const i = p.files.findIndex((f) => f.id === id);
    if (i < 0) {
        return p;
    }
    const files = p.files.filter((_, j) => j !== i);
    if (files.length === 0) {
        return { ...p, files, active: 0 };
    }
    const active = i < p.active ? p.active - 1 : i === p.active ? Math.min(i, files.length - 1) : p.active;
    return { ...p, files, active };
}

// the widest a wide tab may be: what leaves Chat its min-width beside the nav rail and the tree (AGENT_TREE_PX in
// rowfields.ts), or only its strip while it is folded
export function wideWidthMax(windowWidth: number, navWidth: number, treeWidth = AGENT_TREE_PX): number {
    return Math.max(RAIL_WIDE_MIN_PX, windowWidth - navWidth - treeWidth - CHAT_MIN_PX);
}

// the panel tabs that take a dragged width: Files (a file beside the tree), Transcript (the conversation), Brainstorm
// (the question being answered), App (a pinned app's page) and Page (the agent's own), each its own remembered width in the store, though Transcript shares "wide" with
// Council, Ask, Summary and Changes (wideTabOf). "wide" is the width File had before it joined Files: its storage key
// (agent.rail.wideWidth) stays, so a width the person dragged survives. Overview and the rest have Overview's fixed width
// as their own, though the open panel holds a wider width across a tab switch (holdRailWidth)
export type ResizableTab = "wide" | "files" | "transcript" | "brainstorm" | "app" | "page";

export const RAIL_WIDTHS: Record<ResizableTab, { min: number; def: number }> = {
    wide: { min: RAIL_WIDE_MIN_PX, def: RAIL_WIDE_DEFAULT_PX },
    files: { min: RAIL_WIDE_MIN_PX, def: RAIL_FILES_DEFAULT_PX },
    transcript: { min: RAIL_WIDE_MIN_PX, def: RAIL_WIDE_DEFAULT_PX },
    brainstorm: { min: RAIL_WIDE_MIN_PX, def: RAIL_BRAINSTORM_DEFAULT_PX },
    app: { min: RAIL_WIDE_MIN_PX, def: RAIL_APP_DEFAULT_PX },
    page: { min: RAIL_WIDE_MIN_PX, def: RAIL_APP_DEFAULT_PX },
};

// the dragged width a shown tab takes, or null for one whose own width is Overview's fixed one (Initiative, Decided and
// Study included; holdRailWidth may still show it wider). Files and Brainstorm keep a width of their own, so dragging either leaves the shared one as it was.
// Council and Ask (chats), Summary (a long page) and Changes (every file's diff) read long, so they widen with the shared
// "wide" grip and width
export function wideTabOf(tab: RailTab): ResizableTab | null {
    switch (tab) {
        case "tree":
            return "files";
        case "transcript":
            return "transcript";
        case "brainstorm":
            return "brainstorm";
        case "app":
            return "app";
        case "page":
            return "page";
        case "council":
        case "ask":
        case "summary":
        case "changes":
            return "wide";
        default:
            return null;
    }
}

// Whether the tree strip (RAIL_FILES_TREE_PX) fits beside an open file at this panel width: the file keeps its
// RAIL_WIDE_MIN_PX inside the panel's border (RAIL_BORDER_PX), so it fits from 611px and hides at 610px. Narrower, the
// tree hides for that view and the shared switch stays as it was.
export function filesTreeFits(width: number): boolean {
    return width - RAIL_BORDER_PX - RAIL_FILES_TREE_PX >= RAIL_WIDE_MIN_PX;
}

// Whether Files draws its tree now: the owner has one (`tree`), and either no file is open (the tree is all there is to
// see, at the width the panel already has), or the shared Hide file tree switch is on (`on`) and the strip fits.
export function filesTreeShown(s: { tree: boolean; fileOpen: boolean; on: boolean; width: number }): boolean {
    return s.tree && (!s.fileOpen || (s.on && filesTreeFits(s.width)));
}

export function clampWideWidth(value: number, max: number, tab: ResizableTab = "wide"): number {
    const { min, def } = RAIL_WIDTHS[tab];
    const hi = Math.max(min, max);
    if (!Number.isFinite(value)) {
        return Math.min(def, hi);
    }
    return Math.min(hi, Math.max(min, value));
}

/** The stored width a double-click on a tab's icon leaves: the tab's default when it was dragged wider, else as it is (the
 *  double-click only narrows). */
export function narrowedWidth(stored: number, tab: ResizableTab): number {
    return Math.min(stored, RAIL_WIDTHS[tab].def);
}

// The width the open panel shows, held across tab switches so a switch never makes it narrower: a fixed tab (Overview,
// Decided, Initiative, Study) opened from a wider tab keeps the wider width, and so does a resizable tab whose own width
// is smaller; a tab whose own width is larger still widens it. `own` is the shown tab's own width (RAIL_OVERVIEW_PX for a
// fixed one), `max` what the window leaves (wideWidthMax), which caps the held width so Chat keeps its min width. On the
// same tab a change of `own` (a drag of the grip, its keys, the window clamping it) is followed, down as well. The hold
// ends with the panel hidden (`open` false: null) or another owner shown, where the tab's own width applies again.
export interface HeldRailWidth {
    owner: string;
    tab: RailTab;
    own: number;
    width: number;
}

export function holdRailWidth(
    prev: HeldRailWidth | null,
    next: { owner: string; tab: RailTab; own: number; max: number; open: boolean }
): HeldRailWidth | null {
    const { owner, tab, own, max, open } = next;
    if (!open) {
        return null;
    }
    if (prev == null || prev.owner !== owner || (prev.tab === tab && prev.own !== own)) {
        return { owner, tab, own, width: own };
    }
    return { owner, tab, own, width: Math.max(own, Math.min(prev.width, max)) };
}

// A double-click on the panel's edge lets the hold go: the shown tab takes its own width again (Overview's fixed one,
// or a resizable tab's own), and later switches hold from there
export function releaseRailHold(prev: HeldRailWidth | null): HeldRailWidth | null {
    return prev == null ? null : { ...prev, width: prev.own };
}

export function nextTab<T>(tabs: T[], current: T, key: "ArrowLeft" | "ArrowRight" | "Home" | "End"): T {
    if (key === "Home") {
        return tabs[0];
    }
    if (key === "End") {
        return tabs[tabs.length - 1];
    }
    const i = Math.max(0, tabs.indexOf(current));
    const step = key === "ArrowRight" ? 1 : -1;
    return tabs[(i + step + tabs.length) % tabs.length];
}

// the path the header shows: relative to the folder the file was opened against, null for a file outside it
export function fileRel(ref: FileRef): string | null {
    return ref.root != null && isUnderRoot(ref.root, ref.abs) ? toRel(ref.root, ref.abs) : null;
}

// how the header names a file: its directory and name, relative to the root when it is under it
export function fileLabel(ref: FileRef): { dir: string; name: string } {
    const shown = fileRel(ref) ?? ref.abs.replace(/\\/g, "/");
    const i = shown.lastIndexOf("/");
    return i < 0 ? { dir: "", name: shown } : { dir: shown.slice(0, i + 1), name: shown.slice(i + 1) };
}

// Where the File tab's Pin pins its file. Pins are Code's, kept per folder (codepins.ts): the agent's folder first, so the
// pin lists in the Files tab beside it, then the folder the file was opened against. A file under neither, or a
// background task's output (a temp file), has no Pin.
export function filePinTarget(ref: FileRef, cwd: string | null): { folder: string; rel: string } | null {
    if (ref.live) {
        return null;
    }
    for (const root of [cwd, ref.root]) {
        if (root != null && isUnderRoot(root, ref.abs)) {
            return { folder: root, rel: toRel(root, ref.abs) };
        }
    }
    return null;
}

// How a quote from the File tab names its file (chatquote.ts quoteLocation): the path the agent can open, resolved the
// way Pin resolves it, relative to the agent's folder first, then to the folder the file was opened against, else the
// absolute path; "/" separators either way.
export function quotePath(ref: FileRef, cwd: string | null): string {
    for (const root of [cwd, ref.root]) {
        if (root != null && isUnderRoot(root, ref.abs)) {
            return toRel(root, ref.abs);
        }
    }
    return ref.abs.replace(/\\/g, "/");
}

// how the File tab names what it holds: the title it was opened with, else the file's name
export function fileTabLabel(ref: FileRef): string {
    return ref.title || fileLabel(ref).name;
}

// The folder the open files' ⌄ menu writes under a file's name: its directory as the header gives it, with no trailing
// slash. None for a file at the root, and none for one opened under a title (a background task's output, whose folder is
// a temp directory that says nothing).
export function fileTabFolder(ref: FileRef): string | null {
    if (ref.title) {
        return null;
    }
    const dir = fileLabel(ref).dir.replace(/\/$/, "");
    return dir === "" ? null : dir;
}
