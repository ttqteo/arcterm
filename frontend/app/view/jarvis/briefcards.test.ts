import { describe, expect, it } from "vitest";
import {
    cardFace,
    countPinned,
    groupByProject,
    isDoneInitiative,
    LIST_CAP,
    listAfterCards,
    listRowFace,
    listWindow,
    pinnedCards,
    pinnedHeading,
    showPinSlot,
} from "./briefcards";
import { nestInitiatives } from "./briefrows";
import { buildEffortCard, type EffortCardModel } from "./effortmodel";

const NOW = new Date(2026, 10, 5, 12, 0).getTime();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// a tracker with two chunks (one done) unless chunks say otherwise; pinned when pinnedts is given
function card(id: string, over: Partial<EffortSummary> = {}, chunks?: { label: string; status: string }[]) {
    const list = chunks ?? [
        { label: "One", status: "done" },
        { label: "Two", status: "pending" },
    ];
    return buildEffortCard({
        oref: "effort:" + id,
        title: "T " + id,
        status: "active",
        project: "arcterm",
        done: list.filter((c) => c.status === "done").length,
        total: list.length,
        activechunk: list.find((c) => c.status !== "done" && c.status !== "skipped")?.label,
        updatedts: NOW - HOUR,
        chunks: list,
        ...over,
    } as EffortSummary);
}

const idea = (id: string, over: Partial<EffortSummary> = {}) => card(id, over, []);
const orefs = (cs: { oref: string }[]) => cs.map((c) => c.oref.replace(/^effort:/, ""));

describe("pinnedCards", () => {
    const all = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => card(id));

    it("with no pins, is the first six of the ordered list", () => {
        const ordered = [...all].reverse();
        expect(orefs(pinnedCards(all, ordered))).toEqual(["h", "g", "f", "e", "d", "c"]);
    });

    it("with pins, is the pins only, oldest pin first, whatever the list's order", () => {
        const cards = [card("a"), card("b", { pinnedts: 300 }), card("c"), card("d", { pinnedts: 100 })];
        expect(orefs(pinnedCards(cards, cards))).toEqual(["d", "b"]);
    });

    it("drops an archived pin, and falls back to the ordered six once no live pin is left", () => {
        const cards = [card("a", { pinnedts: 100, status: "archived" }), card("b", { pinnedts: 200 }), card("c")];
        expect(orefs(pinnedCards(cards, cards))).toEqual(["b"]);
        const onlyArchived = [card("a", { pinnedts: 100, status: "archived" }), card("b"), card("c")];
        expect(orefs(pinnedCards(onlyArchived, onlyArchived))).toEqual(["b", "c"]);
    });

    it("never makes an idea a card, pinned or not", () => {
        const cards = [idea("i", { pinnedts: 50 }), card("a"), idea("j")];
        expect(orefs(pinnedCards(cards, cards))).toEqual(["a"]);
    });

    it("leaves a topic out of the fallback cards, so it stays in the list over its sub-initiatives", () => {
        const cards = [{ ...idea("top"), topic: true }, card("a")];
        expect(orefs(pinnedCards(cards, cards))).toEqual(["a"]);
        const [item] = listAfterCards(nestInitiatives([cards[0]]), []);
        expect(listRowFace(item, { now: NOW }).hasProgress).toBe(false);
        expect(listRowFace(listAfterCards(nestInitiatives([cards[1]]), [])[0], { now: NOW }).hasProgress).toBe(true);
    });

    it("draws six pins at most, the oldest six, when another machine's merge left more", () => {
        const cards = [1, 2, 3, 4, 5, 6, 7].map((n) => card("p" + n, { pinnedts: n * 10 }));
        expect(orefs(pinnedCards(cards, cards))).toEqual(["p1", "p2", "p3", "p4", "p5", "p6"]);
    });
});

describe("listAfterCards", () => {
    it("never repeats a card in the list, fallback cards included", () => {
        const cards = ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => card(id));
        const shown = pinnedCards(cards, cards);
        const list = listAfterCards(nestInitiatives(cards), shown);
        expect(orefs(list)).toEqual(["g", "h"]);
    });

    it("draws a card's sub-initiative at depth 0 and names the parent; its own child stays under it", () => {
        const parent = card("p", { pinnedts: 10 });
        const child = card("c", { parentoid: "p", title: "Child" });
        const grandchild = card("g", { parentoid: "c" });
        const other = card("o");
        const nested = nestInitiatives([parent, child, grandchild, other]);
        const list = listAfterCards(nested, [parent]);
        expect(list.map((l) => [l.oref, l.depth, l.parentCard, l.subCount])).toEqual([
            ["effort:c", 0, "T p", 1],
            ["effort:g", 1, undefined, 0],
            ["effort:o", 0, undefined, 0],
        ]);
    });

    it("names a card parent even when the project filter left it out of the nested list", () => {
        const parent = card("p", { pinnedts: 10, project: "other" });
        const child = card("c", { parentoid: "p" });
        const list = listAfterCards(nestInitiatives([child]), [parent]);
        expect(list.map((l) => [l.depth, l.parentCard])).toEqual([[0, "T p"]]);
        expect(listRowFace(list[0], { now: NOW }).meta).toBe("↳ T p");
    });

    it("keeps a sub-initiative indented under a parent that is in the list", () => {
        const parent = card("p");
        const child = card("c", { parentoid: "p" });
        const list = listAfterCards(nestInitiatives([parent, child]), []);
        expect(list.map((l) => l.depth)).toEqual([0, 1]);
        expect(listRowFace(list[1], { now: NOW }).meta).toBe("arcterm");
    });
});

describe("groupByProject", () => {
    const row = (id: string, project: string | undefined, depth = 0) => ({ oref: "effort:" + id, project, depth });

    it("runs the rows under their projects in the order of each project's first row, no project last", () => {
        const g = groupByProject([
            row("n1", ""),
            row("a1", "alpha"),
            row("b1", "beta"),
            row("a2", "alpha"),
            row("n2", undefined),
        ]);
        expect(orefs(g.rows)).toEqual(["a1", "a2", "b1", "n1", "n2"]);
        expect([...g.heads]).toEqual([
            ["effort:a1", "alpha"],
            ["effort:b1", "beta"],
            ["effort:n1", "no project"],
        ]);
    });

    it("keeps a sub-initiative under the row it hangs from, whatever its own project", () => {
        const g = groupByProject([row("a1", "alpha"), row("c", "beta", 1), row("g", "", 2), row("b1", "beta")]);
        expect(orefs(g.rows)).toEqual(["a1", "c", "g", "b1"]);
        expect([...g.heads.keys()]).toEqual(["effort:a1", "effort:b1"]);
    });

    it("draws no heading when every row is of one project", () => {
        const g = groupByProject([row("a1", "alpha"), row("a2", "alpha")]);
        expect(orefs(g.rows)).toEqual(["a1", "a2"]);
        expect(g.heads.size).toBe(0);
    });

    it("leaves out the row's project under a heading, and keeps a card parent's name", () => {
        const [plain] = listAfterCards(nestInitiatives([card("o")]), []);
        expect(listRowFace(plain, { now: NOW }, true).meta).toBe("");
        expect(listRowFace(plain, { now: NOW }).meta).toBe("arcterm");
        const parent = card("p", { pinnedts: 10 });
        const [child] = listAfterCards(nestInitiatives([card("c", { parentoid: "p" })]), [parent]);
        expect(listRowFace(child, { now: NOW }, true).meta).toBe("↳ T p");
    });
});

describe("listWindow", () => {
    it("shows six rows then the count left over, or all of them opened", () => {
        const rows = [1, 2, 3, 4, 5, 6, 7].map((n) => n);
        expect(LIST_CAP).toBe(6);
        expect(listWindow(rows, false)).toEqual({ rows: [1, 2, 3, 4, 5, 6], more: 1 });
        expect(listWindow(rows, true)).toEqual({ rows, more: 0 });
    });
});

describe("the heading", () => {
    it("counts live initiatives as M, ideas and archived ones left out", () => {
        const cards: EffortCardModel[] = [
            card("a", { pinnedts: 5 }),
            card("b"),
            card("c", { status: "archived", pinnedts: 9 }),
            idea("i"),
            card("d", { status: "paused" }),
        ];
        expect(countPinned(cards)).toBe(1);
        expect(pinnedHeading(cards)).toBe("Pinned 1 of 3");
    });

    it("leaves the done ones out of M and names them after it, a done pin still a card", () => {
        const allDone = [
            { label: "One", status: "done" },
            { label: "Two", status: "done" },
        ];
        const cards: EffortCardModel[] = [
            card("a", { pinnedts: 5 }),
            card("b"),
            card("c", { status: "completed" }),
            card("d", { pinnedts: 6 }, allDone),
        ];
        expect(pinnedHeading(cards)).toBe("Pinned 1 of 2 · 2 done");
        // the grid still holds the done pin, so the pin slot counts it
        expect(countPinned(cards)).toBe(2);
        expect(orefs(pinnedCards(cards, cards))).toEqual(["a", "d"]);
    });
});

describe("isDoneInitiative", () => {
    it("is done when marked completed or when every chunk is done; a topic with no chunks of its own is not", () => {
        const allDone = [{ label: "One", status: "done" }];
        expect(isDoneInitiative(card("a", { status: "completed" }))).toBe(true);
        expect(isDoneInitiative(card("b", {}, allDone))).toBe(true);
        expect(isDoneInitiative(card("c"))).toBe(false);
        const topic: EffortCardModel = { ...card("t", {}, []), topic: true };
        expect(isDoneInitiative(topic)).toBe(false);
    });

    describe("an initiative whose conductor finished on its branch", () => {
        const allDone = [{ label: "One", status: "done" }];
        const finished = (over: Partial<NonNullable<EffortSummary["conductor"]>> = {}, status = "active") =>
            card(
                "m",
                {
                    status,
                    conductor: {
                        phase: "finished",
                        landing: "branch",
                        branch: "init-1a2b3c4d",
                        chunktotal: 1,
                        baseline: 1,
                        ...over,
                    },
                },
                allDone
            );

        it("is not done while it waits for its Merge, though every chunk is done", () => {
            expect(isDoneInitiative(finished())).toBe(false);
            // the pinned heading counts it as open, not done
            expect(pinnedHeading([finished()])).toBe("Pinned 0 of 1");
        });

        it("is done once the Merge landed and set the initiative done", () => {
            expect(isDoneInitiative(finished({}, "done"))).toBe(true);
        });

        it("is done on the main landing, which has no Merge to wait for", () => {
            expect(isDoneInitiative(finished({ landing: "main" }))).toBe(true);
        });

        it("is done when its branch is empty, nothing is left to merge", () => {
            expect(isDoneInitiative(finished({ branch: "" }))).toBe(true);
            expect(isDoneInitiative(finished({ branch: undefined }))).toBe(true);
        });
    });

    it("keeps a done initiative out of the fallback cards", () => {
        const cards = [card("a", { status: "completed" }), card("b"), card("c")];
        expect(orefs(pinnedCards(cards, cards))).toEqual(["b", "c"]);
    });

    it("offers the Pin an initiative slot only while one to five are pinned", () => {
        expect([0, 1, 5, 6].map(showPinSlot)).toEqual([false, true, true, false]);
    });
});

describe("cardFace", () => {
    const go = { kind: "go", agentId: "t1", status: "open · working" } as const;

    it("reads the count, percent, project and age, and names the next chunk", () => {
        const f = cardFace(card("a"), { now: NOW });
        expect([f.done, f.total, f.pct, f.meta]).toEqual([1, 2, "50%", "arcterm · updated 1h"]);
        expect([f.noteLabel, f.note]).toEqual(["Next", "Two"]);
        expect(f.segments).toEqual(["done", "pending"]);
        expect(f.pinned).toBe(false);
    });

    it("says done for a finished initiative, and wears the moved dot only when asked", () => {
        const f = cardFace(card("a", { status: "completed" }), { now: NOW, moved: true });
        expect([f.status, f.moved]).toEqual([{ text: "✓ done", tone: "muted" }, true]);
        expect(cardFace(card("b"), { now: NOW }).moved).toBe(false);
    });

    it("says no project when there is none, and is pinned when the effort says so", () => {
        const f = cardFace(card("a", { project: "", pinnedts: 4 }), { now: NOW });
        expect([f.meta, f.pinned]).toEqual(["no project · updated 1h", true]);
    });

    it("blocked: an amber cell and the blocked chunk named", () => {
        const c = card("a", {}, [
            { label: "One", status: "done" },
            { label: "Stuck", status: "blocked" },
        ]);
        const f = cardFace(c, { now: NOW, resume: go });
        expect(f.status).toEqual({ text: "● blocked", tone: "asking" });
        expect([f.noteLabel, f.note]).toEqual(["Blocked on", "Stuck"]);
    });

    it("an agent open on it: a green cell, and the button goes to the agent", () => {
        const f = cardFace(card("a"), { now: NOW, resume: go });
        expect([f.status, f.action]).toEqual([{ text: "● agent open", tone: "ok" }, "go"]);
        const work = { kind: "work", status: "no notes yet", when: "", note: "" } as const;
        expect(cardFace(card("a"), { now: NOW, resume: work }).action).toBe("work");
        expect(cardFace(card("a"), { now: NOW }).action).toBeUndefined();
    });

    describe("a conductor drives it", () => {
        const driven = (phase: string, note = "", chunks?: { label: string; status: string }[]) =>
            card("a", { conductor: { phase, landing: "main", tab: "t1", note, chunktotal: 2, baseline: 2 } }, chunks);

        it("says the conductor's word in the status cell, even with its own agent open on it, and wears the mark", () => {
            const f = cardFace(driven("driving", "Shipped the schema"), { now: NOW, resume: go });
            expect([f.status, f.conductor]).toEqual([{ text: "auto", tone: "ok" }, true]);
            expect([f.noteLabel, f.note]).toEqual([undefined, "Shipped the schema"]);
        });

        it("says paused and check-in in the asking tone", () => {
            expect(cardFace(driven("paused"), { now: NOW }).status).toEqual({ text: "paused", tone: "asking" });
            expect(cardFace(driven("checkin"), { now: NOW }).status).toEqual({ text: "check-in", tone: "asking" });
            expect(cardFace(driven("stopping"), { now: NOW }).status).toEqual({ text: "stopping", tone: "muted" });
            expect(cardFace(driven("kickoff"), { now: NOW }).status).toEqual({ text: "kickoff", tone: "ok" });
        });

        // finished on its own branch and not merged yet: the word is review, in the asking tone (the Merge is the person's)
        it("says review in the asking tone for an initiative that finished on its branch, and done once it is merged", () => {
            const onBranch = (status: string) =>
                card("a", {
                    status,
                    conductor: {
                        phase: "finished",
                        landing: "branch",
                        branch: "wave/init-e1",
                        basebranch: "main",
                        chunktotal: 2,
                        baseline: 2,
                    },
                });
            expect(cardFace(onBranch("active"), { now: NOW }).status).toEqual({ text: "review", tone: "asking" });
            // the Merge clears the branch and sets the initiative done
            const merged = card("a", {
                status: "done",
                conductor: { phase: "finished", landing: "branch", chunktotal: 2, baseline: 2 },
            });
            expect(cardFace(merged, { now: NOW }).status).toEqual({ text: "done", tone: "ok" });
        });

        it("still says blocked first, and keeps the plan's note when the conductor wrote none", () => {
            const stuck = driven("driving", "", [
                { label: "One", status: "done" },
                { label: "Stuck", status: "blocked" },
            ]);
            const f = cardFace(stuck, { now: NOW });
            expect(f.status).toEqual({ text: "● blocked", tone: "asking" });
            expect([f.noteLabel, f.note, f.conductor]).toEqual(["Blocked on", "Stuck", true]);
        });

        it("wears no mark without a conductor", () => {
            expect(cardFace(card("a"), { now: NOW }).conductor).toBeUndefined();
        });

        it("reaches a list row the same way", () => {
            const [item] = listAfterCards(nestInitiatives([driven("driving", "On the RPC")]), []);
            const f = listRowFace(item, { now: NOW });
            expect([f.status.text, f.conductor, f.note]).toEqual(["auto", true, "On the RPC"]);
        });
    });

    it("idle for weeks: the faint idle word", () => {
        expect(cardFace(card("a"), { now: NOW, idle: "idle 2w" }).status).toEqual({ text: "idle 2w", tone: "faint" });
    });

    it("paused says so", () => {
        expect(cardFace(card("a", { status: "paused" }), { now: NOW }).status).toEqual({
            text: "paused",
            tone: "muted",
        });
    });

    it("else the date: the newest note's day, or the day it was last updated", () => {
        const noted = card("a", { lastnote: { ts: new Date(2026, 10, 3, 9, 0).getTime(), text: "left here" } });
        expect(cardFace(noted, { now: NOW }).status).toEqual({ text: "Nov 3", tone: "muted" });
        const bare = card("b", { updatedts: NOW - 3 * DAY });
        expect(cardFace(bare, { now: NOW }).status).toEqual({ text: "Nov 2", tone: "muted" });
    });

    it("all done: Done with the count of chunks", () => {
        const c = card("a", {}, [
            { label: "One", status: "done" },
            { label: "Two", status: "done" },
        ]);
        const f = cardFace(c, { now: NOW });
        expect([f.pct, f.noteLabel, f.note]).toEqual(["100%", "Done", "all 2 chunks done"]);
    });
});

describe("listRowFace", () => {
    it("carries the row's date in its own column, apart from the status cell", () => {
        const noted = card("a", { lastnote: { ts: new Date(2026, 10, 4, 9, 0).getTime(), text: "x" } });
        const [item] = listAfterCards(nestInitiatives([noted]), []);
        const f = listRowFace(item, { now: NOW });
        expect([f.meta, f.when, f.done, f.total, f.noteLabel, f.note, f.depth]).toEqual([
            "arcterm",
            "Nov 4",
            1,
            2,
            "Next",
            "Two",
            0,
        ]);
    });
});
