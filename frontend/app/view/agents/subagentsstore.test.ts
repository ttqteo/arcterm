// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    backgroundTasksByIdAtom,
    dropSubagents,
    focusSubagentAtom,
    openSubagent,
    PARENT_TAIL_LINES,
    pollListing,
    refreshSubagents,
    scheduleSubagents,
    setSubagentReadOpts,
    subagentsByIdAtom,
} from "./subagentsstore";

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        GetSubagentsCommand: vi.fn(async () => ({ subagents: [] })),
        GetAgentTranscriptCommand: vi.fn(async () => ({ lines: [] })),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

const file = (over: Partial<SubagentFileInfo> = {}): SubagentFileInfo => ({
    agentid: "c1",
    transcriptpath: "/t/agent-c1.jsonl",
    firstprompt: "look at X",
    startedatms: 1,
    lastwritems: 0,
    done: false,
    ...over,
});
const listing = (...subagents: SubagentFileInfo[]) => ({ subagents });
const subsOf = (id: string) => globalStore.get(subagentsByIdAtom)[id];

beforeEach(() => {
    vi.mocked(RpcApi.GetSubagentsCommand).mockClear();
    vi.mocked(RpcApi.GetAgentTranscriptCommand).mockClear();
});

describe("refreshSubagents", () => {
    it("reads 2000 parent lines, so a chatty Monitor's spawn stays in the tail while it runs", async () => {
        await refreshSubagents("parent", "/t/parent.jsonl");
        expect(PARENT_TAIL_LINES).toBe(2000);
        expect(RpcApi.GetAgentTranscriptCommand).toHaveBeenCalledWith(
            {},
            { path: "/t/parent.jsonl", maxlines: PARENT_TAIL_LINES, tasksdir: true, brief: true }
        );
    });

    it("gives a running Monitor the output file in the tasks folder the read names", async () => {
        const lines = [
            {
                type: "assistant",
                message: {
                    content: [{ type: "tool_use", id: "m1", name: "Monitor", input: { command: "tail -f a" } }],
                },
            },
            {
                type: "user",
                message: {
                    content: [
                        {
                            type: "tool_result",
                            tool_use_id: "m1",
                            content: "Monitor started (task bm1, expires in 30m)",
                        },
                    ],
                },
            },
        ].map((r) => JSON.stringify(r));
        vi.mocked(RpcApi.GetAgentTranscriptCommand).mockResolvedValueOnce({
            lines,
            start: 0,
            total: lines.length,
            end: 0,
            tasksdir: "C:\\T\\claude\\p\\s\\tasks",
        });
        await refreshSubagents("mon", "/t/mon.jsonl");
        expect(globalStore.get(backgroundTasksByIdAtom).mon?.[0]?.outputFile).toBe(
            "C:\\T\\claude\\p\\s\\tasks\\bm1.output"
        );
    });
});

// Read options live in the store, per parent, so every read of that parent uses them whoever starts it.
describe("a parent's read options", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("asks a bare refresh for counts, with the long timeout a first counted read needs", async () => {
        setSubagentReadOpts("opts-counted", { counts: true });
        await refreshSubagents("opts-counted", "/t/p.jsonl");
        // a call with no timeout gets the 5 s default, and the catch would clear the list and retry the same slow read
        expect(RpcApi.GetSubagentsCommand).toHaveBeenCalledWith(
            {},
            { path: "/t/p.jsonl", counts: true },
            { timeout: 30000 }
        );
    });

    it("asks no counts and passes no timeout for a parent with none set, or set uncounted", async () => {
        await refreshSubagents("opts-none", "/t/p.jsonl");
        expect(RpcApi.GetSubagentsCommand).toHaveBeenLastCalledWith({}, { path: "/t/p.jsonl" });
        setSubagentReadOpts("opts-uncounted", { counts: false });
        await refreshSubagents("opts-uncounted", "/t/p.jsonl");
        expect(RpcApi.GetSubagentsCommand).toHaveBeenLastCalledWith({}, { path: "/t/p.jsonl" });
    });

    it("uses them for a scheduleSubagents read too", async () => {
        vi.useFakeTimers();
        setSubagentReadOpts("opts-sched", { counts: true });
        scheduleSubagents("opts-sched", "/t/s.jsonl");
        await vi.advanceTimersByTimeAsync(4000);
        expect(RpcApi.GetSubagentsCommand).toHaveBeenCalledWith(
            {},
            { path: "/t/s.jsonl", counts: true },
            { timeout: 30000 }
        );
    });

    it("reads the parent's end after the listing returns, and gives an unfinished child of an ended parent stopped", async () => {
        let returned = false;
        let endedAfterRead: boolean | undefined;
        vi.mocked(RpcApi.GetSubagentsCommand).mockImplementationOnce(async () => {
            await Promise.resolve();
            returned = true;
            return listing(file());
        });
        setSubagentReadOpts("opts-ended", {
            parentEnded: () => {
                endedAfterRead = returned;
                return true;
            },
        });
        await refreshSubagents("opts-ended", "/t/p.jsonl");
        expect(endedAfterRead).toBe(true);
        expect(subsOf("opts-ended")?.[0].state).toBe("stopped");
    });

    it("keeps an unfinished child working while its parent has not ended, and a finished one done", async () => {
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(
            listing(file(), file({ agentid: "c2", done: true }))
        );
        setSubagentReadOpts("opts-alive", { parentEnded: () => false });
        await refreshSubagents("opts-alive", "/t/p.jsonl");
        expect(subsOf("opts-alive")?.map((s) => s.state)).toEqual(["working", "done"]);
        // a parent that ended leaves a finished child done
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file({ done: true })));
        setSubagentReadOpts("opts-alive", { parentEnded: () => true });
        await refreshSubagents("opts-alive", "/t/p.jsonl");
        expect(subsOf("opts-alive")?.[0].state).toBe("done");
    });

    it("are cleared by dropSubagents", async () => {
        setSubagentReadOpts("opts-drop", { counts: true, parentEnded: () => true });
        dropSubagents("opts-drop");
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file()));
        await refreshSubagents("opts-drop", "/t/p.jsonl");
        expect(RpcApi.GetSubagentsCommand).toHaveBeenLastCalledWith({}, { path: "/t/p.jsonl" });
        expect(subsOf("opts-drop")?.[0].state).toBe("working");
    });
});

describe("pollListing", () => {
    // the last full read's spawn, which a poll correlates the listing against
    const spawnLines = [
        JSON.stringify({
            type: "assistant",
            message: {
                content: [
                    {
                        type: "tool_use",
                        id: "toolu_1",
                        name: "Agent",
                        input: { subagent_type: "Explore", prompt: "look at X" },
                    },
                ],
            },
        }),
    ];
    const fullRead = async (id: string) => {
        vi.mocked(RpcApi.GetAgentTranscriptCommand).mockResolvedValueOnce({
            lines: spawnLines,
            start: 0,
            total: spawnLines.length,
            end: 0,
        });
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file()));
        await refreshSubagents(id, "/t/p.jsonl");
        vi.mocked(RpcApi.GetSubagentsCommand).mockClear();
        vi.mocked(RpcApi.GetAgentTranscriptCommand).mockClear();
    };

    it("re-reads the listing alone and correlates it against the last full read's spawns", async () => {
        await fullRead("poll-a");
        expect(subsOf("poll-a")?.[0]).toMatchObject({ type: "Explore", toolUseId: "toolu_1", state: "working" });
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file({ done: true, endedatms: 900 })));
        await pollListing("poll-a", "/t/p.jsonl");
        expect(RpcApi.GetAgentTranscriptCommand).not.toHaveBeenCalled();
        expect(subsOf("poll-a")?.[0]).toMatchObject({
            type: "Explore",
            toolUseId: "toolu_1",
            state: "done",
            endedAtMs: 900,
        });
    });

    it("asks counts with the long timeout for a counted parent, and neither for an uncounted one", async () => {
        await fullRead("poll-b");
        await pollListing("poll-b", "/t/p.jsonl");
        expect(RpcApi.GetSubagentsCommand).toHaveBeenLastCalledWith({}, { path: "/t/p.jsonl" });
        setSubagentReadOpts("poll-b", { counts: true });
        await pollListing("poll-b", "/t/p.jsonl");
        expect(RpcApi.GetSubagentsCommand).toHaveBeenLastCalledWith(
            {},
            { path: "/t/p.jsonl", counts: true },
            { timeout: 30000 }
        );
    });

    it("gives a poll the parent's end too", async () => {
        await fullRead("poll-c");
        setSubagentReadOpts("poll-c", { parentEnded: () => true });
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file()));
        await pollListing("poll-c", "/t/p.jsonl");
        expect(subsOf("poll-c")?.[0].state).toBe("stopped");
    });

    it("is dropped when its parent was dropped while it read", async () => {
        await fullRead("poll-d");
        let release!: () => void;
        vi.mocked(RpcApi.GetSubagentsCommand).mockImplementationOnce(
            () => new Promise((resolve) => (release = () => resolve(listing(file({ agentid: "late" }))))) as never
        );
        const read = pollListing("poll-d", "/t/p.jsonl");
        dropSubagents("poll-d");
        release();
        await read;
        expect(subsOf("poll-d")).toBeUndefined();
    });

    it("is dropped when a full refresh began while it read, which brings a fresher listing", async () => {
        await fullRead("poll-e");
        let release!: () => void;
        vi.mocked(RpcApi.GetSubagentsCommand).mockImplementationOnce(
            () => new Promise((resolve) => (release = () => resolve(listing(file({ agentid: "stale" }))))) as never
        );
        const read = pollListing("poll-e", "/t/p.jsonl");
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file({ agentid: "fresh" })));
        await refreshSubagents("poll-e", "/t/p.jsonl");
        release();
        await read;
        expect(subsOf("poll-e")?.map((s) => s.id)).toEqual(["fresh"]);
    });

    it("does not supersede a full refresh in flight", async () => {
        await fullRead("poll-f");
        let release!: () => void;
        vi.mocked(RpcApi.GetSubagentsCommand).mockImplementationOnce(
            () => new Promise((resolve) => (release = () => resolve(listing(file({ agentid: "full" }))))) as never
        );
        const refresh = refreshSubagents("poll-f", "/t/p.jsonl");
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file({ agentid: "poll" })));
        await pollListing("poll-f", "/t/p.jsonl");
        release();
        await refresh;
        expect(subsOf("poll-f")?.map((s) => s.id)).toEqual(["full"]);
    });

    it("clears the list on a failed read, as a failed full refresh does, and the next read starts afresh", async () => {
        await fullRead("poll-g");
        vi.mocked(RpcApi.GetSubagentsCommand).mockRejectedValueOnce(new Error("timed out"));
        await pollListing("poll-g", "/t/p.jsonl");
        expect(subsOf("poll-g")).toBeUndefined();
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file()));
        await pollListing("poll-g", "/t/p.jsonl");
        expect(subsOf("poll-g")?.length).toBe(1);
    });

    it("forgets the spawns when its parent is dropped", async () => {
        await fullRead("poll-h");
        dropSubagents("poll-h");
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file()));
        await pollListing("poll-h", "/t/p.jsonl");
        // no spawn to name it: the prompt's label
        expect(subsOf("poll-h")?.[0]).toMatchObject({ type: "look at X" });
        expect(subsOf("poll-h")?.[0]).not.toHaveProperty("toolUseId");
    });
});

describe("a failed full read", () => {
    it("clears the list, as it did before reads had options", async () => {
        vi.mocked(RpcApi.GetSubagentsCommand).mockResolvedValueOnce(listing(file()));
        await refreshSubagents("fail-a", "/t/p.jsonl");
        expect(subsOf("fail-a")?.length).toBe(1);
        vi.mocked(RpcApi.GetSubagentsCommand).mockRejectedValueOnce(new Error("timed out"));
        await refreshSubagents("fail-a", "/t/p.jsonl");
        expect(subsOf("fail-a")).toBeUndefined();
    });
});

describe("openSubagent", () => {
    afterEach(() => {
        globalStore.set(focusSubagentAtom, null);
    });

    it("opens a child's interior as the child of its parent, labelled by its type", () => {
        openSubagent("p1", { id: "c1", type: "Explore", state: "working", transcriptPath: "/t/agent-c1.jsonl" });
        expect(globalStore.get(focusSubagentAtom)).toEqual({
            parentId: "p1",
            agentId: "c1",
            transcriptPath: "/t/agent-c1.jsonl",
            label: "Explore",
        });
    });

    it("labels a child with no type 'subagent'", () => {
        openSubagent("p1", { id: "c1", type: "", state: "done", transcriptPath: "/t/a.jsonl" });
        expect(globalStore.get(focusSubagentAtom)?.label).toBe("subagent");
    });

    it("opens nothing for a child with no transcript to show", () => {
        openSubagent("p1", { id: "c1", type: "Explore", state: "working" });
        expect(globalStore.get(focusSubagentAtom)).toBeNull();
    });
});
