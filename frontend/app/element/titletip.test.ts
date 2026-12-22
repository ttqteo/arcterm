// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    isFrameTag,
    keyDismissesTip,
    keyTokens,
    layoutTitle,
    splitTitle,
    tipDot,
    tipPlain,
    tipSegments,
    tipTone,
    tooltipOrigin,
} from "./titletip";

describe("tip tones", () => {
    it("reads tone marks and dots into segments", () => {
        const rich = `${tipDot("warn")} Fix login ${tipTone("warn", "asks you")}`;
        expect(tipSegments(rich)).toEqual([
            { dot: "warn" },
            { text: " Fix login " },
            { text: "asks you", tone: "warn" },
        ]);
    });

    it("leaves braces that are not a mark as text", () => {
        expect(tipSegments("a {b} {red:x} {dot:nope}")).toEqual([{ text: "a {b} {red:x} {dot:nope}" }]);
    });

    it("keeps a mark's braces out of its text", () => {
        expect(tipTone("ok", "{x}")).toBe("{ok:x}");
    });

    it("writes the plain title the rich text stands for", () => {
        expect(tipPlain(`${tipDot("working")} Docs pass ${tipTone("working", "working")}`)).toBe("Docs pass working");
        expect(tipPlain(`${tipTone("ok", ":5180")}\tvite`)).toBe(":5180\tvite");
    });
});

describe("keyTokens", () => {
    it("boxes keys and leaves connectors plain", () => {
        expect(keyTokens("^C twice")).toEqual([
            { text: "^C", key: true },
            { text: "twice", key: false },
        ]);
        expect(keyTokens("[ and ]").map((t) => t.key)).toEqual([true, false, true]);
    });
});

describe("layoutTitle", () => {
    it("keeps one paragraph a label, its shortcut split off", () => {
        expect(layoutTitle("Hide the review (Esc)")).toEqual({ label: "Hide the review", keys: "Esc", detail: [] });
        expect(layoutTitle("line one\nline two")).toEqual({ label: "line one\nline two", detail: [] });
    });

    it("makes the paragraph before a blank line the heading and the rest its detail", () => {
        expect(layoutTitle("npm run dev\n\nrunning 3m")).toEqual({
            label: "npm run dev",
            detail: [{ kind: "text", text: "running 3m" }],
        });
        expect(layoutTitle("Open the agent (O)\n\n  \nfirst\nsecond\n")).toEqual({
            label: "Open the agent",
            keys: "O",
            detail: [
                { kind: "text", text: "first" },
                { kind: "text", text: "second" },
            ],
        });
    });

    it("splits a detail line at its tab into a key and a value", () => {
        expect(layoutTitle("2 servers\n\n:5180\tvite --config x\n:59979 :59980\twavesrv")).toEqual({
            label: "2 servers",
            detail: [
                { kind: "pair", key: ":5180", value: "vite --config x" },
                { kind: "pair", key: ":59979 :59980", value: "wavesrv" },
            ],
        });
    });
});

describe("splitTitle", () => {
    it("splits a trailing shortcut off the label", () => {
        expect(splitTitle("Hide the review (Esc)")).toEqual({ label: "Hide the review", keys: "Esc" });
        expect(splitTitle("Show the review (R)")).toEqual({ label: "Show the review", keys: "R" });
        expect(splitTitle("Send the marks to the agent (^⏎)")).toEqual({
            label: "Send the marks to the agent",
            keys: "^⏎",
        });
        expect(splitTitle("New conversation (Ctrl+Shift+O)")).toEqual({
            label: "New conversation",
            keys: "Ctrl+Shift+O",
        });
    });

    it("keeps connectors between keys", () => {
        expect(splitTitle("Previous and next board ([ and ])")).toEqual({
            label: "Previous and next board",
            keys: "[ and ]",
        });
        expect(splitTitle("Close terminal — ends the agent (^C twice)")).toEqual({
            label: "Close terminal — ends the agent",
            keys: "^C twice",
        });
    });

    it("leaves a parenthesis of words in the label", () => {
        expect(splitTitle("Remove (keeps files)")).toEqual({ label: "Remove (keeps files)" });
        expect(splitTitle("Dismiss a background agent (transcript kept)")).toEqual({
            label: "Dismiss a background agent (transcript kept)",
        });
    });

    it("keeps a url that ends in a parenthesis whole", () => {
        const url = "https://en.wikipedia.org/wiki/House_(TV)";
        expect(splitTitle(url)).toEqual({ label: url });
    });

    it("keeps a multi-line title whole, splitting only a shortcut at its very end", () => {
        expect(splitTitle("5h 27%\nwk 4%\nOpen Usage")).toEqual({ label: "5h 27%\nwk 4%\nOpen Usage" });
    });

    it("trims", () => {
        expect(splitTitle("  Copy path  ")).toEqual({ label: "Copy path" });
    });
});

describe("keyDismissesTip", () => {
    it("keeps the tip for a modifier pressed alone, so a screenshot chord (⌘⇧4) can capture it", () => {
        for (const key of ["Meta", "Shift", "Control", "Alt", "CapsLock", "Fn", "OS"]) {
            expect(keyDismissesTip(key)).toBe(false);
        }
    });

    it("dismisses for a real key", () => {
        for (const key of ["Escape", "a", "Enter", "Tab", " ", "ArrowDown", "4"]) {
            expect(keyDismissesTip(key)).toBe(true);
        }
    });
});

describe("tooltipOrigin", () => {
    it("grows a tip out of the side that faces its anchor", () => {
        expect(tooltipOrigin("bottom")).toBe("center top");
        expect(tooltipOrigin("top")).toBe("center bottom");
        expect(tooltipOrigin("right")).toBe("left center");
        expect(tooltipOrigin("left")).toBe("right center");
    });

    it("keeps an aligned placement's corner", () => {
        expect(tooltipOrigin("bottom-start")).toBe("left top");
        expect(tooltipOrigin("bottom-end")).toBe("right top");
        expect(tooltipOrigin("right-start")).toBe("left top");
        expect(tooltipOrigin("left-end")).toBe("right bottom");
    });
});

describe("isFrameTag", () => {
    it("names the elements that embed a page", () => {
        for (const tag of ["IFRAME", "iframe", "EMBED", "OBJECT", "FRAME"]) {
            expect(isFrameTag(tag)).toBe(true);
        }
    });

    it("leaves every other element its tip", () => {
        for (const tag of ["BUTTON", "SPAN", "IMG", "DIV", "A"]) {
            expect(isFrameTag(tag)).toBe(false);
        }
    });
});
