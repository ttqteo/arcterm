// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The pinned messages of every conversation (chatpins.ts holds the rules), in localStorage by session id: they come back
// after a restart or a resume, in any window of this machine, and stay on it.

import { globalStore } from "@/app/store/jotaiStore";
import { atom } from "jotai";
import { atomFamily, atomWithStorage } from "jotai/utils";
import { parsePins, togglePin, withoutPin, type ChatPin, type ChatPins, type PinSource } from "./chatpins";

const NO_PINS: readonly ChatPin[] = [];

const storedAtom = atomWithStorage<ChatPins>("chat.pins", {}, undefined, { getOnInit: true });
const pinsAtom = atom((get) => parsePins(get(storedAtom)));

/** The pins of one conversation, in the order its messages were sent. */
export const chatPinsAtom = atomFamily((session: string) => atom((get) => get(pinsAtom)[session] ?? NO_PINS));

function write(next: ChatPins): void {
    try {
        globalStore.set(storedAtom, next);
    } catch (e) {
        // storage blocked or full: the pin holds until arcterm closes
        console.warn("chat.pins: not kept", e);
    }
}

export function toggleChatPin(session: string, from: PinSource): void {
    write(togglePin(globalStore.get(pinsAtom), session, from, Date.now()));
}

export function removeChatPin(session: string, uuid: string): void {
    write(withoutPin(globalStore.get(pinsAtom), session, uuid));
}
