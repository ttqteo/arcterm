// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The apps pinned to the nav rail: the pin list (localStorage apps.rail), each pin's icon (apps.rail.icons) and the
// favicons read for them (apps.rail.favicons), and the service the app surface shows.
// Module-level atoms: every surface but Agent unmounts on a switch. The pure parts are in railapps.ts.

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { atom, type PrimitiveAtom } from "jotai";
import {
    movedRailPin,
    parseRailFavicons,
    parseRailIcons,
    parseRailPins,
    railPageUp,
    withRailFavicon,
    withRailIcon,
    withRailPin,
    type RailFaviconRead,
    type RailIcon,
} from "./railapps";
import { servicesAtom } from "./servicesstore";

const PINS_KEY = "apps.rail";

function readPins(): string[] {
    try {
        return parseRailPins(localStorage.getItem(PINS_KEY));
    } catch {
        return [];
    }
}

const pinsBaseAtom = atom<string[]>(readPins());

// the service ids on the rail, in the person's order; the model decides which of them still show
export const railPinsAtom = atom(
    (get) => get(pinsBaseAtom),
    (_get, set, next: string[]) => {
        set(pinsBaseAtom, next);
        try {
            localStorage.setItem(PINS_KEY, JSON.stringify(next));
        } catch {
            // storage unavailable: the pins hold for this session
        }
    }
);

// the service the app surface shows: the id of the rail item last opened full size
export const appSurfaceIdAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// the service the details rail's App tab shows (railappopen.ts): one for every agent's panel, null once its x closes it.
// A service no longer pinned takes the tab away.
export const railAppAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

export function closeRailApp(): void {
    globalStore.set(railAppAtom, null);
}

// Both writers wait for the first read of the services: the model drops a pin whose service is gone, and until then
// none is known to be.
export function setRailPinned(id: string, on: boolean): void {
    const services = globalStore.get(servicesAtom);
    if (services == null) {
        return;
    }
    globalStore.set(railPinsAtom, withRailPin(globalStore.get(railPinsAtom), id, on, services));
}

export function moveRailPin(id: string, by: -1 | 1): void {
    const services = globalStore.get(servicesAtom);
    if (services == null) {
        return;
    }
    globalStore.set(railPinsAtom, movedRailPin(globalStore.get(railPinsAtom), id, by, services));
}

// --- each pin's icon (railapps.ts RailIcon). Both maps live in localStorage beside the pins, so a favicon read once
// still draws after a restart, while the app sleeps.

const ICONS_KEY = "apps.rail.icons";
const FAVICONS_KEY = "apps.rail.favicons";

// a map kept in localStorage: read once at load, written through on every change
function storedMapAtom(key: string, parse: (raw: string | null) => Record<string, string>) {
    let initial: Record<string, string> = {};
    try {
        initial = parse(localStorage.getItem(key));
    } catch {
        // storage unavailable: start empty
    }
    const base = atom(initial);
    return atom(
        (get) => get(base),
        (_get, set, next: Record<string, string>) => {
            set(base, next);
            try {
                localStorage.setItem(key, JSON.stringify(next));
            } catch {
                // storage unavailable or full: the change holds for this session
            }
        }
    );
}

// each pinned app's icon choice, by service id ("glyph:chart", "favicon", "letter"; the default holds no entry)
export const railIconsAtom = storedMapAtom(ICONS_KEY, parseRailIcons);
// the favicon last read for each app, as a data: URL
export const railFaviconsAtom = storedMapAtom(FAVICONS_KEY, parseRailFavicons);
// this session's last read of each app's favicon; an entry blocks a second read until the app's page changes
export const railFaviconReadAtom = atom<Record<string, RailFaviconRead>>({});
// the url each favicon was last read from this session, so a page that moves to another port is read again
const readUrls = new Map<string, string>();

export function setRailIcon(id: string, icon: RailIcon): void {
    globalStore.set(railIconsAtom, withRailIcon(globalStore.get(railIconsAtom), id, icon));
}

function setRead(id: string, read: RailFaviconRead | null): void {
    const next = { ...globalStore.get(railFaviconReadAtom) };
    if (read == null) {
        delete next[id];
    } else {
        next[id] = read;
    }
    globalStore.set(railFaviconReadAtom, next);
}

// Reads the app's favicon through wavesrv (ServiceFaviconCommand: the cockpit cannot load an image from 127.0.0.1),
// only while its page answers: wavesrv answers "none" for an app that is down, which must not drop the icon kept.
// `force` reads again although this session already read this url: the picker's open does, to catch a new icon.
// A page that names none drops the icon kept from an earlier read; a failed read keeps it.
export async function readRailFavicon(s: ServiceStatus, force = false): Promise<void> {
    const id = s.id;
    const reads = globalStore.get(railFaviconReadAtom);
    if (!railPageUp(s) || reads[id] === "reading" || (!force && readUrls.get(id) === (s.url ?? ""))) {
        return;
    }
    readUrls.set(id, s.url ?? "");
    setRead(id, "reading");
    try {
        const res = await RpcApi.ServiceFaviconCommand(TabRpcClient, { id });
        const icon = res?.dataurl ?? "";
        globalStore.set(railFaviconsAtom, withRailFavicon(globalStore.get(railFaviconsAtom), id, icon || null));
        setRead(id, icon ? null : "none");
    } catch {
        setRead(id, "failed");
    }
}

// the picker on screen: the pin it is for, and where it opens (railapps.ts railPickerPlace)
export type RailIconPickerState = { id: string; left: number; top: number; origin: string };
export const railIconPickerAtom = atom<RailIconPickerState | null>(null) as PrimitiveAtom<RailIconPickerState | null>;
