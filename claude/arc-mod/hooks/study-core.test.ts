import { describe, expect, it } from "vitest";
import {
    beginArgs,
    beginPayload,
    endArgs,
    LONG_REPLY_WORDS,
    parseBegin,
    STUDY_EFFORT,
    STUDY_MAX_TOKENS,
    STUDY_MODEL,
    STUDY_TIMEOUT_MS,
    wantsStudy,
    wantsStudyReply,
    wordCount,
    WORK_TURN_TOOLS,
} from "./study-core";

describe("the model call", () => {
    it("runs on haiku at low effort, with a cap and a cut that end well inside wavesrv's wait", () => {
        expect(STUDY_MODEL).toBe("haiku");
        expect(STUDY_EFFORT).toBe("low");
        expect(STUDY_MAX_TOKENS).toBeGreaterThanOrEqual(1000);
        expect(STUDY_MAX_TOKENS).toBeLessThanOrEqual(2000);
        expect(STUDY_TIMEOUT_MS).toBe(5_000);
    });
});

describe("wantsStudy", () => {
    const typed = { inArc: true, engineTree: false, originKind: "composer", isCommand: false };

    it("is the person's own prompt to the main loop, in an arcterm block outside a run's tree", () => {
        expect(wantsStudy(typed)).toBe(true);
        // any origin that is the person's own say, not only the composer
        expect(wantsStudy({ ...typed, originKind: "terminal" })).toBe(true);
    });

    it("is not outside arcterm, in a run's tree, a subagent's or a slash command", () => {
        expect(wantsStudy({ ...typed, inArc: false })).toBe(false);
        expect(wantsStudy({ ...typed, engineTree: true })).toBe(false);
        expect(wantsStudy({ ...typed, agentId: "a1" })).toBe(false);
        expect(wantsStudy({ ...typed, isCommand: true })).toBe(false);
    });

    it("is not a prompt the agent side wrote: a peer's message, a task notification, an auto-continuation", () => {
        for (const originKind of ["task-notification", "observer", "auto-continuation"]) {
            expect(wantsStudy({ ...typed, originKind })).toBe(false);
        }
    });
});

describe("wantsStudyReply", () => {
    const answered = { reason: "answer", answer: "Done. The build is green." };

    it("is the main loop's answer, with text, in an arcterm block outside a run's tree", () => {
        expect(wantsStudyReply(answered, true, false)).toBe(true);
    });

    it("is not outside arcterm, in a run's tree, a subagent's, an interrupted or an empty turn", () => {
        expect(wantsStudyReply(answered, false, false)).toBe(false);
        expect(wantsStudyReply(answered, true, true)).toBe(false);
        expect(wantsStudyReply({ ...answered, agentId: "a1" }, true, false)).toBe(false);
        expect(wantsStudyReply({ ...answered, reason: "aborted" }, true, false)).toBe(false);
        expect(wantsStudyReply({ ...answered, reason: "error" }, true, false)).toBe(false);
        expect(wantsStudyReply({ ...answered, answer: " \n" }, true, false)).toBe(false);
    });

    it(`is an answer: a turn of fewer than ${WORK_TURN_TOOLS} tool steps`, () => {
        expect(wantsStudyReply(answered, true, false, 0)).toBe(true);
        expect(wantsStudyReply(answered, true, false, WORK_TURN_TOOLS - 1)).toBe(true);
    });

    it(`is no work turn's (${WORK_TURN_TOOLS} tool steps or more) short reply, but is its reply of over ${LONG_REPLY_WORDS} words`, () => {
        expect(wantsStudyReply(answered, true, false, WORK_TURN_TOOLS)).toBe(false);
        const long = {
            ...answered,
            answer: Array(LONG_REPLY_WORDS + 1)
                .fill("word")
                .join(" "),
        };
        const edge = { ...answered, answer: Array(LONG_REPLY_WORDS).fill("word").join(" ") };
        expect(wantsStudyReply(long, true, false, 40)).toBe(true);
        expect(wantsStudyReply(edge, true, false, 40)).toBe(false);
    });
});

describe("wordCount", () => {
    it("counts runs of non-space, across lines and tabs", () => {
        expect(wordCount("  Done.\n\nThe build\tis green. ")).toBe(5);
        expect(wordCount(" \n ")).toBe(0);
    });
});

describe("parseBegin", () => {
    it("reads begin's JSON line, the key kept as it came", () => {
        expect(parseBegin('{"key":"call-7f3a","system":"S","prompt":"P"}\n')).toEqual({
            key: "call-7f3a",
            system: "S",
            prompt: "P",
        });
    });

    it("is null when wavesrv has nothing to do (nothing printed) or the line is not one", () => {
        expect(parseBegin("")).toBeNull();
        expect(parseBegin("  \n")).toBeNull();
        expect(parseBegin("error: no block")).toBeNull();
        expect(parseBegin('{"key":"","system":"S","prompt":"P"}')).toBeNull();
        expect(parseBegin('{"key":"k","system":1,"prompt":"P"}')).toBeNull();
        expect(parseBegin('{"key":"k","system":"S"}')).toBeNull();
        expect(parseBegin("null")).toBeNull();
        expect(parseBegin("[]")).toBeNull();
    });
});

describe("wsh arguments", () => {
    it("writes begin's stdin: the kind, the session and the text", () => {
        expect(beginArgs()).toEqual(["study", "begin"]);
        expect(JSON.parse(beginPayload("user", "s-1", "can you check why the build fail"))).toEqual({
            kind: "user",
            session: "s-1",
            text: "can you check why the build fail",
        });
        expect(JSON.parse(beginPayload("reply", "s-1", "Done."))).toEqual({
            kind: "reply",
            session: "s-1",
            text: "Done.",
        });
    });

    it("writes end's flags: the key as begin gave it, --failed when the completion gave no text", () => {
        expect(endArgs("call-7f3a", false)).toEqual(["study", "end", "--key", "call-7f3a"]);
        expect(endArgs("call-7f3a", true)).toEqual(["study", "end", "--key", "call-7f3a", "--failed"]);
    });
});
