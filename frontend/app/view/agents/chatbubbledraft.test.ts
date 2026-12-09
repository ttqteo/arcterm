import { describe, expect, it } from "vitest";
import {
    draftAttachKey,
    draftBoardOf,
    draftHasContent,
    draftOf,
    draftWindowId,
    foldedDrafts,
    NEW_DRAFT,
    withDraft,
    withoutDraft,
    type BoardDraft,
} from "./chatbubbledraft";

const B = "arcterm/b1";
const draft = (over: Partial<BoardDraft> = {}): BoardDraft => ({ ...NEW_DRAFT, ...over });

describe("the draft window's id", () => {
    it("names its board, and no agent id reads as one", () => {
        expect(draftBoardOf(draftWindowId(B))).toBe(B);
        expect(draftBoardOf("a1b2c3")).toBeNull();
        expect(draftAttachKey(B)).not.toBe(draftWindowId(B));
    });
});

describe("draftOf / withDraft", () => {
    it("a board with no draft opens on the defaults", () => {
        expect(draftOf(new Map(), B)).toEqual({ text: "", model: "default", effort: "default" });
    });

    it("patches one board's draft and leaves the others", () => {
        const other = draft({ text: "other" });
        const next = withDraft(new Map([["x/y", other]]), B, { model: "claude-opus-5-5" });
        expect(next.get(B)).toEqual(draft({ model: "claude-opus-5-5" }));
        expect(next.get("x/y")).toBe(other);
    });
});

describe("draftHasContent", () => {
    it("is text or a file; a Model/Effort pick alone is no draft", () => {
        expect(draftHasContent(undefined, 0)).toBe(false);
        expect(draftHasContent(draft({ text: "  \n" }), 0)).toBe(false);
        expect(draftHasContent(draft({ model: "claude-opus-5-5", effort: "high" }), 0)).toBe(false);
        expect(draftHasContent(draft({ text: "hi" }), 0)).toBe(true);
        expect(draftHasContent(undefined, 1)).toBe(true);
    });
});

describe("foldedDrafts", () => {
    it("keeps a draft with text, the same map", () => {
        const drafts = new Map([[B, draft({ text: "hi" })]]);
        expect(foldedDrafts(drafts, B, 0)).toBe(drafts);
    });

    it("drops one whose text was cleared, its pick with it", () => {
        const drafts = new Map([[B, draft({ text: "", model: "claude-opus-5-5" })]]);
        expect(foldedDrafts(drafts, B, 0).has(B)).toBe(false);
    });

    it("keeps one with only a file attached", () => {
        const drafts = new Map([[B, draft()]]);
        expect(foldedDrafts(drafts, B, 1)).toBe(drafts);
    });
});

describe("withoutDraft", () => {
    it("takes the board's draft out, and is the same map when there is none", () => {
        const drafts = new Map([[B, draft({ text: "hi" })]]);
        expect(withoutDraft(drafts, B).has(B)).toBe(false);
        const none = new Map<string, BoardDraft>();
        expect(withoutDraft(none, B)).toBe(none);
    });
});
