import { describe, expect, it } from "vitest";
import {
    LIVE_DRAW_MS,
    LIVE_LINGER_MS,
    LIVE_STALE_MS,
    WORKING_HOLD_MS,
    awaitsOwnMessage,
    liveDrawWait,
    liveExpiresAt,
    liveFresh,
    liveTexts,
    liveTurn,
    narratesThinking,
    nextWorkingHold,
    parseLiveReply,
    streamsLiveReply,
    tidyLiveText,
    withLiveReply,
    type LiveReply,
} from "./chatlive";
import type { AgentPart, ChatItem } from "./chatmodel";
import { splitReviewBlocks } from "./chatverdict";

const reply = (over: Partial<LiveReply> = {}): LiveReply => ({
    turn: "t",
    step: 0,
    blocks: [{ index: 1, kind: "text", text: "Hello" }],
    done: false,
    at: 1000,
    ...over,
});

describe("streamsLiveReply", () => {
    it("is a Claude agent with a transcript", () => {
        expect(streamsLiveReply({ agent: "claude", transcriptPath: "/p/s.jsonl" })).toBe(true);
        expect(streamsLiveReply({ transcriptPath: "/p/s.jsonl" })).toBe(true);
        expect(streamsLiveReply({ agent: "pi", transcriptPath: "/p/s.jsonl" })).toBe(false);
        expect(streamsLiveReply({ agent: "claude" })).toBe(false);
    });
});

describe("parseLiveReply", () => {
    it("reads the mod's file", () => {
        const text = JSON.stringify({
            v: 1,
            turn: "turn-1",
            step: 2,
            blocks: [
                { index: 0, kind: "thinking", text: "Checking" },
                { index: 1, kind: "text", text: "Hi" },
                { index: 2, kind: "tool", text: "x" },
            ],
            done: true,
            at: 5,
        });
        expect(parseLiveReply(text)).toEqual({
            turn: "turn-1",
            step: 2,
            blocks: [
                { index: 0, kind: "thinking", text: "Checking" },
                { index: 1, kind: "text", text: "Hi" },
            ],
            done: true,
            at: 5,
        });
    });

    it("is null for no file, a half-written one or another shape", () => {
        expect(parseLiveReply("")).toBeNull();
        expect(parseLiveReply('{"blocks":[')).toBeNull();
        expect(parseLiveReply('{"at":1}')).toBeNull();
        expect(parseLiveReply("[]")).toBeNull();
    });
});

describe("liveDrawWait", () => {
    it("draws the first reply, a new turn, a new step and an ended reply at once", () => {
        expect(liveDrawWait(reply(), null, 0, 5000)).toBe(0);
        expect(liveDrawWait(reply({ turn: "t2" }), reply({ turn: "t1" }), 4990, 5000)).toBe(0);
        expect(liveDrawWait(reply({ step: 2 }), reply({ step: 1 }), 4990, 5000)).toBe(0);
        expect(liveDrawWait(reply({ done: true }), reply(), 4990, 5000)).toBe(0);
    });

    it("holds a change of the reply on screen until LIVE_DRAW_MS after that one was drawn", () => {
        expect(liveDrawWait(reply(), reply(), 5000, 5000)).toBe(LIVE_DRAW_MS);
        expect(liveDrawWait(reply(), reply(), 5000, 5040)).toBe(LIVE_DRAW_MS - 40);
        expect(liveDrawWait(reply(), reply(), 5000, 5000 + LIVE_DRAW_MS)).toBe(0);
        expect(liveDrawWait(reply(), reply(), 5000, 9000)).toBe(0);
    });
});

describe("liveFresh", () => {
    it("keeps a streaming reply until it has stood still LIVE_STALE_MS, a done one LIVE_LINGER_MS", () => {
        expect(liveFresh(reply(), 1000 + LIVE_STALE_MS - 1)).toBe(true);
        expect(liveFresh(reply(), 1000 + LIVE_STALE_MS)).toBe(false);
        expect(liveFresh(reply({ done: true }), 1000 + LIVE_LINGER_MS - 1)).toBe(true);
        expect(liveFresh(reply({ done: true }), 1000 + LIVE_LINGER_MS)).toBe(false);
        expect(liveExpiresAt(reply({ done: true }))).toBe(1000 + LIVE_LINGER_MS);
    });
});

describe("narratesThinking", () => {
    const L = (o: unknown) => JSON.stringify(o);
    it("reads the last assistant record that names its thinking display", () => {
        expect(
            narratesThinking([
                L({ type: "assistant", thinkingDisplay: "summarized" }),
                L({ type: "assistant", thinkingDisplay: "updates" }),
                L({ type: "user", message: { content: "hi" } }),
            ])
        ).toBe(true);
        expect(
            narratesThinking([
                L({ type: "assistant", thinkingDisplay: "updates" }),
                L({ type: "assistant", thinkingDisplay: "omitted" }),
            ])
        ).toBe(false);
    });

    it("is false when no record says", () => {
        expect(narratesThinking([])).toBe(false);
        expect(narratesThinking([L({ type: "assistant", message: {} }), '{"thinkingDisplay":']).valueOf()).toBe(false);
    });
});

describe("awaitsOwnMessage", () => {
    it("is true only for a plain message sent to an idle agent", () => {
        const base = { id: "1", text: "hi", sentAt: 0, seen: 0 };
        expect(awaitsOwnMessage([])).toBe(false);
        expect(awaitsOwnMessage([{ ...base, queued: true }])).toBe(false);
        expect(awaitsOwnMessage([{ ...base, kind: "panel" }])).toBe(false);
        expect(awaitsOwnMessage([{ ...base, queued: false }])).toBe(true);
        expect(awaitsOwnMessage([base])).toBe(true);
    });
});

describe("liveTurn", () => {
    const base = { id: "1", text: "hi", sentAt: 0, seen: 0 };
    it("follows the agent's state when nothing of yours is on its way", () => {
        expect(liveTurn("idle", [])).toEqual({ active: false, working: false });
        expect(liveTurn("working", [])).toEqual({ active: true, working: true });
        expect(liveTurn("asking", [])).toEqual({ active: true, working: false });
    });
    it("keeps the turn before a message sent to an idle agent over until the message lands", () => {
        expect(liveTurn("working", [base])).toEqual({ active: false, working: false });
    });
    it("leaves the turn live for a message queued while it works, or a command", () => {
        expect(liveTurn("working", [{ ...base, queued: true }])).toEqual({ active: true, working: true });
        expect(liveTurn("working", [{ ...base, kind: "panel" }])).toEqual({ active: true, working: true });
    });
});

describe("tidyLiveText", () => {
    it("leaves whole text alone", () => {
        expect(tidyLiveText("One ==two== three.\n\n```ts\nx\n```\nafter")).toBe(
            "One ==two== three.\n\n```ts\nx\n```\nafter"
        );
    });

    it("closes a code fence still open", () => {
        expect(tidyLiveText("Run this:\n```bash\nnpm test")).toBe("Run this:\n```bash\nnpm test\n```");
        expect(tidyLiveText("~~~\na\n")).toBe("~~~\na\n~~~");
    });

    it("leaves out an arc-visual block until it closes", () => {
        expect(tidyLiveText("Here it is:\n\n```arc-visual\n/Users/me/.arc/vis")).toBe("Here it is:");
    });

    it("leaves out an arc-pair or arc-judge block until it closes, and keeps a closed one", () => {
        expect(tidyLiveText("Checked.\n\n```arc-pair\nD1 lock it\nO2 the spl")).toBe("Checked.");
        expect(tidyLiveText("Looked.\n\n```arc-judge\nreopen D2: no")).toBe("Looked.");
        const closed = "Checked.\n\n```arc-pair\nD1 lock it\n```";
        expect(tidyLiveText(closed)).toBe(closed);
    });

    it("leaves out an arc-review block until it closes", () => {
        expect(tidyLiveText('The review is back.\n\n```arc-review\n{\n  "kind": "co')).toBe("The review is back.");
    });

    it("drops a mark still open on the last line, keeping its text", () => {
        expect(tidyLiveText("Done. ==The fix is in")).toBe("Done. The fix is in");
        expect(tidyLiveText("==a== and ==b")).toBe("==a== and b");
        expect(tidyLiveText("==a==\nplain")).toBe("==a==\nplain");
    });
});

describe("liveTexts", () => {
    const r = reply({
        blocks: [
            { index: 0, kind: "thinking", text: "Checking the watcher" },
            { index: 1, kind: "text", text: "  " },
            { index: 2, kind: "text", text: "Done" },
        ],
    });
    it("draws text blocks, and thinking ones only where the session narrates in them", () => {
        expect(liveTexts(r, false)).toEqual(["Done"]);
        expect(liveTexts(r, true)).toEqual(["Checking the watcher", "Done"]);
        expect(liveTexts(null, true)).toEqual([]);
    });
});

describe("withLiveReply", () => {
    const you: ChatItem = { kind: "you", key: "you:0", text: "fix it" };
    const agent: ChatItem = {
        kind: "agent",
        key: "agent:1",
        parts: [{ kind: "prose", text: "Looking at ==the watcher== now.", uuid: "u1" }],
    };

    it("adds the texts the transcript does not hold to the last agent group", () => {
        const out = withLiveReply([you, agent], ["Looking at ==the watcher== now.", "Found it:\n```ts\nconst x"], 3);
        expect(out[1]).toEqual({
            kind: "agent",
            key: "agent:1",
            parts: [
                { kind: "prose", text: "Looking at ==the watcher== now.", uuid: "u1" },
                { kind: "prose", text: "Found it:\n```ts\nconst x\n```", live: true },
            ],
        });
    });

    it("counts a text as held whatever its marks and whitespace", () => {
        const stored: ChatItem = {
            kind: "agent",
            key: "agent:1",
            parts: [{ kind: "prose", text: "Looking at the watcher now.\n" }],
        };
        const items = [you, stored];
        expect(withLiveReply(items, ["Looking at ==the watcher==  now."], 3)).toBe(items);
    });

    describe("a reply the transcript cut around an arc-review block", () => {
        const block = ["```arc-review", '{"kind": "plan", "pass": true, "reviewer": "plan review"}', "```"].join("\n");
        const reply = ["The plan review is back.", "", block, "", "I will start Task 1."].join("\n");
        const pieces = splitReviewBlocks(reply);
        const asParts = (keep: typeof pieces): AgentPart[] =>
            keep.map((p) =>
                p.kind === "prose"
                    ? { kind: "prose", text: p.text }
                    : { kind: "verdict", key: "verdict:1", verdict: p.verdict }
            );

        it("is held once its prose pieces and its verdict are stored", () => {
            expect(pieces.map((p) => p.kind)).toEqual(["prose", "verdict", "prose"]);
            const items: ChatItem[] = [you, { kind: "agent", key: "agent:1", parts: asParts(pieces) }];
            expect(withLiveReply(items, [reply], 3)).toBe(items);
        });

        it("draws a closed block as its card before the transcript holds it, keyed as the transcript's will be", () => {
            const out = withLiveReply([you], [reply], 1);
            expect(out[1].kind === "agent" && out[1].parts).toMatchObject([
                { kind: "prose", text: "The plan review is back.", live: true },
                { kind: "verdict", key: "verdict:1", verdict: { kind: "plan", pass: true }, live: true },
                { kind: "prose", text: "I will start Task 1.", live: true },
            ]);
        });

        it("draws only the words before a block still being written", () => {
            const out = withLiveReply([you], [reply.slice(0, reply.indexOf('"pass"'))], 1);
            expect(out[1].kind === "agent" && out[1].parts).toEqual([
                { kind: "prose", text: "The plan review is back.", live: true },
            ]);
        });

        it("leaves a closed block that does not parse as code", () => {
            const broken = "Look:\n\n```arc-review\n{ not json\n```";
            const out = withLiveReply([you], [broken], 1);
            expect(out[1].kind === "agent" && out[1].parts).toEqual([{ kind: "prose", text: broken, live: true }]);
        });

        it("still draws while the transcript holds only part of it", () => {
            const items: ChatItem[] = [you, { kind: "agent", key: "agent:1", parts: asParts(pieces.slice(0, 2)) }];
            const out = withLiveReply(items, [reply], 3);
            expect(out).not.toBe(items);
            expect(out[1].kind === "agent" && out[1].parts.at(-1)).toMatchObject({ kind: "prose", live: true });
        });
    });

    it("counts a text as held by the reply before the message you sent while it lingered", () => {
        // the reply is done (or about to be) and stored, you send the next message, and it lands in the transcript
        // before the live file moves on to the next turn: the live copy is that last reply's, not a new one
        const next: ChatItem = { kind: "you", key: "you:2", text: "and the other one?" };
        const items = [you, agent, next];
        expect(withLiveReply(items, ["Looking at ==the watcher== now."], 3)).toBe(items);
    });

    it("still draws a new reply after your message when the reply before holds other text", () => {
        const next: ChatItem = { kind: "you", key: "you:2", text: "and the other one?" };
        expect(withLiveReply([you, agent, next], ["The other one is fine."], 3)).toEqual([
            you,
            agent,
            next,
            { kind: "agent", key: "agent:3", parts: [{ kind: "prose", text: "The other one is fine.", live: true }] },
        ]);
    });

    it("opens a group of its own after your message, keyed as the transcript's will be", () => {
        expect(withLiveReply([you], ["Hi"], 1)).toEqual([
            you,
            { kind: "agent", key: "agent:1", parts: [{ kind: "prose", text: "Hi", live: true }] },
        ]);
    });

    it("returns the items as they were with nothing to add", () => {
        const items = [you];
        expect(withLiveReply(items, [], 1)).toBe(items);
    });
});

describe("nextWorkingHold", () => {
    it("holds the line when working goes while a queued message is up or just taken", () => {
        expect(nextWorkingHold("Working", null, true, null, 1000)).toEqual({
            line: "Working",
            until: 1000 + WORKING_HOLD_MS,
        });
    });
    it("lets the line go when nothing was queued", () => {
        expect(nextWorkingHold("Working", null, false, null, 1000)).toBeNull();
    });
    it("keeps a hold until its time, then drops it", () => {
        const hold = { line: "Working", until: 5000 };
        expect(nextWorkingHold(null, null, false, hold, 4999)).toBe(hold);
        expect(nextWorkingHold(null, null, true, hold, 5000)).toBeNull();
    });
    it("ends the hold once the agent works again", () => {
        expect(nextWorkingHold(null, "Working", true, { line: "Working", until: 5000 }, 2000)).toBeNull();
    });
    it("never starts a hold without a line going out", () => {
        expect(nextWorkingHold(null, null, true, null, 1000)).toBeNull();
    });
});
