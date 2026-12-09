// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const hoisted = vi.hoisted(() => ({
    handler: null as null | ((event: { data?: unknown }) => void),
    blob: vi.fn(),
    file: vi.fn(),
}));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        CouncilGetCommand: vi.fn(),
        CouncilListCommand: vi.fn(),
        CouncilStartCommand: vi.fn(),
        CouncilReplyCommand: vi.fn(),
        CouncilAskTooCommand: vi.fn(),
        CouncilContinueCommand: vi.fn(),
        CouncilDraftCommand: vi.fn(),
        CouncilSummarizeCommand: vi.fn(),
        CouncilStopCommand: vi.fn(),
        CouncilDeleteCommand: vi.fn(),
        CouncilRetryCommand: vi.fn(),
        CouncilSuggestCommand: vi.fn(),
        CouncilAutoGenerateCommand: vi.fn(),
        CouncilEstimateCommand: vi.fn(),
        CouncilSaveDocCommand: vi.fn(),
        CouncilRolesCommand: vi.fn(),
        CouncilSaveGroupCommand: vi.fn(),
        CouncilRateCommand: vi.fn(),
        CouncilThumbCommand: vi.fn(),
        CouncilFinalPickCommand: vi.fn(),
        CouncilDirectionCommand: vi.fn(),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: { client: true } }));
vi.mock("@/app/store/wps", () => ({
    waveEventSubscribeSingle: vi.fn((sub: { handler: (event: { data?: unknown }) => void }) => {
        hoisted.handler = sub.handler;
        return () => {};
    }),
}));
vi.mock("@/app/view/term/termutil", () => ({
    createTempFileFromBlob: hoisted.blob,
    createTempFileFromFile: hoisted.file,
}));

import { globalStore } from "@/app/store/jotaiStore";
import { RpcApi } from "@/app/store/wshclientapi";
import { TabRpcClient } from "@/app/store/wshrpcutil";
import { emptyCouncilDraft } from "./councilmodel";
import {
    addCouncilImages,
    addDraftImage,
    askCouncilSeatToo,
    autoGenerateCouncil,
    clearCouncilImages,
    clearDraftImages,
    closeCouncilSources,
    continueCouncil,
    councilAtom,
    councilChatDraftAtom,
    councilListAtom,
    councilOpenProposalAtom,
    councilRoles,
    councilSelAtom,
    councilSetupDraftAtom,
    councilSourcesAtom,
    councilViewAtom,
    deleteCouncil,
    directionCouncil,
    draftCouncil,
    estimateCouncil,
    finalPickCouncil,
    loadCouncil,
    loadCouncils,
    openCouncilSources,
    patchDraftImage,
    rateCouncil,
    removeCouncilImage,
    removeDraftImage,
    replyCouncil,
    retryExpert,
    saveCouncilDoc,
    saveCouncilGroup,
    setDraftReplyTo,
    startCouncil,
    startSavedCouncil,
    stopCouncil,
    suggestCouncil,
    summarizeCouncil,
    thumbCouncil,
} from "./councilstore";
import { MAX_TASK_IMAGES, type TaskImage } from "./launcherimages";
import { MAX_UPLOAD_BYTES } from "./uploadfile";

const council = (id: string, project: string, extra: Partial<Council> = {}): Council => ({
    id,
    project,
    feature: `feature ${id}`,
    experts: [],
    state: "running",
    round: 1,
    tokens: 0,
    calls: 0,
    created: 1,
    updated: 1,
    ...extra,
});

const get = vi.mocked(RpcApi.CouncilGetCommand);
const list = vi.mocked(RpcApi.CouncilListCommand);

// the event handler is installed by the first load
const emit = (data: CouncilChangedData) => hoisted.handler!({ data });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
    for (const fn of Object.values(RpcApi)) {
        vi.mocked(fn).mockReset();
    }
});

describe("loading", () => {
    it("reads a project's councils brief into its list, and leaves the atoms already read as they are", async () => {
        const whole = council("a1", "D:\\code\\a", {
            proposals: [{ id: "P1", author: "ux", title: "T", argument: "A", ts: 1 }],
        });
        get.mockResolvedValue(whole);
        await loadCouncil("a1");
        get.mockClear();
        list.mockResolvedValue([council("a1", "D:\\code\\a", { round: 2 }), council("a2", "D:\\code\\a")]);
        await loadCouncils("D:\\code\\a");
        expect(list).toHaveBeenCalledWith(TabRpcClient, { project: "D:\\code\\a", brief: true });
        expect(globalStore.get(councilListAtom("D:\\code\\a"))?.map((c) => c.id)).toEqual(["a1", "a2"]);
        // a brief row never stands in for the whole council a view holds, and the row is no newer: nothing is read
        expect(globalStore.get(councilAtom("a1"))).toBe(whole);
        expect(globalStore.get(councilAtom("a2"))).toBeNull();
        expect(get).not.toHaveBeenCalled();
    });

    it("answers loads of one project that come while its read is under way with that one read", async () => {
        let answer!: (v: Council[]) => void;
        list.mockReturnValueOnce(new Promise<Council[]>((r) => (answer = r)));
        const first = loadCouncils("/p/join");
        const second = loadCouncils("/p/join");
        answer([council("j1", "/p/join")]);
        await Promise.all([first, second]);
        expect(list).toHaveBeenCalledTimes(1);
        expect(globalStore.get(councilListAtom("/p/join"))?.map((c) => c.id)).toEqual(["j1"]);
        // once it has landed, a load reads again
        list.mockResolvedValueOnce([council("j1", "/p/join"), council("j2", "/p/join")]);
        await loadCouncils("/p/join");
        expect(list).toHaveBeenCalledTimes(2);
    });

    it("keeps two spellings of one project in one list atom", async () => {
        list.mockResolvedValue([council("b1", "D:\\code\\b")]);
        await loadCouncils("D:\\code\\b");
        expect(globalStore.get(councilListAtom("d:/code/b/"))?.map((c) => c.id)).toEqual(["b1"]);
    });

    it("leaves what was loaded when a load fails", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        get.mockResolvedValueOnce(council("c1", "/p"));
        await loadCouncil("c1");
        get.mockRejectedValueOnce(new Error("gone"));
        await loadCouncil("c1");
        expect(globalStore.get(councilAtom("c1"))?.id).toBe("c1");
        quiet.mockRestore();
    });

    it("drops an earlier load's late answer", async () => {
        let slow: (c: Council) => void = () => {};
        get.mockImplementationOnce(() => new Promise<Council>((resolve) => (slow = resolve)));
        const first = loadCouncil("d1");
        get.mockResolvedValueOnce(council("d1", "/p", { round: 2 }));
        await loadCouncil("d1");
        slow(council("d1", "/p", { round: 1 }));
        await first;
        expect(globalStore.get(councilAtom("d1"))?.round).toBe(2);
    });
});

// An event reloads the one council it names (Get), never a list. knownProjects and knownCouncils are module-level and
// the tests above read lists, so each of these reads a module of its own.
describe("council:changed", () => {
    async function fresh() {
        vi.resetModules();
        const store = await import("./councilstore");
        const { globalStore } = await import("@/app/store/jotaiStore");
        const { RpcApi } = await import("@/app/store/wshclientapi");
        return {
            ...store,
            globalStore,
            get: vi.mocked(RpcApi.CouncilGetCommand),
            list: vi.mocked(RpcApi.CouncilListCommand),
        };
    }
    type Fresh = Awaited<ReturnType<typeof fresh>>;
    // what the server answers for a project: its non-bench councils, newest save first, then by id
    const serves = (m: Fresh, all: Council[]) =>
        m.list.mockImplementation(async (_client, data) =>
            all
                .filter((c) => !c.bench && (data.project === "" || c.project === data.project))
                .sort((a, b) => b.updated - a.updated || (a.id < b.id ? -1 : 1))
        );
    const idsOf = (m: Fresh, project: string) => m.globalStore.get(m.councilListAtom(project))?.map((c) => c.id);

    it("reads the one council that changed and puts it first in each list that read it, listing nothing", async () => {
        const m = await fresh();
        const all = [
            council("e1", "/p/e", { updated: 1 }),
            council("e2", "/p/e", { updated: 2 }),
            council("e3", "/p/other", { updated: 3 }),
        ];
        serves(m, all);
        m.get.mockResolvedValue(all[0]);
        await m.loadCouncil("e1");
        await m.loadCouncils("/p/e");
        await m.loadCouncils("");
        m.get.mockClear();
        m.list.mockClear();

        const saved = council("e1", "/p/e", { updated: 5, round: 3 });
        m.get.mockResolvedValue(saved);
        emit({ id: "e1", project: "/p/e" });
        await settle();
        expect(m.get).toHaveBeenCalledTimes(1);
        expect(m.get).toHaveBeenCalledWith(TabRpcClient, { id: "e1" });
        expect(m.list).not.toHaveBeenCalled();
        expect(m.globalStore.get(m.councilAtom("e1"))).toEqual(saved);
        expect(idsOf(m, "/p/e")).toEqual(["e1", "e2"]);
        expect(idsOf(m, "")).toEqual(["e1", "e3", "e2"]);

        // exactly what a full reload leaves
        const spliced = {
            project: m.globalStore.get(m.councilListAtom("/p/e")),
            every: m.globalStore.get(m.councilListAtom("")),
        };
        all[0] = saved;
        await m.loadCouncils("/p/e");
        await m.loadCouncils("");
        expect(m.globalStore.get(m.councilListAtom("/p/e"))).toEqual(spliced.project);
        expect(m.globalStore.get(m.councilListAtom(""))).toEqual(spliced.every);
    });

    it("fetches a council no list holds yet and inserts it by its updated time, listing nothing", async () => {
        const m = await fresh();
        serves(m, [council("a", "/p/n", { updated: 3 }), council("b", "/p/n", { updated: 1 })]);
        await m.loadCouncils("/p/n");
        await m.loadCouncils("");
        m.list.mockClear();

        m.get.mockResolvedValue(council("n1", "/p/n", { updated: 2 }));
        emit({ id: "n1", project: "/p/n" });
        await settle();
        expect(m.get).toHaveBeenCalledTimes(1);
        expect(m.list).not.toHaveBeenCalled();
        expect(idsOf(m, "/p/n")).toEqual(["a", "n1", "b"]);
        expect(idsOf(m, "")).toEqual(["a", "n1", "b"]);
        // nobody read it: no atom is made out of the event
        expect(m.globalStore.get(m.councilAtom("n1"))).toBeNull();
    });

    it("moves a council between projects: out of the old list, into the new one, kept in the every-council list", async () => {
        const m = await fresh();
        const moved = council("m1", "/p/a", { updated: 2 });
        serves(m, [moved, council("m2", "/p/b", { updated: 1 })]);
        await m.loadCouncils("/p/a");
        await m.loadCouncils("/p/b");
        await m.loadCouncils("");
        m.list.mockClear();

        m.get.mockResolvedValue({ ...moved, project: "/p/b", updated: 4 });
        emit({ id: "m1", project: "/p/b" });
        await settle();
        expect(m.list).not.toHaveBeenCalled();
        expect(idsOf(m, "/p/a")).toEqual([]);
        expect(idsOf(m, "/p/b")).toEqual(["m1", "m2"]);
        expect(idsOf(m, "")).toEqual(["m1", "m2"]);
    });

    it("keeps a bench council out of every list, and takes one that became bench out, while its atom still reads it", async () => {
        const m = await fresh();
        serves(m, [council("x1", "/p/x", { updated: 2 }), council("x2", "/p/x", { updated: 1 })]);
        m.get.mockResolvedValue(council("x1", "/p/x"));
        await m.loadCouncil("x1");
        await m.loadCouncils("/p/x");
        await m.loadCouncils("");

        const bench = council("x1", "/p/x", { updated: 9, bench: true });
        m.get.mockResolvedValue(bench);
        emit({ id: "x1", project: "/p/x" });
        await settle();
        expect(idsOf(m, "/p/x")).toEqual(["x2"]);
        expect(idsOf(m, "")).toEqual(["x2"]);
        expect(m.globalStore.get(m.councilAtom("x1"))).toEqual(bench);

        m.get.mockResolvedValue(council("x9", "/p/x", { updated: 10, bench: true }));
        emit({ id: "x9", project: "/p/x" });
        await settle();
        expect(idsOf(m, "/p/x")).toEqual(["x2"]);
        expect(idsOf(m, "")).toEqual(["x2"]);
    });

    it("reads a council that is open even when no list was read, and sets only its atom", async () => {
        const m = await fresh();
        m.get.mockResolvedValue(council("o1", "/p/o"));
        await m.loadCouncil("o1");
        m.get.mockClear();

        m.get.mockResolvedValue(council("o1", "/p/o", { round: 4 }));
        emit({ id: "o1", project: "/p/o" });
        await settle();
        expect(m.get).toHaveBeenCalledTimes(1);
        expect(m.list).not.toHaveBeenCalled();
        expect(m.globalStore.get(m.councilAtom("o1"))?.round).toBe(4);
    });

    it("calls neither Get nor List for a council nothing read when no list is loaded", async () => {
        const m = await fresh();
        m.get.mockResolvedValue(council("other", "/p/other"));
        await m.loadCouncil("other");
        m.get.mockClear();
        emit({ id: "never-read", project: "/p/other" });
        await settle();
        expect(m.get).not.toHaveBeenCalled();
        expect(m.list).not.toHaveBeenCalled();
        expect(m.globalStore.get(m.councilAtom("never-read"))).toBeNull();
    });

    it("drops a Get answer that an event after it has overtaken, and lists the council once", async () => {
        const m = await fresh();
        serves(m, [council("q1", "/p/q", { updated: 1 }), council("q2", "/p/q", { updated: 0 })]);
        await m.loadCouncils("/p/q");
        let slow: (c: Council) => void = () => {};
        m.get.mockImplementationOnce(() => new Promise<Council>((resolve) => (slow = resolve)));
        emit({ id: "q1", project: "/p/q" });
        m.get.mockResolvedValueOnce(council("q1", "/p/q", { updated: 6, round: 3 }));
        emit({ id: "q1", project: "/p/q" });
        await settle();
        slow(council("q1", "/p/q", { updated: 5, round: 2 }));
        await settle();
        const listed = m.globalStore.get(m.councilListAtom("/p/q"));
        expect(listed?.map((c) => c.id)).toEqual(["q1", "q2"]);
        expect(listed?.[0].round).toBe(3);
    });

    it("drops the late answer of a list read that was already in flight when the event came", async () => {
        const m = await fresh();
        serves(m, [council("s1", "/p/s", { updated: 1 }), council("s2", "/p/s", { updated: 0 })]);
        await m.loadCouncils("/p/s");
        let late: (l: Council[]) => void = () => {};
        m.list.mockImplementationOnce(() => new Promise<Council[]>((resolve) => (late = resolve)));
        const reading = m.loadCouncils("/p/s");

        m.get.mockResolvedValue(council("s1", "/p/s", { updated: 7, round: 2 }));
        emit({ id: "s1", project: "/p/s" });
        await settle();
        late([council("s1", "/p/s", { updated: 1, round: 1 }), council("s2", "/p/s", { updated: 0 })]);
        await reading;
        const listed = m.globalStore.get(m.councilListAtom("/p/s"));
        expect(listed?.map((c) => c.id)).toEqual(["s1", "s2"]);
        expect(listed?.[0].round).toBe(2);
    });

    it("reads a list again when its first read is still on its way, and drops the first answer", async () => {
        const m = await fresh();
        let first: (l: Council[]) => void = () => {};
        m.list.mockImplementationOnce(() => new Promise<Council[]>((resolve) => (first = resolve)));
        const loading = m.loadCouncils("/p/f");
        m.list.mockResolvedValueOnce([council("f1", "/p/f", { updated: 2, round: 2 })]);
        emit({ id: "f1", project: "/p/f" });
        await settle();
        expect(m.list).toHaveBeenCalledTimes(2);
        expect(m.get).not.toHaveBeenCalled();
        first([council("f1", "/p/f", { updated: 1, round: 1 })]);
        await loading;
        expect(m.globalStore.get(m.councilListAtom("/p/f"))?.[0].round).toBe(2);
    });

    it("falls back to reading the lists that would hold the council when its Get fails", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        const m = await fresh();
        serves(m, [
            council("g1", "/p/old", { updated: 2 }),
            council("g2", "/p/g", { updated: 1 }),
            council("g3", "/p/unrelated", { updated: 0 }),
        ]);
        for (const project of ["/p/g", "/p/old", "/p/unrelated", ""]) {
            await m.loadCouncils(project);
        }
        m.list.mockClear();
        m.get.mockRejectedValue(new Error("gone"));
        emit({ id: "g1", project: "/p/g" });
        await settle();
        expect(m.list.mock.calls.map(([, data]) => data.project).sort()).toEqual(["", "/p/g", "/p/old"]);
        expect(quiet).toHaveBeenCalled();
        quiet.mockRestore();
    });

    it("reads a list again on the next event while the fallback read of a failed Get is on its way", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        const m = await fresh();
        const all = [council("t1", "/p/t", { updated: 1, round: 1 }), council("t2", "/p/t", { updated: 0 })];
        serves(m, all);
        await m.loadCouncils("/p/t");

        // t1 is saved, its Get fails, and the fallback list read is slow
        all[0] = council("t1", "/p/t", { updated: 2, round: 2 });
        m.get.mockRejectedValueOnce(new Error("gone"));
        let late: (l: Council[]) => void = () => {};
        m.list.mockImplementationOnce(() => new Promise<Council[]>((resolve) => (late = resolve)));
        emit({ id: "t1", project: "/p/t" });
        await settle();

        // another council's event comes before the fallback answers: that event's splice alone would leave t1 stale
        all[1] = council("t2", "/p/t", { updated: 3 });
        m.get.mockResolvedValueOnce(all[1]);
        emit({ id: "t2", project: "/p/t" });
        await settle();
        late([all[0], council("t2", "/p/t", { updated: 0 })]);
        await settle();
        const listed = m.globalStore.get(m.councilListAtom("/p/t"));
        expect(listed?.map((c) => c.id)).toEqual(["t2", "t1"]);
        expect(listed?.[1].round).toBe(2);

        // once a read has landed the list is fresh again: the next event splices, listing nothing
        m.list.mockClear();
        m.get.mockResolvedValueOnce(council("t2", "/p/t", { updated: 4 }));
        emit({ id: "t2", project: "/p/t" });
        await settle();
        expect(m.list).not.toHaveBeenCalled();
        quiet.mockRestore();
    });

    it("forgets a deleted council without loading anything, and closes it when it is open", async () => {
        const m = await fresh();
        serves(m, [council("k1", "/p/k", { state: "done" }), council("k2", "/p/k", { updated: 0 })]);
        m.get.mockResolvedValue(council("k1", "/p/k", { state: "done" }));
        await m.loadCouncil("k1");
        await m.loadCouncils("/p/k");
        await m.loadCouncils("");
        m.globalStore.set(m.councilSelAtom, "k1");
        m.globalStore.set(m.councilUnreadAtom, new Set(["k1", "k2"]));
        m.get.mockClear();
        m.list.mockClear();
        emit({ id: "k1", project: "/p/k", deleted: true });
        expect(m.globalStore.get(m.councilAtom("k1"))).toBeNull();
        expect(idsOf(m, "/p/k")).toEqual(["k2"]);
        expect(idsOf(m, "")).toEqual(["k2"]);
        expect(m.globalStore.get(m.councilSelAtom)).toBeNull();
        expect([...m.globalStore.get(m.councilUnreadAtom)]).toEqual(["k2"]);
        await settle();
        expect(m.get).not.toHaveBeenCalled();
        expect(m.list).not.toHaveBeenCalled();
    });

    it("does not let a list read that began before a delete bring the council back", async () => {
        const m = await fresh();
        serves(m, [council("h1", "/p/h", { updated: 1 }), council("h2", "/p/h", { updated: 0 })]);
        await m.loadCouncils("/p/h");
        let late: (l: Council[]) => void = () => {};
        m.list.mockImplementationOnce(() => new Promise<Council[]>((resolve) => (late = resolve)));
        const reading = m.loadCouncils("/p/h");
        emit({ id: "h1", project: "/p/h", deleted: true });
        late([council("h1", "/p/h", { updated: 1 }), council("h2", "/p/h", { updated: 0 })]);
        await reading;
        expect(idsOf(m, "/p/h")).toEqual(["h2"]);
    });
});

// The list is brief (council.Brief cuts the bodies), so a row never stands in for the whole council a view reads from
// councilAtom. A row newer than the whole council held means a change event was missed: that one council is read whole.
describe("the brief list", () => {
    async function fresh() {
        vi.resetModules();
        const store = await import("./councilstore");
        const { globalStore } = await import("@/app/store/jotaiStore");
        const { RpcApi } = await import("@/app/store/wshclientapi");
        return {
            ...store,
            globalStore,
            get: vi.mocked(RpcApi.CouncilGetCommand),
            list: vi.mocked(RpcApi.CouncilListCommand),
        };
    }
    const asked = (m: Awaited<ReturnType<typeof fresh>>) => m.list.mock.calls.map(([, data]) => data);

    it("asks every project's list brief", async () => {
        const m = await fresh();
        m.list.mockResolvedValue([]);
        await m.loadCouncils("/p/a");
        await m.loadCouncils("");
        expect(asked(m)).toEqual([
            { project: "/p/a", brief: true },
            { project: "", brief: true },
        ]);
    });

    it("keeps a whole council a view holds when its brief row comes, older or the same", async () => {
        const m = await fresh();
        const whole = council("a", "/p/a", { updated: 5, round: 3 });
        m.get.mockResolvedValue(whole);
        await m.loadCouncil("a");
        m.get.mockClear();
        m.list.mockResolvedValue([council("a", "/p/a", { updated: 5, round: 1 })]);
        await m.loadCouncils("/p/a");
        m.list.mockResolvedValue([council("a", "/p/a", { updated: 4, round: 1 })]);
        await m.loadCouncils("");
        await settle();
        expect(m.globalStore.get(m.councilAtom("a"))).toBe(whole);
        expect(m.get).not.toHaveBeenCalled();
    });

    it("reads a council nothing read no more than before: not at all", async () => {
        const m = await fresh();
        m.list.mockResolvedValue([council("a", "/p/a", { updated: 9 })]);
        await m.loadCouncils("/p/a");
        await settle();
        expect(m.get).not.toHaveBeenCalled();
        expect(m.globalStore.get(m.councilAtom("a"))).toBeNull();
    });

    it("reads the whole council when its row is newer than the one held, once for every list that shows the row", async () => {
        const m = await fresh();
        m.get.mockResolvedValue(council("a", "/p/a", { updated: 5 }));
        await m.loadCouncil("a");
        m.get.mockClear();

        let answer!: (c: Council) => void;
        m.get.mockImplementationOnce(() => new Promise<Council>((resolve) => (answer = resolve)));
        m.list.mockResolvedValue([council("a", "/p/a", { updated: 8 })]);
        await m.loadCouncils("/p/a");
        await m.loadCouncils("");
        expect(m.get).toHaveBeenCalledTimes(1);
        expect(m.get).toHaveBeenCalledWith(TabRpcClient, { id: "a" });

        const reread = council("a", "/p/a", { updated: 8, round: 4 });
        answer(reread);
        await settle();
        expect(m.globalStore.get(m.councilAtom("a"))).toBe(reread);

        // the row is no newer than what was read now: no further read; a still newer row reads again
        await m.loadCouncils("/p/a");
        await settle();
        expect(m.get).toHaveBeenCalledTimes(1);
        m.get.mockResolvedValueOnce(council("a", "/p/a", { updated: 12 }));
        m.list.mockResolvedValue([council("a", "/p/a", { updated: 12 })]);
        await m.loadCouncils("/p/a");
        await settle();
        expect(m.get).toHaveBeenCalledTimes(2);
        expect(m.globalStore.get(m.councilAtom("a"))?.updated).toBe(12);
    });

    it("lists the brief rows as they came, and puts a whole council a change event brought over its row", async () => {
        const m = await fresh();
        const row = council("a", "/p/a", { updated: 2 });
        m.list.mockResolvedValue([row, council("b", "/p/a", { updated: 1 })]);
        await m.loadCouncils("/p/a");
        expect(m.globalStore.get(m.councilListAtom("/p/a"))?.[0]).toBe(row);

        const saved = council("a", "/p/a", { updated: 6, round: 3 });
        m.get.mockResolvedValue(saved);
        emit({ id: "a", project: "/p/a" });
        await settle();
        expect(m.globalStore.get(m.councilListAtom("/p/a"))?.map((c) => c.id)).toEqual(["a", "b"]);
        expect(m.globalStore.get(m.councilListAtom("/p/a"))?.[0]).toBe(saved);
    });
});

describe("actions", () => {
    it("start puts the council it made in its atom and answers it", async () => {
        const made = council("g1", "/p/g");
        vi.mocked(RpcApi.CouncilStartCommand).mockResolvedValue(made);
        const r = await startCouncil({ project: "/p/g", feature: "Rail", group: "ui" });
        expect(RpcApi.CouncilStartCommand).toHaveBeenCalledWith(TabRpcClient, {
            project: "/p/g",
            feature: "Rail",
            group: "ui",
        });
        expect(r).toEqual({ ok: true, value: made });
        expect(globalStore.get(councilAtom("g1"))).toEqual(made);
    });

    it("start-saved starts by id alone", async () => {
        vi.mocked(RpcApi.CouncilStartCommand).mockResolvedValue(council("g2", "/p/g"));
        await startSavedCouncil("g2");
        expect(RpcApi.CouncilStartCommand).toHaveBeenCalledWith(TabRpcClient, { id: "g2" });
    });

    it("answers why wavesrv refused, and logs", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(RpcApi.CouncilStartCommand).mockRejectedValue(new Error("Not run: over the budget"));
        const r = await startCouncil({ project: "/p", feature: "x" });
        expect(r).toEqual({ ok: false, error: "Not run: over the budget" });
        expect(quiet).toHaveBeenCalled();
        quiet.mockRestore();
    });

    it("passes each command its data", async () => {
        vi.mocked(RpcApi.CouncilReplyCommand).mockResolvedValue(undefined);
        vi.mocked(RpcApi.CouncilContinueCommand).mockResolvedValue(undefined);
        vi.mocked(RpcApi.CouncilSummarizeCommand).mockResolvedValue(undefined);
        vi.mocked(RpcApi.CouncilStopCommand).mockResolvedValue(undefined);
        vi.mocked(RpcApi.CouncilRetryCommand).mockResolvedValue(undefined);
        vi.mocked(RpcApi.CouncilSaveGroupCommand).mockResolvedValue(undefined);
        await replyCouncil({ id: "h1", proposalid: "P2", parentid: "r1", text: "why?", tools: true });
        await continueCouncil({ id: "h1", cut: ["P6"], question: "which?" });
        await summarizeCouncil("h1");
        await stopCouncil("h1");
        await retryExpert("h1", "sk");
        await retryExpert("h1", "coordinator", "sonnet");
        const group = { id: "mine", name: "Mine", roles: ["ux"], coordinator: "coordinator" };
        await saveCouncilGroup(group);
        expect(RpcApi.CouncilReplyCommand).toHaveBeenCalledWith(TabRpcClient, {
            id: "h1",
            proposalid: "P2",
            parentid: "r1",
            text: "why?",
            tools: true,
        });
        expect(RpcApi.CouncilContinueCommand).toHaveBeenCalledWith(TabRpcClient, {
            id: "h1",
            cut: ["P6"],
            question: "which?",
        });
        expect(RpcApi.CouncilSummarizeCommand).toHaveBeenCalledWith(TabRpcClient, { id: "h1" });
        expect(RpcApi.CouncilStopCommand).toHaveBeenCalledWith(TabRpcClient, { id: "h1" });
        expect(RpcApi.CouncilRetryCommand).toHaveBeenCalledWith(TabRpcClient, { id: "h1", expertid: "sk" });
        expect(RpcApi.CouncilRetryCommand).toHaveBeenCalledWith(TabRpcClient, {
            id: "h1",
            expertid: "coordinator",
            model: "sonnet",
        });
        expect(RpcApi.CouncilSaveGroupCommand).toHaveBeenCalledWith(TabRpcClient, group);
    });

    it("ask-too passes the council, the reply and the seat, and answers a refusal inline", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(RpcApi.CouncilAskTooCommand).mockResolvedValueOnce(undefined);
        expect(await askCouncilSeatToo("h1", "r4", "ram")).toEqual({ ok: true, value: undefined });
        expect(RpcApi.CouncilAskTooCommand).toHaveBeenCalledWith(TabRpcClient, {
            id: "h1",
            replyid: "r4",
            expertid: "ram",
        });
        vi.mocked(RpcApi.CouncilAskTooCommand).mockRejectedValueOnce(new Error("seat ram already has reply r4"));
        expect(await askCouncilSeatToo("h1", "r4", "ram")).toEqual({
            ok: false,
            error: "seat ram already has reply r4",
        });
        expect(quiet).toHaveBeenCalled();
        quiet.mockRestore();
    });

    it("draft passes the council, the item, the action and the text of an edit", async () => {
        vi.mocked(RpcApi.CouncilDraftCommand).mockResolvedValue(undefined);
        expect(await draftCouncil("h1", "P2", "send")).toEqual({ ok: true, value: undefined });
        expect(await draftCouncil("h1", "r3", "edit", "Shorter: keep it awake only while it is on screen.")).toEqual({
            ok: true,
            value: undefined,
        });
        expect(await draftCouncil("h1", "P4", "drop")).toEqual({ ok: true, value: undefined });
        const calls = vi.mocked(RpcApi.CouncilDraftCommand).mock.calls;
        expect(calls).toHaveLength(3);
        expect(calls[0]).toEqual([TabRpcClient, { id: "h1", itemid: "P2", action: "send" }]);
        expect(calls[1]).toEqual([
            TabRpcClient,
            { id: "h1", itemid: "r3", action: "edit", text: "Shorter: keep it awake only while it is on screen." },
        ]);
        expect(calls[2]).toEqual([TabRpcClient, { id: "h1", itemid: "P4", action: "drop" }]);
    });

    it("draft answers why wavesrv refused it, and logs", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(RpcApi.CouncilDraftCommand).mockRejectedValue(new Error("P2 is not a held draft"));
        const r = await draftCouncil("h1", "P2", "send");
        expect(r).toEqual({ ok: false, error: "P2 is not a held draft" });
        expect(quiet).toHaveBeenCalled();
        quiet.mockRestore();
    });

    it("delete removes the council from its atoms once wavesrv agrees, and leaves it when refused", async () => {
        get.mockResolvedValue(council("m1", "/p/m", { state: "failed" }));
        await loadCouncil("m1");
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(RpcApi.CouncilDeleteCommand).mockRejectedValueOnce(new Error("council m1 is running"));
        expect(await deleteCouncil("m1")).toEqual({ ok: false, error: "council m1 is running" });
        expect(globalStore.get(councilAtom("m1"))?.id).toBe("m1");
        quiet.mockRestore();

        vi.mocked(RpcApi.CouncilDeleteCommand).mockResolvedValueOnce(undefined);
        expect(await deleteCouncil("m1")).toEqual({ ok: true, value: undefined });
        expect(RpcApi.CouncilDeleteCommand).toHaveBeenCalledWith(TabRpcClient, { id: "m1" });
        expect(globalStore.get(councilAtom("m1"))).toBeNull();
    });

    it("answers what the read commands answer", async () => {
        const suggestion = { files: ["a.go"], roles: [], group: "ui" };
        const estimate = { calls: 9, tokens: 820_000, minutes: 6 };
        const roles = { roles: [], groups: [] };
        vi.mocked(RpcApi.CouncilSuggestCommand).mockResolvedValue(suggestion);
        vi.mocked(RpcApi.CouncilEstimateCommand).mockResolvedValue(estimate);
        vi.mocked(RpcApi.CouncilSaveDocCommand).mockResolvedValue({ path: "docs/council/x.md" });
        vi.mocked(RpcApi.CouncilRolesCommand).mockResolvedValue(roles);
        expect(await suggestCouncil({ project: "/p", feature: "Rail" })).toEqual({ ok: true, value: suggestion });
        expect(await estimateCouncil({ id: "h1", followup: 2 })).toEqual({ ok: true, value: estimate });
        expect(await saveCouncilDoc("h1")).toEqual({ ok: true, value: { path: "docs/council/x.md" } });
        expect(RpcApi.CouncilSaveDocCommand).toHaveBeenCalledWith(TabRpcClient, { id: "h1", path: undefined });
        expect(await councilRoles()).toEqual({ ok: true, value: roles });
        expect(RpcApi.CouncilRolesCommand).toHaveBeenCalledWith(TabRpcClient);
    });

    it("auto-generate answers the result, or the message of why wavesrv could not write one", async () => {
        const request = { project: "/p", agents: ["t1", "t2"] };
        const written = { topic: "Rail apps", question: "Is the pin worth it?", mode: "brainstorm" };
        vi.mocked(RpcApi.CouncilAutoGenerateCommand).mockResolvedValueOnce(written);
        expect(await autoGenerateCouncil(request)).toEqual({ ok: true, value: written });
        expect(RpcApi.CouncilAutoGenerateCommand).toHaveBeenCalledWith(TabRpcClient, request);

        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(RpcApi.CouncilAutoGenerateCommand).mockRejectedValueOnce(
            new Error("none of the seated agents has a conversation to read")
        );
        expect(await autoGenerateCouncil(request)).toEqual({
            ok: false,
            error: "none of the seated agents has a conversation to read",
        });
        expect(quiet).toHaveBeenCalled();
        quiet.mockRestore();
    });

    it("takes a method swapped in after the module loaded", async () => {
        const stub = vi.fn().mockResolvedValue(undefined);
        const real = RpcApi.CouncilSummarizeCommand;
        RpcApi.CouncilSummarizeCommand = stub;
        try {
            await summarizeCouncil("h2");
        } finally {
            RpcApi.CouncilSummarizeCommand = real;
        }
        expect(stub).toHaveBeenCalledWith(TabRpcClient, { id: "h2" });
    });
});

describe("rating", () => {
    // a command with no answer resolves null over the wire, though its type is void
    const nullAnswer = null as unknown as void;

    it("sends the rating and puts it on the council's atom at once, without waiting for council:changed", async () => {
        get.mockResolvedValue(council("r1", "/p/r", { state: "done" }));
        await loadCouncil("r1");
        // so the atom is patched from what was sent, not from the answer
        vi.mocked(RpcApi.CouncilRateCommand).mockResolvedValue(nullAnswer);
        const before = Date.now();
        const r = await rateCouncil("r1", "useful");
        expect(r).toEqual({ ok: true, value: null });
        expect(RpcApi.CouncilRateCommand).toHaveBeenCalledWith(TabRpcClient, { id: "r1", rating: "useful" });
        const rated = globalStore.get(councilAtom("r1"));
        expect(rated?.rating).toBe("useful");
        expect(rated?.ratedat).toBeGreaterThanOrEqual(before);
        expect(rated?.state).toBe("done");

        // changing it takes the later one
        await rateCouncil("r1", "not");
        expect(globalStore.get(councilAtom("r1"))?.rating).toBe("not");
    });

    it("leaves the council's atom as it was when the call fails, and says why", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        get.mockResolvedValue(council("r2", "/p/r", { state: "done" }));
        await loadCouncil("r2");
        vi.mocked(RpcApi.CouncilRateCommand).mockRejectedValue(new Error("disk full"));
        const r = await rateCouncil("r2", "not");
        expect(r).toEqual({ ok: false, error: "disk full" });
        expect(globalStore.get(councilAtom("r2"))?.rating).toBeUndefined();
        expect(quiet).toHaveBeenCalled();
        quiet.mockRestore();
    });

    it("rates a council that is not loaded without making an atom value out of nothing", async () => {
        vi.mocked(RpcApi.CouncilRateCommand).mockResolvedValue(nullAnswer);
        const r = await rateCouncil("r3", "useful");
        expect(r.ok).toBe(true);
        expect(globalStore.get(councilAtom("r3"))).toBeNull();
    });
});

describe("thumbs", () => {
    const nullAnswer = null as unknown as void;

    it("sends the thumb and puts it on the idea in the council's atom at once", async () => {
        get.mockResolvedValue(
            council("t1", "/p/t", {
                proposals: [{ id: "P1", author: "ux", title: "t", argument: "a", ts: 1 }],
                replies: [{ id: "r1", proposalid: "P1", author: "ux", text: "x", round: 2, ts: 2, thumb: "like" }],
            })
        );
        await loadCouncil("t1");
        vi.mocked(RpcApi.CouncilThumbCommand).mockResolvedValue(nullAnswer);
        expect(await thumbCouncil("t1", "P1", "dislike")).toEqual({ ok: true, value: null });
        expect(RpcApi.CouncilThumbCommand).toHaveBeenCalledWith(TabRpcClient, {
            id: "t1",
            item: "P1",
            thumb: "dislike",
        });
        expect(globalStore.get(councilAtom("t1"))?.proposals?.[0].thumb).toBe("dislike");

        // "" takes one back
        await thumbCouncil("t1", "r1", "");
        expect(globalStore.get(councilAtom("t1"))?.replies?.[0].thumb).toBeUndefined();
    });

    it("leaves the atom as it was when the call fails", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        get.mockResolvedValue(
            council("t2", "/p/t", { proposals: [{ id: "P1", author: "ux", title: "t", argument: "a", ts: 1 }] })
        );
        await loadCouncil("t2");
        vi.mocked(RpcApi.CouncilThumbCommand).mockRejectedValue(new Error("reply r1 is the person's own"));
        expect(await thumbCouncil("t2", "P1", "like")).toEqual({ ok: false, error: "reply r1 is the person's own" });
        expect(globalStore.get(councilAtom("t2"))?.proposals?.[0].thumb).toBeUndefined();
        quiet.mockRestore();
    });
});

describe("the pinned Final proposal", () => {
    const nullAnswer = null as unknown as void;
    const withIdea = (id: string, extra: Partial<Council> = {}) =>
        council(id, "/p/f", { proposals: [{ id: "P1", author: "ux", title: "t", argument: "a", ts: 1 }], ...extra });

    it("sends the pin and puts it on the council's atom at once", async () => {
        get.mockResolvedValue(withIdea("f1"));
        await loadCouncil("f1");
        vi.mocked(RpcApi.CouncilFinalPickCommand).mockResolvedValue(nullAnswer);
        expect(await finalPickCouncil("f1", "P1")).toEqual({ ok: true, value: null });
        expect(RpcApi.CouncilFinalPickCommand).toHaveBeenCalledWith(TabRpcClient, { id: "f1", item: "P1" });
        expect(globalStore.get(councilAtom("f1"))?.finalpick).toBe("P1");
    });

    it("moves the pin to another message, and an empty item takes it back", async () => {
        get.mockResolvedValue(withIdea("f2", { finalpick: "P1" }));
        await loadCouncil("f2");
        vi.mocked(RpcApi.CouncilFinalPickCommand).mockResolvedValue(nullAnswer);
        await finalPickCouncil("f2", "r3");
        expect(globalStore.get(councilAtom("f2"))?.finalpick).toBe("r3");
        await finalPickCouncil("f2", "");
        expect(RpcApi.CouncilFinalPickCommand).toHaveBeenLastCalledWith(TabRpcClient, { id: "f2", item: "" });
        expect(globalStore.get(councilAtom("f2"))?.finalpick).toBe("");
    });

    it("keeps the rest of the council as it was", async () => {
        const loaded = withIdea("f3", { summary: { text: "x", directions: [], outcomes: {}, at: 5 } });
        get.mockResolvedValue(loaded);
        await loadCouncil("f3");
        vi.mocked(RpcApi.CouncilFinalPickCommand).mockResolvedValue(nullAnswer);
        await finalPickCouncil("f3", "P1");
        expect(globalStore.get(councilAtom("f3"))).toEqual({ ...loaded, finalpick: "P1" });
    });

    it("leaves the atom as it was when the call fails, with wavesrv's words", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        get.mockResolvedValue(withIdea("f4", { finalpick: "P1" }));
        await loadCouncil("f4");
        vi.mocked(RpcApi.CouncilFinalPickCommand).mockRejectedValue(new Error("reply r1 is the person's own"));
        expect(await finalPickCouncil("f4", "r1")).toEqual({ ok: false, error: "reply r1 is the person's own" });
        expect(globalStore.get(councilAtom("f4"))?.finalpick).toBe("P1");
        quiet.mockRestore();
    });

    it("pins a council that is not loaded without making an atom value out of nothing", async () => {
        vi.mocked(RpcApi.CouncilFinalPickCommand).mockResolvedValue(nullAnswer);
        const r = await finalPickCouncil("f5", "P1");
        expect(r.ok).toBe(true);
        expect(globalStore.get(councilAtom("f5"))).toBeNull();
    });
});

describe("direction", () => {
    const nullAnswer = null as unknown as void;
    const command = vi.mocked(RpcApi.CouncilDirectionCommand);

    it("sends the action with the text and the item a pin came from, and only what it was given", async () => {
        command.mockResolvedValue(nullAnswer);
        expect(await directionCouncil("d1", "pin", "Keep the cap at three", "P3")).toEqual({ ok: true, value: null });
        expect(command).toHaveBeenLastCalledWith(TabRpcClient, {
            id: "d1",
            action: "pin",
            text: "Keep the cap at three",
            from: "P3",
        });
        await directionCouncil("d1", "set", "Ship the rail first");
        expect(command).toHaveBeenLastCalledWith(TabRpcClient, {
            id: "d1",
            action: "set",
            text: "Ship the rail first",
        });
        // a move with no text (accept, unpin…) and a written direction with no source send neither
        await directionCouncil("d1", "accept");
        expect(command).toHaveBeenLastCalledWith(TabRpcClient, { id: "d1", action: "accept" });
        await directionCouncil("d1", "edit", "Cap at four", "");
        expect(command).toHaveBeenLastCalledWith(TabRpcClient, { id: "d1", action: "edit", text: "Cap at four" });
    });

    it("answers the refusal instead of throwing, and leaves the council's atom alone (council:changed brings the memory)", async () => {
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        get.mockResolvedValue(council("d2", "/p/d"));
        await loadCouncil("d2");
        command.mockRejectedValue(new Error('direction action "set" needs the direction\'s text'));
        expect(await directionCouncil("d2", "set", "")).toEqual({
            ok: false,
            error: 'direction action "set" needs the direction\'s text',
        });
        expect(globalStore.get(councilAtom("d2"))?.memory).toBeUndefined();
        quiet.mockRestore();
    });
});

describe("UI state", () => {
    it("starts with no council open, on the Discussion", () => {
        expect(globalStore.get(councilSelAtom)).toBeNull();
        expect(globalStore.get(councilViewAtom)).toBe("discussion");
        expect(globalStore.get(councilOpenProposalAtom("x"))).toBeNull();
        expect(globalStore.get(councilSourcesAtom("x"))).toBeNull();
    });

    it("opens the Sources panel in place of a thread, and closing it goes back to that thread", () => {
        globalStore.set(councilOpenProposalAtom("s1"), "P2");
        openCouncilSources("s1", { owner: "P2", title: "Two", refs: ["a.ts:1", "b.ts:2"], pick: 0 });
        expect(globalStore.get(councilOpenProposalAtom("s1"))).toBeNull();
        expect(globalStore.get(councilSourcesAtom("s1"))).toMatchObject({ owner: "P2", pick: 0, thread: "P2" });
        // picking another file of the same message keeps where to go back to
        openCouncilSources("s1", { owner: "P2", title: "Two", refs: ["a.ts:1", "b.ts:2"], pick: 1 });
        expect(globalStore.get(councilSourcesAtom("s1"))).toMatchObject({ pick: 1, thread: "P2" });
        closeCouncilSources("s1");
        expect(globalStore.get(councilSourcesAtom("s1"))).toBeNull();
        expect(globalStore.get(councilOpenProposalAtom("s1"))).toBe("P2");
    });

    it("closes Sources opened from the channel with no thread to go back to", () => {
        openCouncilSources("s2", { owner: "P1", title: "One", refs: ["a.ts:1"], pick: 0 });
        closeCouncilSources("s2");
        expect(globalStore.get(councilSourcesAtom("s2"))).toBeNull();
        expect(globalStore.get(councilOpenProposalAtom("s2"))).toBeNull();
    });

    it("keeps a Setup draft per project, under either spelling of its path", () => {
        const draft = { ...emptyCouncilDraft("D:\\code\\z"), feature: "Rail apps" };
        expect(globalStore.get(councilSetupDraftAtom("D:\\code\\z"))).toBeNull();
        globalStore.set(councilSetupDraftAtom("D:\\code\\z"), draft);
        expect(globalStore.get(councilSetupDraftAtom("d:/code/z"))?.feature).toBe("Rail apps");
        expect(globalStore.get(councilSetupDraftAtom("D:\\code\\other"))).toBeNull();
    });
});

describe("the message a council's box replies to", () => {
    it("is kept per box, and an empty id clears that box alone, leaving the texts and images", () => {
        const start = { texts: { "": "hi" }, images: {}, tools: null };
        let d = setDraftReplyTo(start, "", "r4");
        d = setDraftReplyTo(d, "P1", "r9");
        expect(d.replyTo).toEqual({ "": "r4", P1: "r9" });
        d = setDraftReplyTo(d, "", "");
        expect(d.replyTo).toEqual({ P1: "r9" });
        expect(d.texts).toEqual({ "": "hi" });
        expect(start).not.toHaveProperty("replyTo");
    });
});

describe("the images in a council's message boxes", () => {
    const img = (id: string, extra: Partial<TaskImage> = {}): TaskImage => ({ id, previewUrl: `blob:${id}`, ...extra });
    const empty = () => ({ texts: {}, images: {}, tools: null as boolean | null });
    const png = (name = "shot.png") => new File([new Uint8Array([1, 2, 3])], name, { type: "image/png" });

    describe("the pure helpers", () => {
        it("keeps each box's images apart, the channel's under the empty key and a thread's under its idea", () => {
            let d = addDraftImage(empty(), "", img("a"));
            d = addDraftImage(d, "P1", img("b"));
            d = addDraftImage(d, "", img("c"));
            expect(d.images[""].map((i) => i.id)).toEqual(["a", "c"]);
            expect(d.images["P1"].map((i) => i.id)).toEqual(["b"]);
        });

        it("leaves the texts and the switch alone", () => {
            const d = addDraftImage({ texts: { "": "hello" }, images: {}, tools: true }, "", img("a"));
            expect(d.texts).toEqual({ "": "hello" });
            expect(d.tools).toBe(true);
        });

        it("patches one image of one box: its path once written, its error once failed", () => {
            let d = addDraftImage(addDraftImage(empty(), "", img("a")), "P1", img("a"));
            d = patchDraftImage(d, "", "a", { path: "/att/a.png" });
            expect(d.images[""][0].path).toBe("/att/a.png");
            expect(d.images["P1"][0].path).toBeUndefined();
            d = patchDraftImage(d, "P1", "a", { error: "boom" });
            expect(d.images["P1"][0].error).toBe("boom");
        });

        it("patches nothing for an image a send or a remove took away while it uploaded", () => {
            const d = addDraftImage(empty(), "", img("a"));
            const gone = removeDraftImage(d, "", "a");
            expect(patchDraftImage(gone, "", "a", { path: "/att/a.png" })).toEqual(gone);
            expect(patchDraftImage(empty(), "P9", "a", { path: "/x" })).toEqual(empty());
        });

        it("removes one image and keeps the rest of its box and the other boxes", () => {
            let d = addDraftImage(addDraftImage(empty(), "", img("a")), "", img("b"));
            d = addDraftImage(d, "P1", img("a"));
            d = removeDraftImage(d, "", "a");
            expect(d.images[""].map((i) => i.id)).toEqual(["b"]);
            expect(d.images["P1"].map((i) => i.id)).toEqual(["a"]);
        });

        it("clears one box's images and keeps the other boxes", () => {
            let d = addDraftImage(addDraftImage(empty(), "", img("a")), "P1", img("b"));
            d = clearDraftImages(d, "");
            expect(d.images[""] ?? []).toEqual([]);
            expect(d.images["P1"].map((i) => i.id)).toEqual(["b"]);
        });
    });

    describe("the actions", () => {
        const realUrl = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
        let revoke: ReturnType<typeof vi.fn>;
        let n = 0;
        let id = 0;
        const box = () => globalStore.get(councilChatDraftAtom(`img-${id}`));

        beforeEach(() => {
            id++;
            n = 0;
            URL.createObjectURL = vi.fn(() => `blob:preview-${++n}`);
            revoke = vi.fn();
            URL.revokeObjectURL = revoke;
            hoisted.blob.mockReset();
            hoisted.file.mockReset();
        });

        afterEach(() => {
            URL.createObjectURL = realUrl.create;
            URL.revokeObjectURL = realUrl.revoke;
        });

        it("shows a pasted image at once as a chip with no path, then keeps its file once written", async () => {
            hoisted.blob.mockResolvedValue("/home/u/.arc/attachments/d-1/paste.png");
            addCouncilImages(`img-${id}`, "", [png()], "paste");
            expect(box().images[""]).toEqual([{ id: expect.any(String), previewUrl: "blob:preview-1" }]);
            await settle();
            expect(hoisted.blob).toHaveBeenCalledWith(expect.any(File), true);
            expect(box().images[""][0].path).toBe("/home/u/.arc/attachments/d-1/paste.png");
        });

        it("keeps a dropped image under its own name, in the attachments folder as a paste is", async () => {
            hoisted.file.mockResolvedValue("/home/u/.arc/attachments/d-2/shot.png");
            addCouncilImages(`img-${id}`, "P1", [png("shot.png")], "drop");
            await settle();
            expect(hoisted.file).toHaveBeenCalledWith(expect.any(File), true);
            expect(box().images["P1"][0].path).toBe("/home/u/.arc/attachments/d-2/shot.png");
            expect(box().images[""] ?? []).toEqual([]);
        });

        it("puts the reason on the chip of an upload that failed, and keeps it on show", async () => {
            hoisted.blob.mockRejectedValue(new Error("disk full"));
            addCouncilImages(`img-${id}`, "", [png()], "paste");
            await settle();
            expect(box().images[""]).toHaveLength(1);
            expect(box().images[""][0]).toMatchObject({ error: "disk full" });
            expect(box().images[""][0].path).toBeUndefined();
        });

        it("refuses a file over the upload cap (3.5 MB) before any upload, as an error chip", async () => {
            const big = png("big.png");
            Object.defineProperty(big, "size", { value: MAX_UPLOAD_BYTES + 1 });
            addCouncilImages(`img-${id}`, "", [big], "paste");
            await settle();
            expect(hoisted.blob).not.toHaveBeenCalled();
            expect(hoisted.file).not.toHaveBeenCalled();
            expect(box().images[""]).toHaveLength(1);
            expect(box().images[""][0].error).toBe("Image too large (over 3.5 MB)");
        });

        it("takes a file of exactly the upload cap", async () => {
            hoisted.blob.mockResolvedValue("/att/edge.png");
            const edge = png("edge.png");
            Object.defineProperty(edge, "size", { value: MAX_UPLOAD_BYTES });
            addCouncilImages(`img-${id}`, "", [edge], "paste");
            await settle();
            expect(hoisted.blob).toHaveBeenCalledTimes(1);
            expect(box().images[""][0].path).toBe("/att/edge.png");
        });

        it("takes no more images than a box has room for", async () => {
            hoisted.blob.mockResolvedValue("/att/x.png");
            addCouncilImages(
                `img-${id}`,
                "",
                Array.from({ length: MAX_TASK_IMAGES + 3 }, () => png()),
                "paste"
            );
            await settle();
            expect(box().images[""]).toHaveLength(MAX_TASK_IMAGES);
        });

        it("removes one image and lets go of its preview", async () => {
            hoisted.blob.mockResolvedValue("/att/x.png");
            addCouncilImages(`img-${id}`, "", [png(), png()], "paste");
            await settle();
            const [first, second] = box().images[""];
            removeCouncilImage(`img-${id}`, "", first.id);
            expect(box().images[""].map((i) => i.id)).toEqual([second.id]);
            expect(revoke).toHaveBeenCalledTimes(1);
            expect(revoke).toHaveBeenCalledWith(first.previewUrl);
        });

        it("clears one box on a send and lets go of every preview in it, and none of another box's", async () => {
            hoisted.blob.mockResolvedValue("/att/x.png");
            addCouncilImages(`img-${id}`, "", [png(), png()], "paste");
            addCouncilImages(`img-${id}`, "P1", [png()], "paste");
            await settle();
            const kept = box().images["P1"][0];
            clearCouncilImages(`img-${id}`, "");
            expect(box().images[""] ?? []).toEqual([]);
            expect(box().images["P1"]).toEqual([kept]);
            expect(revoke).toHaveBeenCalledTimes(2);
            expect(revoke).not.toHaveBeenCalledWith(kept.previewUrl);
        });

        it("keeps the images of a council that was left, for when it is opened again", async () => {
            hoisted.blob.mockResolvedValue("/att/x.png");
            addCouncilImages(`img-${id}`, "", [png()], "paste");
            await settle();
            // nothing in the view holds the draft: it is the atom's
            expect(globalStore.get(councilChatDraftAtom(`img-${id}`)).images[""][0].path).toBe("/att/x.png");
        });

        it("finishes an upload into the draft after the box was left, and into no box after a send cleared it", async () => {
            let done: (path: string) => void = () => {};
            hoisted.blob.mockImplementation(() => new Promise<string>((resolve) => (done = resolve)));
            addCouncilImages(`img-${id}`, "", [png()], "paste");
            clearCouncilImages(`img-${id}`, "");
            done("/att/late.png");
            await settle();
            expect(box().images[""] ?? []).toEqual([]);
        });
    });
});
