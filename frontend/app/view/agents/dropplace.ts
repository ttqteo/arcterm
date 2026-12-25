// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which side of its button a menu of the New launcher opens on (launchercard.tsx CardPopover, launchermodelpicker.tsx).
// The dialog's card sits at its foot, so in a short window, or with a tall dialog (the resume step's messages), the room
// under a button is less than a menu needs.

// the gap between the button and the menu, and the room kept between the menu and the window's edge
export const DROP_GAP = 4;
export const DROP_PAD = 8;

export interface DropPlace {
    up: boolean;
    // the menu's edge at the button: from the window's top, or from its bottom when `up`
    offset: number;
    // the tallest the menu can be there; past it, it scrolls
    room: number;
}

// The place over the button, whatever the room under it.
export function placeAbove(anchor: { top: number }, windowHeight: number): DropPlace {
    return {
        up: true,
        offset: windowHeight - anchor.top + DROP_GAP,
        room: Math.max(0, anchor.top - DROP_GAP - DROP_PAD),
    };
}

// Under the button while the room there is at least `want`, else on the side with more room.
export function dropPlace(anchor: { top: number; bottom: number }, windowHeight: number, want: number): DropPlace {
    const above = placeAbove(anchor, windowHeight);
    const offset = anchor.bottom + DROP_GAP;
    const room = Math.max(0, windowHeight - offset - DROP_PAD);
    return room >= want || room >= above.room ? { up: false, offset, room } : above;
}
