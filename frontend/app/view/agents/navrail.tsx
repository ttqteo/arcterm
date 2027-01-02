// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { digitHintAtom } from "@/app/cockpit/digithints";
import { noteOpenAtom, openNewNote } from "@/app/cockpit/quicknote";
import { JarvisReactor } from "@/app/element/jarvisicon";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { useBindingKeys } from "@/app/store/keybindings/store";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import {
    AppWindow,
    BookText,
    Bot,
    FileCode2,
    FileCog,
    Gauge,
    GitCompare,
    Languages,
    LayoutDashboard,
    Library,
    NotebookPen,
    Settings,
    type LucideIcon,
} from "lucide-react";
import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { showTerminal } from "./agentcenter";
import type { AgentsViewModel, SurfaceKey } from "./agents";
import { workingCount } from "./agentsviewmodel";
import { attentionAtom, cockpitWaitingCount, jarvisWaitingCount, splitAttention } from "./attentionstore";
import { channelMessagesAtom } from "./channelsstore";
import { RailSantaHat } from "./christmashat";
import { DigitHint } from "./digithint";
import { answeredAskIdsAcross } from "./jarvisderive";
import { setupRailTitle } from "./memorymodel";
import { ensureMemoryFeed, memoryToReviewAtom } from "./memorystore";
import { CORE_ITEMS, TOOL_ITEMS } from "./navitems";
import { navRailLabelsAtom } from "./navrailstore";
import { navRailNarrow } from "./navrailwidth";
import { openPinnedApp, openPinnedAppFull, useShownPinnedApp } from "./railappopen";
import { railDot, railItemTitle, railPins, type RailDot } from "./railapps";
import { moveRailPin, railPinsAtom, setRailPinned } from "./railappsstore";
import { openRailIconPicker, RailAppIcon, RailIconPicker } from "./railiconpicker";
import { serviceMenuItems } from "./servicemenu";
import { ensureServicesFeed, servicesAtom } from "./servicesstore";
import { focusSubagentAtom } from "./subagentsstore";
import { surfaceChordDigit } from "./surfaceorder";
import { PanelWeb } from "./themedecorview";
import { toggleTranslate, translateOpenAtom } from "./translatestore";
import { latestUnreadId, unreadLabel } from "./unreadagents";
import { unreadAgentsAtom } from "./unreadagentsstore";

// Cockpit navigation icons. Runtime logos stay as image assets; app controls use Lucide components.
const ICON: Record<SurfaceKey, LucideIcon> = {
    cockpit: LayoutDashboard,
    jarvis: JarvisReactor,
    agent: Bot,
    files: GitCompare,
    usage: Gauge,
    study: BookText,
    library: Library,
    code: FileCode2,
    setup: FileCog,
    settings: Settings,
    app: AppWindow,
};

// the rail's surfaces live in navitems.ts, a module with no component imports (why: its header)

function subscribeResize(onChange: () => void): () => void {
    window.addEventListener("resize", onChange);
    return () => window.removeEventListener("resize", onChange);
}

// a badge says the surface wants you (asking); Agent's says something finished that you have not read, which is news
// rather than a request, so it takes the unread blue
const BADGE_FILL: Partial<Record<SurfaceKey, string>> = { agent: "bg-unread" };

// a pinned app's dot (railapps.ts railDot): the server green while its page is live, as ServerMark's glyph; a ring of it
// for one arcterm did not start
const DOT_FILL: Record<RailDot, string> = {
    live: "bg-success",
    external: "border-[1.5px] border-success bg-surface",
    starting: "bg-success",
    error: "bg-error",
    warning: "bg-warning",
};

// One pinned app. It reads the 1s clock itself (the title says how long a crash has lasted), so the tick re-renders the
// three pins, not the whole rail. A click opens it in the details rail beside the agent's Chat, or full size on the app
// surface when no rail can hold it (railappopen.ts). Its menu is Unpin, Change icon… and Move, then Open full size and the
// service's own (servicemenu.tsx). Its icon is the one the person picked (railiconpicker.tsx), the window icon by default.
function RailAppItem({
    model,
    s,
    at,
    count,
    narrow,
    isActive,
}: {
    model: AgentsViewModel;
    s: ServiceStatus;
    at: number;
    count: number;
    narrow: boolean;
    isActive: boolean;
}) {
    const now = useAtomValue(model.nowAtom);
    const dot = railDot(s);
    const menu = (e: React.MouseEvent) => {
        ContextMenuModel.getInstance().showContextMenu(
            [
                { label: "Unpin from the rail", click: () => setRailPinned(s.id, false) },
                { label: "Change icon…", click: () => openRailIconPicker(s.id) },
                { label: "Move up", enabled: at > 0, click: () => moveRailPin(s.id, -1) },
                {
                    label: "Move down",
                    enabled: at >= 0 && at < count - 1,
                    click: () => moveRailPin(s.id, 1),
                },
                { type: "separator" },
                { label: "Open full size", click: () => openPinnedAppFull(model, s.id) },
                ...serviceMenuItems(model, s, "rail"),
            ],
            e
        );
    };
    return (
        <button
            type="button"
            data-nav-app={s.id}
            data-spot="nav"
            onClick={() => openPinnedApp(model, s.id)}
            onContextMenu={menu}
            aria-label={s.name}
            title={railItemTitle(s, now)}
            className={cn(
                "relative mx-2 flex cursor-pointer flex-col items-center gap-[5px] rounded-[10px] border-0 bg-transparent py-[8px] text-muted hover:text-muted-foreground",
                isActive && "text-accent-soft"
            )}
        >
            {isActive ? (
                <>
                    <span className="absolute inset-0 rounded-[10px] bg-accent/10" />
                    <span className="absolute left-[-8px] top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-[3px] bg-accent" />
                </>
            ) : null}
            <span className="relative z-[1]">
                <RailAppIcon s={s} />
                <RailSantaHat iconSize={16} />
                {dot ? (
                    <span
                        data-nav-app-dot={dot}
                        className={cn(
                            "absolute -right-1 -top-1 h-2 w-2 rounded-full ring-2 ring-surface transition-colors duration-200",
                            DOT_FILL[dot],
                            dot === "starting" && "pulse-dot"
                        )}
                    />
                ) : null}
            </span>
            {narrow ? null : (
                <span className="relative z-[1] max-w-full truncate px-1 text-[10px] font-semibold">{s.name}</span>
            )}
        </button>
    );
}

/** The Cockpit badge's count: every agent that needs you, plus the Cockpit's other attention items. The Christmas
 *  lights (christmaslights.tsx) blink on the same number, so both read it here. */
export function useCockpitWaitingCount(model: AgentsViewModel): number {
    const split = splitAttention(useAtomValue(attentionAtom));
    const agents = useAtomValue(model.agentsAtom);
    const answered = answeredAskIdsAcross(Object.values(useAtomValue(channelMessagesAtom)));
    return cockpitWaitingCount(split.cockpit, agents, answered);
}

export function NavRail({ model }: { model: AgentsViewModel }) {
    const [active, setActive] = useAtom(model.surfaceAtom);
    // Three disjoint "needs you" badges from one server-computed list: Cockpit counts the agents that need you
    // (its cards), Jarvis the rest of what waits on you (gates, runs to confirm or land, escalations: its Brief
    // queue). Each sits on the surface that clears it. Agent counts
    // the agents that finished a turn you have not looked at yet (unreadagents.ts). Setup, at the bottom, counts the
    // projects whose memory has a change to review (memorystore.ts).
    const attention = useAtomValue(attentionAtom);
    const split = splitAttention(attention);
    const unread = useAtomValue(unreadAgentsAtom);
    // Agent also says how many agents are working, so a run doing its work is visible from Code or Diff, and the count
    // stays on Agent itself, where the focused terminal can hide the rows that show it
    const agents = useAtomValue(model.agentsAtom);
    const cockpitWaiting = useCockpitWaitingCount(model);
    const badges: Partial<Record<SurfaceKey, number>> = {
        cockpit: cockpitWaiting,
        jarvis: jarvisWaitingCount(split.jarvis),
        agent: unread.size, // agents with something unread, not turns: the rows carry each agent's count
    };
    const working = workingCount(agents);
    // On Agent itself the badge is a shortcut: it opens the agent that finished last, as choosing its row does, and
    // viewing it marks it read, so each click takes the next one
    const jumpToUnread = (e: React.MouseEvent) => {
        const id = latestUnreadId(unread, agents);
        if (id == null) {
            return;
        }
        e.stopPropagation();
        globalStore.set(model.focusIdAtom, id);
        globalStore.set(model.focusReplyAtom, false);
        globalStore.set(focusSubagentAtom, null);
        showTerminal();
    };
    // while Ctrl is held each surface shows the digit Ctrl+1..8 jumps to: its place in SURFACE_ORDER, not on the rail,
    // which differ for Study, Library, Code and Diff (digithints.ts)
    const ctrlHeld = useAtomValue(digitHintAtom) === "ctrl";
    // the apps pinned under Diff: the pins that still name a held service, at most three (railapps.ts)
    const services = useAtomValue(servicesAtom);
    const pinIds = useAtomValue(railPinsAtom);
    const pinned = services == null ? [] : railPins(pinIds, services);
    const shownApp = useShownPinnedApp(model);
    const translateOpen = useAtomValue(translateOpenAtom);
    const translateKeys = useBindingKeys("translate");
    const noteKeys = useBindingKeys("new-note");
    const noteOpen = useAtomValue(noteOpenAtom);
    // Setup counts the projects whose memory has a change to review (Setup → Memory clears it)
    const memoryToReview = useAtomValue(memoryToReviewAtom);
    useEffect(() => {
        ensureServicesFeed();
        ensureMemoryFeed();
    }, []);
    // icons only while the person turned the labels off, else below a narrow window (navrailwidth.ts). The snapshot is
    // the boolean, so a window drag re-renders the rail only when it crosses the threshold, and the choice changing
    // re-reads it in the same render. The width snaps, as on a resize: animating it would animate the Agent grid.
    const [showLabels, setShowLabels] = useAtom(navRailLabelsAtom);
    const narrow = useSyncExternalStore(subscribeResize, () => navRailNarrow(showLabels, window.innerWidth));
    // a right-click anywhere on the rail but a pinned app, whose own menu stops the event (RailAppItem)
    const railMenu = (e: React.MouseEvent) =>
        ContextMenuModel.getInstance().showContextMenu(
            [{ label: "Show labels", type: "checkbox", checked: showLabels, click: () => setShowLabels(!showLabels) }],
            e
        );
    const renderItem = (key: SurfaceKey, label: string, badge = 0, tool = false) => {
        const Icon = ICON[key];
        const isActive = active === key;
        const busy = key === "agent" ? working : 0;
        const jumps = key === "agent" && isActive;
        const digit = ctrlHeld ? surfaceChordDigit(key) : undefined;
        return (
            <button
                key={key}
                type="button"
                data-spot="nav"
                onClick={() => setActive(key)}
                // the label carries the item's name, so a 56px rail needs the accessible name here
                aria-label={label}
                title={busy > 0 ? `${label} — ${busy} working` : key === "setup" ? setupRailTitle(badge) : label}
                className={cn(
                    "relative mx-2 flex cursor-pointer flex-col items-center gap-[5px] rounded-[10px] border-0 bg-transparent text-muted hover:text-muted-foreground",
                    tool ? "py-[8px]" : "py-[11px]",
                    isActive && "text-accent-soft"
                )}
            >
                {isActive ? (
                    <>
                        <span className="absolute inset-0 rounded-[10px] bg-accent/10" />
                        <span className="absolute left-[-8px] top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-[3px] bg-accent" />
                    </>
                ) : null}
                <span className="relative z-[1]">
                    <DigitHint digit={digit}>
                        <Icon size={tool ? 16 : 20} strokeWidth={1.8} />
                    </DigitHint>
                    <RailSantaHat iconSize={tool ? 16 : 20} />
                    {badge > 0 ? (
                        <span
                            data-nav-badge={key}
                            onClick={jumps ? jumpToUnread : undefined}
                            title={jumps ? "Open the agent that finished last" : undefined}
                            className={cn(
                                "absolute -right-2 -top-1.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full px-1 text-[9px] font-bold tabular-nums text-background",
                                BADGE_FILL[key] ?? "bg-asking",
                                jumps && "hover:brightness-110"
                            )}
                        >
                            {unreadLabel(badge)}
                        </span>
                    ) : null}
                    {/* the digit hint takes the same bottom-right corner, so the count steps aside while Ctrl is held */}
                    {busy > 0 && digit == null ? (
                        <span
                            data-nav-working={key}
                            className="absolute -bottom-1.5 -right-2.5 flex h-[13px] items-center gap-[2px] rounded-full bg-surface px-[3px] text-[9px] font-bold tabular-nums text-working"
                        >
                            <span className="h-[5px] w-[5px] shrink-0 rounded-full bg-working pulse-dot" />
                            {unreadLabel(busy)}
                        </span>
                    ) : null}
                </span>
                {narrow ? null : <span className="relative z-[1] text-[10px] font-semibold">{label}</span>}
            </button>
        );
    };
    return (
        <nav
            data-nav-rail
            data-spot-region="nav"
            onContextMenu={railMenu}
            // no border: on the Agent surface the rail and the agent list share bg-surface and read as one panel; beside
            // any other surface the step down to bg-background is the edge
            className={cn(
                "relative isolate flex shrink-0 select-none flex-col gap-[3px] bg-surface py-2.5",
                narrow ? "w-[56px]" : "w-[78px]"
            )}
        >
            <PanelWeb region="nav" />
            {CORE_ITEMS.map(({ key, label }) => renderItem(key, label, badges[key] ?? 0))}
            {/* a div, not a button: CDP scenarios count the surfaces as `nav button`. A gap, not a line: the groups
                read apart by the space alone */}
            <div data-nav-divider aria-hidden="true" className="my-1.5 h-px shrink-0" />
            {TOOL_ITEMS.map(({ key, label }) => renderItem(key, label, badges[key] ?? 0, true))}
            {pinned.length > 0 ? (
                <>
                    <div data-nav-divider aria-hidden="true" className="my-1.5 h-px shrink-0" />
                    {pinned.map((s, at) => (
                        <RailAppItem
                            key={`app:${s.id}`}
                            model={model}
                            s={s}
                            at={at}
                            count={pinned.length}
                            narrow={narrow}
                            isActive={shownApp === s.id}
                        />
                    ))}
                </>
            ) : null}
            <div className="flex-1" />
            {/* not a surface either: it opens the Note panel over the current one (notepanel.tsx), so it takes
                Translate's grey pressed state, and CDP's surface helpers skip it by data-nav-note */}
            <button
                type="button"
                data-nav-note
                data-spot="nav"
                onClick={() => openNewNote(model)}
                aria-label="New note"
                aria-pressed={noteOpen}
                title={noteKeys != null ? `New note (${formatChordString(noteKeys)})` : "New note"}
                className={cn(
                    "relative mx-2 flex cursor-pointer flex-col items-center gap-[5px] rounded-[10px] border-0 bg-transparent py-[8px] text-muted hover:text-muted-foreground",
                    noteOpen && "bg-surface-selected text-primary hover:text-primary"
                )}
            >
                <span className="relative">
                    <NotebookPen size={16} strokeWidth={1.8} />
                    <RailSantaHat iconSize={16} />
                </span>
                {narrow ? null : <span className="text-[10px] font-semibold">Note</span>}
            </button>
            {/* not a surface: it opens the Translate panel over the current one (translatepanel.tsx), so it takes the
                grey pressed state, never the surfaces' accent, and CDP's surface helpers skip it by data-nav-translate */}
            <button
                type="button"
                data-nav-translate
                data-spot="nav"
                onClick={toggleTranslate}
                aria-label="Translate"
                aria-pressed={translateOpen}
                title={translateKeys != null ? `Translate (${formatChordString(translateKeys)})` : "Translate"}
                className={cn(
                    "relative mx-2 flex cursor-pointer flex-col items-center gap-[5px] rounded-[10px] border-0 bg-transparent py-[8px] text-muted hover:text-muted-foreground",
                    translateOpen && "bg-surface-selected text-primary hover:text-primary"
                )}
            >
                <span className="relative">
                    <Languages size={16} strokeWidth={1.8} />
                    <RailSantaHat iconSize={16} />
                </span>
                {narrow ? null : <span className="text-[10px] font-semibold">Translate</span>}
            </button>
            {renderItem("setup", "Setup", memoryToReview)}
            {renderItem("settings", "Settings")}
            {/* in body: the rail is its own stacking context (isolate), which would put the picker under the surface */}
            {createPortal(<RailIconPicker services={services} />, document.body)}
        </nav>
    );
}
