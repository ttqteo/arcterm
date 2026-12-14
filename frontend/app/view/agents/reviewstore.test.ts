// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom, type PrimitiveAtom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// wavesrv's two review commands and the close path, which these tests only ask about: what went out, and in which order
const mocks = vi.hoisted(() => ({
    stream: vi.fn(),
    keep: vi.fn(),
    closeEach: vi.fn(),
}));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { ReviewSidebarCommand: mocks.stream, ReviewSidebarKeepCommand: mocks.keep },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("./agentactions", () => ({ closeSessionsEach: mocks.closeEach }));

import { centerModeAtom, showTerminal } from "./agentcenter";
import type { SurfaceKey } from "./agents";
import type { AgentVM } from "./agentsviewmodel";
import {
    cancelReview,
    closeReviewed,
    finishReview,
    openReview,
    readAgain,
    reviewSessionAtom,
    reviewStateAtom,
    setReviewPick,
    toggleKeptEarlier,
    type ReviewModel,
} from "./reviewstore";
import { NO_LINEAGE } from "./runlineage";

const path = (id: string) => `/t/${id}.jsonl`;
const agent = (id: string, extra: Partial<AgentVM> = {}): AgentVM =>
    ({
        id,
        name: `agent ${id}`,
        task: "",
        state: "idle",
        agent: "claude",
        transcriptPath: path(id),
        ...extra,
    }) as AgentVM;

const model = (agents: AgentVM[]) => {
    const m = {
        agentsAtom: atom(agents) as PrimitiveAtom<AgentVM[]>,
        lineageAtom: atom(NO_LINEAGE),
        projectFilterAtom: atom("all") as PrimitiveAtom<string>,
        dismissedAtom: atom(new Set<string>()),
        pendingLaunchesAtom: atom([]),
        surfaceAtom: atom<SurfaceKey>("cockpit") as PrimitiveAtom<SurfaceKey>,
        structuralNowAtom: atom(Date.now()),
    };
    return m as unknown as ReviewModel & typeof m;
};

const read = (id: string, suggest: "close" | "keep", summary = `read ${id}`): SidebarReviewResult => ({
    id,
    status: "read",
    summary,
    suggest,
});

// A stream the test drives: it yields `results` as they are pushed, waits while open, and ends on end() or return()
function openStream() {
    const queue: SidebarReviewResult[] = [];
    let wake: (() => void) | null = null;
    let ended = false;
    let failure: Error | null = null;
    const poke = () => {
        wake?.();
        wake = null;
    };
    const s = {
        returned: false,
        push(...rs: SidebarReviewResult[]) {
            queue.push(...rs);
            poke();
        },
        end() {
            ended = true;
            poke();
        },
        fail(err: Error) {
            failure = err;
            poke();
        },
        gen: (async function* () {
            for (;;) {
                if (failure != null) {
                    throw failure;
                }
                const next = queue.shift();
                if (next != null) {
                    yield next;
                    continue;
                }
                if (ended || s.returned) {
                    return;
                }
                await new Promise<void>((res) => (wake = res));
            }
        })(),
    };
    const gen = s.gen;
    const ret = gen.return.bind(gen);
    gen.return = (v) => {
        s.returned = true;
        poke();
        return ret(v);
    };
    return s;
}

const flush = () => new Promise<void>((res) => setTimeout(res, 0));
const session = () => globalStore.get(reviewSessionAtom);
const streams: ReturnType<typeof openStream>[] = [];

beforeEach(() => {
    streams.length = 0;
    mocks.stream.mockReset().mockImplementation(() => {
        const s = openStream();
        streams.push(s);
        return s.gen;
    });
    mocks.keep.mockReset().mockResolvedValue(undefined);
    mocks.closeEach.mockReset().mockResolvedValue(new Map());
    globalStore.set(reviewSessionAtom, null);
    globalStore.set(centerModeAtom, "terminal");
});

afterEach(() => {
    cancelReview();
    vi.restoreAllMocks();
});

describe("openReview", () => {
    it("opens the page at once with every agent of the sidebar as a row, and lands on the Agent surface", () => {
        const m = model([agent("a"), agent("b"), agent("t", { kind: "terminal" })]);
        openReview(m);
        expect(globalStore.get(centerModeAtom)).toBe("review");
        expect(globalStore.get(m.surfaceAtom)).toBe("agent");
        expect(session()?.ids).toEqual(["a", "b"]);
        expect(globalStore.get(reviewStateAtom(m))?.agents.map((a) => a.id)).toEqual(["a", "b"]);
    });

    it("starts one stream carrying the facts of each row, with a timeout of ⌈rows/2⌉ minutes and one more", () => {
        openReview(model([agent("a"), agent("b"), agent("c", { committed: true })]));
        expect(mocks.stream).toHaveBeenCalledTimes(1);
        const [, data, opts] = mocks.stream.mock.calls[0];
        expect(data.agents.map((f: SidebarReviewAgent) => f.id)).toEqual(["a", "b", "c"]);
        expect(data.agents[2]).toMatchObject({ transcriptpath: path("c"), harness: "claude", committed: true });
        expect(opts).toEqual({ timeout: 180_000 });
    });

    it("starts no stream, and shows an empty page, when the sidebar holds no agent", () => {
        const m = model([]);
        openReview(m);
        expect(mocks.stream).not.toHaveBeenCalled();
        expect(session()?.ids).toEqual([]);
        expect(globalStore.get(centerModeAtom)).toBe("review");
    });

    it("puts each answer in `reads` as it lands", async () => {
        openReview(model([agent("a"), agent("b")]));
        streams[0].push(read("a", "close"));
        await flush();
        expect(Object.keys(session()!.reads)).toEqual(["a"]);
        streams[0].push(read("b", "keep"));
        await flush();
        expect(Object.keys(session()!.reads)).toEqual(["a", "b"]);
    });

    it("shows the page of the session already open, with no second stream", () => {
        const m = model([agent("a")]);
        openReview(m);
        const first = session();
        showTerminal();
        openReview(m);
        expect(globalStore.get(centerModeAtom)).toBe("review");
        expect(session()).toBe(first);
        expect(mocks.stream).toHaveBeenCalledTimes(1);
    });

    it("keeps the session when an agent is opened (showTerminal), and its picks with it", () => {
        const m = model([agent("a"), agent("b")]);
        openReview(m);
        setReviewPick("a", "close");
        showTerminal();
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
        expect(session()?.flips).toEqual({ a: "close" });
        expect(streams[0].returned).toBe(false);
    });
});

describe("the page's rows", () => {
    it("narrow to the agents the sidebar still lists (D5), and add nobody until Read again", () => {
        const m = model([agent("a"), agent("b")]);
        openReview(m);
        globalStore.set(m.agentsAtom, [agent("b"), agent("c")]);
        expect(globalStore.get(reviewStateAtom(m))?.agents.map((a) => a.id)).toEqual(["b"]);
    });

    it("leave the page when the project filter hides them", () => {
        const m = model([agent("a", { project: "x" }), agent("b", { project: "y" })]);
        openReview(m);
        globalStore.set(m.projectFilterAtom, "y");
        expect(globalStore.get(reviewStateAtom(m))?.agents.map((a) => a.id)).toEqual(["b"]);
    });

    it("follow the rules with the sidebar's inputs: idle, committed and read is Close; an agent that starts working is Keep", () => {
        const m = model([agent("a", { committed: true })]);
        openReview(m);
        expect(globalStore.get(reviewStateAtom(m))?.view.groups.close.map((r) => r.id)).toEqual(["a"]);
        globalStore.set(m.agentsAtom, [agent("a", { committed: true, state: "working" })]);
        expect(globalStore.get(reviewStateAtom(m))?.view.groups.keep.map((r) => r.id)).toEqual(["a"]);
    });

    it("is null with no session", () => {
        expect(globalStore.get(reviewStateAtom(model([agent("a")])))).toBeNull();
    });
});

describe("a read that fails", () => {
    it("marks every unanswered row failed with the stream's message, and logs it", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        openReview(model([agent("a"), agent("b")]));
        streams[0].push(read("a", "keep"));
        await flush();
        streams[0].fail(new Error("the socket dropped"));
        await flush();
        expect(session()?.reads.a.status).toBe("read");
        expect(session()?.reads.b).toEqual({ id: "b", status: "failed", error: "the socket dropped" });
        expect(log).toHaveBeenCalled();
    });

    it("marks the rows a finished stream left unanswered as failed, so none waits on Reading… for ever", async () => {
        openReview(model([agent("a"), agent("b")]));
        streams[0].push(read("a", "keep"));
        streams[0].end();
        await flush();
        expect(session()?.reads.b?.status).toBe("failed");
    });
});

describe("readAgain", () => {
    it("adds the agents that joined the sidebar, drops the failed answers, cancels the read and streams every row again", async () => {
        const m = model([agent("a"), agent("b")]);
        openReview(m);
        streams[0].push(read("a", "keep"), { id: "b", status: "failed", error: "timed out" });
        await flush();
        globalStore.set(m.agentsAtom, [agent("a"), agent("b"), agent("c")]);
        readAgain(m);
        expect(streams[0].returned).toBe(true);
        expect(mocks.stream).toHaveBeenCalledTimes(2);
        const facts = mocks.stream.mock.calls[1][1].agents.map((f: SidebarReviewAgent) => f.id);
        expect(facts).toEqual(["a", "b", "c"]);
        expect(session()?.ids).toEqual(["a", "b", "c"]);
        expect(Object.keys(session()!.reads)).toEqual(["a"]);
        streams[1].push(read("b", "close"));
        await flush();
        expect(session()?.reads.b.status).toBe("read");
    });

    it("ignores what the cancelled stream says afterwards", async () => {
        const m = model([agent("a")]);
        openReview(m);
        readAgain(m);
        streams[0].push(read("a", "close", "stale"));
        await flush();
        expect(session()?.reads.a).toBeUndefined();
        streams[1].push(read("a", "keep", "fresh"));
        await flush();
        expect(session()?.reads.a.summary).toBe("fresh");
    });

    it("does not read the rows Close N closed, nor the agents the sidebar dropped", async () => {
        const m = model([agent("a"), agent("b")]);
        openReview(m);
        globalStore.set(m.agentsAtom, [agent("a")]);
        readAgain(m);
        expect(mocks.stream.mock.calls[1][1].agents.map((f: SidebarReviewAgent) => f.id)).toEqual(["a"]);
    });

    it("does nothing with no review open", () => {
        readAgain(model([agent("a")]));
        expect(mocks.stream).not.toHaveBeenCalled();
    });
});

describe("picks", () => {
    it("records every press, one equal to the suggestion too, and clears the row's close error", () => {
        const m = model([agent("a"), agent("b")]);
        openReview(m);
        globalStore.set(reviewSessionAtom, { ...session()!, closeErrors: { a: "boom", b: "bang" } });
        setReviewPick("a", "keep");
        expect(session()?.flips).toEqual({ a: "keep" });
        expect(session()?.closeErrors).toEqual({ b: "bang" });
    });

    it("keeps Kept earlier open or folded", () => {
        openReview(model([agent("a")]));
        expect(session()?.keptOpen).toBe(false);
        toggleKeptEarlier();
        expect(session()?.keptOpen).toBe(true);
        toggleKeptEarlier();
        expect(session()?.keptOpen).toBe(false);
    });
});

describe("closeReviewed", () => {
    // a closes (rule: idle, committed and read), b stays (haiku: keep) with its kept mark
    const reviewed = async () => {
        const m = model([agent("a", { committed: true }), agent("b")]);
        openReview(m);
        streams[0].push(read("a", "close"), read("b", "keep"));
        await flush();
        return m;
    };

    it("sends the kept marks before the first close, with the transcripts of the rows left on Keep", async () => {
        const order: string[] = [];
        mocks.keep.mockImplementation(async () => void order.push("keep"));
        mocks.closeEach.mockImplementation(async () => {
            order.push("close");
            return new Map();
        });
        const m = await reviewed();
        await closeReviewed(m);
        expect(order).toEqual(["keep", "close"]);
        expect(mocks.keep).toHaveBeenCalledWith({}, { transcriptpaths: [path("b")] });
        expect(mocks.closeEach.mock.calls[0][0].map((v: { id: string }) => v.id)).toEqual(["a"]);
        expect(mocks.closeEach.mock.calls[0][0][0]).toMatchObject({
            id: "a",
            name: "agent a",
            transcriptPath: path("a"),
        });
    });

    it("still closes when the keep command fails, and logs the failure", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        mocks.keep.mockRejectedValue(new Error("wavesrv is gone"));
        const m = await reviewed();
        await closeReviewed(m);
        expect(mocks.closeEach).toHaveBeenCalledTimes(1);
        expect(log).toHaveBeenCalled();
    });

    it("lets the page fold the closed rows and leave once every close went through", async () => {
        const m = await reviewed();
        await closeReviewed(m);
        const s = session()!;
        expect(s.closed).toEqual(["a"]);
        expect(s.leaving).toBe(true);
        expect(s.closing).toBe(false);
        // the closed row is gone from the page though the roster still lists it; the page ends the session
        expect(globalStore.get(reviewStateAtom(m))?.agents.map((a) => a.id)).toEqual(["b"]);
        finishReview();
        expect(session()).toBeNull();
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
    });

    it("leaves the session open, with that row's error, when a close fails", async () => {
        mocks.closeEach.mockResolvedValue(new Map([["a", "tab a not found in workspace"]]));
        const m = await reviewed();
        await closeReviewed(m);
        const s = session()!;
        expect(s.leaving).toBe(false);
        expect(s.closed).toEqual([]);
        expect(s.closeErrors).toEqual({ a: "tab a not found in workspace" });
        expect(globalStore.get(centerModeAtom)).toBe("review");
        const view = globalStore.get(reviewStateAtom(m))!.view;
        expect(view.groups.close.map((r) => [r.id, r.error])).toEqual([["a", "tab a not found in workspace"]]);
    });

    it("keeps the rows that closed folded away when another one failed, and tries a failed one again on the next press", async () => {
        const m = model([agent("a", { committed: true }), agent("b", { committed: true })]);
        openReview(m);
        mocks.closeEach.mockResolvedValueOnce(new Map([["b", "nope"]]));
        await closeReviewed(m);
        expect(session()?.closed).toEqual(["a"]);
        expect(session()?.closeErrors).toEqual({ b: "nope" });
        await closeReviewed(m);
        expect(mocks.closeEach.mock.calls[1][0].map((v: { id: string }) => v.id)).toEqual(["b"]);
        expect(session()?.closed).toEqual(["a", "b"]);
        expect(session()?.closeErrors).toEqual({});
        expect(session()?.leaving).toBe(true);
    });

    it("writes the marks and ends the session for Close nothing, closing nothing", async () => {
        const m = model([agent("b")]);
        openReview(m);
        streams[0].push(read("b", "keep"));
        await flush();
        await closeReviewed(m);
        expect(mocks.keep).toHaveBeenCalledWith({}, { transcriptpaths: [path("b")] });
        expect(mocks.closeEach).not.toHaveBeenCalled();
        expect(session()).toBeNull();
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
        expect(streams[0].returned).toBe(true);
    });

    it("sends no keep command when no row carries a mark", async () => {
        const m = model([agent("a", { committed: true })]);
        openReview(m);
        await closeReviewed(m);
        expect(mocks.keep).not.toHaveBeenCalled();
        expect(mocks.closeEach).toHaveBeenCalledTimes(1);
    });

    it("ends the session at once when the page is not on screen to fold the rows", async () => {
        const m = await reviewed();
        showTerminal();
        await closeReviewed(m);
        expect(session()).toBeNull();
    });

    it("does not start a second close while one runs", async () => {
        let release: (v: Map<string, string>) => void = () => {};
        mocks.closeEach.mockImplementation(() => new Promise<Map<string, string>>((res) => (release = res)));
        const m = await reviewed();
        const first = closeReviewed(m);
        await flush();
        await closeReviewed(m);
        expect(mocks.closeEach).toHaveBeenCalledTimes(1);
        release(new Map());
        await first;
    });

    it("lands nothing in a session that was cancelled while the closes ran", async () => {
        let release: (v: Map<string, string>) => void = () => {};
        mocks.closeEach.mockImplementation(() => new Promise<Map<string, string>>((res) => (release = res)));
        const m = await reviewed();
        const closing = closeReviewed(m);
        await flush();
        cancelReview();
        openReview(m);
        const fresh = session();
        release(new Map());
        await closing;
        expect(session()).toBe(fresh);
        expect(session()?.closed).toEqual([]);
    });
});

describe("cancelReview", () => {
    it("ends the session, sends no keep command, ends the read and leaves the page", async () => {
        const m = model([agent("a"), agent("b")]);
        openReview(m);
        streams[0].push(read("b", "keep"));
        await flush();
        cancelReview();
        expect(mocks.keep).not.toHaveBeenCalled();
        expect(mocks.closeEach).not.toHaveBeenCalled();
        expect(session()).toBeNull();
        expect(streams[0].returned).toBe(true);
        expect(globalStore.get(centerModeAtom)).toBe("terminal");
    });

    it("leaves another centre mode alone", () => {
        const m = model([agent("a")]);
        openReview(m);
        globalStore.set(centerModeAtom, "council");
        cancelReview();
        expect(globalStore.get(centerModeAtom)).toBe("council");
    });

    it("starts the next review from nothing: no old picks come back", () => {
        const m = model([agent("a")]);
        openReview(m);
        setReviewPick("a", "close");
        cancelReview();
        openReview(m);
        expect(session()?.flips).toEqual({});
    });
});
