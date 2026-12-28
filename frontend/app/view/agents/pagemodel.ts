// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The Page tab's pure model: an agent's localhost page beside its Chat
// (docs/superpowers/specs/2026-12-28-localhost-panel-design.md). Which address may show, how a typed one is read, which
// click opens the tab, what the frame loads, and what the port's answers say. pagestore.ts holds the state.

export interface Page {
    // the kept address: the last one that may show
    url: string;
    // bumped for each address the frame is to load (typed, Reload's fallback, the server back)
    nav: number;
    // bumped for each page that starts afresh, which is another iframe
    frame: number;
    port: PortState;
    // the addresses left on another host or port, the last one nearest: what Back and Forward load once the frame has no
    // page of its own that way (steppedAcross)
    behind: string[];
    ahead: string[];
}

// "checking": not asked yet. "never": nothing has answered since the page opened. "up" and "down": it answered once
export type PortState = "checking" | "never" | "up" | "down";

// the frame's name, by which the host finds it (pagekeys.rs) and pagelinks.js knows it may act
export function pageFrameName(agentId: string): string {
    return `arc-page-${agentId}`;
}

// its key in the slot, seen and loading state (appstore.ts), and its data-app-frame
export function pageFrameKey(agentId: string): string {
    return `page:${agentId}`;
}

export function pageAgentOf(key: string | null): string | null {
    return key?.startsWith("page:") ? key.slice("page:".length) : null;
}

function isAllowed(u: URL): boolean {
    return (
        u.protocol === "http:" &&
        (u.hostname === "localhost" || u.hostname === "127.0.0.1") &&
        !u.username &&
        !u.password
    );
}

function parse(raw: string, base?: string): URL | null {
    try {
        return new URL(raw, base);
    } catch {
        return null;
    }
}

// The one rule of which address may show, for a typed address, a tracked one and a Chat link: http on localhost or
// 127.0.0.1, any port, with no user or password. The address as parsed, else null.
export function allowedPageUrl(raw: string | null | undefined): string | null {
    const u = raw ? parse(raw) : null;
    return u != null && isAllowed(u) ? u.href : null;
}

// A typed address: "/docs" keeps the port, and one that starts with no "scheme://" is read as http ("localhost:4321/x"
// is no URL of the scheme "localhost:"). Null for what is no web address: the box then goes back to the page's own.
export function readTypedAddress(raw: string, current: string): { to: "page" | "browser"; url: string } | null {
    const text = raw.trim();
    if (text === "") {
        return null;
    }
    const u = text.startsWith("/")
        ? parse(text, current)
        : parse(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
    if (u == null || (u.protocol !== "http:" && u.protocol !== "https:")) {
        return null;
    }
    return { to: isAllowed(u) ? "page" : "browser", url: u.href };
}

// Ctrl+click, Cmd on a Mac, opens the browser; a plain click opens the panel
export function pageClickTarget(e: { ctrlKey: boolean; metaKey: boolean }, mac: boolean): "page" | "browser" {
    return (mac ? e.metaKey : e.ctrlKey) ? "browser" : "page";
}

export function pageClickTip(url: string, mac: boolean): string {
    return `${url}\nClick to open beside the agent · ${mac ? "Cmd" : "Ctrl"}+click for the browser`;
}

export function addressShown(url: string): string {
    const u = parse(url);
    if (u == null) {
        return url;
    }
    const rest = u.pathname + u.search + u.hash;
    return u.host + (rest === "/" ? "" : rest);
}

export function pageHost(url: string): string {
    return parse(url)?.host ?? url;
}

export function pageHostPort(url: string): { host: string; port: number } {
    const u = new URL(url);
    return { host: u.hostname, port: Number(u.port || 80) };
}

// what the frame reads where it is, when that may show; else the kept one (a blocked page reads chrome-error://, a Mac
// reads nothing)
export function keptAddress(kept: string, read: string | null): string {
    return allowedPageUrl(read) ?? kept;
}

// location.reload() is for a page that may show only: on a blocked one it asks for the outside address again
export function reloadsInPlace(read: string | null): boolean {
    return allowedPageUrl(read) != null;
}

// How the frame takes a new address. "src": it loads. "anchor": a section of the document it has, which fires no load.
// "remount": the same address with a section again, which setting src would not load.
export function frameLoad(from: string, to: string): "src" | "anchor" | "remount" {
    const document = (url: string) => url.split("#")[0];
    if (!to.includes("#") || document(from) !== document(to)) {
        return "src";
    }
    return from === to ? "remount" : "anchor";
}

export function nextPortState(state: PortState, answers: boolean): { state: PortState; loadAgain: boolean } {
    const answered = state === "up" || state === "down";
    if (answers) {
        return { state: "up", loadAgain: state === "down" };
    }
    return { state: answered ? "down" : "never", loadAgain: false };
}

export function hasFrame(state: PortState): boolean {
    return state === "up" || state === "down";
}

export function portDot(state: PortState): "checking" | "up" | "down" {
    return state === "never" ? "down" : state;
}

export function portTip(state: PortState, host: string): string {
    if (state === "checking") {
        return `Checking ${host}`;
    }
    return state === "up" ? "The server answers" : `Nothing answers on ${host}`;
}

// The agent's page at `url`: the same host and port keeps the frame and goes there, another one starts afresh
export function openedPages(pages: Record<string, Page>, agentId: string, url: string): Record<string, Page> {
    const was = pages[agentId];
    const page: Page =
        was != null && pageHost(was.url) === pageHost(url)
            ? { ...was, url, nav: was.nav + 1, ahead: [] }
            : { url, nav: 0, frame: was == null ? 0 : was.frame + 1, port: "checking", behind: [], ahead: [] };
    return { ...pages, [agentId]: page };
}

// The port's state right after the frame went to another one: "down" would be the server it left, and the new one's
// first answer would then load the page a second time
const ACROSS: PortState = "up";

// The page after the frame moved by itself. The browser gives a page only the frame's entries of its own origin, and
// another port is another origin, so the address left there is kept for Back. A move leaves nothing ahead.
export function movedPage(page: Page, url: string): Page {
    if (pageHost(url) === pageHost(page.url)) {
        return { ...page, url, ahead: [] };
    }
    return { ...page, url, port: ACROSS, behind: [...page.behind, page.url], ahead: [] };
}

// Back (-1) or Forward (1) over a change of port: the address kept there, loaded again in the same frame. Null with none.
export function steppedAcross(page: Page, step: -1 | 1): Page | null {
    const url = (step < 0 ? page.behind : page.ahead).at(-1);
    if (url == null) {
        return null;
    }
    return {
        ...page,
        url,
        nav: page.nav + 1,
        port: ACROSS,
        behind: step < 0 ? page.behind.slice(0, -1) : [...page.behind, page.url],
        ahead: step < 0 ? [...page.ahead, page.url] : page.ahead.slice(0, -1),
    };
}

// the same object when every page's agent is still there
export function prunedPages(pages: Record<string, Page>, live: ReadonlySet<string>): Record<string, Page> {
    const gone = Object.keys(pages).filter((id) => !live.has(id));
    if (gone.length === 0) {
        return pages;
    }
    const next = { ...pages };
    for (const id of gone) {
        delete next[id];
    }
    return next;
}
