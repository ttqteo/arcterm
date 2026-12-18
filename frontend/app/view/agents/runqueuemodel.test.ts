// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    atLabel,
    queuedMeta,
    queuedRoute,
    queuedRows,
    queuedTooltip,
    queueProject,
    runLanded,
    type QueuedRow,
} from "./runqueuemodel";

const NOW = 1_800_000_000_000;
const MIN = 60_000;

const entry = (
    id: string,
    over: Partial<RunQueueEntry> = {},
    data: Partial<CommandCreateRunData> = {}
): RunQueueEntry => ({
    id,
    title: `Plan ${id}`,
    projectpath: "D:\\code\\waveterm",
    queuedts: NOW - 5 * MIN,
    state: "waiting",
    data: {
        channelid: "ch",
        workspaceid: "ws",
        goal: "g",
        runtime: "claude",
        planpath: `docs/plans/${id}.md`,
        ...data,
    },
    ...over,
});

describe("queueProject", () => {
    it("is the last path segment of the entry's project path, whatever the separator", () => {
        expect(queueProject(entry("q-1"))).toBe("waveterm");
        expect(queueProject(entry("q-1", { projectpath: "/home/u/loom/" }))).toBe("loom");
        expect(queueProject(entry("q-1", { projectpath: "" }))).toBe("");
    });
});

const run = (over: Partial<Run> = {}): Run =>
    ({ id: "run-1", goal: "g", workspaceid: "ws", projectpath: "/p", status: "running", phases: [], ...over }) as Run;

describe("runLanded", () => {
    it("is true for a landed land, and for a done run with no branch to merge", () => {
        expect(runLanded(run({ status: "done", land: { state: "landed" } }))).toBe(true);
        expect(runLanded(run({ status: "done" }))).toBe(true);
    });

    it("is false while the run is going, its land is pending, or it is cancelled", () => {
        expect(runLanded(run())).toBe(false);
        expect(runLanded(run({ status: "done", land: { state: "pending" } }))).toBe(false);
        expect(runLanded(run({ status: "cancelled" }))).toBe(false);
    });

    it("is false for a held land, dirty or not, and for a done run whose branch has not landed", () => {
        expect(runLanded(run({ status: "done", land: { state: "held", reason: "conflict" } }))).toBe(false);
        expect(runLanded(run({ status: "done", land: { state: "held", dirty: true } }))).toBe(false);
        expect(runLanded(run({ status: "done", landpath: "/wt/wave-run-1" }))).toBe(false);
    });
});

describe("queuedRows", () => {
    it("numbers the waiting entries across projects, in queue order", () => {
        const rows = queuedRows(
            [
                entry("q-a"),
                entry("q-b", { projectpath: "/code/loom" }),
                entry("q-c"),
                entry("q-d", { projectpath: "/code/loom" }),
            ],
            {}
        );
        expect(rows.map((r) => [r.entry.id, r.project, r.place])).toEqual([
            ["q-a", "waveterm", 1],
            ["q-b", "loom", 2],
            ["q-c", "waveterm", 3],
            ["q-d", "loom", 4],
        ]);
    });

    it("gives a blocked entry no place and leaves the places after it unshifted", () => {
        const rows = queuedRows([entry("q-a", { state: "blocked", reason: "x" }), entry("q-b"), entry("q-c")], {});
        expect(rows.map((r) => r.place)).toEqual([null, 1, 2]);
    });

    it("keeps the place of an entry that waits on another, so the ones behind it count it", () => {
        const rows = queuedRows([entry("q-a"), entry("q-b", { after: ["q-a"] }), entry("q-c")], {});
        expect(rows.map((r) => r.place)).toEqual([1, 2, 3]);
    });

    it("names what an entry waits on: a run by its title, a queued entry by its own", () => {
        const rows = queuedRows(
            [
                entry("q-a", { title: "Learned additions" }),
                entry("q-b", { after: ["q-a"] }),
                entry("q-c", { after: ["run-1"] }),
            ],
            { "run-1": "Setup tab" }
        );
        expect(rows.map((r) => r.afterTitle)).toEqual([undefined, "Learned additions", "Setup tab"]);
    });

    it("joins the titles of every run an entry waits on", () => {
        const rows = queuedRows(
            [entry("q-a", { title: "Brainstorm ideas" }), entry("q-b", { after: ["run-1", "q-a", "run-2"] })],
            { "run-1": "run A", "run-2": "run B" }
        );
        expect(rows[1].afterTitle).toBe("run A, Brainstorm ideas, run B");
    });

    it("reads a run whose title is not known as its short id, among the ones that are", () => {
        const [row] = queuedRows([entry("q-a", { after: ["run-1", "4f2a9c1e-7b3d-4e5a-8c6f-1a2b3c4d5e6f"] })], {
            "run-1": "run A",
        });
        expect(row.afterTitle).toBe("run A, 4f2a9c1e");
    });

    it("leaves the title out when the run it waits on is not known", () => {
        const [row] = queuedRows([entry("q-a", { after: ["run-9"] })], {});
        expect(row.afterTitle).toBeUndefined();
        const [two] = queuedRows([entry("q-a", { after: ["run-8", "run-9"] })], {});
        expect(two.afterTitle).toBeUndefined();
    });

    it("lists each After with its title and whether it has landed, in the entry's order", () => {
        const rows = queuedRows(
            [entry("q-a", { title: "Brainstorm ideas" }), entry("q-b", { after: ["run-2", "q-a", "run-1", "run-9"] })],
            { "run-1": "run A", "run-2": "run B" },
            new Set(["run-1", "q-a"])
        );
        // a queued entry never counts as landed, even when its id sits in the landed set
        expect(rows[1].afters).toEqual([
            { id: "run-2", title: "run B", landed: false },
            { id: "q-a", title: "Brainstorm ideas", landed: false },
            { id: "run-1", title: "run A", landed: true },
            { id: "run-9", landed: false },
        ]);
        expect(rows[0].afters).toEqual([]);
    });

    it("leaves the title and the met mark out for an entry with no After, whether the field is missing or empty", () => {
        for (const e of [entry("q-a"), entry("q-a", { after: [] })]) {
            const [row] = queuedRows([e], {}, new Set(["run-1"]));
            expect(row.afterTitle).toBeUndefined();
            expect(row.afterMet).toBeUndefined();
        }
    });

    it("marks an After met only for a run that has landed, never for a queued entry", () => {
        const rows = queuedRows(
            [
                entry("q-a"),
                entry("q-b", { after: ["q-a"] }),
                entry("q-c", { after: ["run-1"] }),
                entry("q-d", { after: ["run-2"] }),
            ],
            { "run-1": "Setup tab", "run-2": "Other" },
            new Set(["run-1", "q-a"])
        );
        expect(rows.map((r) => r.afterMet)).toEqual([undefined, undefined, true, undefined]);
    });

    it("marks an After met only when every run it waits on has landed", () => {
        const e = (...after: string[]) => entry("q-x", { after });
        const met = (entryAfter: RunQueueEntry, landed: string[]) =>
            queuedRows([entryAfter], { "run-1": "run A", "run-2": "run B" }, new Set(landed))[0].afterMet;
        expect(met(e("run-1", "run-2"), ["run-1", "run-2"])).toBe(true);
        expect(met(e("run-1", "run-2"), ["run-1"])).toBeUndefined();
        expect(met(e("run-1", "run-2"), ["run-2"])).toBeUndefined();
        expect(met(e("run-1", "run-2"), [])).toBeUndefined();
        // a queued entry in the list is never met, so the entry keeps waiting on it
        const rows = queuedRows(
            [entry("q-a"), entry("q-b", { after: ["run-1", "q-a"] })],
            { "run-1": "run A" },
            new Set(["run-1", "q-a"])
        );
        expect(rows[1].afterMet).toBeUndefined();
    });

    it("is empty for an empty queue", () => {
        expect(queuedRows([], {})).toEqual([]);
    });
});

describe("queuedMeta", () => {
    const meta = (r: QueuedRow) => queuedMeta(r, NOW);
    const row = (e: RunQueueEntry, runTitles: Record<string, string> = {}, others: RunQueueEntry[] = []) =>
        queuedRows([...others, e], runTitles).find((r) => r.entry.id === e.id)!;

    it("reads Queued #N for an entry waiting for room", () => {
        expect(meta(row(entry("q-b"), {}, [entry("q-a")]))).toBe("Queued #2");
    });

    it("reads Queued · after <title> for an entry whose After is unmet", () => {
        expect(meta(row(entry("q-b", { after: ["run-1"] }), { "run-1": "Learned additions" }))).toBe(
            "Queued · after Learned additions"
        );
        expect(meta(row(entry("q-b", { after: ["q-a"] }), {}, [entry("q-a", { title: "Brainstorm ideas" })]))).toBe(
            "Queued · after Brainstorm ideas"
        );
    });

    it("reads Queued · after <title>, <title> for an entry that waits on two runs", () => {
        const e = entry("q-b", { after: ["run-1", "run-2"] });
        const titles = { "run-1": "run A", "run-2": "run B" };
        expect(meta(row(e, titles))).toBe("Queued · after run A, run B");
        // one landed and one not: it still waits, and still names both
        expect(meta(queuedRows([e], titles, new Set(["run-1"]))[0])).toBe("Queued · after run A, run B");
        // both landed: only room is left to wait for
        expect(meta(queuedRows([e], titles, new Set(["run-1", "run-2"]))[0])).toBe("Queued #1");
    });

    it("falls back to the short ids of two runs whose titles are not known", () => {
        const e = entry("q-b", { after: ["4f2a9c1e-7b3d", "9c1d0b7e-5a4f"] });
        expect(meta(row(e))).toBe("Queued · after 4f2a9c1e, 9c1d0b7e");
    });

    it("reads Queued #N for an entry whose After run has landed: only room is left to wait for", () => {
        const e = entry("q-b", { after: ["run-1"] });
        const [first, second] = queuedRows([entry("q-a"), e], { "run-1": "Learned additions" }, new Set(["run-1"]));
        expect(meta(first)).toBe("Queued #1");
        expect(meta(second)).toBe("Queued #2");
    });

    it("reads Queued · after <title> for an entry whose After run is still going, held or not landed", () => {
        const e = entry("q-b", { after: ["run-1"] });
        expect(meta(queuedRows([e], { "run-1": "Learned additions" }, new Set())[0])).toBe(
            "Queued · after Learned additions"
        );
        expect(meta(queuedRows([e], { "run-1": "Learned additions" }, new Set(["run-2"]))[0])).toBe(
            "Queued · after Learned additions"
        );
    });

    it("reads Queued · after <title> for an entry that waits on a queued entry, whatever the landed set holds", () => {
        const rows = queuedRows(
            [entry("q-a", { title: "Brainstorm ideas" }), entry("q-b", { after: ["q-a"] })],
            {},
            new Set(["q-a"])
        );
        expect(meta(rows[1])).toBe("Queued · after Brainstorm ideas");
    });

    it("falls back to a short id when the title of what it waits on is not known", () => {
        expect(meta(row(entry("q-b", { after: ["4f2a9c1e-7b3d-4e5a-8c6f-1a2b3c4d5e6f"] })))).toBe(
            "Queued · after 4f2a9c1e"
        );
    });

    it("reads Blocked · <reason> for a blocked entry, even one that has an After", () => {
        expect(meta(row(entry("q-b", { state: "blocked", reason: "Learned additions was held" })))).toBe(
            "Blocked · Learned additions was held"
        );
        expect(
            meta(
                row(entry("q-b", { state: "blocked", reason: "Setup was cancelled", after: ["run-1"] }), {
                    "run-1": "Setup",
                })
            )
        ).toBe("Blocked · Setup was cancelled");
        expect(meta(row(entry("q-b", { state: "blocked" })))).toBe("Blocked");
    });
});

describe("queuedRoute", () => {
    it("words the lead and the worker route, the workers the same as the lead when none is set", () => {
        expect(queuedRoute(entry("q-a", {}, { runtime: "pi" }))).toBe("Lead pi · Workers same as lead");
        expect(
            queuedRoute(
                entry(
                    "q-a",
                    {},
                    { runtime: "claude", model: "opus", workerroute: { runtime: "codex", model: "gpt-5" } }
                )
            )
        ).toBe("Lead claude · opus · Workers codex · gpt-5");
    });
});

describe("queuedTooltip", () => {
    it("splits the plan path into its file name and folder, with the lead, the worker route and the age", () => {
        const e = entry(
            "q-a",
            {},
            { runtime: "claude", model: "opus", workerroute: { runtime: "codex", model: "gpt-5" } }
        );
        expect(queuedTooltip(e, NOW)).toEqual({
            name: "q-a.md",
            dir: "docs/plans",
            lead: "claude · opus",
            workers: "codex · gpt-5",
            age: "Queued 5m ago",
        });
    });

    it("splits a Windows plan path too", () => {
        const e = entry("q-a", {}, { planpath: "C:\\Users\\u\\Temp\\2026-11-13-handoff.md" });
        const tip = queuedTooltip(e, NOW);
        expect(tip.name).toBe("2026-11-13-handoff.md");
        expect(tip.dir).toBe("C:\\Users\\u\\Temp");
    });

    it("says the workers are the same as the lead when no worker route is set", () => {
        const tip = queuedTooltip(entry("q-a", {}, { runtime: "pi" }), NOW);
        expect(tip.lead).toBe("pi");
        expect(tip.workers).toBe("same as lead");
    });

    it("leaves a worker route's model out when it pins none", () => {
        const e = entry("q-a", {}, { runtime: "claude", model: "sonnet", workerroute: { runtime: "agy" } });
        expect(queuedTooltip(e, NOW).workers).toBe("agy");
    });

    it("carries the whole blocked reason for a blocked entry, and none for a waiting one", () => {
        expect(queuedTooltip(entry("q-a"), NOW).blocked).toBeUndefined();
        const held = entry("q-b", { state: "blocked", reason: "Build Thẻ verdict was cancelled" });
        expect(queuedTooltip(held, NOW).blocked).toBe("Build Thẻ verdict was cancelled");
        expect(queuedTooltip(entry("q-c", { state: "blocked" }), NOW).blocked).toBe("Blocked");
    });

    it("says just now for an entry queued under a minute ago, and falls back to the title with no plan path", () => {
        const tip = queuedTooltip(entry("q-a", { queuedts: NOW - 20_000 }, { planpath: undefined }), NOW);
        expect(tip.name).toBe("Plan q-a");
        expect(tip.dir).toBeUndefined();
        expect(tip.age).toBe("Queued just now");
    });
});

describe("atLabel", () => {
    // Friday 2026-12-18 20:00 on the local clock: the labels read the local clock, whatever zone the test runs in
    const now = new Date(2026, 11, 18, 20, 0).getTime();
    const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

    it("reads the time alone on now's day", () => {
        expect(atLabel(at(18, 22), now)).toBe("22:00");
        expect(atLabel(at(18, 9, 5), now)).toBe("09:05");
    });

    it("names the day within six days of now, either side", () => {
        expect(atLabel(at(19, 2), now)).toBe("Sat 02:00");
        expect(atLabel(at(24, 22), now)).toBe("Thu 22:00");
        expect(atLabel(at(17, 22), now)).toBe("Thu 22:00");
    });

    it("names the date past that", () => {
        expect(atLabel(at(25, 22), now)).toBe("Fri Dec 25 22:00");
    });
});

describe("queuedMeta with a time", () => {
    const now = new Date(2026, 11, 18, 20, 0).getTime();
    const tonight = new Date(2026, 11, 18, 22, 0).getTime();
    const saturday = new Date(2026, 11, 19, 22, 0).getTime();

    it("reads Queued · at <time> before its time, with the day when it is not today", () => {
        expect(queuedMeta(queuedRows([entry("q-a", { at: tonight })], {})[0], now)).toBe("Queued · at 22:00");
        expect(queuedMeta(queuedRows([entry("q-a", { at: saturday })], {})[0], now)).toBe("Queued · at Sat 22:00");
    });

    it("reads Queued #N once its time has come, like any entry", () => {
        const rows = queuedRows([entry("q-a"), entry("q-b", { at: tonight })], {});
        expect(queuedMeta(rows[1], tonight)).toBe("Queued #2");
        expect(queuedMeta(rows[1], tonight + MIN)).toBe("Queued #2");
    });

    it("names both its time and its After while both are ahead", () => {
        const e = entry("q-b", { at: tonight, after: ["run-1"] });
        expect(queuedMeta(queuedRows([e], { "run-1": "Learned additions" })[0], now)).toBe(
            "Queued · at 22:00 · after Learned additions"
        );
        // the After landed: only the time is left
        expect(queuedMeta(queuedRows([e], { "run-1": "Learned additions" }, new Set(["run-1"]))[0], now)).toBe(
            "Queued · at 22:00"
        );
        // the time came: only the After is left
        expect(queuedMeta(queuedRows([e], { "run-1": "Learned additions" })[0], tonight)).toBe(
            "Queued · after Learned additions"
        );
    });

    it("reads a missed entry as blocked with its reason", () => {
        const e = entry("q-a", { at: now - 60 * MIN, state: "blocked", reason: "Missed 19:00" });
        expect(queuedMeta(queuedRows([e], {})[0], now)).toBe("Blocked · Missed 19:00");
    });
});
