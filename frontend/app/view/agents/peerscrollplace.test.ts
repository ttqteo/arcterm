// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { peerPlaceAt, peerPlaceTop, type MessageBox } from "./peerscrollplace";

// messages 100px tall from the content's top, seen from scrollTop
const boxes = (keys: string[], scrollTop: number): MessageBox[] =>
    keys.map((key, i) => ({ key, top: i * 100 - scrollTop, bottom: (i + 1) * 100 - scrollTop }));

describe("a peer page's place", () => {
    const view = { scrollTop: 230, scrollHeight: 1000, clientHeight: 300 };
    const place = peerPlaceAt(boxes(["a", "b", "c", "d"], 230), view);

    it("comes back to the same line after older messages went in front and newer ones came", () => {
        expect(place).toEqual({ key: "c", offset: -30 });
        expect(peerPlaceTop(place, boxes(["x", "a", "b", "c", "d", "e"], 0), 0)).toBe(330);
        expect(peerPlaceTop(place, boxes(["x", "a", "b", "c", "d", "e"], 500), 500)).toBe(330);
    });

    it("has none at the end, so the page opens at the newest message", () => {
        expect(peerPlaceAt(boxes(["a"], 700), { ...view, scrollTop: 699 })).toBeNull();
    });

    it("gives up when the message is no longer drawn", () => {
        expect(peerPlaceTop(place, boxes(["y", "z"], 0), 0)).toBeNull();
    });

    it("is the scroll alone on a page with no messages", () => {
        const plain = peerPlaceAt([], view);
        expect(peerPlaceTop(plain, [], 0)).toBe(230);
        expect(peerPlaceTop(plain, boxes(["a"], 0), 0)).toBeNull();
    });
});
