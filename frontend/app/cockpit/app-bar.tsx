// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { ArctermMark } from "@/app/element/arctermmark";
import { springFoldWidth } from "@/app/element/motiontokens";
import { ShortcutHint } from "@/app/element/shortcuthint";
import { usePartMotion } from "@/app/element/springbatch";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { atoms, getSettingsKeyAtom, isDev } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { useBindingKeys } from "@/app/store/keybindings/store";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { ChristmasLights } from "@/app/view/agents/christmaslights";
import { ChristmasMark } from "@/app/view/agents/christmasmark";
import { useChristmasDecor } from "@/app/view/agents/christmasstore";
import { minimizeRequested, setSproutCorner, sproutSpotAtom } from "@/app/view/agents/floatstore";
import { spotCorner, SPROUT_CORNER_LABEL, SPROUT_CORNERS } from "@/app/view/agents/floatwindow";
import { reopenLauncher } from "@/app/view/agents/launcherstore";
import { ProjectSwitcher } from "@/app/view/agents/projectswitcher";
import { RailModeButton } from "@/app/view/agents/railmodebutton";
import { ReviewButton } from "@/app/view/agents/reviewbutton";
import { writeConfig } from "@/app/view/agents/settingsui";
import { SpiderMark, useSpiderDecor } from "@/app/view/agents/themedecorview";
import { HeaderUsage } from "@/app/view/agents/usagemeters";
import { autoSproutOn, minimizeChoice } from "@/app/view/agents/windowsize";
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

// Handoff top app bar (38px). Replaces CockpitTitlebar + the old "+ New Agent" strip.
// Windows adaptation (spec D1): functional min/max/close on the right; no mac traffic-lights.
// macOS keeps its native traffic lights instead (tauri.macos.conf.json overlays them on this bar), so
// the bar drops its own controls and leaves room for the lights on the left: 16px margin, the ~60px
// lights, then the bar's own 16px gap before the mark. trafficLightPosition's y puts their centre on
// the bar's centre line.
// Window dragging: a bare data-tauri-drag-region only fires on a press directly on its own element,
// so every non-interactive piece carries one. Not "deep" on the bar: the switchers' click-away
// backdrops and dropdowns render inside it and would start a drag instead of closing.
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
    return (
        <div
            data-app-bar
            // the underside Spider-Man crawls along and hangs from (petledge.ts measureCeiling)
            data-pet-ceiling
            // "deep": a bare attribute drags only on the bar's own pixels, not its children; buttons still opt out
            data-tauri-drag-region="deep"
            className={clsx(
                // relative: the Christmas lights hang across the bar
                "relative flex h-[38px] shrink-0 select-none items-center gap-4 border-b border-border bg-surface",
                mac ? "pr-4" : null,
                mac && !fullscreen ? "pl-[92px]" : "pl-4"
            )}
        >
            {/* first, and every group after it positioned (relative): the groups then paint over the lights in tree
                order, and the wire tucks behind the boxes' corners (christmaslights.tsx); data-xmas-* name the boxes
                it hangs between */}
            {christmas ? <ChristmasLights model={model} /> : null}
            {/* shrink-0: the search in the middle gives way first; this group shrinking wrapped "All projects" */}
            <div data-tauri-drag-region data-xmas-start className="relative flex shrink-0 items-center gap-[9px]">
                {/* the mark alone names the app: no "arcterm" wordmark beside it, only for a screen reader */}
                <span
                    data-tauri-drag-region
                    className={clsx("flex shrink-0", spider ? "text-spidey-red" : "text-primary")}
                >
                    {spider ? <SpiderMark /> : christmas ? <ChristmasMark /> : <ArctermMark />}
                    <span className="sr-only">arcterm</span>
                </span>
                {/* a dev app beside the installed one must not pass for it (main.rs titles its window too) */}
                {isDev() ? (
                    <span data-tauri-drag-region className="text-[13px] font-medium text-muted">
                        (dev)
                    </span>
                ) : null}
                <span data-tauri-drag-region className="text-[13px] text-muted">
                    /
                </span>
                {/* the project filter, and on the Agent surface the Agent list's mode beside it as one split button: the
                    list is that surface's, so the right half goes with the surface, and the filter (read by Code and
                    Library too) stays and stands alone */}
                <div data-bar-split className="flex items-center">
                    <ProjectSwitcher model={model} variant="bar" joined={onAgent} />
                    {onAgent ? <RailModeButton model={model} /> : null}
                </div>
                {/* Review the sidebar, Agent surface only: a page that reads every agent and lets one press close the ones
                    you pick. Beside the split button, not in it: it is an action, and not part of how the list is laid out */}
                {onAgent ? <ReviewButton model={model} /> : null}
            </div>

            {/* the padding is drag room: at a narrow window the search otherwise fills the whole middle, and
                the bar leaves nothing to grab but the wordmark and the 16px gaps. Below 1536px it is 10px: a 1240px
                window needs that room, or the search shrinks to its chip and the window's Close goes past the bar's
                edge (app-bar-narrow). The bar gives way in two steps: below 1536px this, the shortcut chips, and the
                Jobs chip and usage button, one warning chip standing in only while something needs you; below 1200px
                the words too (Review, the list's mode) */}
            <div
                data-tauri-drag-region
                className="relative flex min-w-0 flex-1 justify-center px-[clamp(24px,5vw,72px)] max-[1536px]:px-[10px]"
            >
                <button
                    type="button"
                    data-xmas-post
                    onClick={() => globalStore.set(model.paletteOpenAtom, true)}
                    className="flex h-[26px] w-full max-w-[360px] cursor-text items-center gap-2 rounded-[7px] border border-edge-mid bg-surface-raised px-2.5 text-muted hover:border-edge-strong hover:bg-surface-hover"
                >
                    <svg width="12" height="12" viewBox="0 0 13 13" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <circle cx="5.5" cy="5.5" r="4" />
                        <path d="M9 9l3 3" strokeLinecap="round" />
                    </svg>
                    <span className="min-w-0 flex-1 truncate text-left text-[12.5px]">Search, or type a goal…</span>
                    <ShortcutHint id="palette" className={clsx(HINT_SM, HINT_FIT, "border-border")} />
                </button>
            </div>

            {/* data-app-bar-end: what a panel opened from the palette hangs from when its chip is not on screen
                (appBarOpener) */}
            <div
                data-tauri-drag-region
                data-xmas-posts
                data-app-bar-end
                className="relative flex h-full shrink-0 items-center gap-2.5"
            >
                <VersionMismatchPill />
                <JobQueueChip className={WIDE_ONLY} />
                {/* the free RAM and the plan meters: one button, since both open the one Consumers panel */}
                <HeaderUsage model={model} className={WIDE_ONLY} />
                {/* in a narrow window, in their place: one chip, only while something is at the red level */}
                <CompactAlertChip model={model} className={NARROW_ONLY} />
                {/* one button, one dialog: it opens on whatever the last open left picked, and the digits switch
                    between an agent and a run. Cmd+N and Cmd+Shift+R open it on an agent or a run row. */}
                <button
                    type="button"
                    data-launcher-open
                    aria-haspopup="dialog"
                    title={withChord("New agent, terminal, run or tool", newAgentKeys)}
                    onClick={() => reopenLauncher(model)}
                    className="flex h-[26px] cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[7px] bg-accent px-2.5 text-[12px] font-semibold text-background hover:bg-accenthover"
                >
                    <span className="-mt-px text-[14px] leading-none">+</span>New
                    <ShortcutHint
                        id="new-agent"
                        className={clsx(HINT_SM, HINT_FIT, "border-background/30 text-background/75")}
                    />
                </button>
                {/* Sidecar, the second window: every agent at a glance on another screen (sidecaropen.ts). In the fold
                    button's old place: the fold is ⌘M / Ctrl+M or the window's −, its options in Settings → Jarvis */}
                <button
                    type="button"
                    data-app-sidecar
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

// The bar's one breakpoint, 1536px: below it the bar gives way (the shortcut chips, the Jobs chip and the usage button)
// and the warning chip stands in. A CSS pair rather than a width hook, so crossing it while resizing does not animate.
// Tailwind 4 reads max-[N] as width < N and min-[N] as width >= N, so the two meet at 1536px with no width showing both.
const WIDE_ONLY = "max-[1536px]:hidden";
const NARROW_ONLY = "min-[1536px]:hidden";
// The shortcut chips, cut down to sit inside the bar's 26px controls.
const HINT_SM = "px-1 py-0 text-[10.5px] leading-4";
// A button's chips go below the breakpoint, where the bar has no room left for them; the title still names the chord.
const HINT_FIT = `ml-0.5 ${WIDE_ONLY}`;

/** What a panel opened from the palette hangs from: its own chip in the app bar while that is on screen (a wide window),
 * else the bar's right end, where the chips sit in a wide window. Null without an app bar (Float): the panel then opens
 * at the footer's corner, as one opened from code does (panelPlacement). */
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
            title={`App ${version.app}, backend ${version.server}. dist/bin is stale — run \`task build:backend\` and restart.`}
            className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-warning/40 bg-warning/10 px-2 py-[5px] text-[11.5px] font-semibold text-warning"
        >
            <TriangleAlert size={12} />
            {version.app} / {version.server}
        </span>
    );
}
