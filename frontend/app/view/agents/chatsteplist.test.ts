// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { ChatItem } from "./chatmodel";
import {
    agentNow,
    lastStepsOf,
    parseSteps,
    placeStepLists,
    shownState,
    stepBlocksOf,
    stepKeys,
    stepNote,
    stepsKey,
    stepsPartKey,
    withoutFences,
} from "./chatsteplist";

const block = (...lines: string[]) => ["```arc-steps", ...lines, "```"].join("\n");

const you = (n: number): ChatItem => ({ kind: "you", key: `you:${n}`, text: "do it" });
const agent = (n: number, ...texts: string[]): ChatItem => ({
    kind: "agent",
    key: `agent:${n}`,
    parts: texts.map((text) => ({ kind: "prose", text })),
});
const marker = (n: number): ChatItem => ({
    kind: "marker",
    key: `marker:${n}`,
    item: { kind: "compaction", index: n } as any,
});

describe("parseSteps", () => {
    it("reads each marker as its state and keeps the order", () => {
        expect(parseSteps("[x] Look\n[>] Find\n[ ] Propose")).toEqual([
            { text: "Look", state: "done" },
            { text: "Find", state: "working" },
            { text: "Propose", state: "pending" },
        ]);
    });

    it("skips a line that does not parse and trims the text", () => {
        expect(parseSteps("Steps:\n[x]   Look  \n[link](url)\n- bullet\n[ ]\n\n[>] Find\r\n")).toEqual([
            { text: "Look", state: "done" },
            { text: "Find", state: "working" },
        ]);
    });

    it("reads a step written as a Markdown task list item, past its bullet or number", () => {
        expect(parseSteps("- [x] Look\n* [>] Find\n+ [ ] Fix\n1. [ ] Test\n2) [ ] Ship")).toEqual([
            { text: "Look", state: "done" },
            { text: "Find", state: "working" },
            { text: "Fix", state: "pending" },
            { text: "Test", state: "pending" },
            { text: "Ship", state: "pending" },
        ]);
        // a bullet with no space before the marker is not one
        expect(parseSteps("-[ ] tight")).toEqual([]);
    });

    it("reads a blocked and a skipped step, with the reason after the last ` | ` when there is one", () => {
        expect(parseSteps("[!] Send | the session is closed\n[!] Ask\n[-] Pack | not needed\n[-] Zip")).toEqual([
            { text: "Send", state: "blocked", note: "the session is closed" },
            { text: "Ask", state: "blocked" },
            { text: "Pack", state: "skipped", note: "not needed" },
            { text: "Zip", state: "skipped" },
        ]);
        expect(parseSteps("[!] Run a | b | no shell")[0]).toEqual({
            text: "Run a | b",
            state: "blocked",
            note: "no shell",
        });
        // an empty reason is none, and a ` | ` in a step of another state is its own text
        expect(parseSteps("[!] Send |")).toEqual([{ text: "Send |", state: "blocked" }]);
        expect(parseSteps("[ ] Run a | b")).toEqual([{ text: "Run a | b", state: "pending" }]);
    });

    it("keeps a step whose marker it does not know, as not started, and reads [/] and [~] as in progress", () => {
        expect(parseSteps("[?] A\n[] B\n[/] C\n[~] D")).toEqual([
            { text: "A", state: "pending" },
            { text: "B", state: "pending" },
            { text: "C", state: "working" },
            { text: "D", state: "working" },
        ]);
    });

    it("is empty when no line parses", () => {
        expect(parseSteps("just text\n")).toEqual([]);
        expect(parseSteps("")).toEqual([]);
    });
});

describe("stepsKey", () => {
    it("is the same for the same steps in the same states, and differs otherwise", () => {
        const a = parseSteps("[x] A\n[>] B");
        expect(stepsKey(a)).toBe(stepsKey(parseSteps("  [X] A\n[>] B  \nnoise")));
        expect(stepsKey(a)).not.toBe(stepsKey(parseSteps("[x] A\n[x] B")));
        expect(stepsKey(parseSteps("[!] A | x"))).not.toBe(stepsKey(parseSteps("[!] A | y")));
    });
});

describe("stepBlocksOf", () => {
    it("finds every top-level arc-steps fence, in order", () => {
        const text = `Plan:\n\n${block("[ ] A")}\n\nThen\n\n${block("[x] A")}\n`;
        expect(stepBlocksOf(text)).toEqual(["[ ] A", "[x] A"]);
    });

    it("skips other fences and a block quoted inside a longer fence", () => {
        const text = [
            "```ts",
            "```arc-steps",
            "```",
            "",
            "````",
            block("[ ] quoted"),
            "````",
            "~~~arc-steps",
            "[x] tilde",
            "~~~",
        ].join("\n");
        expect(stepBlocksOf(text)).toEqual(["[x] tilde"]);
    });

    it("counts a block left open, as one still being written", () => {
        expect(stepBlocksOf("```arc-steps\n[x] A\n[>] B")).toEqual(["[x] A\n[>] B"]);
    });

    it("finds nothing in a reply without the word", () => {
        expect(stepBlocksOf("```ts\nconst x = 1\n```")).toEqual([]);
    });
});

describe("lastStepsOf", () => {
    it("is the last block that lists a step, skipping an empty one after it", () => {
        expect(lastStepsOf(`${block("[ ] A")}\n${block("[x] A")}\n${block("nothing")}`)).toEqual([
            { text: "A", state: "done" },
        ]);
    });

    it("is null without a block that lists a step", () => {
        expect(lastStepsOf("no blocks")).toBeNull();
        expect(lastStepsOf(block("nothing"))).toBeNull();
    });
});

describe("placeStepLists", () => {
    it("draws a turn's list at its first block, showing its last, and hides the later blocks", () => {
        const items = [
            you(0),
            agent(1, `Start\n${block("[>] A", "[ ] B")}`, "between"),
            marker(5),
            agent(6, block("[x] A", "[>] B")),
        ];
        const out = placeStepLists(items, "working");
        expect(out.get(stepsPartKey("agent:1", 0))).toEqual({
            anchor: "[>] A\n[ ] B",
            steps: [
                { text: "A", state: "done" },
                { text: "B", state: "working" },
            ],
            phase: "live",
        });
        // a part with no block is not in the map; the later block's part draws nothing
        expect(out.has(stepsPartKey("agent:1", 1))).toBe(false);
        expect(out.get(stepsPartKey("agent:6", 0))).toBeNull();
    });

    it("keeps an earlier turn's list as it last was, and over, once you send another message", () => {
        const items = [you(0), agent(1, block("[x] A", "[>] B")), you(2), agent(3, block("[>] C"))];
        const out = placeStepLists(items, "working");
        expect(out.get(stepsPartKey("agent:1", 0))?.phase).toBe("over");
        expect(out.get(stepsPartKey("agent:3", 0))).toMatchObject({ anchor: "[>] C", phase: "live" });
    });

    it("ends the last turn's list when your message comes after it, before the agent writes a new one", () => {
        const out = placeStepLists([you(0), agent(1, block("[>] A")), you(2)], "working");
        expect(out.get(stepsPartKey("agent:1", 0))?.phase).toBe("over");
    });

    it("a prompt arcterm typed starts a turn, a /btw does not", () => {
        const sent: ChatItem = { kind: "sent", key: "sent:2", from: "run", header: "h", lines: [] };
        const btw: ChatItem = { kind: "you", key: "you:2", command: "/btw why", btw: { text: "because" } as any };
        expect(placeStepLists([agent(1, block("[>] A")), sent], "working").get("agent:1#0")?.phase).toBe("over");
        expect(placeStepLists([agent(1, block("[>] A")), btw], "working").get("agent:1#0")?.phase).toBe("live");
    });

    it("a link to a side chat starts no turn, so a /btw typed mid-turn leaves the turn's list live", () => {
        const link: ChatItem = {
            kind: "you",
            key: "you:btw:c1",
            command: "/btw why",
            sideChat: { chatId: "c1", question: "why" },
        };
        expect(placeStepLists([agent(1, block("[>] A")), link], "working").get("agent:1#0")?.phase).toBe("live");
        // a reply after the link is still the same turn: its blocks join the list the turn already has
        const out = placeStepLists([agent(1, block("[>] A")), link, agent(2, block("[>] A\n[ ] B"))], "working");
        expect(out.get("agent:2#0")).toBeNull();
    });

    it("reads the agent's state into the last turn's phase", () => {
        const items = [you(0), agent(1, block("[>] A"))];
        expect(placeStepLists(items, "waiting").get("agent:1#0")?.phase).toBe("waiting");
        expect(placeStepLists(items, "idle").get("agent:1#0")?.phase).toBe("over");
        expect(placeStepLists(items, "background").get("agent:1#0")?.phase).toBe("background");
    });

    it("leaves an earlier turn over while the last one waits on its background work", () => {
        const items = [you(0), agent(1, block("[>] A")), you(2), agent(3, block("[>] B"))];
        const out = placeStepLists(items, "background");
        expect(out.get("agent:1#0")?.phase).toBe("over");
        expect(out.get("agent:3#0")?.phase).toBe("background");
    });

    it("skips a block that lists no step, so the next valid one anchors the list", () => {
        const items = [you(0), agent(1, block("nothing"), block("[ ] A"))];
        const out = placeStepLists(items, "working");
        expect(out.has("agent:1#0")).toBe(false);
        expect(out.get("agent:1#1")?.anchor).toBe("[ ] A");
    });

    it("anchors the list in the first part when two blocks share it", () => {
        const items = [you(0), agent(1, `${block("[ ] A")}\n${block("[x] A")}`)];
        const out = placeStepLists(items, "idle");
        expect(out.get("agent:1#0")).toEqual({ anchor: "[ ] A", steps: [{ text: "A", state: "done" }], phase: "over" });
    });
});

describe("agentNow", () => {
    const idle = { working: false, active: false, exited: false, background: null };
    it("reads an idle agent with work still running as on its background work, whichever kind", () => {
        expect(agentNow(idle)).toBe("idle");
        expect(agentNow({ ...idle, background: "working" })).toBe("background");
        expect(agentNow({ ...idle, background: "waiting" })).toBe("background");
    });
    it("puts the turn under way and a question to you first", () => {
        expect(agentNow({ ...idle, working: true, active: true, background: "working" })).toBe("working");
        expect(agentNow({ ...idle, active: true, background: "working" })).toBe("waiting");
    });
    it("reads no background work of an agent that exited: nothing wakes it", () => {
        expect(agentNow({ ...idle, exited: true, background: "working" })).toBe("idle");
    });
});

describe("shownState", () => {
    it("says a [>] step waits while the turn's background work runs, and leaves the rest", () => {
        expect(shownState("working", "background")).toBe("background");
        expect(shownState("pending", "background")).toBe("pending");
        expect(shownState("blocked", "background")).toBe("blocked");
        expect(shownState("done", "background")).toBe("done");
    });
    it("draws a [>] step of a turn that is over as not finished, and leaves the rest", () => {
        expect(shownState("working", "over")).toBe("unfinished");
        expect(shownState("pending", "over")).toBe("pending");
        expect(shownState("blocked", "over")).toBe("blocked");
        expect(shownState("skipped", "over")).toBe("skipped");
        expect(shownState("working", "waiting")).toBe("working");
        expect(shownState("working", "live")).toBe("working");
        expect(shownState("done", "over")).toBe("done");
    });
});

describe("stepNote", () => {
    it("says why a step is blocked or skipped; a blocked step with no reason still says so", () => {
        expect(parseSteps("[!] A | offline\n[!] B\n[-] C | not needed\n[-] D\n[x] E").map(stepNote)).toEqual([
            "Blocked: offline",
            "Blocked",
            "Skipped: not needed",
            null,
            null,
        ]);
    });
});

describe("stepKeys", () => {
    it("keys a step by its text, counting a repeat", () => {
        const keys = stepKeys(parseSteps("[x] A\n[ ] B\n[ ] A"));
        expect(keys[0]).toBe("A");
        expect(keys[1]).toBe("B");
        expect(new Set(keys).size).toBe(3);
    });
});

describe("withoutFences", () => {
    const F = "```";
    it("cuts the named fences and the blank lines they leave", () => {
        const text = `Done.\n\n${F}arc-pair\nD1 a\nO2 b\n${F}\n\nNext step.`;
        expect(withoutFences(text, ["arc-pair"])).toBe("Done.\n\nNext step.");
    });
    it("cuts a fence left open to the end", () => {
        expect(withoutFences(`Done.\n\n${F}arc-pair\nD1 a`, ["arc-pair"])).toBe("Done.");
    });
    it("keeps other fences and a named one quoted inside a longer fence", () => {
        const text = `x\n${F}ts\nconst a = 1;\n${F}\n\`\`\`\`md\n${F}arc-pair\nD1 a\n${F}\n\`\`\`\`\ny`;
        expect(withoutFences(text, ["arc-pair"])).toBe(text);
    });
    it("returns the text untouched when no language is in it", () => {
        expect(withoutFences("  plain\n", ["arc-pair"])).toBe("  plain\n");
    });
});
