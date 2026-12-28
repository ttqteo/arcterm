// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A pinned app's state, per terminal tab: the service's status (servicesstore.ts, wavesrv's) with the person's own picks
// laid over it, whether the page or the log shows and how often Home reloaded the page, and where its page shows.
// Module-level, as every surface but Agent unmounts on a switch. Opening one is openApp's (toolsstore.ts); the pure parts
// are appmodel.ts. Nothing probes here: wavesrv owns the states, and a pinned app's tab is its service's.

import { getApi } from "@/app/store/global";
import { globalStore } from "@/app/store/jotaiStore";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { atom, type PrimitiveAtom } from "jotai";
import {
    appFrameName,
    focusedAppTab,
    pageChordKeyEvent,
    serviceAppState,
    type AppState,
    type AppView,
    type PageChord,
} from "./appmodel";
import { pageAgentOf } from "./pagemodel";
import { serviceByTabAtom } from "./servicesstore";

// terminal tab id -> the view the person picked (page when none) and how often Home reloaded its page
const appViewsAtom = atom<Record<string, AppView>>({}) as PrimitiveAtom<Record<string, AppView>>;
const appReloadsAtom = atom<Record<string, number>>({}) as PrimitiveAtom<Record<string, number>>;

// terminal tab id -> its app: a service's tab. serviceByTabAtom is read only inside this getter, never at load, as
// servicesstore.ts and toolsstore.ts import each other's modules.
export const appStatesAtom = atom((get) => {
    const views = get(appViewsAtom);
    const reloads = get(appReloadsAtom);
    const out: Record<string, AppState> = {};
    for (const [tabId, s] of Object.entries(get(serviceByTabAtom))) {
        out[tabId] = serviceAppState(s, views[tabId] ?? "page", reloads[tabId] ?? 0);
    }
    return out;
});

export interface AppRect {
    left: number;
    top: number;
    width: number;
    height: number;
}

// Where the page of the app in the terminal's place goes on screen (AppPane's slot), the page itself drawn by AppFrames
// in the shell, which no surface switch hides with display:none: a frame under display:none loses its scroll. The rect
// is null while the slot is out of sight (another surface, History), the page then hidden where it was.
export interface AppSlot {
    tabId: string;
    rect: AppRect | null;
}

export const appSlotAtom = atom<AppSlot | null>(null) as PrimitiveAtom<AppSlot | null>;
// terminal tab id -> when its page was last on screen, for keptAppFrames' idle limit
export const appSeenAtom = atom<Record<string, number>>({}) as PrimitiveAtom<Record<string, number>>;

export function shownAppTab(slot: AppSlot | null): string | null {
    return slot?.rect != null ? slot.tabId : null;
}

// tab -> where its page last showed: a page out of sight stays there, at that size, which keeps its scroll
const lastRects = new Map<string, AppRect>();

export function lastAppRect(tabId: string): AppRect | null {
    return lastRects.get(tabId) ?? null;
}

export function setAppSlot(slot: AppSlot | null): void {
    if (slot?.rect != null) {
        lastRects.set(slot.tabId, slot.rect);
    }
    const was = shownAppTab(globalStore.get(appSlotAtom));
    if (was != null && was !== shownAppTab(slot)) {
        globalStore.set(appSeenAtom, { ...globalStore.get(appSeenAtom), [was]: Date.now() });
    }
    globalStore.set(appSlotAtom, slot);
}

// Forgets a closed frame: its slot, when it was seen, its loading and where it sat
export function dropAppFrame(key: string): void {
    setAppLoading(key, false);
    if (globalStore.get(appSlotAtom)?.tabId === key) {
        globalStore.set(appSlotAtom, null);
    }
    const seen = { ...globalStore.get(appSeenAtom) };
    delete seen[key];
    globalStore.set(appSeenAtom, seen);
    lastRects.delete(key);
}

// terminal tab id -> its page is loading: from the frame's mount (an open, Home) or a Reload to the frame's load event.
// A link followed inside the page is not seen: a cross-origin frame tells the cockpit only that it loaded.
export const appLoadingAtom = atom<Record<string, true>>({}) as PrimitiveAtom<Record<string, true>>;

export function setAppLoading(tabId: string, loading: boolean): void {
    const all = globalStore.get(appLoadingAtom);
    if ((all[tabId] === true) === loading) {
        return;
    }
    const next = { ...all };
    if (loading) {
        next[tabId] = true;
    } else {
        delete next[tabId];
    }
    globalStore.set(appLoadingAtom, next);
}

// Page | Log in the header
export function setAppView(tabId: string, view: AppView): void {
    const views = globalStore.get(appViewsAtom);
    if ((views[tabId] ?? "page") !== view) {
        globalStore.set(appViewsAtom, { ...views, [tabId]: view });
    }
}

// Home: the app's own url, loaded afresh, on its page
export function homeApp(tabId: string): void {
    const reloads = globalStore.get(appReloadsAtom);
    globalStore.set(appReloadsAtom, { ...reloads, [tabId]: (reloads[tabId] ?? 0) + 1 });
    setAppView(tabId, "page");
}

// Runs reload, back, forward or open inside an app's or a page's frame, by the frame's name, which the cockpit cannot
// reach into (a cross-origin frame): the host does it (pagekeys.rs). Null where it cannot (a Mac, the browser app) or
// no frame shows; false when Back or Forward found no page of the frame's own to go to.
function runInFrame(name: string, action: "reload" | "back" | "forward" | "open"): Promise<boolean | null> {
    return invoke<boolean | null>("app_frame_action", { name, action }).catch((e) => {
        console.error(`the frame ${name}: ${action} failed`, e);
        return null;
    });
}

/** Whether the host ran it. */
export async function frameAction(name: string, action: "reload" | "open"): Promise<boolean> {
    return (await runInFrame(name, action)) != null;
}

// Reload: the page where it is, as a browser's reload; where the host cannot, Home's start page stands in.
export async function reloadAppPage(tabId: string): Promise<void> {
    setAppLoading(tabId, true);
    if (!(await frameAction(appFrameName(tabId), "reload"))) {
        homeApp(tabId);
    }
}

// Open in the browser: the page the frame is on, which only the frame knows, so it asks for it as a new window, which
// the host sends to the default browser. The app's own url where the frame cannot be asked (no page showing, a Mac, the
// browser app).
export async function openAppInBrowser(tabId: string, onPage: boolean, url: string): Promise<void> {
    if (onPage && (await frameAction(appFrameName(tabId), "open"))) {
        return;
    }
    getApi().openExternal(url);
}

// emitted by the host on Ctrl+R, Ctrl+Shift+R or F5 (pagekeys.rs), which no longer reload the whole cockpit
export const PAGE_RELOAD_KEY_EVENT = "page-reload-key";

// A pinned app's page and an agent's page are cross-origin frames, so the keys pressed in one never reach the
// cockpit's keybindings: the host hears them for it. With such a frame holding the focus they reload its page
// (`reloadPage` for an agent's, pagestore.ts, which imports this module); elsewhere the cockpit's own binding answers
// them (agent:redraw), or the terminal does.
export function setupPageReloadKey(reloadPage: (agentId: string) => Promise<void>): () => void {
    const unlisten = listen(PAGE_RELOAD_KEY_EVENT, () => {
        const key = focusedAppTab(document.activeElement);
        const agentId = pageAgentOf(key);
        if (agentId != null) {
            void reloadPage(agentId);
        } else if (key != null) {
            void reloadAppPage(key);
        }
    });
    return () => void unlisten.then((off) => off());
}

// emitted by the host on a Ctrl or Alt chord pressed anywhere in the webview (pagekeys.rs CHORD_KEY_EVENT)
export const PAGE_CHORD_KEY_EVENT = "page-chord-key";

// A Ctrl or Alt chord pressed in a pinned app's page runs as the cockpit's own (the palette, Ctrl+Tab, a surface's
// chords): the page's keys never reach the cockpit's keybindings, so the host hears them for it. The page gets the key
// too, except its own editing chords, which the cockpit leaves alone (pageChordKeyEvent). One the cockpit took moves
// the focus out of the page, so the cockpit hears what follows, such as Ctrl let go after Ctrl+Tab.
export function setupPageChordKeys(): () => void {
    const unlisten = listen<PageChord>(PAGE_CHORD_KEY_EVENT, (e) => {
        const frame = document.activeElement;
        if (focusedAppTab(frame) == null) {
            return;
        }
        const init = pageChordKeyEvent(e.payload);
        if (init == null) {
            return;
        }
        const replay = new KeyboardEvent("keydown", init);
        window.dispatchEvent(replay);
        if (replay.defaultPrevented && document.activeElement === frame) {
            (frame as HTMLElement).blur();
        }
    });
    return () => void unlisten.then((off) => off());
}

// The mouse's Back and Forward buttons pressed on the cockpit itself do nothing. It keeps no history of its own, so the
// browser's step would only move whichever app's page moved last, often one out of sight; inside an app's page the host
// turns them off too (pagekeys.rs MOUSE_HISTORY_SCRIPT).
export function setupMouseHistoryButtons(): () => void {
    const drop = (e: MouseEvent) => {
        if (e.button === 3 || e.button === 4) {
            e.preventDefault();
        }
    };
    window.addEventListener("mouseup", drop, true);
    return () => window.removeEventListener("mouseup", drop, true);
}

// Back and Forward walk the app frame's own pages, a single-page app's included, and do nothing with none to walk. The
// window's history would step whichever frame moved last (another app's, a PDF's), so it is only the fallback where
// the host cannot reach the frame (a Mac, the browser app).
export async function appHistory(tabId: string, step: -1 | 1): Promise<void> {
    await historyStep(appFrameName(tabId), step);
}

/** False when the frame has no page of its own that way. */
export async function historyStep(name: string, step: -1 | 1): Promise<boolean> {
    const stepped = await runInFrame(name, step < 0 ? "back" : "forward");
    if (stepped != null) {
        return stepped;
    }
    if (step < 0) {
        window.history.back();
    } else {
        window.history.forward();
    }
    return true;
}
