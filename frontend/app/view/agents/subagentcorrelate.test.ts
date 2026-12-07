import { describe, expect, it } from "vitest";
import { correlateSubagents } from "./subagentcorrelate";
import type { SubagentSpawn } from "./transcriptprojection";

const spawn = (over: Partial<SubagentSpawn>): SubagentSpawn => ({
    toolUseId: "t",
    subagentType: "Explore",
    prompt: "look at X",
    done: false,
    failed: false,
    ...over,
});
const file = (over: Partial<SubagentFileInfo>): SubagentFileInfo => ({
    agentid: "a1",
    transcriptpath: "/p/agent-a1.jsonl",
    firstprompt: "look at X",
    startedatms: 1,
    lastwritems: 0,
    done: false,
    ...over,
});

describe("correlateSubagents", () => {
    it("takes type + success state from a matched, completed spawn", () => {
        const out = correlateSubagents([spawn({ done: true })], [file({})]);
        expect(out).toEqual([
            {
                id: "a1",
                type: "Explore",
                agentType: "Explore",
                state: "success",
                transcriptPath: "/p/agent-a1.jsonl",
                startedAtMs: 1,
                toolUseId: "t",
            },
        ]);
    });

    it("carries the matched spawn's tool-use id, so a call finds the subagent it started", () => {
        const spawns = [spawn({ toolUseId: "toolu_a", prompt: "P1" }), spawn({ toolUseId: "toolu_b", prompt: "P2" })];
        const files = [file({ agentid: "f2", firstprompt: "P2" }), file({ agentid: "f1", firstprompt: "P1" })];
        expect(correlateSubagents(spawns, files).map((s) => [s.id, s.toolUseId])).toEqual([
            ["f2", "toolu_b"],
            ["f1", "toolu_a"],
        ]);
    });

    it("leaves the tool-use id out of a file no spawn matched", () => {
        const out = correlateSubagents([spawn({ prompt: "P1" })], [file({ firstprompt: "orphan" })]);
        expect(out[0]).not.toHaveProperty("toolUseId");
    });

    it("carries whether the spawn went to the background", () => {
        expect(correlateSubagents([spawn({ async: true })], [file({})])[0].async).toBe(true);
        expect(correlateSubagents([spawn({})], [file({})])[0].async).toBeUndefined();
        // an unmatched file has no spawn to say so
        expect(correlateSubagents([], [file({})])[0].async).toBeUndefined();
    });

    it("carries the file's last write, and none when the server gave none", () => {
        expect(correlateSubagents([], [file({ lastwritems: 700 })])[0].lastWriteMs).toBe(700);
        expect(correlateSubagents([], [file({})])[0]).not.toHaveProperty("lastWriteMs");
    });

    it("starts at the spawn's timestamp, else at the file's own start", () => {
        expect(correlateSubagents([spawn({ startMs: 500 })], [file({ startedatms: 900 })])[0].startedAtMs).toBe(500);
        expect(correlateSubagents([], [file({ startedatms: 900 })])[0].startedAtMs).toBe(900);
        expect(correlateSubagents([], [file({ startedatms: 0 })])[0].startedAtMs).toBeUndefined();
    });

    it("maps an errored spawn to failure", () => {
        const out = correlateSubagents([spawn({ done: true, failed: true })], [file({})]);
        expect(out[0].state).toBe("failure");
    });

    it("maps a matched running spawn to working", () => {
        expect(correlateSubagents([spawn({ done: false })], [file({})])[0].state).toBe("working");
    });

    it("takes a background agent's state from its file: the parent only saw the launch receipt", () => {
        expect(correlateSubagents([spawn({ async: true })], [file({ done: false })])[0].state).toBe("working");
        expect(correlateSubagents([spawn({ async: true })], [file({ done: true })])[0].state).toBe("done");
    });

    it("ends a background agent at its notification: completed is success, failed is failure, whatever its file says", () => {
        const done = (over: Partial<SubagentSpawn>) => spawn({ async: true, done: true, ...over });
        for (const fileDone of [false, true]) {
            expect(correlateSubagents([done({})], [file({ done: fileDone })])[0].state).toBe("success");
            expect(correlateSubagents([done({ failed: true })], [file({ done: fileDone })])[0].state).toBe("failure");
        }
    });

    it("maps an unmatched, unfinished file to working", () => {
        expect(correlateSubagents([], [file({ firstprompt: "orphan", done: false })])[0].state).toBe("working");
    });

    it("ends a file at its parent's notification, matched to a background spawn or not: completed is success, failed is failure, killed and stopped are stopped", () => {
        for (const spawns of [[], [spawn({ async: true })]]) {
            const firstprompt = spawns.length > 0 ? "look at X" : "orphan";
            const stateOf = (endstatus: string) =>
                correlateSubagents(spawns, [file({ firstprompt, done: true, endstatus })])[0].state;
            expect(stateOf("completed")).toBe("success");
            expect(stateOf("failed")).toBe("failure");
            expect(stateOf("killed")).toBe("stopped");
            expect(stateOf("stopped")).toBe("stopped");
        }
        // a foreground spawn's tool_result stays the authority
        expect(correlateSubagents([spawn({ done: true })], [file({ done: true, endstatus: "stopped" })])[0].state).toBe(
            "success"
        );
    });

    it("maps an unmatched, terminated file to the neutral done state", () => {
        expect(correlateSubagents([], [file({ firstprompt: "orphan", done: true })])[0].state).toBe("done");
    });

    it("matches on normalized whitespace", () => {
        const out = correlateSubagents([spawn({ prompt: "look   at\nX", done: true })], [file({ firstprompt: "look at X" })]);
        expect(out[0].type).toBe("Explore");
    });

    it("pairs parallel same-type spawns 1:1 in file order", () => {
        const spawns = [spawn({ toolUseId: "a", prompt: "P1", done: true }), spawn({ toolUseId: "b", prompt: "P2", done: true, failed: true })];
        const files = [file({ agentid: "f1", firstprompt: "P1" }), file({ agentid: "f2", firstprompt: "P2" })];
        const out = correlateSubagents(spawns, files);
        expect(out.map((s) => [s.id, s.state])).toEqual([["f1", "success"], ["f2", "failure"]]);
    });

    it("falls back to the prompt's first line when no spawn matches", () => {
        const out = correlateSubagents([], [file({ firstprompt: "Investigate the crash\nmore detail" })]);
        expect(out[0].type).toBe("Investigate the crash");
    });

    it("takes the model from the child's own file, matched or not", () => {
        expect(correlateSubagents([spawn({})], [file({ model: "claude-opus-5-5" })])[0].model).toBe("claude-opus-5-5");
        expect(correlateSubagents([], [file({ firstprompt: "orphan", model: "claude-haiku-4-5" })])[0].model).toBe(
            "claude-haiku-4-5"
        );
        expect(correlateSubagents([spawn({})], [file({})])[0].model).toBeUndefined();
    });
});

describe("correlateSubagents: the file's meta", () => {
    it("joins a file to the spawn its meta names, over a prompt that matches another", () => {
        const spawns = [spawn({ toolUseId: "toolu_a", prompt: "P1" }), spawn({ toolUseId: "toolu_b", prompt: "P2" })];
        // the file's prompt is P1's, but its meta says toolu_b
        const out = correlateSubagents(spawns, [file({ firstprompt: "P1", tooluseid: "toolu_b" })]);
        expect(out[0].toolUseId).toBe("toolu_b");
    });

    it("does not match a claimed spawn again by prompt", () => {
        const spawns = [spawn({ toolUseId: "toolu_a", prompt: "same" })];
        const files = [
            file({ agentid: "meta", firstprompt: "other words", tooluseid: "toolu_a" }),
            file({ agentid: "bare", firstprompt: "same" }),
        ];
        const out = correlateSubagents(spawns, files);
        expect(out[0].toolUseId).toBe("toolu_a");
        // the bare file's only candidate was claimed, so it is an orphan: no call, a prompt label
        expect(out[1]).not.toHaveProperty("toolUseId");
        expect(out[1].type).toBe("same");
    });

    it("keeps the claim whatever the file order, and still pairs unclaimed same-prompt spawns 1:1", () => {
        const spawns = [
            spawn({ toolUseId: "a", prompt: "same", done: true }),
            spawn({ toolUseId: "b", prompt: "same", done: true, failed: true }),
        ];
        const files = [
            file({ agentid: "f1", firstprompt: "same" }),
            file({ agentid: "f2", firstprompt: "same", tooluseid: "a" }),
        ];
        const out = correlateSubagents(spawns, files);
        expect(out.map((s) => [s.id, s.toolUseId, s.state])).toEqual([
            ["f1", "b", "failure"],
            ["f2", "a", "success"],
        ]);
    });

    it("falls back to prompt match for a file with no meta", () => {
        const out = correlateSubagents([spawn({ toolUseId: "toolu_a", prompt: "P1" })], [file({ firstprompt: "P1" })]);
        expect(out[0].toolUseId).toBe("toolu_a");
    });

    it("gives a file whose meta names a spawn out of the window no spawn, but keeps the call it names", () => {
        // a spawn with the same prompt is no stand-in: it belongs to another file
        const out = correlateSubagents(
            [spawn({ toolUseId: "other", prompt: "look at X", done: true })],
            [file({ tooluseid: "toolu_gone", agenttype: "general-purpose" })]
        );
        expect(out[0]).toMatchObject({ toolUseId: "toolu_gone", type: "general-purpose", state: "working" });
    });

    it("sets async from the spawn or from the meta's background", () => {
        expect(correlateSubagents([], [file({ background: true })])[0].async).toBe(true);
        expect(correlateSubagents([spawn({ async: true })], [file({})])[0].async).toBe(true);
        expect(correlateSubagents([spawn({})], [file({ background: false })])[0].async).toBeUndefined();
    });

    it("types a child by its spawn, else its meta's agent type, else its prompt", () => {
        const typeOf = (spawns: SubagentSpawn[], f: Partial<SubagentFileInfo>) =>
            correlateSubagents(spawns, [file(f)])[0];
        expect(typeOf([spawn({ subagentType: "Explore" })], { agenttype: "general-purpose" })).toMatchObject({
            type: "Explore",
            agentType: "Explore",
        });
        expect(typeOf([], { agenttype: "general-purpose" })).toMatchObject({
            type: "general-purpose",
            agentType: "general-purpose",
        });
        // a spawn with no subagent_type falls to the meta
        expect(typeOf([spawn({ subagentType: "" })], { agenttype: "Plan" })).toMatchObject({
            type: "Plan",
            agentType: "Plan",
        });
        // neither: the tree's prompt label, and no agent type to head a step with
        const bare = typeOf([], { firstprompt: "Investigate the crash" });
        expect(bare.type).toBe("Investigate the crash");
        expect(bare).not.toHaveProperty("agentType");
    });

    it("copies the description, the end time and the tool count, and none when the server gave none", () => {
        const out = correlateSubagents(
            [],
            [file({ description: "Find the parser", endedatms: 900, toolcount: 14, done: true })]
        );
        expect(out[0]).toMatchObject({ description: "Find the parser", endedAtMs: 900, toolCount: 14 });
        // a count of zero is a count
        expect(correlateSubagents([], [file({ toolcount: 0 })])[0].toolCount).toBe(0);
        const bare = correlateSubagents([], [file({})])[0];
        expect(bare).not.toHaveProperty("description");
        expect(bare).not.toHaveProperty("endedAtMs");
        expect(bare).not.toHaveProperty("toolCount");
    });

    it("carries a working child's live call as the step its transcript would draw, and drops it once it stops working", () => {
        const currentcall = { name: "Grep", input: { pattern: "parsePlan" }, startedatms: 5_000 };
        const working = correlateSubagents([], [file({ currentcall })])[0];
        expect(working.currentCall).toMatchObject({
            kind: "action",
            verb: "grep",
            target: "parsePlan",
            startedAt: 5_000,
        });
        // a result the parent has: its child has stopped working whatever the file still carries
        const ended = correlateSubagents([spawn({ done: true })], [file({ currentcall })])[0];
        expect(ended.state).toBe("success");
        expect(ended).not.toHaveProperty("currentCall");
        expect(correlateSubagents([], [file({})])[0]).not.toHaveProperty("currentCall");
    });
});

// the spec's precedence, one row at a time: a stopped file, then the spawn's result or notification and the parent's
// EndStatus, then a finished file, then the parent's end, else working
describe("correlateSubagents: the outcome precedence", () => {
    const stateOf = (spawns: SubagentSpawn[], f: Partial<SubagentFileInfo>, parentEnded = false) =>
        correlateSubagents(spawns, [file(f)], { parentEnded })[0].state;

    it("row 1: a stopped file is stopped, whatever else says", () => {
        expect(stateOf([], { stopped: true, done: true })).toBe("stopped");
        expect(stateOf([spawn({ done: true })], { stopped: true, done: true })).toBe("stopped");
        expect(
            stateOf([spawn({ async: true, done: true })], { stopped: true, done: true, endstatus: "completed" })
        ).toBe("stopped");
    });

    it("row 2: a spawn's result or notification gives success, failure or stopped, over a file that still works", () => {
        expect(stateOf([spawn({ done: true })], {})).toBe("success");
        expect(stateOf([spawn({ done: true, failed: true })], {})).toBe("failure");
        expect(stateOf([spawn({ async: true, done: true })], {}, true)).toBe("success");
        expect(stateOf([spawn({ async: true, done: true, failed: true })], {})).toBe("failure");
        // a background spawn whose in-window notice said killed or stopped
        expect(stateOf([spawn({ async: true, done: true, stopped: true })], { done: true })).toBe("stopped");
        expect(stateOf([spawn({ async: true, done: true, stopped: true })], {}, true)).toBe("stopped");
    });

    it("row 2: the parent's EndStatus is next: completed success, failed failure, killed and stopped stopped", () => {
        const ended = (endstatus: string, spawns: SubagentSpawn[] = []) => stateOf(spawns, { done: true, endstatus });
        for (const spawns of [[], [spawn({ async: true })]]) {
            expect(ended("completed", spawns)).toBe("success");
            expect(ended("failed", spawns)).toBe("failure");
            expect(ended("killed", spawns)).toBe("stopped");
            expect(ended("stopped", spawns)).toBe("stopped");
        }
        // and a spawn's own result outranks it
        expect(ended("killed", [spawn({ done: true })])).toBe("success");
        expect(ended("completed", [spawn({ async: true, done: true, failed: true })])).toBe("failure");
    });

    it("row 3: a finished file is done, with no result yet from the parent, foreground spawn or none", () => {
        expect(stateOf([], { done: true })).toBe("done");
        expect(stateOf([spawn({})], { done: true })).toBe("done");
        expect(stateOf([spawn({ async: true })], { done: true })).toBe("done");
        // done outranks the parent's end
        expect(stateOf([spawn({})], { done: true }, true)).toBe("done");
    });

    it("row 4: an unfinished child of an ended parent is stopped", () => {
        expect(stateOf([], {}, true)).toBe("stopped");
        expect(stateOf([spawn({})], {}, true)).toBe("stopped");
        expect(stateOf([spawn({ async: true })], {}, true)).toBe("stopped");
    });

    it("row 5: anything else works", () => {
        expect(stateOf([], {})).toBe("working");
        expect(stateOf([spawn({})], {})).toBe("working");
        expect(stateOf([spawn({ async: true })], {})).toBe("working");
        expect(correlateSubagents([spawn({})], [file({})], {})[0].state).toBe("working");
        expect(correlateSubagents([spawn({})], [file({})])[0].state).toBe("working");
    });
});
