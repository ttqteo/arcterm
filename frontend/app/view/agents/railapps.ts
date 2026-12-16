// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pinned apps on the nav rail (spec 2026-10-20-rail-apps-design.md): which held services sit under Diff, what the rail
// item's dot and title say, which service the app surface shows, and the words of its card. Pure: the store keeps the
// pins in localStorage, wavesrv owns the service state. `nowMs` is a parameter, as in servicesmodel.ts.

import { canRestart, serviceHeaderLine, serviceRowWords } from "./servicesmodel";

export const RAIL_APP_MAX = 3;
export const RAIL_FULL_TITLE = "The rail holds 3 apps: unpin one first";

/** The pinned ids out of localStorage; anything that is not a JSON array of strings reads as no pins. */
export function parseRailPins(raw: string | null): string[] {
    if (!raw) {
        return [];
    }
    try {
        const v = JSON.parse(raw);
        return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
        return [];
    }
}

/** The pinned services that still exist, in pin order, at most three. A gone pin holds no place. */
export function railPins(pins: string[], services: ServiceStatus[]): ServiceStatus[] {
    const shown: ServiceStatus[] = [];
    const seen = new Set<string>();
    for (const id of pins) {
        if (shown.length >= RAIL_APP_MAX) {
            break;
        }
        const s = services.find((x) => x.id === id);
        if (s && !seen.has(id)) {
            seen.add(id);
            shown.push(s);
        }
    }
    return shown;
}

export function railFull(pins: string[], services: ServiceStatus[]): boolean {
    return railPins(pins, services).length >= RAIL_APP_MAX;
}

/** The pins after pinning (`on`) or unpinning `id`. Starts from the shown ids, so gone ones and those past three drop. */
export function withRailPin(pins: string[], id: string, on: boolean, services: ServiceStatus[]): string[] {
    const ids = railPins(pins, services).map((s) => s.id);
    if (!on) {
        return ids.filter((x) => x !== id);
    }
    if (ids.includes(id) || ids.length >= RAIL_APP_MAX) {
        return ids;
    }
    return [...ids, id];
}

/** The pins after moving `id` one place up (-1) or down (1); unchanged at an end or when `id` is not shown. */
export function movedRailPin(pins: string[], id: string, by: -1 | 1, services: ServiceStatus[]): string[] {
    const ids = railPins(pins, services).map((s) => s.id);
    const at = ids.indexOf(id);
    const to = at + by;
    if (at < 0 || to < 0 || to >= ids.length) {
        return ids;
    }
    [ids[at], ids[to]] = [ids[to], ids[at]];
    return ids;
}

export type RailDot = "live" | "external" | "starting" | "error" | "warning";

/** The rail item's dot: green while its page is live (the person's ask, 2026-12-16: a pin gave no sign it was up),
 *  hollow green for one live but not started by arcterm, pulsing green while it starts, red for a crash, amber for a
 *  service that cannot show its page, none for one asleep or stopped. */
export function railDot(s: ServiceStatus): RailDot | null {
    switch (s.state) {
        case "running":
            return "live";
        case "elsewhere":
            return "external";
        case "starting":
            return "starting";
        case "retrying":
        case "crashed":
            return "error";
        case "porttaken":
        case "nopage":
            return "warning";
        default:
            return null;
    }
}

/** The rail item's tooltip: the name and what its row says, the port when the row says nothing. */
export function railItemTitle(s: ServiceStatus, nowMs: number): string {
    const w = serviceRowWords(s, nowMs);
    return `${s.name}: ${w.words || w.port || ""}`;
}

/** The pinned service the app surface shows; null for no id, an unpinned id or a service that is gone. */
export function appSurfaceService(id: string | null, pins: string[], services: ServiceStatus[]): ServiceStatus | null {
    if (id == null) {
        return null;
    }
    return railPins(pins, services).find((s) => s.id === id) ?? null;
}

/** Whose details rail takes a pinned app when its pin is clicked (railappopen.ts), or null for the app surface: the owner
 *  of the details rail drawn now (railShownAtom, set while it is open or folded to its strip). None (a terminal in focus,
 *  which has no details rail; a board's panel), or the app's own terminal (its tab id is its agent id, and its centre
 *  already shows the page), goes full size. */
export function pinnedAppOwner(shownOwner: string | null, appTabId: string | null): string | null {
    return shownOwner == null || shownOwner === appTabId ? null : shownOwner;
}

export type AppSurfaceBody = "page" | "waiting" | "card";

export function appSurfaceBody(s: ServiceStatus): AppSurfaceBody {
    // one the person stopped is not started by showing it (wavesrv's Off): its card offers Start instead of a wait
    if (s.state === "sleeping" && s.off) {
        return "card";
    }
    switch (s.state) {
        case "running":
        case "elsewhere":
            return "page";
        case "retrying":
        case "crashed":
        case "porttaken":
        case "nopage":
            return "card";
        default:
            // starting, sleeping, and a state this does not know: showing the app starts it, so there is no stopped card
            return "waiting";
    }
}

/** The waiting card's title: Starting <name>, or, for a sleeping app, <name> is asleep: after a Stop with the app on
 *  screen nothing starts it until it is shown again or its header's Start is pressed, so the card must not say Starting. */
export function appWaitTitle(s: ServiceStatus): string {
    if (s.state === "starting") {
        return `Starting ${s.name}`;
    }
    return s.off ? `${s.name} is stopped` : `${s.name} is asleep`;
}

export type AppCard = { title: string; line: string; action: "restart" | "start" };

/** The card the app surface draws in place of the page when the service has none to show. */
export function appCard(s: ServiceStatus, nowMs: number): AppCard {
    const action = canRestart(s) ? "restart" : "start";
    if (s.state === "sleeping" && s.off) {
        return {
            title: `${s.name} is stopped`,
            line: "You stopped it, so it stays off until you start it.",
            action: "start",
        };
    }
    switch (s.state) {
        case "crashed":
            return {
                title: `${s.name} stopped after 5 crashes`,
                line: `It last exited with code ${s.exitcode ?? 0}. Its log in Agent shows why.`,
                action,
            };
        case "retrying": {
            const secs = Math.max(0, Math.ceil(((s.retryatms ?? 0) - nowMs) / 1000));
            return {
                title: `${s.name} crashed`,
                line: `It starts again in ${secs} s. Its log in Agent shows why.`,
                action,
            };
        }
        case "porttaken":
            return {
                title: `${s.name} can't start`,
                line: `${s.port ?? ""} is held by ${s.holder || "another program"}.`,
                action,
            };
        case "nopage":
            return {
                title: `${s.name} shows no page`,
                line: "It is running, but nothing answered after 30 s.",
                action,
            };
        default:
            // no state that appSurfaceBody sends here gets this: a total fallback, not a stopped card
            return { title: `${s.name} is ${s.state}`, line: serviceHeaderLine(s, nowMs), action };
    }
}

// --- A pinned app's icon on the rail (the person's ask, 2026-12-15). Every pin drew the same window icon, so two pins
// looked alike. The person picks one from the item's menu (Change icon…): a glyph from the set below, the page's own
// favicon (wavesrv reads it, pkg/pagefavicon), or the name's first letter. railappsstore.ts keeps the choices and the
// favicons read in localStorage, beside the pins; railiconpicker.tsx draws the picker and the icon.

/** The glyphs the picker offers, in its order. The default window icon is its own row, not one of these. */
export const RAIL_GLYPHS = [
    "chart",
    "book",
    "database",
    "globe",
    "terminal",
    "bot",
    "dashboard",
    "flask",
    "mail",
    "music",
    "cart",
    "calendar",
    "image",
    "game",
    "code",
    "server",
    "sparkles",
    "wallet",
] as const;
export type RailGlyph = (typeof RAIL_GLYPHS)[number];

/** Each glyph's name, for its tooltip and its button's label. */
export const RAIL_GLYPH_LABELS: Record<RailGlyph, string> = {
    chart: "Chart",
    book: "Book",
    database: "Database",
    globe: "Globe",
    terminal: "Terminal",
    bot: "Bot",
    dashboard: "Dashboard",
    flask: "Flask",
    mail: "Mail",
    music: "Music",
    cart: "Cart",
    calendar: "Calendar",
    image: "Image",
    game: "Game",
    code: "Code",
    server: "Server",
    sparkles: "Sparkles",
    wallet: "Wallet",
};

export type RailIcon =
    | { kind: "default" }
    | { kind: "glyph"; glyph: RailGlyph }
    | { kind: "favicon" }
    | { kind: "letter" };

const isGlyph = (g: string): g is RailGlyph => (RAIL_GLYPHS as readonly string[]).includes(g);

/** The stored form of a choice: "default", "glyph:<name>", "favicon" or "letter". */
export function railIconKey(icon: RailIcon): string {
    return icon.kind === "glyph" ? `glyph:${icon.glyph}` : icon.kind;
}

/** A stored choice back; anything it does not know (a glyph a later build dropped, say) is the default. */
export function parseRailIconKey(key: string | null | undefined): RailIcon {
    if (key === "favicon" || key === "letter") {
        return { kind: key };
    }
    if (key?.startsWith("glyph:")) {
        const glyph = key.slice("glyph:".length);
        if (isGlyph(glyph)) {
            return { kind: "glyph", glyph };
        }
    }
    return { kind: "default" };
}

function parseStringMap(raw: string | null, keep: (v: string) => boolean): Record<string, string> {
    if (!raw) {
        return {};
    }
    try {
        const v = JSON.parse(raw);
        if (v == null || typeof v !== "object" || Array.isArray(v)) {
            return {};
        }
        const out: Record<string, string> = {};
        for (const [k, val] of Object.entries(v)) {
            if (typeof val === "string" && keep(val)) {
                out[k] = val;
            }
        }
        return out;
    } catch {
        return {};
    }
}

/** The icon choices out of localStorage, by service id. A default or unknown choice holds no entry. */
export function parseRailIcons(raw: string | null): Record<string, string> {
    return parseStringMap(raw, (v) => parseRailIconKey(v).kind !== "default");
}

/** The choices after `id` takes `icon`; the default removes its entry, so the map holds only real choices. */
export function withRailIcon(icons: Record<string, string>, id: string, icon: RailIcon): Record<string, string> {
    const next = { ...icons };
    if (icon.kind === "default") {
        delete next[id];
    } else {
        next[id] = railIconKey(icon);
    }
    return next;
}

/** The favicons read, by service id: only data: URLs of an image, the one form the page's policy lets it draw. */
export function parseRailFavicons(raw: string | null): Record<string, string> {
    return parseStringMap(raw, (v) => v.startsWith("data:image/"));
}

/** The favicons after a read of `id`: its icon, or none (null) when the page no longer names one. */
export function withRailFavicon(
    favicons: Record<string, string>,
    id: string,
    dataUrl: string | null
): Record<string, string> {
    const next = { ...favicons };
    if (dataUrl && dataUrl.startsWith("data:image/")) {
        next[id] = dataUrl;
    } else {
        delete next[id];
    }
    return next;
}

/** The letter the "First letter" icon shows: the name's first letter or digit, upper-cased; "?" for a name with none. */
export function railLetter(name: string): string {
    const m = name.match(/[\p{L}\p{N}]/u);
    return m ? m[0].toLocaleUpperCase() : "?";
}

export type RailIconDrawn =
    | { kind: "default" }
    | { kind: "glyph"; glyph: RailGlyph }
    | { kind: "favicon"; src: string }
    | { kind: "letter"; letter: string };

/** What the rail item draws: the choice, with the favicon's image or the letter filled in. A favicon not read yet (the
 *  app has not run since it was picked, or its page names none) draws the window icon until it is. */
export function railIconDrawn(icon: RailIcon, name: string, favicon: string | undefined): RailIconDrawn {
    switch (icon.kind) {
        case "glyph":
            return icon;
        case "letter":
            return { kind: "letter", letter: railLetter(name) };
        case "favicon":
            return favicon ? { kind: "favicon", src: favicon } : { kind: "default" };
        default:
            return { kind: "default" };
    }
}

/** A service whose page answers: the only state in which wavesrv can read its favicon. */
export function railPageUp(s: Pick<ServiceStatus, "state">): boolean {
    return s.state === "running" || s.state === "elsewhere";
}

export type RailFaviconRead = "reading" | "none" | "failed";

/** The picker's Page favicon row: the icon to preview and the line under it. `read` is this session's last read. */
export function railFaviconRow(
    s: Pick<ServiceStatus, "state">,
    favicon: string | undefined,
    read: RailFaviconRead | undefined
): { src: string | null; line: string; pickable: boolean } {
    if (read === "reading" && !favicon) {
        return { src: null, line: "Reading the page…", pickable: false };
    }
    if (favicon) {
        return { src: favicon, line: "The icon the page names", pickable: true };
    }
    if (read === "none") {
        return { src: null, line: "This page has no favicon", pickable: false };
    }
    if (!railPageUp(s)) {
        return { src: null, line: "Start the app to read its favicon", pickable: false };
    }
    return { src: null, line: "Couldn't read the page", pickable: false };
}

export const RAIL_PICKER_W = 236;
// the picker's height: its title, three rows of six glyphs and three option rows
export const RAIL_PICKER_H = 300;

/** Where the picker opens: just past the rail's right edge (`railRight`), level with the item, moved up to stay inside
 *  the window. */
export function railPickerPlace(
    item: { top: number },
    railRight: number,
    viewportH: number
): { left: number; top: number; origin: string } {
    const margin = 8;
    const left = railRight + 6;
    const top = Math.max(margin, Math.min(item.top - 6, viewportH - RAIL_PICKER_H - margin));
    return { left, top, origin: top < item.top - 6 ? "bottom left" : "top left" };
}
