// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat spotlight, the state half (chatspotlight.ts is the pure half, chatspotlightview.ts the DOM half): one switch for
// every agent, off by default, remembered in localStorage `chat.spotlight`. The button in Chat's corner, the key, the
// palette row and Settings → Appearance → Chat all write this one atom.

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { parseSpotlightOn } from "./chatspotlight";

const STORAGE_KEY = "chat.spotlight";

// the key that switches it (chat-spotlight), here so the button's tooltip names it without importing the bindings
export const SPOTLIGHT_KEYS = "Alt:Shift:r";

function readOn(): boolean {
    try {
        return parseSpotlightOn(localStorage.getItem(STORAGE_KEY));
    } catch {
        return false;
    }
}

const onAtom = atom<boolean>(readOn());

export const chatSpotlightOnAtom = atom(
    (get) => get(onAtom),
    (_get, set, next: boolean) => {
        set(onAtom, next);
        try {
            localStorage.setItem(STORAGE_KEY, next ? "true" : "false");
        } catch {
            // storage unavailable: the switch holds for this session
        }
    }
);

// whether the Agent surface's centre is a Chat now (chatspotlight.ts chatInCentre); the Agent surface, always mounted, writes it
export const chatInCentreAtom = atom(false) as PrimitiveAtom<boolean>;

export function setSpotlightOn(on: boolean): void {
    globalStore.set(chatSpotlightOnAtom, on);
}
