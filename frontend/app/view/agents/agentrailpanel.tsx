// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent panel's tab strip (icons, plus an editor-style tab per open file), the counts beside it, and the
// grip that sizes the wide tabs. The panel itself is AgentDetailsRail, through CollapsibleRail's tabs/body/width props.

import { FileIcon } from "@/app/element/fileicon";
import { MOTION } from "@/app/element/motiontokens";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { pathMenuItems } from "@/app/view/code/pathmenu";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import {
    Diamond,
    FileDiff,
    FileText,
    FolderTree,
    FoldVertical,
    GitBranch,
    GraduationCap,
    LayoutList,
    LayoutTemplate,
    Lightbulb,
    ListChecks,
    MessageCircleQuestion,
    MessagesSquare,
    Monitor,
    Paperclip,
    ScrollText,
    Server,
    SquareTerminal,
    X,
    type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import { treeFoldedAtom } from "../boards/boardsplitstore";
import { railStatAction, type AgentRailStat, type AgentRailStatId } from "./agentrailsections";
import { closeRailFile, closeRailSummary, railWideDragAtom, railWidthAtoms, selectRailKey } from "./agentrailstore";
import {
    activeFile,
    clampWideWidth,
    fileKey,
    fileRel,
    fileTabLabel,
    nextTab,
    RAIL_WIDTHS,
    shownKey,
    shownTab,
    stripKeys,
    TREE_STRIP_PX,
    wideWidthMax,
    type FileRef,
    type PanelState,
    type RailHas,
    type RailTab,
    type ResizableTab,
} from "./agentrailtabs";
import { navRailLabelsAtom } from "./navrailstore";
import { navRailNarrow } from "./navrailwidth";
import { railCouncilTab } from "./railcouncil";
import { sideFade, sideFadeMask, sideWheel, type SideFade } from "./railsidescroll";
import { verifyStripIcon, verifyStripTone } from "./railverify";
import { AGENT_TREE_PX } from "./rowfields";

// the tabs are pills in the strip's 44px band: the one on show filled, the rest bare until hovered
const TAB =
    "flex h-[28px] min-w-[32px] shrink-0 cursor-pointer items-center justify-center gap-[5px] rounded-full border-0 bg-transparent px-[8px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";
// A head row that scrolls sideways when the panel is too narrow for it (railsidescroll.ts): the mask that fades the edge
// hiding some, and the mouse wheel moving it. Bound to whatever element ref holds after each render, since a row can
// mount later (the counts draw nothing until there is one); measured after each render too, as a tab or a count coming
// or going changes what the row holds, not its own box.
function useSideScroll(ref: RefObject<HTMLElement | null>): string | undefined {
    const [fade, setFade] = useState<SideFade>({ left: false, right: false });
    const bound = useRef<{ el: HTMLElement; measure: () => void; off: () => void } | null>(null);
    useEffect(() => {
        const el = ref.current;
        if (bound.current?.el !== el) {
            bound.current?.off();
            bound.current = null;
            if (el != null) {
                const measure = () => {
                    const next = sideFade(el.scrollLeft, el.clientWidth, el.scrollWidth);
                    setFade((f) => (f.left === next.left && f.right === next.right ? f : next));
                };
                const onWheel = (e: WheelEvent) => {
                    const by = sideWheel(e.deltaX, e.deltaY, el.clientWidth, el.scrollWidth);
                    if (by != null) {
                        e.preventDefault();
                        el.scrollLeft += by;
                    }
                };
                const ro = new ResizeObserver(measure);
                ro.observe(el);
                el.addEventListener("scroll", measure, { passive: true });
                el.addEventListener("wheel", onWheel, { passive: false });
                bound.current = {
                    el,
                    measure,
                    off: () => {
                        ro.disconnect();
                        el.removeEventListener("scroll", measure);
                        el.removeEventListener("wheel", onWheel);
                    },
                };
            }
        }
        bound.current?.measure();
    });
    useEffect(() => () => bound.current?.off(), []);
    return sideFadeMask(fade);
}

const TAB_ON = "bg-surface-selected text-primary";
const TAB_OFF = "text-muted hover:bg-surface-hover hover:text-secondary";

interface TabProps {
    role: "tab";
    "aria-selected": boolean;
    tabIndex: number;
    "data-rail-tab": RailTab;
    "data-rail-key": string;
    onClick: () => void;
}

export function RailTabStrip({
    owner,
    panel,
    has,
    council,
    askDot,
    brainstormDot,
    initiativeDot,
    decidedDot,
    studyDot,
}: {
    owner: string;
    panel: PanelState;
    has: RailHas;
    council: Council | null; // the council the agent started: the Council tab's, none without one
    // the Ask tab's dot (ASK_DOT_RUNNING): working while a question of the side chat is queued or answering, so the
    // person on another tab can see it answer
    askDot: string | null;
    // the Brainstorm tab's dot (a RAIL_DOT class): asking while the agent asks through it, new while a board is unseen
    brainstormDot: string | null;
    // the Initiative tab's dot: asking while the initiative holds a proposed plan waiting for a decision
    initiativeDot: string | null;
    // the Decided tab's dot: asking while the pair has an item waiting on the person's answer
    decidedDot: string | null;
    // the Study tab's dot: today's practice is not done, or the nudge asks for English only back (accent, a reminder)
    studyDot: string | null;
}) {
    const keys = stripKeys(panel, has);
    const shown = shownTab(panel, has);
    const current = shownKey(panel, has);
    const ref = useRef<HTMLDivElement>(null);
    // The file on show stays in sight when more tabs are open than the strip has room for. Only the strip scrolls:
    // scrollIntoView would also scroll the panel's clipping boxes while it slides open.
    useEffect(() => {
        const strip = ref.current;
        const button = strip?.querySelector<HTMLElement>(`[data-rail-key="${current}"]`);
        if (strip == null || button == null) {
            return;
        }
        const tab = (button.parentElement === strip ? button : button.parentElement)!.getBoundingClientRect();
        const box = strip.getBoundingClientRect();
        if (tab.left < box.left) {
            strip.scrollLeft -= box.left - tab.left;
        } else if (tab.right > box.right) {
            strip.scrollLeft += tab.right - box.right;
        }
    }, [current, panel.files.length]);
    // more tabs than the panel has room for (an agent with a pair, a brainstorm, an initiative and Study can show 11,
    // ~370px, on a 300px rail) scroll sideways under a fade, never under the collapse control beside the strip
    const fade = useSideScroll(ref);
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        const next = nextTab(keys, current, e.key);
        selectRailKey(owner, next, has);
        requestAnimationFrame(() =>
            ref.current?.querySelector<HTMLElement>(`[data-rail-key="${next}"]`)?.focus({ preventScroll: true })
        );
    };
    const tabProps = (tab: RailTab, key: string = tab): TabProps => ({
        role: "tab",
        "aria-selected": current === key,
        tabIndex: current === key ? 0 : -1,
        "data-rail-tab": tab,
        "data-rail-key": key,
        onClick: () => selectRailKey(owner, key, has),
    });
    const active = activeFile(panel);
    // on File every open file is a tab; elsewhere they fold into the one on show, with how many are open
    const fileTabs = active == null ? [] : shown === "file" ? panel.files : [active];
    return (
        <div
            ref={ref}
            role="tablist"
            aria-label="Agent panel"
            data-owns-keys
            onKeyDown={onKeyDown}
            style={fade ? { maskImage: fade, WebkitMaskImage: fade } : undefined}
            // the strip gives way when the panel runs out of room, then scrolls: on File the file tabs are as wide as
            // their names (RailStats holds its width there), so it cuts the names rather than the counts
            // 44px, the tabs' own row: the counts may wrap onto a row under it (CollapsibleRail's tabsWrap)
            className="flex h-11 min-w-0 items-center gap-[2px] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
            {has.agent ? (
                <button
                    type="button"
                    {...tabProps("overview")}
                    aria-label="Overview"
                    title="Overview"
                    className={cn(TAB, current === "overview" ? TAB_ON : TAB_OFF)}
                >
                    <LayoutList size={16} strokeWidth={1.8} aria-hidden />
                </button>
            ) : null}
            {has.tree ? (
                <button
                    type="button"
                    {...tabProps("tree")}
                    aria-label="Files"
                    title="Files"
                    className={cn(TAB, current === "tree" ? TAB_ON : TAB_OFF)}
                >
                    <FolderTree size={16} strokeWidth={1.8} aria-hidden />
                </button>
            ) : null}
            {has.agent ? (
                <button
                    type="button"
                    {...tabProps("changes")}
                    aria-label="Changes"
                    title="Changes"
                    className={cn(TAB, current === "changes" ? TAB_ON : TAB_OFF)}
                >
                    <FileDiff size={16} strokeWidth={1.8} aria-hidden />
                </button>
            ) : null}
            {has.decided ? (
                <RailDotTab
                    icon={ListChecks}
                    label="Decided"
                    dot={decidedDot}
                    on={current === "decided"}
                    tabProps={tabProps("decided")}
                />
            ) : null}
            {has.transcript ? (
                <button
                    type="button"
                    {...tabProps("transcript")}
                    aria-label="Transcript"
                    title="Transcript"
                    className={cn(TAB, current === "transcript" ? TAB_ON : TAB_OFF)}
                >
                    <ScrollText size={16} strokeWidth={1.8} aria-hidden />
                </button>
            ) : null}
            {has.ask ? (
                <RailDotTab
                    icon={MessageCircleQuestion}
                    label="Ask privately"
                    dot={askDot}
                    on={current === "ask"}
                    tabProps={tabProps("ask")}
                />
            ) : null}
            {council != null ? (
                <RailCouncilTab
                    key={council.id}
                    council={council}
                    on={current === "council"}
                    tabProps={tabProps("council")}
                />
            ) : null}
            {has.brainstorm ? (
                <RailDotTab
                    icon={Lightbulb}
                    label="Brainstorm"
                    dot={brainstormDot}
                    on={current === "brainstorm"}
                    tabProps={tabProps("brainstorm")}
                />
            ) : null}
            {has.initiative ? (
                <RailDotTab
                    icon={Diamond}
                    label="Initiative (i)"
                    keyshortcut="i"
                    dot={initiativeDot}
                    on={current === "initiative"}
                    tabProps={tabProps("initiative")}
                />
            ) : null}
            {panel.summary ? (
                <RailSummaryTab agentId={owner} on={current === "summary"} tabProps={tabProps("summary")} />
            ) : null}
            {has.study ? (
                <RailDotTab
                    icon={GraduationCap}
                    label="Study English"
                    dot={studyDot}
                    on={current === "study"}
                    tabProps={tabProps("study")}
                />
            ) : null}
            {fileTabs.map((f) =>
                f.current == null ? null : (
                    <RailFileTab
                        key={f.id}
                        owner={owner}
                        id={f.id}
                        file={f.current}
                        on={current === fileKey(f.id)}
                        folded={shown === "file" ? null : panel.files.length}
                        tabProps={tabProps("file", fileKey(f.id))}
                    />
                )
            )}
        </div>
    );
}

// the dot on a tab's icon, at its top right (ring-2 cuts it out of the pill behind it)
function railTabDotClass(on: boolean, color: string): string {
    return cn(
        "absolute left-[19px] top-[4px] h-[7px] w-[7px] rounded-full ring-2",
        on ? "ring-surface-selected" : "ring-surface",
        color
    );
}

// The Brainstorm, Initiative, Decided, Ask and Study tabs: an icon, there only while the agent has the thing, and a dot
// while it holds something the person must answer (Brainstorm: the agent asks through it; Initiative: a proposed plan;
// Decided: an item of the pair waits on them; all asking) or has not seen (Brainstorm: a new board, accent), or is at work
// (Ask: a question being answered, working), or is a practice left undone (Study: accent). They fade in as the Council tab
// does.
function RailDotTab({
    icon: Icon,
    label,
    keyshortcut,
    dot,
    on,
    tabProps,
}: {
    icon: LucideIcon;
    label: string;
    keyshortcut?: string;
    dot: string | null;
    on: boolean;
    tabProps: TabProps;
}) {
    return (
        <motion.button
            type="button"
            {...tabProps}
            aria-label={label}
            aria-keyshortcuts={keyshortcut}
            title={label}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className={cn(TAB, "relative", on ? TAB_ON : TAB_OFF)}
        >
            <Icon size={16} strokeWidth={1.8} aria-hidden />
            {dot != null ? <span aria-hidden data-rail-tab-dot className={railTabDotClass(on, dot)} /> : null}
        </motion.button>
    );
}

// the dot colours of the Brainstorm, Initiative and Decided tabs, on the strip and on the folded panel's icons alike
export const RAIL_DOT = { asking: "bg-asking", new: "bg-accent" } as const;

/** The Ask tab's dot while a turn of the side chat runs (the green of a working agent), on the strip and on the folded
 *  panel's icon alike; the tab has no other dot. */
export const ASK_DOT_RUNNING = "bg-working";

const COUNCIL_DOT = { working: "bg-working", asking: "bg-asking", error: "bg-error" } as const;

/** The Council tab's dot class, or null: the folded panel's Council icon wears the same one. */
export function councilDotClass(council: Council): string | null {
    const { dot } = railCouncilTab(council);
    return dot == null ? null : COUNCIL_DOT[dot];
}

// The Council tab (canvas rail-council-chat, board B): there while the agent has started a council, its body the
// council's chat. Its dot is the tone of the council's row in the tree, and `c` selects it (agent:council-chat). It fades
// in as the council appears.
function RailCouncilTab({ council, on, tabProps }: { council: Council; on: boolean; tabProps: TabProps }) {
    const { dot, title } = railCouncilTab(council);
    return (
        <motion.button
            type="button"
            {...tabProps}
            aria-label={`Council: ${title}`}
            aria-keyshortcuts="c"
            title={`Council: ${title}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: MOTION.durMicro, ease: MOTION.easeFluid }}
            className={cn(TAB, "relative", on ? TAB_ON : TAB_OFF)}
        >
            <MessagesSquare size={16} strokeWidth={1.8} aria-hidden />
            {dot != null ? <span aria-hidden className={railTabDotClass(on, COUNCIL_DOT[dot])} /> : null}
        </motion.button>
    );
}

// The Summary tab: the summary the agent's last compaction kept, opened from Overview's Compacted line. Its x, or a
// middle click, closes it.
function RailSummaryTab({ agentId, on, tabProps }: { agentId: string; on: boolean; tabProps: TabProps }) {
    return (
        <div
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => {
                if (e.button === 1) {
                    e.preventDefault();
                    closeRailSummary(agentId);
                }
            }}
            className={cn("flex h-[28px] shrink-0 items-center rounded-full", on ? TAB_ON : TAB_OFF)}
        >
            <button
                type="button"
                {...tabProps}
                aria-label="Compaction summary"
                title="Compaction summary: what the last compaction kept"
                className="flex cursor-pointer items-center border-0 bg-transparent py-0 pl-2 pr-1 text-inherit outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            >
                <FoldVertical size={16} strokeWidth={1.8} aria-hidden />
            </button>
            <button
                type="button"
                aria-label="Close compaction summary"
                data-rail-summary-close
                onClick={() => closeRailSummary(agentId)}
                className="mr-1 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted hover:bg-pill hover:text-primary"
            >
                <X size={12} strokeWidth={2} aria-hidden />
            </button>
        </div>
    );
}

// One open file's tab, or with `folded` (how many are open) the one that stands for them all off File: its icon, the
// count when there are more, and a close button only when it is the one file.
function RailFileTab({
    owner,
    id,
    file,
    on,
    folded,
    tabProps,
}: {
    owner: string;
    id: number;
    file: FileRef;
    on: boolean;
    folded: number | null;
    tabProps: TabProps;
}) {
    const label = fileTabLabel(file);
    const closable = folded == null || folded === 1;
    return (
        // a middle click closes it, as an editor's tab; the mousedown keeps Windows' autoscroll from starting
        <div
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
            onAuxClick={(e) => {
                if (e.button === 1 && closable) {
                    e.preventDefault();
                    closeRailFile(owner, id);
                }
            }}
            // the folded tab that stands for several files has no one path to copy
            onContextMenu={
                folded == null || folded === 1
                    ? (e) => ContextMenuModel.getInstance().showContextMenu(pathMenuItems(file.abs, fileRel(file)), e)
                    : undefined
            }
            className={cn(
                "ml-0.5 flex h-[28px] min-w-0 items-center rounded-full",
                folded == null && "max-w-[200px]",
                on ? TAB_ON : TAB_OFF
            )}
        >
            <button
                type="button"
                {...tabProps}
                aria-label={`File ${label}`}
                title={folded != null && folded > 1 ? `${folded} files open` : file.abs}
                // folded, it sits on Overview's 300px beside the counts, so it is drawn tighter
                className={cn(
                    "flex min-w-0 cursor-pointer items-center border-0 bg-transparent py-0 text-inherit outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                    folded == null ? "gap-[7px] pl-2.5" : "gap-[4px] pl-2",
                    closable ? "pr-1" : "pr-2"
                )}
            >
                {/* one file shows its type's icon, as the file tree draws it; the folded tab of several keeps a plain page */}
                {folded != null && folded > 1 ? (
                    <FileText size={15} strokeWidth={1.8} aria-hidden className="shrink-0" />
                ) : (
                    <FileIcon path={file.abs} size={15} />
                )}
                {/* on Overview's 300px the tab is its icon (and count), so the counts beside it keep their room */}
                {folded == null ? (
                    <span className="min-w-0 truncate text-[11.5px]">{label}</span>
                ) : folded > 1 ? (
                    <span className="text-[11px] font-medium tabular-nums">{folded}</span>
                ) : null}
            </button>
            {closable ? (
                <button
                    type="button"
                    aria-label={`Close ${label}`}
                    data-rail-file-close={label}
                    onClick={() => closeRailFile(owner, id)}
                    className="mr-1 flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted hover:bg-pill hover:text-primary"
                >
                    <X size={12} strokeWidth={2} aria-hidden />
                </button>
            ) : null}
        </div>
    );
}

const STAT_ICON: Record<AgentRailStatId, LucideIcon> = {
    subagents: GitBranch,
    files: FileDiff,
    artifacts: LayoutTemplate,
    uploads: Paperclip,
    servers: Server,
    bgtasks: SquareTerminal,
    verify: Monitor, // the strip's own figures (the stat's `verify`) pick the glyph
};

const STAT_LABEL: Record<AgentRailStatId, string> = {
    subagents: "Subagents",
    files: "Files changed",
    artifacts: "Artifacts",
    uploads: "Uploads",
    servers: "Servers",
    bgtasks: "Background tasks",
    verify: "Verify",
};

function statTitle(s: AgentRailStat, canAttach: boolean, verifyTitle?: string): string {
    const label = STAT_LABEL[s.id];
    // Verify's count is a tone and a figure, not a number of rows: its title says what the tile's head says
    if (s.id === "verify") {
        return verifyTitle ?? label;
    }
    switch (railStatAction(s)) {
        case "attach":
            return canAttach ? "Attach files: insert their paths at this agent's prompt" : "No uploads";
        case "open":
            return s.count == null ? label : `${label}: ${s.count}`;
        default:
            return `No ${label.toLowerCase()}`;
    }
}

// RailStats counts the agent's lists after the tabs, past a short rule and a step dimmer than the tabs, so the tabs read
// as the panel's views and the counts as what it holds; one icon each in a fixed order, only those a click acts on: a count
// opens its section, or closes it when it is open on screen (railStatClick); an empty Uploads attaches (inert, with aria-disabled, where there is no terminal to attach to; not
// disabled: a disabled button shows no tooltip). An empty list has no icon.
// `hold`: on File, where the file tab's name gives way first (RailTabStrip), the counts keep their width.
export function RailStats({
    stats,
    verifyTitle,
    canAttach,
    hold,
    onOpen,
    onAttach,
}: {
    stats: AgentRailStat[];
    verifyTitle?: string; // the Verify count's title: "Verify: 1 failed · 1 no result"
    canAttach: boolean;
    hold?: boolean;
    onOpen: (id: AgentRailStatId) => void;
    onAttach: () => void;
}) {
    const ref = useRef<HTMLDivElement>(null);
    // when the panel is too narrow for every count, the group scrolls sideways under a fade (useSideScroll)
    const mask = useSideScroll(ref);
    // the counts sit on a row under the tabs (CollapsibleRail's tabsWrap) when both cannot sit whole on one: then the
    // divider that parts them from the tabs has nothing to part, so it is hidden (not removed: the group's width must
    // not change with where it sits, or the wrap would flip back)
    const [wrapped, setWrapped] = useState(false);
    useEffect(() => {
        const el = ref.current;
        if (el == null) {
            return;
        }
        const tabsBefore = el.previousElementSibling as HTMLElement | null;
        const measure = () => {
            const under = tabsBefore != null && el.offsetTop >= tabsBefore.offsetTop + tabsBefore.offsetHeight;
            setWrapped(under);
        };
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        // a tab coming or going resizes the strip, and the panel's width changes the row: either can move the counts
        if (tabsBefore != null) {
            ro.observe(tabsBefore);
        }
        if (el.parentElement != null) {
            ro.observe(el.parentElement);
        }
        return () => ro.disconnect();
    }, [stats.length]);
    if (stats.length === 0) {
        return null;
    }
    return (
        <div
            ref={ref}
            role="group"
            aria-label="Agent counts"
            data-owns-keys
            data-rail-counts-wrapped={wrapped ? "true" : "false"}
            style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
            className={cn(
                "ml-[8px] flex min-w-0 items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
                wrapped && "mb-[6px]",
                hold && "shrink-0"
            )}
        >
            <span
                aria-hidden
                className={cn("mr-[4px] h-[18px] w-px shrink-0 bg-edge-strong", wrapped && "invisible")}
            />
            {stats.map((s) => {
                const action = railStatAction(s);
                const live = action === "open" || (action === "attach" && canAttach);
                const verify = s.verify;
                const Icon = verify ? verifyStripIcon(verify) : STAT_ICON[s.id];
                const title = statTitle(s, canAttach, verifyTitle);
                return (
                    <button
                        key={s.id}
                        type="button"
                        data-rail-stat={s.id}
                        data-rail-count={verify ? "verify" : undefined}
                        data-count={verify ? verify.label : (s.count ?? "")}
                        data-verify-tone={verify?.tone}
                        data-verify-pulsing={verify ? String(verify.pulsing) : undefined}
                        aria-disabled={!live}
                        aria-label={title}
                        title={title}
                        onClick={() => {
                            if (action === "open") {
                                onOpen(s.id);
                            } else if (action === "attach" && canAttach) {
                                onAttach();
                            }
                        }}
                        className={cn(
                            "flex h-[26px] shrink-0 items-center gap-[3px] rounded-[6px] px-[5px] text-[11px] font-medium tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                            action === "open"
                                ? "cursor-pointer text-muted hover:bg-surface-hover hover:text-primary"
                                : live
                                  ? "cursor-pointer text-ink-faint hover:bg-surface-hover hover:text-secondary"
                                  : "cursor-default text-ink-faint",
                            // red or amber read at a glance, over the strip's muted default; a pulsing one is running
                            verify && verifyStripTone(verify)
                        )}
                    >
                        <Icon
                            size={13}
                            strokeWidth={1.8}
                            aria-hidden
                            className={verify?.pulsing ? "text-success pulse-dot-slow" : undefined}
                        />
                        {verify ? (
                            verify.label !== "" ? (
                                <span>{verify.label}</span>
                            ) : null
                        ) : s.count ? (
                            <span>{s.count}</span>
                        ) : null}
                    </button>
                );
            })}
        </div>
    );
}

function useWindowWidth(): number {
    const [w, setW] = useState(() => window.innerWidth);
    useEffect(() => {
        const on = () => setW(window.innerWidth);
        window.addEventListener("resize", on);
        return () => window.removeEventListener("resize", on);
    }, []);
    return w;
}

// a resizable tab's width now: the drag in progress, else its stored width, clamped to what the window leaves
export function useWideWidth(tab: ResizableTab): { width: number; max: number } {
    const stored = useAtomValue(railWidthAtoms[tab]);
    const drag = useAtomValue(railWideDragAtom);
    const win = useWindowWidth();
    const treeWidth = useAtomValue(treeFoldedAtom) ? TREE_STRIP_PX : AGENT_TREE_PX;
    const showLabels = useAtomValue(navRailLabelsAtom);
    const max = wideWidthMax(win, navRailNarrow(showLabels, win) ? 56 : 78, treeWidth);
    return { width: clampWideWidth(drag ?? stored, max, tab), max };
}

// a separator on the panel's left edge: dragging left widens it; arrows step 16px (64 with Shift)
export function RailResizeGrip({ tab, width, max }: { tab: ResizableTab; width: number; max: number }) {
    const min = RAIL_WIDTHS[tab].min;
    const drag = useRef<{ id: number; startX: number; start: number } | null>(null);
    const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
        drag.current = { id: e.pointerId, startX: e.clientX, start: width };
        e.currentTarget.setPointerCapture(e.pointerId);
        e.preventDefault();
    };
    const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
        const d = drag.current;
        if (d == null || d.id !== e.pointerId) {
            return;
        }
        globalStore.set(railWideDragAtom, clampWideWidth(d.start + (d.startX - e.clientX), max, tab));
    };
    const end = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
        const d = drag.current;
        if (d == null || d.id !== e.pointerId) {
            return;
        }
        drag.current = null;
        const live = globalStore.get(railWideDragAtom);
        globalStore.set(railWideDragAtom, null);
        if (commit && live != null) {
            globalStore.set(railWidthAtoms[tab], live);
        }
    };
    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const step = e.shiftKey ? 64 : 16;
        const next =
            e.key === "ArrowLeft"
                ? width + step
                : e.key === "ArrowRight"
                  ? width - step
                  : e.key === "Home"
                    ? min
                    : e.key === "End"
                      ? max
                      : null;
        if (next == null) {
            return;
        }
        e.preventDefault();
        globalStore.set(railWidthAtoms[tab], clampWideWidth(next, max, tab));
    };
    return (
        <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize panel"
            data-owns-keys
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={Math.round(width)}
            tabIndex={0}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={(e) => end(e, true)}
            onPointerCancel={(e) => end(e, false)}
            onLostPointerCapture={(e) => end(e, false)}
            onKeyDown={onKeyDown}
            onDoubleClick={() => globalStore.set(railWidthAtoms[tab], clampWideWidth(RAIL_WIDTHS[tab].def, max, tab))}
            title="Drag to resize · double-click for the default width"
            className="group absolute inset-y-0 left-0 z-10 flex w-2 cursor-col-resize justify-start outline-none"
        >
            <span className="h-full w-px bg-transparent group-hover:bg-accent group-focus-visible:bg-accent" />
        </div>
    );
}
