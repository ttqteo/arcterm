import { describe, expect, it } from "vitest";
import { forkFailure, forkTokens, parseBtwNotice, sideEndArgs } from "./btw-core";

// the notices an older mod wrote into a session (it no longer writes any): transcripts still hold them, and Chat draws
// each as a card
describe("parseBtwNotice", () => {
    it("reads back the question and the answer an old notice holds", () => {
        const text = "/btw which file holds the goal band?\n`goal-band.tsx`, under hooks.\n\nIt draws the strip.";
        expect(parseBtwNotice(text)).toEqual({
            question: "which file holds the goal band?",
            answer: "`goal-band.tsx`, under hooks.\n\nIt draws the strip.",
        });
    });

    it("trims the answer's edges", () => {
        expect(parseBtwNotice("/btw why?\n  because \n")).toEqual({ question: "why?", answer: "because" });
    });

    it("reads back why there was no answer", () => {
        const text = "/btw q\n(no side answer: the API answered an error (529))";
        expect(parseBtwNotice(text)).toEqual({ question: "q", failure: "the API answered an error (529)" });
    });

    it("is null for any other notice", () => {
        expect(parseBtwNotice("arc: read mid-turn: hi")).toBeNull();
        expect(parseBtwNotice("/btw no answer line")).toBeNull();
        expect(parseBtwNotice("/btw \nan answer with no question")).toBeNull();
        expect(parseBtwNotice("/btwq\nx")).toBeNull();
    });
});

describe("forkFailure", () => {
    it("says each reason in words", () => {
        expect(forkFailure({ reason: "nothing-to-fork" })).toMatch(/not finished a turn/);
        expect(forkFailure({ reason: "api-error", status: 529 })).toBe("the API answered an error (529)");
        expect(forkFailure({ reason: "api-error", status: null })).toBe("the API answered an error");
        expect(forkFailure({ reason: "empty-reply" })).toBe("the reply was empty");
        expect(forkFailure({ reason: "aborted" })).toBe("it was cut off");
    });
});

describe("sideEndArgs", () => {
    it("hands an answer back under its key, the answer itself going on stdin", () => {
        expect(sideEndArgs("m1", { answer: "It is goal-band.tsx." })).toEqual(["sidechat", "end", "--key", "m1"]);
    });

    it("adds the fork's tokens when it spent any", () => {
        expect(sideEndArgs("m1", { answer: "x", tokens: 48213 })).toEqual([
            "sidechat",
            "end",
            "--key",
            "m1",
            "--tokens",
            "48213",
        ]);
    });

    it("leaves the tokens out when there are none to count", () => {
        expect(sideEndArgs("m1", { answer: "x", tokens: 0 })).toEqual(["sidechat", "end", "--key", "m1"]);
        expect(sideEndArgs("m1", { failure: "it was cut off", tokens: 0 })).toEqual([
            "sidechat",
            "end",
            "--key",
            "m1",
            "--error",
            "it was cut off",
        ]);
    });

    it("hands why there is no answer back as --error", () => {
        expect(sideEndArgs("m1", { failure: "the API answered an error (529)" })).toEqual([
            "sidechat",
            "end",
            "--key",
            "m1",
            "--error",
            "the API answered an error (529)",
        ]);
    });

    it("keeps the tokens a failed fork still spent", () => {
        expect(sideEndArgs("m1", { failure: "the reply was empty", tokens: 1200 })).toEqual([
            "sidechat",
            "end",
            "--key",
            "m1",
            "--error",
            "the reply was empty",
            "--tokens",
            "1200",
        ]);
    });

    it("puts the reason on one line, and never lets an empty one pass for an answer", () => {
        expect(sideEndArgs("m1", { failure: "Error: boom\n    at fork (x.js:1)\n" })).toEqual([
            "sidechat",
            "end",
            "--key",
            "m1",
            "--error",
            "Error: boom at fork (x.js:1)",
        ]);
        // `--error ""` reads as no error at all, which would end the message as an empty answer
        const args = sideEndArgs("m1", { failure: "  \n " });
        expect(args.slice(0, 4)).toEqual(["sidechat", "end", "--key", "m1"]);
        expect(args[4]).toBe("--error");
        expect(args[5]).not.toBe("");
    });
});

describe("forkTokens", () => {
    it("sums the input, the cache read, the cache write and the output", () => {
        expect(
            forkTokens({
                input_tokens: 12,
                output_tokens: 340,
                cache_read_input_tokens: 41000,
                cache_creation_input_tokens: 2800,
            })
        ).toBe(12 + 340 + 41000 + 2800);
    });

    it("counts a part the usage leaves out as nothing", () => {
        expect(forkTokens({ output_tokens: 5 })).toBe(5);
        expect(forkTokens({})).toBe(0);
        expect(forkTokens(undefined)).toBe(0);
    });

    it("counts nothing for a part that is no number", () => {
        const usage = { input_tokens: 10, output_tokens: Number.NaN, cache_read_input_tokens: null };
        expect(forkTokens(usage as never)).toBe(10);
    });
});
