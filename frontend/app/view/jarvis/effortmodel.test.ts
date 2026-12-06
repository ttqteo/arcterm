import { describe, expect, it } from "vitest";
// The Go rule (pkg/waveobj/chunkorder.go) reads this same file: `advance` and `nextChunk` are checked against one table.
import shared from "../../../../pkg/waveobj/testdata/chunkorder-cases.json";
import { isIdea } from "./briefrows";
import {
    buildEffortCard,
    buildEffortCards,
    chunkTone,
    effortDeltaRow,
    effortFacts,
    groupChunksByStage,
    nextChunk,
    partitionEfforts,
    stageOptions,
} from "./effortmodel";

const base = {
    oref: "effort:abc",
    title: "Scenario gate clearance",
    status: "active",
    done: 2,
    total: 8,
    activechunk: "Phase 3",
    updatedts: 1000,
    chunks: [
        { label: "Phase 1", status: "done" },
        { label: "Phase 2", status: "done" },
        { label: "Phase 3", status: "active" },
        { label: "Phase 4", status: "deferred" },
        { label: "Phase 5", status: "blocked" },
        { label: "Phase 6", status: "skipped" },
        { label: "Phase 7", status: "pending" },
        { label: "Phase 8", status: "pending" },
    ],
} as EffortSummary;

describe("buildEffortCard", () => {
    it("carries the newest note, where the initiative was left", () => {
        const lastnote = { ts: 5, text: "merged to LOCAL DEV", session: "agent:t1" };
        expect(buildEffortCard({ ...base, lastnote }).lastnote).toEqual(lastnote);
        expect(buildEffortCard(base).lastnote).toBeUndefined();
    });

    it("carries when it was pinned, 0 when it is not", () => {
        expect(buildEffortCard({ ...base, pinnedts: 4200 }).pinnedTs).toBe(4200);
        expect(buildEffortCard(base).pinnedTs).toBe(0);
    });

    it("carries the conductor's phase, landing, tab, note and counts, camel-cased, and none when there is no conductor", () => {
        const conductor = {
            phase: "checkin",
            landing: "main",
            tab: "tab-1",
            note: "added two chunks",
            chunktotal: 4,
            baseline: 2,
        } as EffortConductorSummary;
        expect(buildEffortCard({ ...base, conductor }).conductor).toEqual({
            phase: "checkin",
            landing: "main",
            tab: "tab-1",
            note: "added two chunks",
            chunkTotal: 4,
            baseline: 2,
        });
        // the optional ones stay absent, not empty strings
        const bare = buildEffortCard({
            ...base,
            conductor: { phase: "kickoff", chunktotal: 0, baseline: 0 } as EffortConductorSummary,
        }).conductor;
        expect(bare).toEqual({
            phase: "kickoff",
            landing: undefined,
            tab: undefined,
            note: undefined,
            chunkTotal: 0,
            baseline: 0,
        });
        expect(buildEffortCard(base).conductor).toBeUndefined();
    });

    it("carries an initiative branch's name, its base, when main was last merged in and the last Merge's hold, camel-cased", () => {
        const conductor = {
            phase: "finished",
            landing: "branch",
            tab: "tab-1",
            chunktotal: 3,
            baseline: 3,
            branch: "wave/init-e1",
            basebranch: "main",
            syncedts: 1_700_000_000_000,
            mergehold: "Verify failed on the merged result",
        } as EffortConductorSummary;
        expect(buildEffortCard({ ...base, conductor }).conductor).toMatchObject({
            branch: "wave/init-e1",
            baseBranch: "main",
            syncedTs: 1_700_000_000_000,
            mergeHold: "Verify failed on the merged result",
        });
        // a conductor that lands on main has none of the four
        const onMain = buildEffortCard({
            ...base,
            conductor: { phase: "driving", landing: "main", chunktotal: 1, baseline: 1 } as EffortConductorSummary,
        }).conductor;
        expect([onMain?.branch, onMain?.baseBranch, onMain?.syncedTs, onMain?.mergeHold]).toEqual([
            undefined,
            undefined,
            undefined,
            undefined,
        ]);
    });

    it("projects tones and progress with the skip-shrinking denominator", () => {
        const m = buildEffortCard(base);
        expect(m.done).toBe(2);
        expect(m.remaining).toBe(5); // 8 - 2 done - 1 skipped
        expect(m.progressPct).toBe(29); // round(2/7)
        expect(m.countLine).toBe("2 of 7 · 1 skipped · active: Phase 3");
        expect(m.activeChunk).toBe("Phase 3");
        expect(m.chips.map((c) => c.tone)).toEqual([
            "done", "done", "active", "deferred", "blocked", "skipped", "pending", "pending",
        ]);
        expect(m.blockedChunks).toEqual(["Phase 5"]);
        // no note recorded this block, so it has no age and nothing it needs
        expect(m.blockedDetail).toEqual({ "Phase 5": { since: null, needs: "", latest: undefined } });
    });

    it("carries a blocked chunk's since, needs and newest note beside its label", () => {
        const latest = { ts: 300, text: "the blocker is gone on DEV", chunk: "Phase 5", author: "agent" };
        const m = buildEffortCard({
            ...base,
            chunks: [
                { label: "Phase 4", status: "done" },
                { label: "Phase 5", status: "blocked", blocked: { since: 100, needs: "needs: a DEV soak", latest } },
                { label: "Phase 6", status: "blocked", blocked: {} },
            ],
        } as EffortSummary);
        expect(m.blockedChunks).toEqual(["Phase 5", "Phase 6"]);
        expect(m.blockedDetail).toEqual({
            "Phase 5": { since: 100, needs: "needs: a DEV soak", latest },
            "Phase 6": { since: null, needs: "", latest: undefined },
        });
    });

    it("draws every chunk but the skipped ones as a bar segment, in plan order", () => {
        const m = buildEffortCard(base);
        expect(m.segments).toEqual(["done", "done", "active", "deferred", "blocked", "pending", "pending"]);
        const many = Array.from({ length: 30 }, (_, i) => ({ label: `c${i}`, status: "pending" }));
        expect(buildEffortCard({ ...base, total: 30, chunks: many } as EffortSummary).segments).toHaveLength(30);
    });

    it("leaves the next chunk's segment pending while its stored status is pending", () => {
        const chunks = [
            { label: "a", status: "done" },
            { label: "b", status: "pending" },
            { label: "c", status: "active" },
        ];
        const m = buildEffortCard({ ...base, total: 3, done: 1, activechunk: "b", chunks } as EffortSummary);
        expect(m.segments).toEqual(["done", "pending", "active"]);
    });

    it("caps chips at 12 with an overflow count", () => {
        const chunks = Array.from({ length: 15 }, (_, i) => ({ label: `c${i}`, status: "pending" }));
        const m = buildEffortCard({ ...base, total: 15, chunks } as EffortSummary);
        expect(m.chips).toHaveLength(12);
        expect(m.chipOverflow).toBe(3);
    });

    it("reads as complete when all non-skipped chunks are done", () => {
        const m = buildEffortCard({
            ...base, done: 7, total: 8, activechunk: undefined, chunks: base.chunks.map((c) =>
                c.status === "skipped" ? c : { ...c, status: "done" }),
        } as EffortSummary);
        expect(m.progressPct).toBe(100);
        expect(m.countLine).toBe("7 of 7 · 1 skipped");
    });

    it("handles all-skipped edge", () => {
        const m = buildEffortCard({
            ...base, done: 0, total: 2, chunks: [
                { label: "a", status: "skipped" }, { label: "b", status: "skipped" },
            ],
        } as EffortSummary);
        expect(m.progressPct).toBe(100);
        expect(m.countLine).toBe("all skipped");
    });

    it("reads an effort with no chunks as 0 of 0 and 0 percent, not as all skipped", () => {
        const m = buildEffortCard({ ...base, done: 0, total: 0, activechunk: undefined, chunks: [] } as EffortSummary);
        expect(m.countLine).toBe("0 of 0");
        expect(m.progressPct).toBe(0);
    });

    it("carries the next chunk's tone only when there is a next chunk", () => {
        expect(buildEffortCard(base).activeTone).toBe("active");
        expect(buildEffortCard({ ...base, activechunk: undefined }).activeTone).toBeUndefined();
    });

    it("shortens the oid to its first eight characters, stripping only a leading effort: prefix", () => {
        expect(buildEffortCard({ ...base, oref: "effort:0123456789abcdef" }).shortId).toBe("01234567");
        expect(buildEffortCard({ ...base, oref: "x-effort:0123456789" }).shortId).toBe("x-effort");
    });

    it("maps each chunk's label to its stage, empty when it has none", () => {
        const chunks = [{ label: "A", status: "done", stage: "S1" }, { label: "B", status: "active" }];
        expect(buildEffortCard({ ...base, total: 2, chunks } as EffortSummary).chunkStages).toStrictEqual({
            A: "S1",
            B: "",
        });
    });

    it("omits the skipped suffix when nothing is skipped", () => {
        const m = buildEffortCard({
            ...base, chunks: base.chunks.filter((c) => c.status !== "skipped"), total: 7,
        } as EffortSummary);
        expect(m.countLine).toBe("2 of 7 · active: Phase 3");
    });
});

// a proposed chunk is the agent's suggestion until accepted: the summary's total already leaves it out, so
// every segment, chip, count and idea test here has to agree with that
describe("buildEffortCard with proposed chunks", () => {
    const withProposed = {
        oref: "effort:p",
        title: "Radial graph",
        status: "active",
        done: 1,
        total: 2,
        activechunk: "B",
        updatedts: 1,
        chunks: [
            { label: "P", status: "proposed" },
            { label: "A", status: "done" },
            { label: "B", status: "pending" },
        ],
    } as EffortSummary;

    it("leaves them out of the bar, the chips and the remaining count, and lists them apart", () => {
        const m = buildEffortCard(withProposed);
        expect(m.segments).toEqual(["done", "pending"]);
        expect(m.chips.map((c) => c.label)).toEqual(["A", "B"]);
        expect(m.remaining).toBe(1);
        expect(m.progressPct).toBe(50);
        expect(m.countLine).toBe("1 of 2 · active: B");
        expect(m.proposed).toEqual(["P"]);
    });

    it("counts the chip overflow without them", () => {
        const many = Array.from({ length: 13 }, (_, i) => ({ label: `c${i}`, status: "pending" }));
        const chunks = [{ label: "P", status: "proposed" }, ...many];
        const m = buildEffortCard({ ...withProposed, done: 0, total: 13, chunks } as EffortSummary);
        expect(m.chips).toHaveLength(12);
        expect(m.chipOverflow).toBe(1);
    });

    it("reads an initiative whose only chunks are proposed as an idea", () => {
        const only = { ...withProposed, done: 0, total: 0, activechunk: undefined, chunks: [withProposed.chunks[0]] };
        const m = buildEffortCard(only as EffortSummary);
        expect(isIdea(m)).toBe(true);
        expect(m.proposed).toEqual(["P"]);
        expect(m.segments).toEqual([]);
    });

    it("has nothing proposed on a plain initiative", () => {
        expect(buildEffortCard(base).proposed).toEqual([]);
    });
});

describe("chunkTone", () => {
    it("maps all six statuses and degrades unknown to pending", () => {
        expect(chunkTone("done")).toBe("done");
        expect(chunkTone("active")).toBe("active");
        expect(chunkTone("blocked")).toBe("blocked");
        expect(chunkTone("deferred")).toBe("deferred");
        expect(chunkTone("skipped")).toBe("skipped");
        expect(chunkTone("pending")).toBe("pending");
        expect(chunkTone("weird")).toBe("pending");
    });
});

describe("effortDeltaRow", () => {
    it("maps effort events to title + meta and ignores others", () => {
        const ev = { ts: 1, kind: "chunk-done", title: "Scenario gate clearance", detail: "Phase 3 · marked done", navtarget: "effort:abc" } as TimelineEvent;
        expect(effortDeltaRow(ev)).toEqual({ title: "Scenario gate clearance", meta: "Phase 3 · marked done" });
        expect(effortDeltaRow({ ts: 1, kind: "run-done", title: "x", detail: "y" } as TimelineEvent)).toBeNull();
    });
});

describe("partitionEfforts", () => {
    const of = (oref: string, status: string) => ({ ...base, oref, status }) as EffortSummary;

    it("splits archived out of the active list", () => {
        const p = partitionEfforts([of("effort:a", "active"), of("effort:b", "archived"), of("effort:c", "done")]);
        expect(p.active.map((e) => e.oref)).toEqual(["effort:a", "effort:c"]);
        expect(p.archived.map((e) => e.oref)).toEqual(["effort:b"]);
    });

    it("preserves the wire order within each group", () => {
        const p = partitionEfforts([
            of("effort:a", "archived"),
            of("effort:b", "active"),
            of("effort:c", "archived"),
            of("effort:d", "paused"),
        ]);
        expect(p.active.map((e) => e.oref)).toEqual(["effort:b", "effort:d"]);
        expect(p.archived.map((e) => e.oref)).toEqual(["effort:a", "effort:c"]);
    });

    it("returns an empty archived group when nothing is archived", () => {
        const p = partitionEfforts([of("effort:a", "active")]);
        expect(p.archived).toEqual([]);
        expect(p.active).toHaveLength(1);
    });

    it("projects each row through buildEffortCard", () => {
        const p = partitionEfforts([of("effort:a", "active")]);
        expect(p.active[0].countLine).toBe("2 of 7 · 1 skipped · active: Phase 3");
    });
});

describe("groupChunksByStage", () => {
    const row = (stage: string, status: string, label: string) => ({ stage, status, label });

    it("groups consecutive chunks that share a stage", () => {
        const groups = groupChunksByStage([
            row("Evidence pipeline", "done", "S1"),
            row("Evidence pipeline", "active", "S2"),
            row("S6 weak-signal rollout", "done", "S6-P0"),
            row("S6 weak-signal rollout", "pending", "S6-P1"),
        ]);
        expect(groups.map((g) => [g.stage, g.rows.length])).toEqual([
            ["Evidence pipeline", 2],
            ["S6 weak-signal rollout", 2],
        ]);
    });

    it("keeps unstaged chunks in their own unlabelled run", () => {
        const groups = groupChunksByStage([
            row("", "done", "a"),
            row("Rollout", "active", "b"),
            row("", "pending", "c"),
        ]);
        expect(groups.map((g) => g.stage)).toEqual(["", "Rollout", ""]);
    });

    // chunk order is the plan's order; a global group-by would silently reorder it.
    it("reprints a stage header rather than gathering scattered chunks", () => {
        const groups = groupChunksByStage([row("A", "done", "1"), row("B", "active", "2"), row("A", "pending", "3")]);
        expect(groups.map((g) => g.stage)).toEqual(["A", "B", "A"]);
        expect(groups.flatMap((g) => g.rows.map((r) => r.label))).toEqual(["1", "2", "3"]);
    });

    it("counts done over the non-skipped denominator", () => {
        const groups = groupChunksByStage([
            row("A", "done", "1"),
            row("A", "skipped", "2"),
            row("A", "pending", "3"),
            row("A", "blocked", "4"),
        ]);
        expect(groups[0].fraction).toBe("1/3");
    });

    it("reads an all-skipped stage as 0/0, never NaN", () => {
        expect(groupChunksByStage([row("A", "skipped", "1"), row("A", "skipped", "2")])[0].fraction).toBe("0/0");
    });

    it("returns no groups for no chunks", () => {
        expect(groupChunksByStage([])).toEqual([]);
    });
});

describe("stageOptions", () => {
    it("lists each stage once, in first-seen order", () => {
        expect(
            stageOptions([{ stage: "Rollout" }, { stage: "Evidence" }, { stage: "Rollout" }, { stage: "Keying" }])
        ).toEqual(["Rollout", "Evidence", "Keying"]);
    });

    it("omits unstaged chunks so the picker never offers a blank", () => {
        expect(stageOptions([{ stage: "" }, { stage: "Rollout" }, { stage: "" }])).toEqual(["Rollout"]);
    });

    it("has nothing to offer on an effort with no stages", () => {
        expect(stageOptions([{ stage: "" }, { stage: "" }])).toEqual([]);
    });
});

describe("effortFacts", () => {
    const chunk = (label: string, status: string, stage = "") => ({ label, status, stage, updatedts: 0 });
    const effort = (over: Partial<Effort>): Effort =>
        ({
            oid: "e1",
            otype: "effort",
            version: 1,
            meta: {},
            title: "SIEM",
            status: "active",
            createdts: 0,
            updatedts: 0,
            chunks: [],
            ...over,
        }) as Effort;

    it("states the project, the ticket and the parent as the meta line", () => {
        const all = [
            { oref: "effort:p1", title: "Part III", status: "active", done: 19, total: 34, updatedts: 0 },
        ] as EffortSummary[];
        const { meta } = effortFacts(effort({ project: "cad", ticket: "SIEM-1707", parentoid: "p1" }), all);
        expect(meta).toEqual([
            ["project", "cad"],
            ["ticket", "SIEM-1707"],
            ["parent", "Part III"],
        ]);
    });

    it("leaves the ticket out of the meta line when it is absent or empty", () => {
        expect(effortFacts(effort({ project: "cad" }), []).meta).toEqual([["project", "cad"]]);
        expect(effortFacts(effort({ project: "cad", ticket: "" }), []).meta).toEqual([["project", "cad"]]);
        expect(effortFacts(effort({}), []).meta).toEqual([["project", "none"]]);
    });

    it("names no parent for an effort that links none, whatever the list holds", () => {
        const all = [{ oref: "effort:", title: "Stray", status: "active", done: 0, total: 0, updatedts: 0 }] as EffortSummary[];
        expect(effortFacts(effort({ parentoid: "" }), all).meta).toEqual([["project", "none"]]);
    });

    // the row's progress and the stage headers shrink the denominator by skips; the sheet must name the same total
    it("counts done over the chunks not skipped, and draws only the statuses present in bar order", () => {
        const f = effortFacts(
            effort({
                chunks: [
                    chunk("A", "pending"),
                    chunk("B", "done"),
                    chunk("C", "skipped"),
                    chunk("D", "deferred"),
                    chunk("E", "done"),
                    chunk("F", "active"),
                ],
            }),
            []
        );
        expect([f.done, f.counted, f.skipped]).toEqual([2, 5, 1]);
        expect(f.segments).toEqual([
            { tone: "done", n: 2 },
            { tone: "active", n: 1 },
            { tone: "pending", n: 1 },
            { tone: "deferred", n: 1 },
        ]);
    });

    it("names the next chunk with its stage and tone, a deferred one included", () => {
        const staged = effortFacts(
            effort({ chunks: [chunk("A", "done", "S1"), chunk("B", "active", "S2 engine")] }),
            []
        );
        expect(staged.next).toEqual({ label: "B", stage: "S2 engine", tone: "active" });
        expect(staged.idle).toBe("");
        expect(effortFacts(effort({ chunks: [chunk("A", "done"), chunk("M1", "deferred")] }), []).next).toEqual({
            label: "M1",
            stage: "",
            tone: "deferred",
        });
    });

    it("lists the children still in play with their progress, a paused one parked", () => {
        const all = [
            { oref: "effort:k1", title: "Scoring", status: "active", parentoid: "e1", done: 5, total: 8, updatedts: 0 },
            { oref: "effort:k2", title: "Old", status: "archived", parentoid: "e1", done: 1, total: 1, updatedts: 0 },
            { oref: "effort:k3", title: "Cards", status: "paused", parentoid: "e1", done: 7, total: 8, updatedts: 0 },
            { oref: "effort:x", title: "Other", status: "active", parentoid: "e9", done: 0, total: 1, updatedts: 0 },
        ] as EffortSummary[];
        expect(effortFacts(effort({}), all).children).toEqual([
            { oref: "effort:k1", title: "Scoring", status: "active", tone: "active", done: 5, total: 8 },
            { oref: "effort:k3", title: "Cards", status: "paused", tone: "deferred", done: 7, total: 8 },
        ]);
    });

    it("leaves proposed chunks out of every count, the bar and the next chunk", () => {
        const f = effortFacts(
            effort({ chunks: [chunk("P", "proposed"), chunk("A", "done"), chunk("B", "pending")] }),
            []
        );
        expect([f.done, f.counted, f.skipped]).toEqual([1, 2, 0]);
        expect(f.segments).toEqual([
            { tone: "done", n: 1 },
            { tone: "pending", n: 1 },
        ]);
        expect(f.next).toEqual({ label: "B", stage: "", tone: "pending" });
        expect(nextChunk([chunk("P", "proposed"), chunk("B", "pending")])?.label).toBe("B");
    });

    it("says there are no chunks yet when the only ones are proposed", () => {
        const f = effortFacts(effort({ chunks: [chunk("P", "proposed")] }), []);
        expect(f).toMatchObject({ done: 0, counted: 0, segments: [], next: null, idle: "No chunks yet." });
    });

    // a chunk saved for later is not the initiative's work: it sits before the plan here on purpose, so a rule that
    // reads the list in order would pick it up first
    describe("with chunks saved for later", () => {
        const later = (label: string, status: string) => ({ ...chunk(label, status), later: true });

        it("never names a later chunk as next, whatever its status or place", () => {
            const pending = effortFacts(
                effort({ chunks: [later("L", "pending"), chunk("A", "done"), chunk("B", "pending")] }),
                []
            );
            expect(pending.next).toEqual({ label: "B", stage: "", tone: "pending" });
            const active = effortFacts(effort({ chunks: [later("L", "active"), chunk("B", "pending")] }), []);
            expect(active.next?.label).toBe("B");
        });

        it("counts neither its done, its total nor its bar", () => {
            const f = effortFacts(
                effort({
                    chunks: [later("L1", "pending"), later("L2", "done"), chunk("A", "done"), chunk("B", "pending")],
                }),
                []
            );
            expect([f.done, f.counted, f.skipped]).toEqual([1, 2, 0]);
            expect(f.segments).toEqual([
                { tone: "done", n: 1 },
                { tone: "pending", n: 1 },
            ]);
        });

        it("says there is no open chunk when the plan is settled and only a later one is left", () => {
            const f = effortFacts(effort({ chunks: [later("L", "pending"), chunk("A", "done")] }), []);
            expect(f).toMatchObject({ done: 1, counted: 1, next: null, idle: "No open chunk." });
        });

        it("says there are no chunks yet when every chunk is later", () => {
            const f = effortFacts(effort({ chunks: [later("L1", "pending"), later("L2", "active")] }), []);
            expect(f).toMatchObject({ done: 0, counted: 0, segments: [], next: null, idle: "No chunks yet." });
        });
    });

    it("says when there is nothing left to pick up", () => {
        expect(effortFacts(effort({}), [])).toMatchObject({ next: null, idle: "No chunks yet." });
        expect(effortFacts(effort({ chunks: [chunk("A", "done"), chunk("B", "skipped")] }), [])).toMatchObject({
            next: null,
            idle: "No open chunk.",
        });
    });
});

describe("nextChunk", () => {
    // the first chunk of the shared order of work, or none when nothing is open
    for (const c of shared.cases) {
        it(`names the first of the order of work: ${c.name}`, () => {
            const chunks: { status: string; priority?: string }[] = c.chunks;
            const want = c.order.length > 0 ? chunks[c.order[0]] : undefined;
            expect(nextChunk(chunks)).toBe(want);
        });
    }

    it("is the highest-ranked pending chunk, the first by position among equals", () => {
        const chunks = [
            { label: "A", status: "done" },
            { label: "B", status: "pending", priority: "low" },
            { label: "C", status: "pending" },
            { label: "D", status: "pending", priority: "critical" },
            { label: "E", status: "pending", priority: "critical" },
        ];
        expect(nextChunk(chunks)?.label).toBe("D");
    });

    it("keeps the active chunk, whatever a pending chunk's level is", () => {
        const chunks = [
            { label: "A", status: "pending", priority: "critical" },
            { label: "B", status: "active", priority: "information" },
        ];
        expect(nextChunk(chunks)?.label).toBe("B");
    });

    it("opens a pending chunk before a blocked or deferred one, whatever their levels", () => {
        const chunks = [
            { label: "A", status: "blocked", priority: "critical" },
            { label: "B", status: "deferred", priority: "high" },
            { label: "C", status: "pending", priority: "information" },
        ];
        expect(nextChunk(chunks)?.label).toBe("C");
        expect(nextChunk(chunks.slice(0, 2))?.label).toBe("A");
    });

    it("is undefined when nothing is open", () => {
        expect(nextChunk([])).toBeUndefined();
        expect(nextChunk([{ status: "done" }, { status: "skipped" }, { status: "proposed" }])).toBeUndefined();
    });
});

describe("effortFacts' next chunk follows the order of work", () => {
    it("names the highest-ranked pending chunk with its stage and tone", () => {
        const f = effortFacts(
            {
                oid: "e1",
                otype: "effort",
                version: 1,
                meta: {},
                title: "SIEM",
                status: "active",
                createdts: 0,
                updatedts: 0,
                chunks: [
                    { label: "A", status: "pending", stage: "S1" },
                    { label: "B", status: "pending", stage: "S2", priority: "high" },
                ],
            } as Effort,
            []
        );
        expect(f.next).toEqual({ label: "B", stage: "S2", tone: "pending" });
    });
});

describe("groupChunksByStage fractions", () => {
    const row = (stage: string, status: string) => ({ stage, status, label: stage + status + Math.random() });
    it("prints done/total with a slash, skips out of the denominator", () => {
        const [g] = groupChunksByStage([row("A", "done"), row("A", "pending"), row("A", "skipped")]);
        expect(g.fraction).toBe("1/2");
        expect([g.done, g.total]).toEqual([1, 2]);
    });
    it("an all-skipped stage is 0/0, never a word that wraps", () => {
        const [g] = groupChunksByStage([row("A", "skipped")]);
        expect(g.fraction).toBe("0/0");
    });
    it("leaves a proposed chunk out of the denominator, as the initiative's own count does", () => {
        const [g] = groupChunksByStage([row("A", "done"), row("A", "pending"), row("A", "proposed")]);
        expect(g.fraction).toBe("1/2");
    });
});

describe("buildEffortCards", () => {
    const sum = (oid: string, over: Partial<EffortSummary> = {}) =>
        ({ oref: "effort:" + oid, title: oid, status: "active", done: 0, total: 0, updatedts: 1, ...over }) as EffortSummary;

    it("marks an initiative another one is linked under as a topic, and nothing else", () => {
        const cards = buildEffortCards([sum("top"), sum("child", { parentoid: "top" }), sum("alone")]);
        expect(cards.map((c) => [c.oref, c.topic === true])).toEqual([
            ["effort:top", true],
            ["effort:child", false],
            ["effort:alone", false],
        ]);
    });

    it("keeps a topic with no chunks out of the ideas", () => {
        const [top, child] = buildEffortCards([sum("top"), sum("child", { parentoid: "top" })]);
        expect(isIdea(top)).toBe(false);
        expect(isIdea(child)).toBe(true);
    });

    it("makes no topic from a self-link or from an archived child alone", () => {
        const cards = buildEffortCards([
            sum("self", { parentoid: "self" }),
            sum("old"),
            sum("gone", { parentoid: "old", status: "archived" }),
        ]);
        expect(cards.filter((c) => c.topic === true)).toEqual([]);
    });
});
