// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    answerKey,
    machineShort,
    PEER_OLDER_EDGE_PX,
    PEER_WAIT_MAX_MS,
    PEER_WAKE_CONFIRM_MS,
    peerAgentMeta,
    peerAgentName,
    peerCanSleep,
    peerConversation,
    peerCountsLine,
    peerGoneAfterMs,
    peerInProject,
    peerMarksOffered,
    peerProjects,
    peerReadFailure,
    peerReadProblem,
    peerReadView,
    peerRowNote,
    peerStateCounts,
    peerStateWord,
    peerStillWaking,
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
        expect(peerAgentName(agent("6978d3ec-x", "idle", { title: "Auto title", label: "Mine" }))).toBe("Mine");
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

    it("says under a name only what its folder does not: its task, its run, its worktree", () => {
        expect(peerRowNote(agent("a", "idle"))).toBe("");
        expect(peerRowNote(agent("a", "sleeping", { sleptat: 5 }))).toBe("");
        expect(peerRowNote(agent("a", "idle", { runid: "8d52a038-1234" }))).toBe("run 8d52a038");
        expect(peerRowNote(agent("a", "idle", { runid: "8d52a038-1234", line: "Verifier" }))).toBe("Verifier");
        expect(peerRowNote(agent("a", "idle", { cwd: "C:\\wt\\94d91b70" }))).toBe("worktree 94d91b70");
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
    it("tells an idle agent from the same one idle again after a turn nobody watched", () => {
        const idle = agent("t", "idle", { turnts: 50 });
        expect(answerKey(idle)).toBe(answerKey({ ...idle }));
        expect(answerKey(idle)).not.toBe(answerKey({ ...idle, turnts: 90 }));
    });
});

describe("the project picker", () => {
    const agents = [
        agent("t1", "sleeping", { project: "lab-report" }),
        agent("t2", "idle", { project: "lab-report" }),
        agent("t3", "sleeping", { project: "lab-report" }),
        agent("a1", "working", { project: "arcterm" }),
        agent("h1", "sleeping", { project: "" }),
        agent("h2", "sleeping", { project: "" }),
    ];

    it("lists the projects with agents awake first, then by size, then by name", () => {
        // arcterm and lab-report have one agent awake each, so the bigger leads; No folder has none awake
        expect(peerProjects(agents)).toEqual([
            { name: "lab-report", count: 3, awake: 1 },
            { name: "arcterm", count: 1, awake: 1 },
            { name: "No folder", count: 2, awake: 0 },
        ]);
        // a second agent awake puts arcterm ahead of the bigger lab-report
        expect(peerProjects([agent("a2", "idle", { project: "arcterm" }), ...agents])[0].name).toBe("arcterm");
        expect(peerProjects([])).toEqual([]);
    });

    it("keeps the picked project's agents and counts the rest, every agent with none picked", () => {
        const one = peerInProject(agents, "lab-report");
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

describe("an agent being woken by a send", () => {
    it("keeps its page far longer than one that was closed", () => {
        expect(peerGoneAfterMs("sleeping")).toBeGreaterThan(30_000);
        expect(peerGoneAfterMs("idle")).toBeLessThan(10_000);
    });

    it("is not out of reach while its machine does not list it yet", () => {
        expect(peerStillWaking("sleeping", 12_000)).toBe(true);
        expect(peerStillWaking("sleeping", 31_000)).toBe(false);
        expect(peerStillWaking("idle", 1_000)).toBe(false);
    });
});

describe("peerCanSleep", () => {
    it("offers Sleep to an idle or asking agent that no run holds, on a harness that resumes", () => {
        expect(peerCanSleep(agent("a", "idle"))).toBe(true);
        expect(peerCanSleep(agent("a", "asking"))).toBe(true);
        expect(peerCanSleep(agent("a", "working"))).toBe(false);
        expect(peerCanSleep(agent("a", "sleeping"))).toBe(false);
        expect(peerCanSleep(agent("a", "idle", { runid: "r1" }))).toBe(false);
        expect(peerCanSleep(agent("a", "idle", { harness: "codex" }))).toBe(false);
    });
});

describe("peerMarksOffered", () => {
    it("offers both marks, but no pin on a run's lead and neither on its worker", () => {
        expect(peerMarksOffered(agent("a", "idle"))).toEqual({ pin: true, later: true });
        expect(peerMarksOffered(agent("a", "idle", { quiet: true, runid: "r1" }))).toEqual({ pin: false, later: true });
        const worker = { quiet: true, runid: "r1", line: "Status file" };
        expect(peerMarksOffered(agent("a", "idle", worker))).toEqual({ pin: false, later: false });
        expect(peerMarksOffered(agent("a", "idle", { ...worker, pinnedts: 1, laterts: 1 }))).toEqual({
            pin: true,
            later: true,
        });
    });
});

describe("peerReadProblem", () => {
    it("says what failed on this machine, and leaves a machine out of reach to the usual words", () => {
        expect(peerReadProblem("Error: tailscale is stopped, not running: log in and connect it first")).toBe(
            "tailscale is stopped, not running: log in and connect it first"
        );
        expect(peerReadProblem("win could not be reached (no answer in 4s): it may be asleep, off")).toBeNull();
        expect(peerReadProblem("Error: timeout waiting for response: EC-TIME timed out")).toBeNull();
        expect(peerReadProblem("")).toBeNull();
    });
});

describe("peerReadFailure", () => {
    const lost = "Error: win could not be reached (no answer in 10s): it may be asleep, off, or have its peer port off";

    it("says a machine that sends its changes will be read again by itself", () => {
        expect(peerReadFailure("win", lost, true)).toBe(
            "win did not answer in 10s. Its connection may have dropped for a moment. This page reads again when it is back."
        );
        expect(
            peerReadFailure("win", "Error: win could not be reached (connection refused): it may be off", true)
        ).toBe(
            "win did not answer. Its connection may have dropped for a moment. This page reads again when it is back."
        );
    });

    it("gives the reason as it came from a machine nothing reads again, and for a refusal", () => {
        expect(peerReadFailure("win", lost, false)).toBe(`Could not read it: ${lost.slice("Error: ".length)}`);
        expect(peerReadFailure("win", "Error: no agent 2e6f935f", true)).toBe("Could not read it: no agent 2e6f935f");
    });
});

describe("peerReadView", () => {
    const at = (o: Partial<Parameters<typeof peerReadView>[0]> = {}) =>
        peerReadView({ err: "", reading: false, live: true, offline: false, ...o });

    it("offers Read again after a failed read, also from a machine that sends its changes", () => {
        expect(at({ err: "no answer" })).toMatchObject({ failed: true, canReread: true });
        expect(at()).toMatchObject({ failed: false, canReread: false });
        expect(at({ live: false })).toMatchObject({ failed: false, canReread: true });
        expect(at({ err: "no answer", reading: true })).toMatchObject({ failed: false, canReread: false });
    });

    it("says the agent has not answered yet only when a read came back", () => {
        expect(at().knowsAnswer).toBe(true);
        expect(at({ err: "no answer" }).knowsAnswer).toBe(false);
        expect(at({ live: false, offline: true }).knowsAnswer).toBe(false);
    });
});
