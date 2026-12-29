// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Where the person left each peer agent's page (peerpane.tsx), so opening it again comes back there and not to the end.
// Kept as the message at the top of the view and how far it was scrolled, which holds while newer messages come in under
// it and older ones go in front. A page left at its end has no place: it opens at the newest message.

/** A drawn message: its key, and its edges in px from the top of the view. */
export type MessageBox = { key: string; top: number; bottom: number };

/** `key` is "" on a page that draws no messages, where `offset` is its scrollTop. */
export type PeerPlace = { key: string; offset: number };

const END_SLACK_PX = 4;

const places = new Map<string, PeerPlace>();

export function savedPeerPlace(id: string): PeerPlace | null {
    return places.get(id) ?? null;
}

export function savePeerPlace(id: string, place: PeerPlace | null): void {
    if (place == null) {
        places.delete(id);
    } else {
        places.set(id, place);
    }
}

/** Pure: the reader's place, null at the page's end. */
export function peerPlaceAt(
    boxes: readonly MessageBox[],
    view: { scrollTop: number; scrollHeight: number; clientHeight: number }
): PeerPlace | null {
    if (view.scrollHeight - view.scrollTop - view.clientHeight <= END_SLACK_PX) {
        return null;
    }
    const at = boxes.find((b) => b.bottom > 0) ?? boxes.at(-1);
    return at == null ? { key: "", offset: view.scrollTop } : { key: at.key, offset: at.top };
}

/** Pure: the scrollTop that puts the reader back at `place`, null when its message is not drawn any more. */
export function peerPlaceTop(place: PeerPlace, boxes: readonly MessageBox[], scrollTop: number): number | null {
    if (place.key === "") {
        return boxes.length === 0 ? place.offset : null;
    }
    const at = boxes.find((b) => b.key === place.key);
    return at == null ? null : scrollTop + at.top - place.offset;
}
