// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentsViewModel } from "./agents";
import type { AgentEntry, AgentVM } from "./agentsviewmodel";
import {
    approveBlocker,
    brainstormLine,
    RUN_STARTING,
    runPrefill,
    type BrainstormAction,
    type BrainstormFile,
} from "./brainstormmodel";
import {
    approveAndOpenRun,
    brainstormHandback,
    closeBrainstorm,
    handOffKickoff,
    openRunLauncher,
    saveForLater,
    sendBrainstorm,
} from "./brainstormsend";
import {
    attachBrainstorm,
    brainstormsAtom,
    getBrainstorm,
    shownBrainstormFile,
    updateBrainstorm,
    type BrainstormState,
} from "./brainstormstore";
import { brainstormAnswers, brainstormSentAtom, SENT_STORAGE_KEY } from "./chatbrainstormstore";
import { savedDesignsAtom } from "./conductorsummarystore";
import type { LauncherKind } from "./launcher";
import { launcherPrefillAtom } from "./launcherstore";
import type { SavedDesignRef } from "./saveddesign";
import type { SaveDesignInput } from "./saveddesignstore";

// the loaded transcript comes from the Chat window's cache (transcriptviewcache.ts); a test passes its own entries through
// the io, so the pane's module graph is not loaded for it
vi.mock("./transcriptviewcache", () => ({ cachedTranscriptEntries: () => null }));

const AGENT = { id: "a1", name: "lag-alerts", blockId: "blk-1", project: "siem" } as AgentVM;

const FILE: BrainstormFile = {
    v: 1,
    title: "Consumer lag alerts",
    spec: "docs/specs/lag.md",
    canvas: "lag",
    question: null,
    working: null,
    parts: [{ id: "page", title: "What on-call sees", state: "yours", body: "b", boards: ["Page.dc.html"] }],
    history: [],
    done: true,
    check: null,
    run: null,
};

const STATE = {
    topic: "lag",
    path: "/p/.superpowers/brainstorm/lag/brainstorm.json",
    cwd: "/p",
    file: FILE,
} as BrainstormState;

// the judge weighing an approach question: the file works while the question lists its approaches
const WAIT: BrainstormFile = {
    ...FILE,
    done: false,
    working: "The judge is weighing 2 approaches.",
    question: {
        n: 2,
        text: "How should alerts reach on-call?",
        part: "page",
        approaches: [
            { name: "Page directly", description: "", facts: [] },
            { name: "Via the channel", description: "", facts: [] },
        ],
    },
};

// an open question with two answers, as the agent leaves it for the user
const ASKING: BrainstormFile = {
    ...FILE,
    done: false,
    question: {
        n: 2,
        text: "How should alerts reach on-call?",
        part: "page",
        options: [
            { label: "Page directly", detail: "", pick: true },
            { label: "Via the channel", detail: "" },
        ],
    },
};

// calls holds every call in order, so a stop can be seen to come before the prompt; entries is the loaded transcript
function fakeIO(fail = false, stopFails = false, entries: AgentEntry[] | null = null) {
    const sent: [string, string][] = [];
    const woken: [string, string][] = [];
    const calls: string[] = [];
    return {
        sent,
        woken,
        calls,
        wake: async (tabId: string, text: string) => {
            if (fail) {
                throw new Error("the session file is gone");
            }
            calls.push(`wake ${tabId}`);
            woken.push([tabId, text]);
        },
        prompt: async (blockId: string, text: string) => {
            if (fail) {
                throw new Error("boom");
            }
            calls.push(`prompt ${blockId}`);
            sent.push([blockId, text]);
        },
        stopJudge: async (blockId: string) => {
            if (stopFails) {
                throw new Error("no such tab");
            }
            calls.push(`stop ${blockId}`);
        },
        entries: () => entries,
    };
}

// a localStorage that holds what is written, as the webview's does
function mockLocalStorage(): Record<string, string> {
    const store: Record<string, string> = {};
    (globalThis as any).localStorage = {
        getItem: (k: string) => (k in store ? store[k] : null),
        setItem: (k: string, v: string) => {
            store[k] = v;
        },
        removeItem: (k: string) => {
            delete store[k];
        },
    };
    return store;
}

function fakeModel(): AgentsViewModel {
    return { launcherAtom: atom<LauncherKind | null>(null) } as unknown as AgentsViewModel;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
    attachBrainstorm(AGENT.id, { topic: "lag", cwd: "/p" }, 0);
    updateBrainstorm(AGENT.id, (s) => ({ ...s, modifiedMs: 500 }));
});

afterEach(() => {
    globalStore.set(launcherPrefillAtom, null);
    globalStore.set(brainstormsAtom, {});
    globalStore.set(brainstormSentAtom, {});
    delete (globalThis as any).localStorage;
});

describe("sendBrainstorm", () => {
    const actions: BrainstormAction[] = [
        { kind: "answer", text: "first line\n\tsecond  line" },
        { kind: "guess" },
        { kind: "skip" },
        { kind: "confirm", part: "current" },
        { kind: "confirm-all" },
        { kind: "edit", part: "constraints", text: "No new\nservice." },
        { kind: "keep", part: "constraints" },
        { kind: "restore", part: "constraints" },
        { kind: "keep-all" },
        { kind: "check" },
        { kind: "builder-answer", text: "Only report." },
        { kind: "approved" },
        { kind: "keep-talking" },
        { kind: "run", runId: "r1" },
        { kind: "queued", entryId: "q-1" },
        { kind: "close" },
    ];

    it.each(actions)("sends the $kind line to the agent's block as a prompt", async (action) => {
        const io = fakeIO();
        await sendBrainstorm(AGENT, action, io);
        expect(io.sent).toEqual([["blk-1", brainstormLine(action)]]);
    });

    it("wakes a sleeping agent with the line instead of typing into its stopped terminal", async () => {
        const io = fakeIO();
        const asleep = { ...AGENT, sleeping: { since: 1, freedBytes: 0 } };
        await sendBrainstorm(asleep, { kind: "answer", text: "yes" }, io, 1000);
        expect(io.sent).toEqual([]);
        expect(io.woken).toEqual([["a1", "yes"]]);
        expect(getBrainstorm(AGENT.id)?.sent).toEqual({ at: 1000, modifiedMs: 500, kind: "answer" });
    });

    it("a wake that fails throws with its reason and records nothing", async () => {
        const asleep = { ...AGENT, sleeping: { since: 1, freedBytes: 0 } };
        await expect(sendBrainstorm(asleep, { kind: "guess" }, fakeIO(true))).rejects.toThrow(
            "Couldn't wake lag-alerts: the session file is gone"
        );
        expect(getBrainstorm(AGENT.id)?.sent).toBeNull();
    });

    it("sends a multi-line answer as one line", async () => {
        const io = fakeIO();
        await sendBrainstorm(AGENT, { kind: "answer", text: "  one\n\ntwo\tthree " }, io);
        expect(io.sent).toEqual([["blk-1", "one two three"]]);
    });

    it("records the sent line against the file as it was, an answer as an answer", async () => {
        await sendBrainstorm(AGENT, { kind: "answer", text: "yes" }, fakeIO(), 1000);
        expect(getBrainstorm(AGENT.id)?.sent).toEqual({ at: 1000, modifiedMs: 500, kind: "answer" });
        await sendBrainstorm(AGENT, { kind: "confirm", part: "x" }, fakeIO(), 2000);
        expect(getBrainstorm(AGENT.id)?.sent).toEqual({ at: 2000, modifiedMs: 500, kind: "line" });
        await sendBrainstorm(AGENT, { kind: "check" }, fakeIO(), 3000);
        expect(getBrainstorm(AGENT.id)?.sent).toEqual({ at: 3000, modifiedMs: 500, kind: "check" });
    });

    it("sends a line typed with no question open as the raw text, recorded as an answer", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        const io = fakeIO();
        await sendBrainstorm(AGENT, { kind: "answer", text: "why not use the\nclarify artifact?" }, io, 1000);
        expect(io.sent).toEqual([["blk-1", "why not use the clarify artifact?"]]);
        expect(getBrainstorm(AGENT.id)?.sent).toEqual({ at: 1000, modifiedMs: 500, kind: "answer" });
    });

    it("refuses a second check while the first is underway, sending nothing", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        await sendBrainstorm(AGENT, { kind: "check" }, fakeIO(), 1000);
        expect(getBrainstorm(AGENT.id)?.sent).toEqual({ at: 1000, modifiedMs: 500, kind: "check" });
        const io = fakeIO();
        await expect(sendBrainstorm(AGENT, { kind: "check" }, io, 2000)).rejects.toThrow("still working");
        expect(io.sent).toEqual([]);
        expect(getBrainstorm(AGENT.id)?.sent?.at).toBe(1000);
    });

    it.each([
        { kind: "answer", text: " \n\t " },
        { kind: "edit", part: "x", text: "" },
        { kind: "builder-answer", text: "\n" },
    ] as BrainstormAction[])("a blank $kind throws and sends nothing", async (action) => {
        const io = fakeIO();
        await expect(sendBrainstorm(AGENT, action, io)).rejects.toThrow("Nothing to send");
        expect(io.sent).toEqual([]);
        expect(getBrainstorm(AGENT.id)?.sent).toBeNull();
    });

    it("refuses an agent with no terminal", async () => {
        const io = fakeIO();
        await expect(sendBrainstorm({ ...AGENT, blockId: undefined }, { kind: "guess" }, io)).rejects.toThrow(
            "This agent has no terminal to send to"
        );
        expect(io.sent).toEqual([]);
    });

    it("names the agent when sending fails, and records nothing as sent", async () => {
        await expect(sendBrainstorm(AGENT, { kind: "guess" }, fakeIO(true))).rejects.toThrow(
            "Couldn't send to lag-alerts: boom"
        );
        expect(getBrainstorm(AGENT.id)?.sent).toBeNull();
    });

    describe("during the judge's wait", () => {
        beforeEach(() => updateBrainstorm(AGENT.id, (s) => ({ ...s, file: WAIT })));

        it.each([{ kind: "answer", text: "Page directly" }, { kind: "skip" }] as BrainstormAction[])(
            "a $kind stops the judge before it sends",
            async (action) => {
                const io = fakeIO();
                await sendBrainstorm(AGENT, action, io);
                expect(io.calls).toEqual(["stop blk-1", "prompt blk-1"]);
                expect(io.sent).toEqual([["blk-1", brainstormLine(action)]]);
            }
        );

        it("a confirm leaves the judge running", async () => {
            const io = fakeIO();
            await sendBrainstorm(AGENT, { kind: "confirm", part: "page" }, io);
            expect(io.calls).toEqual(["prompt blk-1"]);
        });

        it("a stop that fails sends nothing, and says the judge could not be stopped", async () => {
            const io = fakeIO(false, true);
            await expect(sendBrainstorm(AGENT, { kind: "answer", text: "Page directly" }, io)).rejects.toThrow(
                /^Couldn't stop the judge: no such tab$/
            );
            expect(io.sent).toEqual([]);
            expect(getBrainstorm(AGENT.id)?.sent).toBeNull();
        });

        it("a line already pending ends the wait: the next answer does not stop the judge", async () => {
            const io = fakeIO();
            await sendBrainstorm(AGENT, { kind: "answer", text: "Page directly" }, io, 1000);
            await sendBrainstorm(AGENT, { kind: "answer", text: "Via the channel" }, io, 2000);
            expect(io.calls).toEqual(["stop blk-1", "prompt blk-1", "prompt blk-1"]);
        });
    });

    it.each([
        ["no question", FILE],
        ["working with no approaches", { ...WAIT, question: { ...WAIT.question!, approaches: undefined } }],
        ["approaches but nothing working", { ...WAIT, working: null }],
    ] as [string, BrainstormFile][])("outside the wait (%s) an answer does not stop the judge", async (_, f) => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: f }));
        const io = fakeIO();
        await sendBrainstorm(AGENT, { kind: "answer", text: "yes" }, io);
        expect(io.calls).toEqual(["prompt blk-1"]);
    });
});

describe("recording an answer for Chat", () => {
    const user = (text: string): AgentEntry => ({ kind: "user", text });
    const asking = () => updateBrainstorm(AGENT.id, (s) => ({ ...s, file: ASKING }));

    it("records the question, the exact line sent and how many same-text messages were there", async () => {
        asking();
        const store = mockLocalStorage();
        const io = fakeIO(false, false, [user("hello"), user("Page directly"), user("later")]);
        await sendBrainstorm(AGENT, { kind: "answer", text: "Page directly" }, io, 1000);
        expect(io.sent).toEqual([["blk-1", "Page directly"]]);
        expect(brainstormAnswers(AGENT.id)).toEqual([
            { topic: "lag", n: 2, part: "What on-call sees", text: "Page directly", sentAt: 1000, seen: 1 },
        ]);
        // and it is kept for a reload
        expect(JSON.parse(store[SENT_STORAGE_KEY])).toEqual({ [AGENT.id]: brainstormAnswers(AGENT.id) });
    });

    it("records the line as sent: a multi-line answer is one line", async () => {
        asking();
        await sendBrainstorm(AGENT, { kind: "answer", text: "  one\n\ntwo " }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)[0]).toMatchObject({ n: 2, text: "one two", seen: 0 });
    });

    it("counts none already there when no transcript is loaded", async () => {
        asking();
        const io = fakeIO(false, false, null);
        await sendBrainstorm(AGENT, { kind: "answer", text: "Page directly" }, io, 1000);
        expect(brainstormAnswers(AGENT.id)[0].seen).toBe(0);
    });

    it("records an answer that wakes a sleeping agent", async () => {
        asking();
        const asleep = { ...AGENT, sleeping: { since: 1, freedBytes: 0 } };
        await sendBrainstorm(asleep, { kind: "answer", text: "Via the channel" }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toHaveLength(1);
    });

    it("records an answer sent during the judge's wait, against the question the judge is weighing", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: WAIT }));
        await sendBrainstorm(AGENT, { kind: "answer", text: "Page directly" }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toMatchObject([{ n: 2, text: "Page directly" }]);
    });

    it("records a second answer to the same question once only: the first already hides it", async () => {
        asking();
        await sendBrainstorm(AGENT, { kind: "answer", text: "Page directly" }, fakeIO(), 1000);
        await sendBrainstorm(AGENT, { kind: "answer", text: "Via the channel" }, fakeIO(), 2000);
        expect(brainstormAnswers(AGENT.id).map((r) => r.text)).toEqual(["Page directly"]);
    });

    it("records nothing for an answer typed with no question open", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        await sendBrainstorm(AGENT, { kind: "answer", text: "why not the clarify artifact?" }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toEqual([]);
    });

    // every line Arc sends leaves a record of its kind (chatbrainstorm.ts sendRecord), so Chat can hide it or fold it
    it.each([
        { kind: "guess" },
        { kind: "skip" },
        { kind: "confirm", part: "page" },
        { kind: "confirm-all" },
        { kind: "edit", part: "page", text: "Only report." },
        { kind: "keep", part: "page" },
        { kind: "restore", part: "page" },
        { kind: "keep-all" },
        { kind: "builder-decide" },
    ] as BrainstormAction[])("records a $kind line as an action, with no question's number", async (action) => {
        asking();
        await sendBrainstorm(AGENT, action, fakeIO(false, false, [user("hello")]), 1000);
        expect(brainstormAnswers(AGENT.id)).toEqual([
            { topic: "lag", n: 0, part: "", text: brainstormLine(action), sentAt: 1000, seen: 0, kind: "action" },
        ]);
    });

    it("records a check as the design step with the decisions it held", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        await sendBrainstorm(AGENT, { kind: "check" }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toEqual([
            {
                topic: "lag",
                n: 0,
                part: "",
                text: "brainstorm: check",
                sentAt: 1000,
                seen: 0,
                kind: "design",
                decisions: 1,
            },
        ]);
    });

    it("records a check sent again after the first was not taken as an action: the retry draws no second row", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        await sendBrainstorm(AGENT, { kind: "check" }, fakeIO(), 1000);
        // the agent ended its turn without starting the check: the line is settled and Try again is offered
        updateBrainstorm(AGENT.id, (s) => ({ ...s, sent: null }));
        await sendBrainstorm(AGENT, { kind: "check" }, fakeIO(), 2000);
        expect(brainstormAnswers(AGENT.id).map((r) => [r.kind, r.sentAt])).toEqual([
            ["design", 1000],
            ["action", 2000],
        ]);
    });

    it("records approved and keep talking as the builder step, counting the builder's questions and the agent's calls", async () => {
        const checked: BrainstormFile = {
            ...FILE,
            check: {
                yours: [
                    { q: "Who pages?", a: "On-call" },
                    { q: "How often?", a: "Each minute" },
                ],
                calls: [{ text: "Retry 3 times" }, { text: "Back off" }, { text: "Dedupe" }],
                answered: ["a", "b", "c", "d"],
            },
        };
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: checked }));
        await sendBrainstorm(AGENT, { kind: "approved" }, fakeIO(), 1000);
        updateBrainstorm(AGENT.id, (s) => ({ ...s, sent: null }));
        await sendBrainstorm(AGENT, { kind: "keep-talking" }, fakeIO(), 2000);
        expect(brainstormAnswers(AGENT.id)).toMatchObject([
            { kind: "builder", questions: 2, calls: 3, outcome: "approved", text: "brainstorm: approved" },
            { kind: "builder", questions: 2, calls: 3, outcome: "keep-talking", text: "brainstorm: keep talking" },
        ]);
    });

    it("records the run the agent is told about", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        await sendBrainstorm(AGENT, { kind: "run", runId: "r1" }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toMatchObject([{ kind: "run", runId: "r1", text: "brainstorm: run r1" }]);
    });

    it("records a builder answer against the builder question that is open", async () => {
        const checked: BrainstormFile = {
            ...FILE,
            check: {
                yours: [
                    { q: "Who pages?", part: "page", a: "On-call" },
                    { q: "How often?", part: "page" },
                ],
                calls: [],
                answered: [],
            },
        };
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: checked }));
        await sendBrainstorm(AGENT, { kind: "builder-answer", text: "Only report." }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toEqual([
            {
                topic: "lag",
                n: 2,
                part: "What on-call sees",
                text: "brainstorm: builder answer: Only report.",
                sentAt: 1000,
                seen: 0,
                kind: "builder-answer",
            },
        ]);
    });

    it("records nothing for a builder answer when no builder question is open: it stays a bubble", async () => {
        asking();
        await sendBrainstorm(AGENT, { kind: "builder-answer", text: "Only report." }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toEqual([]);
    });

    it("counts the same-text messages already there for an action line too", async () => {
        asking();
        const io = fakeIO(false, false, [user("brainstorm: guess"), user("hello"), user("brainstorm: guess")]);
        await sendBrainstorm(AGENT, { kind: "guess" }, io, 1000);
        expect(brainstormAnswers(AGENT.id)[0]).toMatchObject({ kind: "action", seen: 2 });
    });

    it("keeps at most 200 records per agent: every action leaves one", async () => {
        asking();
        for (let i = 0; i < 205; i++) {
            updateBrainstorm(AGENT.id, (s) => ({ ...s, sent: null }));
            await sendBrainstorm(AGENT, { kind: "guess" }, fakeIO(), i);
        }
        const kept = brainstormAnswers(AGENT.id);
        expect(kept).toHaveLength(200);
        expect(kept[0].sentAt).toBe(5);
        expect(kept[199].sentAt).toBe(204);
    });

    it("records an action that wakes a sleeping agent, and none when the line cannot be sent", async () => {
        asking();
        const asleep = { ...AGENT, sleeping: { since: 1, freedBytes: 0 } };
        await sendBrainstorm(asleep, { kind: "guess" }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toMatchObject([{ kind: "action" }]);
        await expect(sendBrainstorm(AGENT, { kind: "skip" }, fakeIO(true))).rejects.toThrow();
        expect(brainstormAnswers(AGENT.id)).toHaveLength(1);
    });

    it("records nothing for an agent with no brainstorm attached", async () => {
        globalStore.set(brainstormsAtom, {});
        await sendBrainstorm(AGENT, { kind: "guess" }, fakeIO(), 1000);
        expect(brainstormAnswers(AGENT.id)).toEqual([]);
    });

    it("records nothing when the line cannot be sent", async () => {
        asking();
        await expect(sendBrainstorm(AGENT, { kind: "answer", text: "Page directly" }, fakeIO(true))).rejects.toThrow();
        expect(brainstormAnswers(AGENT.id)).toEqual([]);
    });

    it("still sends and records for the session when storage throws", async () => {
        asking();
        (globalThis as any).localStorage = {
            getItem: () => {
                throw new Error("denied");
            },
            setItem: () => {
                throw new Error("denied");
            },
        };
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const io = fakeIO();
        await sendBrainstorm(AGENT, { kind: "answer", text: "Page directly" }, io, 1000);
        expect(io.sent).toHaveLength(1);
        expect(brainstormAnswers(AGENT.id)).toHaveLength(1);
        warn.mockRestore();
    });
});

describe("approveAndOpenRun", () => {
    it("sends brainstorm: approved before it prefills and opens the launcher", async () => {
        const model = fakeModel();
        const seen: unknown[] = [];
        const io = {
            prompt: async (blockId: string, text: string) => {
                seen.push([blockId, text, globalStore.get(launcherPrefillAtom), globalStore.get(model.launcherAtom)]);
            },
            wake: async () => {},
            stopJudge: async () => {},
        };
        await approveAndOpenRun(model, AGENT, STATE, io);
        expect(seen).toEqual([["blk-1", "brainstorm: approved", null, null]]);
        expect(globalStore.get(launcherPrefillAtom)).toMatchObject(
            runPrefill(FILE, { projectName: "siem", cwd: "/p" })
        );
        expect(globalStore.get(model.launcherAtom)).toBe("run");
    });

    it("leaves the launcher closed when the line cannot be sent", async () => {
        const model = fakeModel();
        await expect(approveAndOpenRun(model, AGENT, STATE, fakeIO(true))).rejects.toThrow("Couldn't send to");
        expect(globalStore.get(launcherPrefillAtom)).toBeNull();
        expect(globalStore.get(model.launcherAtom)).toBeNull();
    });
});

describe("handOffKickoff", () => {
    const KICKOFF = {
        effort: "e1",
        done: "Alerts page on-call within a minute.",
        notdoing: "No new service.",
        failedif: "A page goes to the wrong person.",
        landing: "main" as const,
    };
    const kickoffState = (over: Partial<BrainstormFile> = {}) =>
        ({ ...STATE, file: { ...FILE, kickoff: KICKOFF, ...over } }) as BrainstormState;
    // the hand off, with the order of every call kept next to the prompt's, so the record can be seen to go first
    const fakeHandoff = (io: ReturnType<typeof fakeIO>, reject?: string) => {
        const calls: unknown[] = [];
        return {
            calls,
            handoff: async (data: unknown) => {
                io.calls.push("handoff");
                calls.push(data);
                if (reject != null) {
                    throw new Error(reject);
                }
            },
        };
    };

    it("gives the initiative the four answers, then tells the agent it is approved", async () => {
        const io = fakeIO();
        const h = fakeHandoff(io);
        await handOffKickoff(AGENT, kickoffState(), io, h.handoff);
        expect(h.calls).toEqual([
            {
                effortoid: "e1",
                done: "Alerts page on-call within a minute.",
                notdoing: "No new service.",
                failedif: "A page goes to the wrong person.",
                landing: "main",
            },
        ]);
        expect(io.sent).toEqual([["blk-1", "brainstorm: approved"]]);
        expect(io.calls).toEqual(["handoff", "prompt blk-1"]);
    });

    it("sends the branch landing as chosen", async () => {
        const io = fakeIO();
        const h = fakeHandoff(io);
        await handOffKickoff(AGENT, kickoffState({ kickoff: { ...KICKOFF, landing: "branch" } }), io, h.handoff);
        expect(h.calls).toMatchObject([{ landing: "branch" }]);
    });

    it("refuses a refused hand off without telling the agent anything", async () => {
        const io = fakeIO();
        const h = fakeHandoff(io, "EC-CONDUCTOR-KICKOFF: the done line is empty");
        await expect(handOffKickoff(AGENT, kickoffState(), io, h.handoff)).rejects.toThrow(
            "EC-CONDUCTOR-KICKOFF: the done line is empty"
        );
        expect(io.sent).toEqual([]);
        expect(io.woken).toEqual([]);
        expect(getBrainstorm(AGENT.id)?.sent).toBeNull();
    });

    it("refuses a file that is no kickoff, handing off and sending nothing", async () => {
        const io = fakeIO();
        const h = fakeHandoff(io);
        await expect(handOffKickoff(AGENT, STATE, io, h.handoff)).rejects.toThrow("not a kickoff");
        expect(h.calls).toEqual([]);
        expect(io.calls).toEqual([]);
    });

    it("refuses a brainstorm with no file yet", async () => {
        const io = fakeIO();
        const h = fakeHandoff(io);
        await expect(handOffKickoff(AGENT, { ...STATE, file: null } as BrainstormState, io, h.handoff)).rejects.toThrow(
            "not a kickoff"
        );
        expect(io.calls).toEqual([]);
    });

    it("refuses a kickoff with no landing, with the blocker's words", async () => {
        const io = fakeIO();
        const h = fakeHandoff(io);
        const state = kickoffState({ kickoff: { ...KICKOFF, landing: null } });
        await expect(handOffKickoff(AGENT, state, io, h.handoff)).rejects.toThrow("Answer the landing question");
        expect(h.calls).toEqual([]);
        expect(io.calls).toEqual([]);
    });

    it("refuses while the agent writes, a line already sent to it included", async () => {
        const io = fakeIO();
        const h = fakeHandoff(io);
        await expect(handOffKickoff(AGENT, kickoffState({ working: "w" }), io, h.handoff)).rejects.toThrow(
            "The agent is writing"
        );
        const pending = { ...kickoffState(), sent: { at: 1, modifiedMs: 500, kind: "line" } } as BrainstormState;
        await expect(handOffKickoff(AGENT, pending, io, h.handoff)).rejects.toThrow("The agent is writing");
        expect(h.calls).toEqual([]);
        expect(io.calls).toEqual([]);
    });

    it("leaves the record handed off when the line cannot be sent, so the press can be made again", async () => {
        const io = fakeIO(true);
        const h = fakeHandoff(io);
        await expect(handOffKickoff(AGENT, kickoffState(), io, h.handoff)).rejects.toThrow("Couldn't send to");
        expect(h.calls).toHaveLength(1);
        expect(getBrainstorm(AGENT.id)?.handedOff).toBeUndefined();
    });

    it("spends Hand off once the line is sent: the card reads the kickoff handed off", async () => {
        const io = fakeIO();
        const h = fakeHandoff(io);
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: kickoffState().file }));
        await handOffKickoff(AGENT, kickoffState(), io, h.handoff);
        expect(getBrainstorm(AGENT.id)?.handedOff).toBe(true);
        expect(shownBrainstormFile(getBrainstorm(AGENT.id))?.handedOff).toBe(true);
    });

    it("sends the line a press again finds left to send, when the record is already handed off", async () => {
        const io = fakeIO();
        const h = fakeHandoff(
            io,
            "EC-CONDUCTOR-KICKOFF: initiative e1 was already handed off to its conductor; nothing was changed"
        );
        await handOffKickoff(AGENT, kickoffState(), io, h.handoff);
        expect(io.sent).toEqual([["blk-1", "brainstorm: approved"]]);
        expect(getBrainstorm(AGENT.id)?.handedOff).toBe(true);
    });
});

describe("openRunLauncher", () => {
    it("prefills an orchestrator run for the agent's project, its goal naming the spec and its prototype the first board", () => {
        const model = fakeModel();
        openRunLauncher(model, AGENT, STATE, fakeIO());
        expect(globalStore.get(launcherPrefillAtom)).toMatchObject({
            projectName: "siem",
            shape: "orchestrator",
            goal: "Build Consumer lag alerts as specified in /p/docs/specs/lag.md.",
            prototype: "/p/.superpowers/design/lag/project/Page.dc.html",
        });
    });

    it("opens the launcher on the run half without sending", () => {
        const model = fakeModel();
        const io = fakeIO();
        openRunLauncher(model, AGENT, STATE, io);
        expect(globalStore.get(launcherPrefillAtom)).toMatchObject(
            runPrefill(FILE, { projectName: "siem", cwd: "/p" })
        );
        expect(globalStore.get(model.launcherAtom)).toBe("run");
        expect(io.sent).toEqual([]);
    });

    it("opens nothing for a brainstorm with no file yet", () => {
        const model = fakeModel();
        openRunLauncher(model, AGENT, { ...STATE, file: null }, fakeIO());
        expect(globalStore.get(launcherPrefillAtom)).toBeNull();
        expect(globalStore.get(model.launcherAtom)).toBeNull();
    });

    // run 08b690b9: the line this sent over the mod's stream never reached the agent, nothing said so, and the card
    // waited on the builder check after the run had landed. wavesrv sends it now, from CreateRun's brainstorm
    it("leaves the run's id to wavesrv: the launcher's start sends the agent nothing", async () => {
        const io = fakeIO();
        openRunLauncher(fakeModel(), AGENT, STATE, io);
        const prefill = globalStore.get(launcherPrefillAtom)!;
        expect(prefill.brainstorm).toEqual({ tab: AGENT.id, path: STATE.path });
        prefill.handback!.started("run-42");
        await flush();
        expect(io.calls).toEqual([]);
    });

    // the line wavesrv sends drew as a message you typed: since wavesrv took the send over (51814fa5c), nothing kept the
    // record Chat pairs it with
    it("keeps the record of the run line wavesrv sends, once", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, fakeIO());
        const handback = globalStore.get(launcherPrefillAtom)!.handback!;
        handback.started("run-42");
        handback.started("run-42");
        await flush();
        expect(brainstormAnswers(AGENT.id)).toMatchObject([
            { kind: "run", runId: "run-42", text: "brainstorm: run run-42", seen: 0 },
        ]);
    });

    // the duplicate run: CreateRun took ~20s, the approved line settled when the agent's turn ended, and Approve lit
    // again before the agent had heard the run's id
    it("keeps Approve off from the launcher's Start until the agent records the run", async () => {
        const io = fakeIO();
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, io);
        const handback = globalStore.get(launcherPrefillAtom)!.handback!;
        const approve = () => {
            const s = getBrainstorm(AGENT.id)!;
            return approveBlocker(shownBrainstormFile(s)!, s.starting);
        };
        expect(approve()).toBeNull();
        handback.handedOff!();
        expect(approve()).toBe(RUN_STARTING);
        // CreateRun returned: the pane shows the run before the agent writes it down
        handback.started("run-42");
        await flush();
        expect(shownBrainstormFile(getBrainstorm(AGENT.id))?.run).toBe("run-42");
        expect(approve()).toBeNull();
        // the file's own run wins once the agent has written it
        updateBrainstorm(AGENT.id, (s) => ({ ...s, sent: null, file: { ...FILE, run: "run-42" } }));
        expect(shownBrainstormFile(getBrainstorm(AGENT.id))?.run).toBe("run-42");
    });

    it("turns Approve back on when the start fails or is cancelled", () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, fakeIO());
        const handback = globalStore.get(launcherPrefillAtom)!.handback!;
        handback.handedOff!();
        expect(getBrainstorm(AGENT.id)!.starting).toEqual({ runId: null });
        handback.stopped!();
        expect(getBrainstorm(AGENT.id)!.starting).toBeNull();
    });

    it("leaves a brainstorm attached in the approved one's place alone", () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, fakeIO());
        const handback = globalStore.get(launcherPrefillAtom)!.handback!;
        attachBrainstorm(AGENT.id, { topic: "other", cwd: "/p" }, 0);
        handback.handedOff!();
        expect(getBrainstorm(AGENT.id)!.starting).toBeNull();
    });

    describe("a start the launcher queued", () => {
        it("prefills the spec as data and who waits for the run, so wavesrv can tell the agent when it starts", () => {
            openRunLauncher(fakeModel(), AGENT, STATE, fakeIO());
            expect(globalStore.get(launcherPrefillAtom)).toMatchObject({
                specPath: "/p/docs/specs/lag.md",
                brainstorm: { tab: "a1", path: STATE.path },
            });
        });

        it("tells the agent the entry's id, and sets the mark to the entry", async () => {
            updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
            const io = fakeIO();
            openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, io);
            globalStore.get(launcherPrefillAtom)!.handback!.queued!("q-3f2a");
            await flush();
            expect(io.sent).toEqual([["blk-1", "brainstorm: queued q-3f2a"]]);
            expect(getBrainstorm(AGENT.id)!.starting).toEqual({ runId: null, entryId: "q-3f2a" });
        });

        it("records no run: the agent records nothing, and wavesrv sends the run line", async () => {
            updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
            const io = fakeIO();
            openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, io);
            globalStore.get(launcherPrefillAtom)!.handback!.queued!("q-3f2a");
            await flush();
            expect(shownBrainstormFile(getBrainstorm(AGENT.id))?.run).toBeNull();
        });

        it("keeps the line as a hidden action, so no bubble for it draws in Chat", async () => {
            updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
            openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, fakeIO());
            globalStore.get(launcherPrefillAtom)!.handback!.queued!("q-3f2a");
            await flush();
            expect(brainstormAnswers(AGENT.id)).toEqual([
                expect.objectContaining({ text: "brainstorm: queued q-3f2a", kind: "action" }),
            ]);
        });

        it("sets the mark even when the line cannot be sent: the entry is queued whatever the agent hears", async () => {
            updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, fakeIO(true));
            globalStore.get(launcherPrefillAtom)!.handback!.queued!("q-3f2a");
            await flush();
            expect(getBrainstorm(AGENT.id)!.starting).toEqual({ runId: null, entryId: "q-3f2a" });
            expect(warn).toHaveBeenCalled();
            warn.mockRestore();
        });

        it("leaves a brainstorm attached in the approved one's place alone", () => {
            updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
            openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, fakeIO());
            const handback = globalStore.get(launcherPrefillAtom)!.handback!;
            attachBrainstorm(AGENT.id, { topic: "other", cwd: "/p" }, 0);
            handback.queued!("q-3f2a");
            expect(getBrainstorm(AGENT.id)!.starting).toBeNull();
        });
    });
});

// New run on a saved design hands the run back to the brainstorm the design came from, the way Approve does: the same four
// callbacks, built outside the launcher
describe("openRunLauncher on a design saved for later", () => {
    const KEPT: SavedDesignRef = {
        oref: "effort:e1",
        title: "Parser work",
        label: "Consumer lag alerts",
        status: "pending",
        later: true,
        running: false,
        design: { savedts: 100, brainstorm: { tab: "a1", path: STATE.path } },
    };

    afterEach(() => {
        globalStore.set(savedDesignsAtom, []);
    });

    it("hands the chunk that keeps the design to the run, so a built design does not stay in Later", () => {
        globalStore.set(savedDesignsAtom, [KEPT]);
        openRunLauncher(fakeModel(), AGENT, STATE, fakeIO());
        expect(globalStore.get(launcherPrefillAtom)?.chunks).toEqual([
            { effortoid: "e1", chunklabel: "Consumer lag alerts" },
        ]);
    });

    it("hands over the chunk the file has changed since too: the design was talked on, and is what is built", () => {
        globalStore.set(savedDesignsAtom, [{ ...KEPT, design: { ...KEPT.design, savedts: 1 } }]);
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE, modifiedMs: 9999 }));
        openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, fakeIO());
        expect(globalStore.get(launcherPrefillAtom)?.chunks).toHaveLength(1);
    });

    it("hands over nothing for a design no chunk keeps, one another brainstorm's chunk keeps, or one a run has", () => {
        openRunLauncher(fakeModel(), AGENT, STATE, fakeIO());
        expect(globalStore.get(launcherPrefillAtom)).not.toHaveProperty("chunks");
        const other = { ...KEPT, design: { savedts: 1, brainstorm: { tab: "a9", path: "/q/brainstorm.json" } } };
        globalStore.set(savedDesignsAtom, [other, { ...KEPT, running: true }]);
        openRunLauncher(fakeModel(), AGENT, STATE, fakeIO());
        expect(globalStore.get(launcherPrefillAtom)).not.toHaveProperty("chunks");
    });
});

describe("saveForLater", () => {
    const AT = { x: 10, y: 20 };
    const ready = (file: BrainstormFile = FILE) => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file }));
        return getBrainstorm(AGENT.id)!;
    };
    // what saveDesign is given, and what the press of Save for later does with the answer
    const recorder = (rtn = true) => {
        const inputs: SaveDesignInput[] = [];
        return {
            inputs,
            save: async (i: SaveDesignInput) => {
                inputs.push(i);
                return rtn;
            },
        };
    };

    it("saves what Approve would open New run with, the design's title and the brainstorm, at the press", async () => {
        const rec = recorder();
        expect(await saveForLater(fakeModel(), AGENT, ready(), AT, fakeIO(), rec.save)).toBe(true);
        expect(rec.inputs).toHaveLength(1);
        expect(rec.inputs[0]).toMatchObject({
            agent: AGENT,
            at: AT,
            design: {
                title: "Consumer lag alerts",
                project: "siem",
                spec: "/p/docs/specs/lag.md",
                board: "/p/.superpowers/design/lag/project/Page.dc.html",
                shape: "orchestrator",
                brainstorm: { tab: "a1", path: STATE.path },
            },
        });
        expect(rec.inputs[0].design).not.toHaveProperty("savedts");
    });

    it("tells the agent one line, the initiative named, and keeps it as a hidden action", async () => {
        const rec = recorder();
        const io = fakeIO();
        await saveForLater(fakeModel(), AGENT, ready(), AT, io, rec.save);
        expect(io.sent).toEqual([]);
        await rec.inputs[0].tell("Parser work");
        expect(io.sent).toEqual([["blk-1", "brainstorm: saved Parser work"]]);
        expect(brainstormAnswers(AGENT.id)).toMatchObject([
            { kind: "action", text: "brainstorm: saved Parser work", n: 0 },
        ]);
        // a line the agent was told to stop on never reads as it writing: the shown file keeps its Approve
        expect(getBrainstorm(AGENT.id)?.sent?.kind).toBe("saved");
        expect(shownBrainstormFile(getBrainstorm(AGENT.id))?.working).toBeNull();
    });

    it("saves nothing, and sends nothing, when the press finds the design not settled", async () => {
        const rec = recorder();
        const io = fakeIO();
        const writing = ready({ ...FILE, working: "Writing it" });
        await expect(saveForLater(fakeModel(), AGENT, writing, AT, io, rec.save)).rejects.toThrow(
            "The agent is writing"
        );
        expect(rec.inputs).toEqual([]);
        expect(io.sent).toEqual([]);
    });

    it("saves nothing for a kickoff, which is handed off, and for a brainstorm with no file", async () => {
        const rec = recorder();
        const kickoff = { effort: "e", done: "d", notdoing: "n", failedif: "f", landing: "main" as const };
        await expect(
            saveForLater(fakeModel(), AGENT, ready({ ...FILE, kickoff }), AT, fakeIO(), rec.save)
        ).rejects.toThrow("kickoff");
        await expect(
            saveForLater(fakeModel(), AGENT, { ...STATE, file: null }, AT, fakeIO(), rec.save)
        ).rejects.toThrow("not read yet");
        expect(rec.inputs).toEqual([]);
    });

    it("refuses once the picker closes on a design that changed, or on another brainstorm in its place", async () => {
        const rec = recorder();
        await saveForLater(fakeModel(), AGENT, ready(), AT, fakeIO(), rec.save);
        const refuse = rec.inputs[0].refuse!;
        expect(refuse()).toBeNull();
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: { ...FILE, working: "Taking in your change." } }));
        expect(refuse()).toBe("The agent is writing; this opens when it is done");
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE, queued: true }));
        expect(refuse()).toBe("A run is queued for this design");
        attachBrainstorm(AGENT.id, { topic: "other", cwd: "/p" }, 5);
        expect(refuse()).toBe("The brainstorm changed, so nothing was saved.");
    });

    it("refuses once the picker closes on a design a run took, with the sentence that says so", async () => {
        const rec = recorder();
        await saveForLater(fakeModel(), AGENT, ready(), AT, fakeIO(), rec.save);
        const refuse = rec.inputs[0].refuse!;
        expect(refuse()).toBeNull();
        // the run starts while the picker is open: the file gains its run, which approveBlocker answers null to
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: { ...FILE, run: "run-42" } }));
        expect(refuse()).toBe("A run was started for this design, so nothing was saved.");
    });

    it("saves nothing at the press either, for a file that already has a run", async () => {
        const rec = recorder();
        const io = fakeIO();
        const taken = ready({ ...FILE, run: "run-42" });
        await expect(saveForLater(fakeModel(), AGENT, taken, AT, io, rec.save)).rejects.toThrow(
            "A run was started for this design, so nothing was saved."
        );
        expect(rec.inputs).toEqual([]);
        expect(io.sent).toEqual([]);
    });

    it("answers false when the picker was closed, and lets a failed write through", async () => {
        expect(await saveForLater(fakeModel(), AGENT, ready(), AT, fakeIO(), recorder(false).save)).toBe(false);
        const failing = async () => {
            throw new Error("the initiative is gone");
        };
        await expect(saveForLater(fakeModel(), AGENT, ready(), AT, fakeIO(), failing)).rejects.toThrow(
            "the initiative is gone"
        );
    });
});

describe("brainstormHandback", () => {
    it("hands back the four callbacks openRunLauncher's prefill carries", () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        openRunLauncher(fakeModel(), AGENT, getBrainstorm(AGENT.id)!, fakeIO());
        const opened = globalStore.get(launcherPrefillAtom)!.handback!;
        const built = brainstormHandback(AGENT, STATE.path, fakeIO());
        expect(Object.keys(built).sort()).toEqual(Object.keys(opened).sort());
        expect(Object.keys(built).sort()).toEqual(["handedOff", "queued", "started", "stopped"]);
    });

    it("keeps the record of the run line wavesrv sends, once, and Approve off until it is recorded", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        const io = fakeIO();
        const handback = brainstormHandback(AGENT, STATE.path, io);
        handback.handedOff!();
        expect(getBrainstorm(AGENT.id)!.starting).toEqual({ runId: null });
        handback.started("run-42");
        handback.started("run-42");
        await flush();
        expect(io.calls).toEqual([]); // wavesrv tells the agent the run's id
        expect(getBrainstorm(AGENT.id)!.starting).toEqual({ runId: "run-42" });
        expect(brainstormAnswers(AGENT.id)).toMatchObject([
            { kind: "run", runId: "run-42", text: "brainstorm: run run-42", seen: 0 },
        ]);
        handback.stopped!();
        expect(getBrainstorm(AGENT.id)!.starting).toBeNull();
    });

    it("tells the agent the queued entry's id and sets the mark to it", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        const io = fakeIO();
        brainstormHandback(AGENT, STATE.path, io).queued!("q-3f2a");
        await flush();
        expect(io.sent).toEqual([["blk-1", "brainstorm: queued q-3f2a"]]);
        expect(getBrainstorm(AGENT.id)!.starting).toEqual({ runId: null, entryId: "q-3f2a" });
    });

    it("leaves a brainstorm attached in the saved one's place alone", () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: FILE }));
        const handback = brainstormHandback(AGENT, STATE.path, fakeIO());
        attachBrainstorm(AGENT.id, { topic: "other", cwd: "/p" }, 0);
        handback.handedOff!();
        expect(getBrainstorm(AGENT.id)!.starting).toBeNull();
    });
});

describe("closeBrainstorm", () => {
    it("tells the agent, then closes the pane", async () => {
        const io = fakeIO();
        const order: string[] = [];
        const dismiss = async (id: string) => {
            order.push(...io.calls, `dismiss ${id}`);
        };
        await closeBrainstorm(AGENT, io, dismiss);
        expect(io.sent).toEqual([["blk-1", "brainstorm: close"]]);
        expect(order).toEqual(["prompt blk-1", "dismiss a1"]);
    });

    it("stops a judge still weighing before the line goes", async () => {
        updateBrainstorm(AGENT.id, (s) => ({ ...s, file: WAIT }));
        const io = fakeIO();
        await closeBrainstorm(AGENT, io, async () => {});
        expect(io.calls).toEqual(["stop blk-1", "prompt blk-1"]);
    });

    it("closes the pane even when the line cannot be sent", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const dismissed: string[] = [];
        await closeBrainstorm(AGENT, fakeIO(true), async (id) => {
            dismissed.push(id);
        });
        expect(dismissed).toEqual(["a1"]);
        warn.mockRestore();
    });
});
