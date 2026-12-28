// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A pinned app's pure model. A pinned app is a tool of yours with a page (tools.json `url`, and `dir` for the folder it
// runs in), and wavesrv holds its server as a service (pkg/services): this turns the service's status into what the
// Agent surface shows in its terminal's place, the page or a waiting card (appstore.ts holds the view, AppPane draws
// it). arcterm embeds only what this machine serves: http on 127.0.0.1 with a port (arctools.AppURL).

// a tool with a page: at a url, or on a port arcterm picks (arctools.IsService), which has no url until it starts
export function isAppTool(tool: Pick<ToolStatus, "url" | "port"> | null | undefined): boolean {
    return !!tool?.url || tool?.port === "auto";
}

// the frontend's copy of arctools.AppURL, for the add form to say so before saving
export function appUrlOk(raw: string): boolean {
    let u: URL;
    try {
        u = new URL(raw.trim());
    } catch {
        return false;
    }
    return u.protocol === "http:" && u.hostname === "127.0.0.1" && u.port !== "" && !u.username && !u.password;
}

// the add form's line for its Page field: null when it is empty (a plain tool) or one arcterm can show
export function appUrlProblem(raw: string): string | null {
    if (raw.trim() === "" || appUrlOk(raw)) {
        return null;
    }
    return "The page must be on this machine, as http://127.0.0.1:<port>";
}

// host:port, the line the waiting card and the failure name
export function appHost(url: string): string {
    try {
        return new URL(url).host;
    } catch {
        return url;
    }
}

export type AppPhase = "starting" | "open" | "failed";
// what the user picked in the header: the page, or the terminal underneath it (its log)
export type AppView = "page" | "log";

export interface AppState {
    toolId: string;
    url: string;
    phase: AppPhase;
    // arcterm started the server (the service is not `elsewhere`): Stop is offered for it
    owned: boolean;
    startedMs: number;
    view: AppView;
    // bumped by Home: the frame is keyed on it, so it loads the app's own url afresh (the cockpit cannot reload a
    // cross-origin page where it is; Reload asks the host, appstore.ts reloadAppPage)
    reloads: number;
}

// the app frame's name, by which the host finds it to reload it or step its history (pagekeys.rs app_frame_action)
export function appFrameName(tabId: string): string {
    return `arc-app-${tabId}`;
}

// Whose frame holds the focus (its data-app-frame: a pinned app's terminal tab, or an agent page's pageFrameKey), else
// null: a cross-origin frame that holds the focus is the document's activeElement.
export function focusedAppTab(active: Pick<Element, "tagName" | "getAttribute"> | null): string | null {
    return active?.tagName === "IFRAME" ? active.getAttribute("data-app-frame") : null;
}

// A Ctrl or Alt chord the host heard in the webview (pagekeys.rs CHORD_KEY_EVENT), by its Windows virtual key.
export interface PageChord {
    vk: number;
    ctrl: boolean;
    shift: boolean;
    alt: boolean;
}

// the punctuation keys by their Windows virtual key, as a US layout gives them unshifted
const OEM_KEYS: Record<number, [key: string, code: string]> = {
    0xba: [";", "Semicolon"],
    0xbb: ["=", "Equal"],
    0xbc: [",", "Comma"],
    0xbd: ["-", "Minus"],
    0xbe: [".", "Period"],
    0xbf: ["/", "Slash"],
    0xc0: ["`", "Backquote"],
    0xdb: ["[", "BracketLeft"],
    0xdc: ["\\", "Backslash"],
    0xdd: ["]", "BracketRight"],
    0xde: ["'", "Quote"],
};

const NAMED_KEYS: Record<number, string> = {
    0x08: "Backspace",
    0x09: "Tab",
    0x0d: "Enter",
    0x1b: "Escape",
    0x20: " ",
    0x21: "PageUp",
    0x22: "PageDown",
    0x23: "End",
    0x24: "Home",
    0x25: "ArrowLeft",
    0x26: "ArrowUp",
    0x27: "ArrowRight",
    0x28: "ArrowDown",
    0x2e: "Delete",
};

// the editing chords a page keeps for itself: copy, cut, paste, select all, undo and redo
const PAGE_EDIT_KEYS = new Set(["a", "c", "v", "x", "y", "z"]);

// The keydown the cockpit replays for a chord pressed in an app's page, as the browser would have given it; null for a
// key it cannot name, and for the page's own editing chords (Ctrl+C in the page copies, it never reaches the cockpit).
export function pageChordKeyEvent(c: PageChord): KeyboardEventInit | null {
    let key: string;
    let code: string;
    if (c.vk >= 0x41 && c.vk <= 0x5a) {
        const letter = String.fromCharCode(c.vk);
        key = c.shift ? letter : letter.toLowerCase();
        code = `Key${letter}`;
        if (c.ctrl && !c.alt && PAGE_EDIT_KEYS.has(letter.toLowerCase())) {
            return null;
        }
    } else if (c.vk >= 0x30 && c.vk <= 0x39) {
        key = String.fromCharCode(c.vk);
        code = `Digit${key}`;
    } else if (c.vk >= 0x70 && c.vk <= 0x7b) {
        key = `F${c.vk - 0x6f}`;
        code = key;
    } else if (OEM_KEYS[c.vk] != null) {
        [key, code] = OEM_KEYS[c.vk];
    } else if (NAMED_KEYS[c.vk] != null) {
        key = NAMED_KEYS[c.vk];
        code = key === " " ? "Space" : key;
    } else {
        return null;
    }
    return { key, code, ctrlKey: c.ctrl, shiftKey: c.shift, altKey: c.alt, bubbles: true, cancelable: true };
}

// What a service shows in its terminal's place: running or elsewhere, the page; starting, the waiting card; every other
// state (sleeping, crashed, retrying, porttaken, nopage) fails, which shows the log: a sleeping service has no
// process, and its frame is dropped until showing the pane wakes it. `view` and `reloads` are the
// person's picks (Page | Log, Home), kept per tab by appstore.ts.
export function serviceAppState(s: ServiceStatus, view: AppView, reloads: number): AppState {
    const phase: AppPhase =
        s.state === "running" || s.state === "elsewhere" ? "open" : s.state === "starting" ? "starting" : "failed";
    return {
        toolId: s.id,
        url: s.url ?? "",
        phase,
        owned: s.state !== "elsewhere",
        startedMs: s.startedms ?? 0,
        view,
        reloads,
    };
}

export type AppShows = "page" | "waiting" | "terminal";

// what takes the terminal's place: the page, the waiting card, or nothing (the terminal shows)
export function appShows(s: AppState | null | undefined): AppShows {
    if (s == null || s.view === "log" || s.phase === "failed") {
        return "terminal";
    }
    return s.phase === "open" ? "page" : "waiting";
}

// how long an open app's page stays loaded, out of sight, after it was last on screen: as wavesrv's IdleSleep, so a page
// is not kept over a server that went to sleep
export const APP_FRAME_IDLE_MS = 60_000;

// The apps whose page stays loaded: the one on screen, and each open one seen within the idle limit. A page out of
// sight keeps its place and its scroll; past the limit it is dropped and loads afresh when next shown (its server may
// have slept meanwhile, and starts again then). In the order of `states`, so a frame already loaded never moves in the
// DOM, which would reload it.
export function keptAppFrames(
    states: Record<string, Pick<AppState, "phase">>,
    shown: string | null,
    seenMs: Record<string, number>,
    now: number
): string[] {
    return Object.keys(states).filter(
        (id) =>
            states[id].phase === "open" &&
            (id === shown || (seenMs[id] != null && now - seenMs[id] < APP_FRAME_IDLE_MS))
    );
}

// Where a kept page's frame sits: over its slot while on screen; out of sight, at the same size (which keeps its scroll)
// but off the window's left edge. Invisible is not enough: in WKWebView a frame that was clicked into still takes the
// right-clicks over the place it left, past visibility:hidden and pointer-events:none, and shows the native "Open Frame
// in New Window" menu over the Agent sidebar. Null before it ever showed.
export function appFrameRect<R extends { left: number; top: number; width: number; height: number }>(
    rect: R | null,
    on: boolean
): R | null {
    if (rect == null || on) {
        return rect;
    }
    return { ...rect, left: -rect.width - 10_000 };
}

export function appWaitLine(s: Pick<AppState, "url" | "startedMs">, now: number): string {
    const secs = s.startedMs > 0 ? Math.max(0, Math.floor((now - s.startedMs) / 1000)) : 0;
    return `Waiting for ${appHost(s.url)} · ${secs} s`;
}
