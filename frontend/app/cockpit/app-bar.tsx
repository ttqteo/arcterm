// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { ArctermMark } from "@/app/element/arctermmark";
import { springFoldWidth } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { atoms, getSettingsKeyAtom, isDev } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { useBindingKeys } from "@/app/store/keybindings/store";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { barSidebarPx } from "@/app/view/agents/barheader";
import { barHeaderSlotAtom, barSceneAtom } from "@/app/view/agents/barheaderstore";
import { ChristmasLights } from "@/app/view/agents/christmaslights";
import { ChristmasMark } from "@/app/view/agents/christmasmark";
import { useChristmasDecor } from "@/app/view/agents/christmasstore";
import { minimizeRequested, setSproutCorner, sproutSpotAtom } from "@/app/view/agents/floatstore";
import { spotCorner, SPROUT_CORNER_LABEL, SPROUT_CORNERS } from "@/app/view/agents/floatwindow";
import { reopenLauncher } from "@/app/view/agents/launcherstore";
import { navRailLabelsAtom } from "@/app/view/agents/navrailstore";
import { navRailNarrow } from "@/app/view/agents/navrailwidth";
import { ProjectSwitcher } from "@/app/view/agents/projectswitcher";
import { RailModeButton } from "@/app/view/agents/railmodebutton";
import { windowWidthAtom } from "@/app/view/agents/railstore";
import { writeConfig } from "@/app/view/agents/settingsui";
import { SpiderMark, useSpiderDecor } from "@/app/view/agents/themedecorview";
import { HeaderFigures } from "@/app/view/agents/usagemeters";
import { autoSproutOn, minimizeChoice } from "@/app/view/agents/windowsize";
import { treeFoldedAtom } from "@/app/view/boards/boardsplitstore";
import { petForm } from "@/app/view/jarvis/hologrammodel";
import { PET_CHARACTER_NAME, petCharacter } from "@/app/view/jarvis/petcharacter";
import { appBarJarvisSlotAtom, jarvisInAppBarAtom, petCharacterAtom, petFormAtom } from "@/app/view/jarvis/petstore";
import { formatChordString } from "@/util/keysym";
import { isMacOS } from "@/util/platformutil";
import { fireAndForget } from "@/util/util";
import { getCurrentWindow } from "@tauri-apps/api/window";
import clsx from "clsx";
import { useAtomValue } from "jotai";
import { MonitorUp, TriangleAlert } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { debounce } from "throttle-debounce";
import { CompactAlertChip } from "./compactalertchip";
import { JobQueueChip } from "./jobqueuechip";
import { openSidecar } from "./sidecaropen";
import { versionInfoAtom } from "./versioninfo";
import { useFiguresInBar, useWideWindow } from "./widewindow";

// Handoff top app bar (38px). Replaces CockpitTitlebar + the old "+ New Agent" strip.
// Windows adaptation (spec D1): functional min/max/close on the right; no mac traffic-lights.
// macOS keeps its native traffic lights instead (tauri.macos.conf.json overlays them on this bar), so
// the bar drops its own controls and leaves room for the lights on the left: 16px margin, the ~60px
// lights, then the bar's own 16px gap before the mark. trafficLightPosition's y puts their centre on
// the bar's centre line.
// Window dragging: the bar is data-tauri-drag-region="deep", so a press anywhere in it that is not on a button drags.
// A bare attribute fires only on a press directly on its own element, and a press on a child stops there: it never
// reaches the bar's "deep". So the left part and the right one, where the switchers' click-away backdrops and dropdowns
// render, are bare (a press on those must close, not drag) and each plain piece in them carries its own; the header's
// slot and the mark, filled by children and holding no dropdown, are "deep".
// The fold buttons' tooltip, here and on the float bar: on a Mac, ⌘M folds too while window:minimize says Sprout
export function useFoldTitle(): string {
    const into = useFoldName();
    const choice = minimizeChoice(useAtomValue(getSettingsKeyAtom("window:minimize")));
    const title = `Fold into ${into}`;
    return isMacOS() && choice === "sprout" ? `${title} (⌘M)` : title;
}

// what the window folds into: the hologram is Jarvis itself, whichever character is picked; only the character form
// folds into the character
export function useFoldName(): string {
    const character = petCharacter(useAtomValue(petCharacterAtom));
    const hologram = petForm(useAtomValue(petFormAtom)) === "hologram";
    return hologram ? "Jarvis" : PET_CHARACTER_NAME[character];
}

// a right-click on a fold button opens Sidecar, the other way to keep the agents in sight once you look away, switches
// window:autosprout, the fold that follows you out of the app, and picks the corner the fold lands in (floatstore.ts)
export function showFoldMenu(e: React.MouseEvent): void {
    const on = autoSproutOn(globalStore.get(getSettingsKeyAtom("window:autosprout")));
    const corner = spotCorner(globalStore.get(sproutSpotAtom));
    ContextMenuModel.getInstance().showContextMenu(
        [
            {
                label: "Open Sidecar",
                sublabel: "Every agent at a glance, on another screen",
                click: () => openSidecar(),
            },
            { type: "separator" },
            {
                label: "Fold when you leave arcterm",
                type: "checkbox",
                checked: on,
                sublabel: "Coming back focuses Sprout",
                click: () => writeConfig({ "window:autosprout": !on }),
            },
            { type: "separator" },
            {
                label: "Fold to",
                type: "submenu",
                submenu: SPROUT_CORNERS.map((c) => ({
                    label: SPROUT_CORNER_LABEL[c],
                    type: "radio" as const,
                    checked: corner === c,
                    click: () => fireAndForget(() => setSproutCorner(c)),
                })),
            },
        ],
        e
    );
}

export function CockpitAppBar({ model }: { model: AgentsViewModel }) {
    const mac = isMacOS();
    const wide = useWideWindow();
    const figuresHere = useFiguresInBar();
    // the lights hide in macOS fullscreen, so their room goes with them
    const fullscreen = useAtomValue(atoms.isFullScreen);
    const newAgentKeys = useBindingKeys("new-agent");
    // the Spider theme swaps the t> mark for its spider, in the suit's red against the theme's blue accent (themedecorview.tsx)
    const spider = useSpiderDecor();
    // the Christmas theme swags lights in the gaps between the bar's boxes, behind them (christmaslights.tsx)
    const christmas = useChristmasDecor();
    const jarvisHere = useAtomValue(jarvisInAppBarAtom);
    const onAgent = useAtomValue(model.surfaceAtom) === "agent";
    const jarvisFold = usePartMotion(springFoldWidth);
    const setJarvisSlot = useCallback((el: HTMLDivElement | null) => globalStore.set(appBarJarvisSlotAtom, el), []);
    // The agent's header is drawn into the slot below by the Agent surface (barheader.ts, barheaderstore.ts). What it drew
    // decides the bar's look on the Agent surface: with the sidebar open (the nav rail and the Agent list, which then run to
    // the top of the window) the bar's left part is that width on the sidebar's ground, continuing its right border; the
    // rest of the bar is the Chat's ground, with no line under it while the header is in it. Folded or not drawn, the
    // bar is one piece on the Chat's ground, a thin rule before the header. Any other surface keeps the bar as it was.
    const setHeaderSlot = useCallback((el: HTMLDivElement | null) => globalStore.set(barHeaderSlotAtom, el), []);
    const scene = useAtomValue(barSceneAtom);
    const treeFolded = useAtomValue(treeFoldedAtom);
    const railLabels = useAtomValue(navRailLabelsAtom);
    const windowWidth = useAtomValue(windowWidthAtom);
    const header = onAgent && scene.header;
    const sidebarPx = barSidebarPx({
        onAgentSurface: onAgent,
        folded: treeFolded,
        fullscreenAtRest: scene.fullscreenAtRest,
        railNarrow: navRailNarrow(railLabels, windowWidth),
    });
    return (
        <div
            data-app-bar
            data-spot-region="bar"
            data-bar-scene={onAgent ? (sidebarPx != null ? "sidebar" : "one-piece") : "plain"}
            data-bar-header={header ? "" : undefined}
            // the underside Spider-Man crawls along and hangs from (petledge.ts measureCeiling)
            data-pet-ceiling
            // "deep": a bare attribute drags only on the bar's own pixels, not its children; buttons still opt out
            data-tauri-drag-region="deep"
            className={clsx(
                // relative: the Christmas lights hang across the bar
                "relative flex h-[38px] shrink-0 select-none items-center",
                onAgent ? "bg-background" : "border-b border-border bg-surface",
                mac ? "pr-4" : null
            )}
        >
            {/* first, and every group after it positioned (relative): the groups then paint over the lights in tree
                order, and the wire tucks behind the boxes' corners (christmaslights.tsx); data-xmas-* name the boxes
                it hangs between */}
            {christmas ? <ChristmasLights model={model} header={header} /> : null}
            {/* the left part. With the sidebar open it is the sidebar's width (the project name gives way inside it) on
                the sidebar's ground, with its right border; else it takes the room its content needs, and this group
                shrinking wrapped "All projects" before the sidebar's width held it. The window lights' room (a Mac) and
                the 16px before the mark ride inside it, so it is one box from the window's left edge */}
            <div
                data-tauri-drag-region
                data-bar-left
                style={sidebarPx != null ? { width: sidebarPx } : undefined}
                className={clsx(
                    "relative flex h-full min-w-0 items-center",
                    sidebarPx != null ? "shrink border-r border-border bg-surface pr-3" : "shrink-0",
                    mac && !fullscreen ? "pl-[92px]" : "pl-4"
                )}
            >
                <div
                    data-tauri-drag-region
                    data-xmas-start
                    data-spot="bar"
                    className="relative flex min-w-0 items-center gap-[9px]"
                >
                    {/* the mark alone names the app: no "arcterm" wordmark beside it, only for a screen reader */}
                    <span
                        data-tauri-drag-region="deep"
                        className={clsx("flex shrink-0", spider ? "text-spidey-red" : "text-primary")}
                    >
                        {spider ? <SpiderMark /> : christmas ? <ChristmasMark /> : <ArctermMark />}
                        <span className="sr-only">arcterm</span>
                    </span>
                    {/* a dev app beside the installed one must not pass for it (main.rs titles its window too) */}
                    {isDev() ? (
                        <span data-tauri-drag-region className="shrink-0 text-[13px] font-medium text-muted">
                            (dev)
                        </span>
                    ) : null}
                    <span data-tauri-drag-region className="shrink-0 text-[13px] text-muted">
                        /
                    </span>
                    {/* the project filter, and on the Agent surface the Agent list's mode beside it as one split button: the
                        list is that surface's, so the right half goes with the surface, and the filter (read by Code and
                        Library too) stays and stands alone. The right half opens the Sidebar panel, which also holds Review
                        the sidebar (railmodebutton.tsx). A long project name ends in an ellipsis inside the left part,
                        and the two buttons after it stay whole */}
                    <div data-bar-split className="flex min-w-0 items-center">
                        <ProjectSwitcher model={model} variant="bar" joined={onAgent} />
                        {onAgent ? <RailModeButton model={model} /> : null}
                    </div>
                </div>
            </div>
            {/* folded or not drawn: a thin rule between the project box and the header */}
            {header && sidebarPx == null ? (
                <span
                    data-bar-rule="start"
                    data-spot="bar"
                    aria-hidden
                    className="mx-3 h-4 w-px shrink-0 bg-edge-mid"
                />
            ) : null}

            {/* the header's slot, and otherwise the bar's drag room: the first thing to give way. Ctrl+P opens the
                palette. On the Agent surface the Agent surface portals the agent's header into it (data-header-title and
                data-header-side are its two parts); its first 20px follow the sidebar's border. In the bar, empty space
                and the name drag the window, buttons do not ("deep": the header fills the slot, so a bare attribute
                would never be pressed itself). Below 1536px the status at rest
                gives way first (widewindow.ts) */}
            <div
                ref={setHeaderSlot}
                data-tauri-drag-region="deep"
                data-bar-header-slot
                className={clsx("relative flex h-full min-w-0 flex-1 items-center", sidebarPx != null && "ml-5")}
            />
            {header ? (
                <span data-bar-rule="end" data-spot="bar" aria-hidden className="mx-3 h-4 w-px shrink-0 bg-edge-mid" />
            ) : null}

            {/* the line under the bar, from the sidebar's edge to the window's right, while no agent header is in it
                (a terminal alone, an Overview, a council): the header's row has no line of its own. Another surface
                keeps the bar's own border */}
            {onAgent && !header ? (
                <span
                    data-bar-line
                    aria-hidden
                    style={{ left: sidebarPx ?? 0 }}
                    className="pointer-events-none absolute bottom-0 right-0 h-px bg-border"
                />
            ) : null}

            {/* data-app-bar-end: what a panel opened from code or from the palette hangs from when no chip of its own is
                on screen (appBarOpener) */}
            <div
                data-tauri-drag-region
                data-xmas-posts
                data-app-bar-end
                className="relative flex h-full shrink-0 items-center gap-2.5"
            >
                <VersionMismatchPill />
                {/* from 1200 CSS px (widewindow.ts): the Jobs chip, only while the queue has something to say. It is the
                    leftmost, so its coming and going moves no box after it */}
                {figuresHere ? <JobQueueChip /> : null}
                {/* one box for the figures: the machine's CPU and RAM from 1200 CSS px, and the quota at every width, each
                    provider's 5h and weekly windows on a wide window, the 5h one alone on a narrow one. There one chip has
                    everything else, only while it needs the person: low RAM and the job queue where they are not drawn
                    above, remote down, a weekly window, Arc busy, servers with no owner (compactalert.ts) */}
                <HeaderFigures model={model} wide={wide} machine={figuresHere} />
                {wide ? null : <CompactAlertChip model={model} />}
                {/* one button, one dialog: it opens on whatever the last open left picked, and the digits switch
                    between an agent and a run. Cmd+N and Cmd+Shift+R open it on an agent or a run row. The title names
                    the chord: no chip beside the word, the bar keeps its room for the quota */}
                <button
                    type="button"
                    data-launcher-open
                    data-spot="bar"
                    aria-haspopup="dialog"
                    title={withChord("New agent, terminal, run or tool", newAgentKeys)}
                    onClick={() => reopenLauncher(model)}
                    className="flex h-[26px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] bg-accent px-2.5 text-[12px] font-semibold text-background hover:bg-accenthover"
                >
                    <span className="-mt-px text-[14px] leading-none">+</span>New
                </button>
                {/* Sidecar, the second window: every agent at a glance on another screen (sidecaropen.ts). In the fold
                    button's old place: the fold is ⌘M / Ctrl+M or the window's −, its options in Settings → Jarvis */}
                <button
                    type="button"
                    data-app-sidecar
                    data-spot="bar"
                    aria-label="Open Sidecar"
                    title="Open Sidecar: every agent at a glance, on another screen"
                    onClick={openSidecar}
                    className="flex h-[26px] w-[26px] flex-none cursor-pointer items-center justify-center rounded-[7px] border border-edge-mid bg-surface-raised text-secondary hover:bg-surface-hover hover:text-primary"
                >
                    <MonitorUp size={14} strokeWidth={1.8} aria-hidden />
                </button>
                {/* Jarvis, while a board shows: out of the window's corner, where it covered the board, into this slot,
                    which PetView draws its button into (appBarJarvisSlotAtom). It folds open on the spring, so New and
                    Sidecar slide aside rather than jump; the bar's gap rides inside the fold (-ml/pl), so a closed slot
                    takes no room at all. */}
                <AnimatePresence initial={false}>
                    {jarvisHere ? (
                        <motion.div
                            key="jarvis"
                            data-app-jarvis-fold
                            className="-ml-2.5 flex h-[26px] flex-none pl-2.5"
                            {...jarvisFold}
                        >
                            <div ref={setJarvisSlot} data-app-jarvis-slot className="relative h-[26px] w-[26px]" />
                        </motion.div>
                    ) : null}
                </AnimatePresence>

                {mac ? null : <WindowControls />}
            </div>
        </div>
    );
}

/** What a panel opened from the palette hangs from: its own chip while that is on screen (the figures' box, the Jobs chip, a
 * warning chip, the footer's Servers chip), else the bar's right end, where the bar's chips sit. Null without an app bar
 * (Float): the panel then opens at Float's corner, as one opened from code does (panelPlacement). */
export function appBarOpener(chip: string): Element | null {
    const shown = document.querySelector(chip);
    if (shown != null && shown.getClientRects().length > 0) {
        return shown;
    }
    return document.querySelector("[data-app-bar-end]");
}

// a title with its shortcut in trailing parentheses, which the tooltip shows apart (DESIGN.md "Tooltips")
function withChord(label: string, keys: string | undefined): string {
    return keys == null ? label : `${label} (${formatChordString(keys)})`;
}

export function WindowControls() {
    const win = getCurrentWindow();
    const maximized = useWindowMaximized();
    // minimize folds the window into Sprout unless window:minimize sends it to the taskbar (floatstore.ts)
    const toSprout = minimizeChoice(useAtomValue(getSettingsKeyAtom("window:minimize"))) === "sprout";
    const foldName = useFoldName();
    return (
        <div
            data-tauri-drag-region
            data-window-controls
            data-spot="bar"
            className="flex h-full shrink-0 items-center border-l border-border"
        >
            <button
                onClick={minimizeRequested}
                aria-label={toSprout ? `Fold into ${foldName}` : "Minimize"}
                className="flex h-full w-11 cursor-pointer items-center justify-center text-secondary hover:bg-hover"
            >
                &#x2013;
            </button>
            <button
                onClick={() => win.toggleMaximize()}
                aria-label={maximized ? "Restore" : "Maximize"}
                className="flex h-full w-11 cursor-pointer items-center justify-center text-secondary hover:bg-hover"
            >
                {maximized ? <RestoreGlyph /> : <>&#x25A1;</>}
            </button>
            <button
                onClick={() => win.close()}
                aria-label="Close"
                className="flex h-full w-11 cursor-pointer items-center justify-center text-secondary hover:bg-error hover:text-white"
            >
                &#x2715;
            </button>
        </div>
    );
}

// Tracks the window's maximized state so the middle control reads Restore once maximized. Snapping, the
// title-bar double-click and Win+Up maximize too, and each of them resizes the window, so onResized
// catches every route rather than only this button.
function useWindowMaximized(): boolean {
    const [maximized, setMaximized] = useState(false);
    useEffect(() => {
        const win = getCurrentWindow();
        let live = true;
        const sync = () => win.isMaximized().then((m) => live && setMaximized(m));
        sync();
        // once a resize settles, not on each of its steps: a Full ↔ Float switch resizes the window several times, and a
        // window call per step queued behind the switch's own (floatstore.ts)
        const settled = debounce(150, sync);
        const unlisten = win.onResized(settled);
        return () => {
            live = false;
            settled.cancel();
            unlisten.then((f) => f());
        };
    }, []);
    return maximized;
}

// Windows' restore glyph: a front square with the back one peeking out top-right, sized to sit beside
// the text glyphs of its neighbours.
function RestoreGlyph() {
    return (
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" aria-hidden="true">
            <rect x="0.5" y="2.5" width="7" height="7" />
            <path d="M2.5 2.5V0.5h7v7h-2" />
        </svg>
    );
}

// Renders only when the shell and the wavesrv it spawned were built from different versions — the
// stale-dist/bin trap, whose only other symptom is an unrelated-looking route error much later.
function VersionMismatchPill() {
    const version = useAtomValue(versionInfoAtom);
    if (!version.mismatch) {
        return null;
    }
    return (
        <span
            data-spot="bar"
            title={`App ${version.app}, backend ${version.server}. dist/bin is stale — run \`task build:backend\` and restart.`}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-warning/40 bg-warning/10 px-2 py-[5px] text-[11.5px] font-semibold text-warning"
        >
            <TriangleAlert size={12} />
            {version.app} / {version.server}
        </span>
    );
}
