// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
import { ContextMenuHost } from "@/app/element/contextmenuhost";
import { PulseDriver } from "@/app/element/pulsedriver";
import { TitleTipHost } from "@/app/element/titletiphost";
import { ModalsRenderer } from "@/app/modals/modalsrenderer";
import { atoms } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { buildGlobalBindings, buildListNavBindings } from "@/app/store/keybindings/bindings";
import { initKeybindingDispatcher } from "@/app/store/keybindings/dispatcher";
import { useKeybindings } from "@/app/store/keybindings/store";
import { getTabModelByTabId } from "@/app/store/tab-model";
import { AgentsViewModel } from "@/app/view/agents/agents";
import { setupMouseHistoryButtons, setupPageChordKeys, setupPageReloadKey } from "@/app/view/agents/appstore";
import { AttentionPoller } from "@/app/view/agents/attentionpoller";
import { BackgroundAgentsPoller } from "@/app/view/agents/backgroundagentspoller";
import { BrainstormPoller } from "@/app/view/agents/brainstormpoller";
import { ChatSpotlight } from "@/app/view/agents/chatspotlightview";
import { SnowLayer } from "@/app/view/agents/christmassnowview";
import { bootSurface, lastSurfaceAtom, rememberSurface, startupSurfaceAtom } from "@/app/view/agents/cockpitprefsstore";
import { CockpitShell } from "@/app/view/agents/cockpitshell";
import { setCodeRunModel } from "@/app/view/agents/coderunstore";
import { ConsumersPanel } from "@/app/view/agents/consumerspanel";
import { floatMiniAtom, floatModeAtom, setupFloatMode } from "@/app/view/agents/floatstore";
import { useApplyCockpitFonts } from "@/app/view/agents/fontstore";
import { LaterPickerHost } from "@/app/view/agents/laterpickerhost";
import { LauncherModal } from "@/app/view/agents/launchermodal";
import { MachineServersPanel } from "@/app/view/agents/machineserverspanel";
import { NewProjectModal } from "@/app/view/agents/newprojectmodal";
import { NowTicker } from "@/app/view/agents/nowticker";
import { reloadPage } from "@/app/view/agents/pagestore";
import { setupJudgeRequests } from "@/app/view/agents/pairlaunch";
import { setPathLinkModel } from "@/app/view/agents/pathlinkroute";
import { useSavedDesignsFeed } from "@/app/view/agents/saveddesignstore";
import { trackRecentTabs } from "@/app/view/agents/tabswitcherstore";
import { TabSwitcher } from "@/app/view/agents/tabswitcherview";
import { useApplyCockpitTheme } from "@/app/view/agents/themestore";
import { TranslateFloatPanel } from "@/app/view/agents/translatepanel";
import { translateOpenAtom } from "@/app/view/agents/translatestore";
import { XmasTreeNotifier } from "@/app/view/agents/xmastreenotifier";
import { BoardsFeed } from "@/app/view/boards/boardsfeed";
import { InitiativeProjectPicker } from "@/app/view/jarvis/initiativeprojectpicker";
import { NewInitiativeHost } from "@/app/view/jarvis/newinitiativecontrol";
import { PetSources } from "@/app/view/jarvis/petsources";
import { PetView } from "@/app/view/jarvis/petview";
import { setupStudyReportToasts } from "@/app/view/study/studyreporttoast";
import { WaveEnv, WaveEnvContext } from "@/app/waveenv/waveenv";
import { makeWaveEnvImpl } from "@/app/waveenv/waveenvimpl";
import { cn } from "@/util/util";
import { Provider, useAtomValue } from "jotai";
import { useEffect, useMemo, useRef } from "react";
import { CockpitAppBar } from "./app-bar";
import { BugReportBox } from "./bugreportbox";
import "./cockpit.scss";
import { CommandPalette } from "./command-palette";
import { ctrlHeldAtom, nextCtrlHeld } from "./ctrlheld";
import {
    digitHintAtom,
    HINT_DELAY_MS,
    nextDigitHint,
    NO_DIGIT_HINT,
    shownDigitHint,
    type HintEvent,
} from "./digithints";
import { FloatBar } from "./float-bar";
import { FloatLedge } from "./float-ledge";
import { HintsFooter } from "./hints-footer";
import { JobQueuePanel } from "./jobqueuepanel";
import { NotificationToasts } from "./notificationtoasts";
import { setupOpenFileSubscription } from "./openfilestore";
import { RemoteStatusPoller } from "./remotereadout";
import { startResMonPolling } from "./resmonstore";
import { ShortcutsCheatSheet } from "./shortcuts-cheatsheet";
import { SproutMini } from "./sprout-mini";
import { makeSyntheticNodeModel } from "./synthetic-node-model";
import { setupUiClient } from "./uiclient";
import { WhatsNewSheet } from "./whatsnewsheet";
import { useWideWindow } from "./widewindow";

const AgentsBlockId = "cockpit-agents";

export function CockpitRoot() {
    const waveEnvRef = useRef(makeWaveEnvImpl());
    return (
        <Provider store={globalStore}>
            <WaveEnvContext.Provider value={waveEnvRef.current}>
                <div className="cockpit-shell">
                    <CockpitBody waveEnv={waveEnvRef.current} />
                </div>
            </WaveEnvContext.Provider>
        </Provider>
    );
}

// Inside the Provider so useAtomValue resolves to globalStore (the boot store), not jotai's default.
function CockpitBody({ waveEnv }: { waveEnv: WaveEnv }) {
    const agentsModelRef = useRef<AgentsViewModel>(null);
    const tabIdRef = useRef<string>(null);
    if (agentsModelRef.current == null) {
        tabIdRef.current = globalStore.get(atoms.staticTabId);
        const model = new AgentsViewModel({
            blockId: AgentsBlockId,
            nodeModel: makeSyntheticNodeModel(AgentsBlockId),
            tabModel: getTabModelByTabId(tabIdRef.current, waveEnv),
            waveEnv,
        });
        // Open the user's chosen startup surface: by default the one open when the app last closed.
        globalStore.set(
            model.surfaceAtom,
            bootSurface(globalStore.get(startupSurfaceAtom), globalStore.get(lastSurfaceAtom))
        );
        agentsModelRef.current = model;
    }
    const model = agentsModelRef.current;
    useApplyCockpitTheme();
    useApplyCockpitFonts();
    // a design kept for later (Save for later): each brainstorm's saved mark follows the initiatives' chunks
    useSavedDesignsFeed();
    useEffect(() => initKeybindingDispatcher(model), [model]);
    useEffect(() => {
        setupOpenFileSubscription(model);
    }, [model]);
    useEffect(() => {
        setPathLinkModel(model);
        setCodeRunModel(model);
        return () => {
            setPathLinkModel(null);
            setCodeRunModel(null);
        };
    }, [model]);
    useEffect(() => setupUiClient(model), [model]);
    // a judge an agent asked for (wsh pair start) opens at that agent's turn end
    useEffect(() => setupJudgeRequests(model), [model]);
    useEffect(() => setupFloatMode(model), [model]);
    // the day's English report is toasted once at 17:30, whatever surface is up
    useEffect(() => setupStudyReportToasts(model), [model]);
    useEffect(() => setupPageReloadKey(reloadPage), []);
    useEffect(() => setupMouseHistoryButtons(), []);
    useEffect(() => setupPageChordKeys(), []);
    // the Ctrl+Tab switcher orders its tabs by when each was last in view, from any route that chose it
    useEffect(() => trackRecentTabs(model), [model]);
    // a wide window has the hints footer, a narrow one ends at the surface (widewindow.ts)
    const wide = useWideWindow();
    // in Float the window is the focused terminal: the float bar stands in for the app bar, and a ledge below it is
    // the one thing Sprout walks (outside Float it walks the footer, or the window's bottom edge without one)
    const floating = useAtomValue(floatModeAtom);
    const folded = useAtomValue(floatMiniAtom);
    const translateOpen = useAtomValue(translateOpenAtom);
    // remember every switch, so the next launch can reopen where this one left off
    useEffect(
        () =>
            globalStore.sub(model.surfaceAtom, () => {
                const next = rememberSurface(globalStore.get(model.surfaceAtom));
                if (next != null) {
                    globalStore.set(lastSurfaceAtom, next);
                }
            }),
        [model]
    );
    useEffect(() => startResMonPolling(), []);
    // Kill the native browser context menu app-wide so it never leaks on elements without a themed
    // handler (e.g. a surface's empty space). Themed menus (ContextMenuModel) render via portal and are
    // unaffected — preventDefault only suppresses the native menu. Native stays only inside editable
    // fields, where right-click copy/paste is expected.
    useEffect(() => {
        const onContextMenu = (e: MouseEvent) => {
            const el = e.target as HTMLElement | null;
            if (el?.closest("input, textarea") || el?.isContentEditable) {
                return;
            }
            e.preventDefault();
        };
        window.addEventListener("contextmenu", onContextMenu);
        return () => window.removeEventListener("contextmenu", onContextMenu);
    }, []);
    // The document can still be scrolled from code (focus or scrollIntoView reaching a popover that overhangs the
    // window's bottom edge), which slides the whole cockpit up: put it straight back.
    useEffect(() => {
        const onScroll = () => {
            if (window.scrollX !== 0 || window.scrollY !== 0) {
                window.scrollTo(0, 0);
            }
        };
        window.addEventListener("scroll", onScroll);
        return () => window.removeEventListener("scroll", onScroll);
    }, []);
    // capture phase: a focused xterm stops key events from bubbling to the window
    useEffect(() => {
        let hint = NO_DIGIT_HINT;
        let hintTimer: ReturnType<typeof setTimeout> | undefined;
        const stepHint = (ev: HintEvent) => {
            const wasHeld = hint.held;
            hint = nextDigitHint(hint, ev);
            globalStore.set(digitHintAtom, shownDigitHint(hint));
            if (hint.held !== wasHeld) {
                clearTimeout(hintTimer);
                if (hint.held != null) {
                    hintTimer = setTimeout(() => stepHint({ type: "timer" }), HINT_DELAY_MS);
                }
            }
        };
        const track = (e: Event) => {
            stepHint(e as KeyboardEvent);
            const held = nextCtrlHeld(globalStore.get(ctrlHeldAtom), e as KeyboardEvent);
            globalStore.set(ctrlHeldAtom, held);
            if (held) {
                document.documentElement.dataset.ctrlHeld = "";
            } else {
                delete document.documentElement.dataset.ctrlHeld;
            }
        };
        window.addEventListener("keydown", track, true);
        window.addEventListener("keyup", track, true);
        window.addEventListener("blur", track);
        return () => {
            clearTimeout(hintTimer);
            window.removeEventListener("keydown", track, true);
            window.removeEventListener("keyup", track, true);
            window.removeEventListener("blur", track);
        };
    }, []);
    const globalBindings = useMemo(() => buildGlobalBindings(model), [model]);
    useKeybindings(globalBindings);
    const listNavBindings = useMemo(() => buildListNavBindings(model), [model]);
    useKeybindings(listNavBindings);
    return (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <NowTicker model={model} />
            <BackgroundAgentsPoller />
            <RemoteStatusPoller />
            <AttentionPoller model={model} />
            <BrainstormPoller model={model} />
            <BoardsFeed model={model} />
            <PulseDriver />
            <ChatSpotlight model={model} />
            {/* the Christmas snow: a fixed canvas over the window, nothing unless the Christmas decor is on */}
            <SnowLayer />
            {/* the lobby tree's feed and its milestone toasts (only while the Christmas decor shows) */}
            <XmasTreeNotifier model={model} />
            <PetSources model={model} />
            {/* folded into Sprout: everything else stays mounted under display:none, so the terminal never refits to
                the small window (floatstore.ts foldToSprout). The fold scales this into Sprout; it paints its own
                background, since the page goes see-through around it as it leaves. */}
            <div
                data-window-content
                className={cn("flex min-h-0 flex-1 flex-col overflow-hidden bg-background", folded && "hidden")}
            >
                {floating ? <FloatBar model={model} /> : <CockpitAppBar model={model} />}
                <div className="relative min-h-0 flex-1">
                    <CockpitShell model={model} tabId={tabIdRef.current} />
                    {/* Float's Translate tab: the same panel the rail opens, over the terminal area the same way; the rail
                        is hidden in Float, so this is where it shows */}
                    {floating && translateOpen ? <TranslateFloatPanel model={model} /> : null}
                </div>
                {floating ? <FloatLedge model={model} /> : wide ? <HintsFooter model={model} /> : null}
                {/* opened from the app bar's usage button and its warning chip (free RAM, a plan window) */}
                <ConsumersPanel model={model} />
                {/* the app bar's Jobs or warning chip, the palette and Float's ledge open this; it also owns the one feed of the heavy-job
                    queue they read */}
                <JobQueuePanel model={model} />
                {/* the footer's Servers chip, the warning chip and the palette open this; it also owns the one poll that
                    feeds those chips */}
                <MachineServersPanel model={model} />
                <NewProjectModal model={model} />
                <LauncherModal model={model} />
                <NewInitiativeHost model={model} />
                {/* Work on an initiative with no project asks for one here, from whichever surface started it */}
                <InitiativeProjectPicker model={model} />
                {/* the one initiative picker Save for later and its toast's Move to… open, from Chat's menu and from a
                    saved design's card; the card that asked has folded away by the time Move to… is pressed */}
                <LaterPickerHost />
                <CommandPalette model={model} />
                <ShortcutsCheatSheet model={model} />
                {/* Ctrl+Alt+R, the footer's bug button and the palette open this; it draws nothing while closed */}
                <BugReportBox />
                <WhatsNewSheet model={model} />
                <ModalsRenderer />
                <ContextMenuHost />
                <NotificationToasts />
                {/* Ctrl+Tab in Float and terminal fullscreen: over the window, so a surface switch never drops it */}
                <TabSwitcher model={model} />
            </div>
            {/* window chrome, not a surface: every surface but Agent unmounts on a nav switch, and the creature is the
                one object in the app that has to survive that. Outside the content, so a fold shrinks the window into
                Sprout rather than Sprout with it; hidden, not unmounted, while folded. */}
            <div className={cn("contents", folded && "hidden")}>
                <PetView model={model} />
            </div>
            {folded ? <SproutMini model={model} /> : null}
            <TitleTipHost />
        </div>
    );
}
