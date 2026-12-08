import { describe, expect, it } from "vitest";
import { followsTail, formatJump, isJump, isScrollKey, shortStack, type JumpInfo } from "./scrolljumpwatch";

describe("isJump", () => {
    it("needs at least 300px and 3/4 of the view", () => {
        expect(isJump(1000, 750, 200)).toBe(false);
        expect(isJump(1000, 700, 200)).toBe(true);
        expect(isJump(5000, 4400, 960)).toBe(false);
        expect(isJump(5000, 4200, 960)).toBe(true);
        expect(isJump(4200, 5000, 960)).toBe(true);
    });
});

describe("followsTail", () => {
    it("is a move down that ends at the end", () => {
        expect(followsTail(1000, 3000, 4000, 1000)).toBe(true);
        expect(followsTail(1000, 2500, 4000, 1000)).toBe(false);
        expect(followsTail(3000, 1000, 2000, 1000)).toBe(false);
    });
});

describe("isScrollKey", () => {
    it("knows the keys that scroll", () => {
        expect(isScrollKey("PageUp")).toBe(true);
        expect(isScrollKey(" ")).toBe(true);
        expect(isScrollKey("Enter")).toBe(false);
    });
});

describe("shortStack", () => {
    it("drops the watcher's own two frames and the origin", () => {
        const stack = [
            "Error",
            "    at note (http://tauri.localhost/assets/main-abc.js:1:1)",
            "    at HTMLDivElement.scrollIntoView (http://tauri.localhost/assets/main-abc.js:1:2)",
            "    at go (http://tauri.localhost/assets/chatconversation-x.js:10:20)",
            "    at onClick (http://tauri.localhost/assets/pinnedpromptbar-y.js:3:4)",
        ].join("\n");
        expect(shortStack(stack)).toBe(
            "go (assets/chatconversation-x.js:10:20) < onClick (assets/pinnedpromptbar-y.js:3:4)"
        );
        expect(shortStack(undefined)).toBe("");
    });
});

describe("formatJump", () => {
    const base: JumpInfo = {
        scroller: "div[data-chat-scroll]",
        from: 9000,
        to: 4200,
        view: 960,
        heightFrom: 12000,
        heightTo: 12000,
        cause: null,
        click: null,
    };
    it("names the call, its stack and a recent click", () => {
        expect(
            formatJump({
                ...base,
                cause: { what: "focus", target: "div[data-chat-step]", ago: 12.4, stack: "a < b" },
                click: { target: "button", ago: 30 },
            })
        ).toBe(
            "[scroll-jump] div[data-chat-scroll] 9000→4200 (-4800px, view 960px, content 12000→12000px) by focus on div[data-chat-step] 12ms before | click on button 30ms before | a < b"
        );
    });
    it("says the content changed when no call was seen", () => {
        expect(formatJump({ ...base, heightTo: 7000 })).toContain("no call: content shrank");
        expect(formatJump(base)).toContain("no call seen");
    });
});
