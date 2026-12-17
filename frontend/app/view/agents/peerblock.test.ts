// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    answerKey,
    ASLEEP_FIRST,
    machineShort,
    PEER_OLDER_EDGE_PX,
    PEER_WAIT_MAX_MS,
    PEER_WAKE_CONFIRM_MS,
    peerAgentMeta,
    peerAgentName,
    peerBlockList,
    peerConversation,
    peerCountsLine,
    peerInProject,
    peerProjects,
    peerStateCounts,
    peerStateWord,
    peerWaitStep,
    peerWantsOlder,
    readAgoLine,
    shownMachines,
} from "./peerblock";

const agent = (tabid: string, state: string, extra: Partial<AgentInfo> = {}): AgentInfo =>
    ({
        tabid,
        name: "arcterm",
        project: "arcterm",
        projectpath: "C:\\work\\arcterm",
        runid: "",
        harness: "claude",
        state,
        ...extra,
    }) as AgentInfo;

describe("shownMachines", () => {
    it("leaves out the machines switched off, the rest in their order", () => {
        expect(shownMachines(["ttqmac", "DESKTOP-A", "nas"], ["DESKTOP-A"])).toEqual(["ttqmac", "nas"]);
    });

    it("ignores a switched-off machine that is no longer known", () => {
        expect(shownMachines(["ttqmac"], ["gone"])).toEqual(["ttqmac"]);
    });
});

describe("peerBlockList", () => {
    it("lists the awake ones asking, working, idle, the machine's order kept within each", () => {
        const list = peerBlockList(
            [agent("i1", "idle"), agent("w1", "working"), agent("a1", "asking"), agent("w2", "working")],
            false
        );
        expect(list.awake.map((a) => a.tabid)).toEqual(["a1", "w1", "w2", "i1"]);
        expect(list.asleep).toEqual([]);
        expect(list.more).toBe(0);
    });

    it("draws the asleep ones that slept last first, ASLEEP_FIRST of them, and counts the rest", () => {
        const asleep = Array.from({ length: 8 }, (_, i) => agent(`s${i}`, "sleeping", { sleptat: 1000 + i }));
        const list = peerBlockList([agent("w", "working"), ...asleep], false);
        expect(list.asleep.map((a) => a.tabid)).toEqual(["s7", "s6", "s5", "s4", "s3"]);
        expect(list.asleep).toHaveLength(ASLEEP_FIRST);
        expect(list.more).toBe(3);
        const all = peerBlockList(asleep, true);
        expect(all.asleep).toHaveLength(8);
        expect(all.more).toBe(0);
    });
});

describe("the divider and the rows", () => {
    it("counts the states the last read saw, asking first, none for a state nobody is in", () => {
        const agents = [
            agent("w1", "working"),
            agent("w2", "working"),
            agent("i", "idle"),
            agent("s1", "sleeping"),
            agent("s2", "sleeping"),
        ];
        expect(peerCountsLine(agents)).toBe("2 working · 1 idle · 2 asleep");
        expect(peerCountsLine([agent("a", "asking"), agent("s", "sleeping")])).toBe("1 asking · 1 asleep");
        expect(peerCountsLine([])).toBe("");
        expect(peerStateCounts([agent("s", "sleeping"), agent("a", "asking"), agent("s2", "sleeping")])).toEqual([
            { state: "asking", n: 1 },
            { state: "sleeping", n: 2 },
        ]);
        expect(peerStateCounts([])).toEqual([]);
    });

    it("names an agent by its task title, else its tab name, else its id", () => {
        expect(peerAgentName(agent("6978d3ec-x", "working", { title: "Nested blocks pure model" }))).toBe(
            "Nested blocks pure model"
        );
        expect(peerAgentName(agent("6978d3ec-x", "working", { title: "  " }))).toBe("arcterm");
        expect(peerAgentName(agent("6978d3ec-x", "working", { name: "" }))).toBe("6978d3ec");
    });

    it("says the project, then a run or a worktree, then how long an asleep one has slept", () => {
        const now = 10 * 3_600_000;
        expect(peerAgentMeta(agent("a", "working", { runid: "8d52a038-1234" }), now)).toBe("arcterm · run 8d52a038");
        expect(peerAgentMeta(agent("a", "idle", { cwd: "C:\\Users\\me\\AppData\\Local\\arc-wt\\94d91b70" }), now)).toBe(
            "arcterm · worktree 94d91b70"
        );
        expect(peerAgentMeta(agent("a", "idle", { cwd: "C:\\work\\arcterm" }), now)).toBe("arcterm");
        expect(peerAgentMeta(agent("a", "sleeping", { sleptat: now - 2 * 3_600_000 }), now)).toBe("arcterm · 2h ago");
        expect(peerAgentMeta(agent("a", "idle", { project: "" }), now)).toBe("No folder");
        // a block narrowed to one project leaves the project out of each row
        expect(peerAgentMeta(agent("a", "sleeping", { sleptat: now - 2 * 3_600_000 }), now, false)).toBe("2h ago");
        expect(peerAgentMeta(agent("a", "working", { runid: "8d52a038-1234" }), now, false)).toBe("run 8d52a038");
    });

    it("says a state as the local rows do", () => {
        expect(peerStateWord("asking")).toBe("asks");
        expect(peerStateWord("sleeping")).toBe("asleep");
        expect(peerStateWord("working")).toBe("working");
    });

    it("says when the machine was read", () => {
        expect(readAgoLine(1000, 1000 + 5_000)).toBe("read just now");
        expect(readAgoLine(0, 3 * 60_000)).toBe("read 3m ago");
    });
});

describe("answerKey", () => {
    it("keeps an asleep agent's answer while it sleeps on, and drops an awake one's when its state moves", () => {
        const asleep = agent("t", "sleeping", { sleptat: 50 });
        expect(answerKey(asleep)).toBe(answerKey({ ...asleep }));
        expect(answerKey(asleep)).not.toBe(answerKey({ ...asleep, sleptat: 90 }));
        expect(answerKey(agent("t", "working"))).not.toBe(answerKey(agent("t", "idle")));
    });
});

describe("the project picker", () => {
    const agents = [
        agent("t1", "sleeping", { project: "mit-thesis" }),
        agent("t2", "idle", { project: "mit-thesis" }),
        agent("t3", "sleeping", { project: "mit-thesis" }),
        agent("a1", "working", { project: "arcterm" }),
        agent("h1", "sleeping", { project: "" }),
        agent("h2", "sleeping", { project: "" }),
    ];

    it("lists the projects with agents awake first, then by size, then by name", () => {
        // arcterm and mit-thesis have one agent awake each, so the bigger leads; No folder has none awake
        expect(peerProjects(agents)).toEqual([
            { name: "mit-thesis", count: 3, awake: 1 },
            { name: "arcterm", count: 1, awake: 1 },
            { name: "No folder", count: 2, awake: 0 },
        ]);
        // a second agent awake puts arcterm ahead of the bigger mit-thesis
        expect(peerProjects([agent("a2", "idle", { project: "arcterm" }), ...agents])[0].name).toBe("arcterm");
        expect(peerProjects([])).toEqual([]);
    });

    it("keeps the picked project's agents and counts the rest, every agent with none picked", () => {
        const one = peerInProject(agents, "mit-thesis");
        expect(one.shown.map((a) => a.tabid)).toEqual(["t1", "t2", "t3"]);
        expect(one.elsewhere).toBe(3);
        expect(peerInProject(agents, "No folder").shown.map((a) => a.tabid)).toEqual(["h1", "h2"]);
        expect(peerInProject(agents, "").shown).toHaveLength(6);
        expect(peerInProject(agents, "gone").shown).toEqual([]);
    });
});

describe("machineShort", () => {
    it("drops a Windows default name's shared word and keeps any other name", () => {
        expect(machineShort("desktop-nnrea7h")).toBe("nnrea7h");
        expect(machineShort("LAPTOP-8K2Q")).toBe("8K2Q");
        expect(machineShort("macbook-air")).toBe("macbook-air");
        expect(machineShort("desktop-")).toBe("desktop-");
    });
});

describe("peerConversation", () => {
    const m = (role: string, text: string, ts = 1): SessionPeekMessage => ({ role, text, ts });

    it("puts the full last answer in place of the newest message's clipped copy", () => {
        const got = peerConversation(
            [m("user", "q1"), m("assistant", "clipped…"), m("user", "q2"), m("assistant", "cut")],
            "the whole answer"
        );
        expect(got.map((x) => x.text)).toEqual(["q1", "clipped…", "q2", "the whole answer"]);
    });

    it("leaves a newest prompt (a turn under way) and an empty answer alone", () => {
        const msgs = [m("assistant", "a1"), m("user", "q2")];
        expect(peerConversation(msgs, "a1 in full")).toEqual(msgs);
        expect(peerConversation([m("assistant", "a1")], "  ")).toEqual([m("assistant", "a1")]);
        expect(peerConversation([], "x")).toEqual([]);
    });
});

describe("peerWantsOlder", () => {
    it("reads older near the top while something older is left", () => {
        expect(peerWantsOlder(0, 4096, false, false)).toBe(true);
        expect(peerWantsOlder(PEER_OLDER_EDGE_PX, 4096, false, false)).toBe(true);
    });

    it("does not read further down, at the start of the conversation, during a read, or after a failure", () => {
        expect(peerWantsOlder(PEER_OLDER_EDGE_PX + 1, 4096, false, false)).toBe(false);
        expect(peerWantsOlder(0, 0, false, false)).toBe(false);
        expect(peerWantsOlder(0, 4096, true, false)).toBe(false);
        expect(peerWantsOlder(0, 4096, false, true)).toBe(false);
    });
});

describe("peerWaitStep", () => {
    const sent = { sentts: 1000, midturn: false };

    it("ends once the agent is no longer working and answered after the send", () => {
        expect(peerWaitStep({ state: "idle", answerts: 1500 }, sent, true, 9000).end).toBe("answered");
        // an answer from before the send is the old one
        expect(peerWaitStep({ state: "idle", answerts: 900 }, sent, true, 9000).end).toBeNull();
        // still working: the answer read is a narration, not the end of the turn
        expect(peerWaitStep({ state: "working", answerts: 1500 }, sent, true, 9000).end).toBeNull();
    });

    it("ends when the agent asks the person something", () => {
        expect(peerWaitStep({ state: "asking", answerts: 0 }, sent, false, 0).end).toBe("asking");
    });

    it("gives up on a send that never started a turn, but not on one into a running turn", () => {
        expect(peerWaitStep({ state: "idle", answerts: 0 }, sent, false, PEER_WAKE_CONFIRM_MS).end).toBe("no-start");
        expect(peerWaitStep({ state: "idle", answerts: 0 }, sent, false, PEER_WAKE_CONFIRM_MS - 1).end).toBeNull();
        expect(
            peerWaitStep({ state: "idle", answerts: 0 }, { ...sent, midturn: true }, false, PEER_WAKE_CONFIRM_MS).end
        ).toBeNull();
        // a turn seen once counts, even if the agent reads idle again before its answer lands
        const step = peerWaitStep({ state: "working", answerts: 0 }, sent, false, 5000);
        expect(step.started).toBe(true);
        expect(peerWaitStep({ state: "idle", answerts: 0 }, sent, step.started, PEER_WAKE_CONFIRM_MS).end).toBeNull();
    });

    it("gives up after the longest wait", () => {
        expect(peerWaitStep({ state: "working", answerts: 0 }, sent, true, PEER_WAIT_MAX_MS).end).toBe("timeout");
    });
});
