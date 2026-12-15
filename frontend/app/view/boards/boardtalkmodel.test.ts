import { describe, expect, it } from "vitest";
import {
    SLOW_MS,
    agentAlive,
    boardFacts,
    elapsedLabel,
    historyRows,
    statusTurn,
    talkTime,
    turnText,
    turnView,
    undoableTurn,
    type TurnShown,
} from "./boardtalkmodel";

const NOW = new Date(2026, 10, 19, 15, 30).getTime();

function turn(over: Partial<BoardTurn> = {}): BoardTurn {
    return { id: "t1", ts: NOW - 5_000, kind: "ask", state: "answered", ...over };
}

function talk(turns: BoardTurn[]): BoardTalk {
    return { project: "arcterm", boardid: "b1", turns };
}

describe("turnView: the shown state", () => {
    it("maps every wire state", () => {
        const shown: Record<string, TurnShown> = {
            waiting: "waiting",
            answering: "answering",
            answered: "drawn",
            forwarded: "forwarded",
            failed: "failed",
            stopped: "stopped",
        };
        for (const [state, want] of Object.entries(shown)) {
            expect(turnView(turn({ state, startedts: NOW - 1_000 }), NOW).state).toBe(want);
        }
    });

    it("reads an unknown state as waiting", () => {
        const v = turnView(turn({ state: "from-a-newer-wavesrv", shapeids: ["a"] }), NOW);
        expect(v).toEqual({ state: "waiting", seconds: 0 });
    });

    it("counts answering seconds from when the turn started", () => {
        const v = turnView(turn({ state: "answering", ts: NOW - 60_000, startedts: NOW - 12_900 }), NOW);
        expect(v).toMatchObject({ state: "answering", seconds: 12 });
    });

    it("counts from the ask when the turn has no start yet", () => {
        expect(turnView(turn({ state: "answering", ts: NOW - 7_000 }), NOW).seconds).toBe(7);
    });

    it("turns slow at 45 s, not before", () => {
        expect(SLOW_MS).toBe(45_000);
        const at = (ms: number) => turnView(turn({ state: "answering", startedts: NOW - ms }), NOW);
        expect(at(SLOW_MS - 1).state).toBe("answering");
        expect(at(SLOW_MS).state).toBe("slow");
        expect(at(60_000)).toMatchObject({ state: "slow", seconds: 60 });
    });

    it("has no seconds once the turn is over", () => {
        expect(turnView(turn({ state: "answered", startedts: NOW - 30_000 }), NOW).seconds).toBe(0);
        expect(turnView(turn({ state: "waiting" }), NOW).seconds).toBe(0);
    });
});

describe("boardFacts", () => {
    const info = (over: Partial<BoardInfo>): BoardInfo => ({
        id: "b1",
        name: "wavesrv-startup",
        project: "arcterm",
        path: "/b.excalidraw",
        createdts: NOW - 3_600_000,
        activets: NOW,
        ...over,
    });

    it("reads shapes and the time it was drawn", () => {
        const drawn = new Date(2026, 10, 19, 15, 20).getTime();
        expect(boardFacts(info({ shapes: 9, drawnts: drawn }), NOW)).toBe("9 shapes · drawn 15:20");
        expect(boardFacts(info({ shapes: 1, drawnts: drawn }), NOW)).toBe("1 shape · drawn 15:20");
    });

    it("names the day of an older drawing", () => {
        const drawn = new Date(2026, 10, 12, 9, 5).getTime();
        expect(boardFacts(info({ shapes: 4, drawnts: drawn }), NOW)).toBe("4 shapes · drawn 12 Nov");
    });

    it("reads an undrawn board as empty", () => {
        expect(boardFacts(info({}), NOW)).toBe("empty · created 14:30");
    });
});

describe("talkTime", () => {
    it("is the clock today and the date another day", () => {
        expect(talkTime(new Date(2026, 10, 19, 9, 5).getTime(), NOW)).toBe("09:05");
        expect(talkTime(new Date(2026, 9, 3, 9, 5).getTime(), NOW)).toBe("3 Oct");
    });
});

describe("agentAlive", () => {
    it("is true while the tab is in the roster", () => {
        expect(agentAlive("tab1", [{ id: "tab0" }, { id: "tab1" }])).toBe(true);
        expect(agentAlive("tab9", [{ id: "tab1" }])).toBe(false);
        expect(agentAlive(undefined, [{ id: "tab1" }])).toBe(false);
        expect(agentAlive("", [{ id: "" }])).toBe(false);
    });
});

describe("elapsedLabel", () => {
    it("reads seconds, then minutes and seconds", () => {
        expect(elapsedLabel(0)).toBe("0s");
        expect(elapsedLabel(12.9)).toBe("12s");
        expect(elapsedLabel(60)).toBe("1m");
        expect(elapsedLabel(65)).toBe("1m 5s");
        expect(elapsedLabel(-3)).toBe("0s");
    });
});

describe("turnText", () => {
    it("lists a turn by what it drew, else what was asked, else its briefing", () => {
        expect(turnText(turn({ title: "wavesrv startup", question: "draw it" }))).toBe("wavesrv startup");
        expect(turnText(turn({ question: "why a new auth key?" }))).toBe("why a new auth key?");
        expect(turnText(turn({ kind: "request", context: "the startup flow" }))).toBe("the startup flow");
        expect(turnText(turn({}))).toBe("Drawing");
    });
});

describe("statusTurn: the line under the canvas", () => {
    const ids = (t: BoardTalk | null) => statusTurn(t, NOW)?.turn.id ?? null;

    it("shows nothing with no talk, no turns, or a latest turn that landed", () => {
        expect(ids(null)).toBeNull();
        expect(ids(talk([]))).toBeNull();
        expect(ids(talk([turn({ id: "a", state: "failed" }), turn({ id: "b", state: "answered" })]))).toBeNull();
    });

    it("shows nothing after a stop or an old forwarded ask", () => {
        expect(ids(talk([turn({ id: "a", state: "stopped" })]))).toBeNull();
        expect(ids(talk([turn({ id: "a", state: "forwarded", forward: { state: "sent" } })]))).toBeNull();
    });

    it("shows the turn the drawer is on, ahead of one queued behind it", () => {
        const t = talk([
            turn({ id: "a", state: "answered" }),
            turn({ id: "b", state: "answering", startedts: NOW - 12_000 }),
            turn({ id: "c", kind: "request", state: "waiting" }),
        ]);
        expect(statusTurn(t, NOW)).toMatchObject({ turn: { id: "b" }, view: { state: "answering", seconds: 12 } });
    });

    it("reads a turn answering for 45 s as slow", () => {
        const t = talk([turn({ id: "a", state: "answering", startedts: NOW - SLOW_MS })]);
        expect(statusTurn(t, NOW)?.view.state).toBe("slow");
    });

    it("shows a queued turn while none answers", () => {
        expect(ids(talk([turn({ id: "a", state: "answered" }), turn({ id: "b", state: "waiting" })]))).toBe("b");
    });

    it("keeps a failed latest turn, with its reason, until a later one lands", () => {
        const failed = turn({ id: "b", kind: "request", state: "failed", reason: "not one JSON object" });
        expect(statusTurn(talk([turn({ id: "a" }), failed]), NOW)).toMatchObject({
            turn: { id: "b", reason: "not one JSON object" },
            view: { state: "failed" },
        });
        expect(ids(talk([failed, turn({ id: "c", state: "answering" })]))).toBe("c");
    });
});

describe("historyRows: the History menu", () => {
    const drawings = [
        { id: "f1", title: "wavesrv startup" },
        { id: "f2", title: "Results" },
        { id: "f3", title: "Results" },
    ];

    it("lists every turn newest first, with who asked, when and its state", () => {
        const rows = historyRows(
            talk([
                turn({ id: "a", kind: "request", title: "wavesrv startup", added: 9, answeredts: NOW - 60_000 }),
                turn({ id: "b", kind: "ask", state: "forwarded", question: "why a queue?", title: undefined }),
            ]),
            drawings,
            NOW
        );
        expect(rows.map((r) => r.id)).toEqual(["b", "a"]);
        expect(rows[0]).toMatchObject({
            by: "you",
            state: "forwarded",
            stateText: "Sent to the agent",
            title: "why a queue?",
            drawingId: null,
        });
        expect(rows[1]).toMatchObject({
            by: "agent",
            stateText: "Drawn",
            detail: "+9 shapes",
            time: "15:29",
            drawingId: "f1",
        });
    });

    it("finds an edit's drawing by its id, and a new one by the newest drawing of its title", () => {
        const rows = historyRows(
            talk([
                turn({ id: "e", title: "wavesrv startup", drawingid: "f2", changed: 2 }),
                turn({ id: "n", title: "Results", added: 3 }),
                turn({ id: "g", title: "Gone drawing", added: 1 }),
            ]),
            drawings,
            NOW
        );
        expect(rows.map((r) => [r.id, r.drawingId, r.detail])).toEqual([
            ["g", null, "+1 shape"],
            ["n", "f3", "+3 shapes"],
            ["e", "f2", "2 changed"],
        ]);
    });

    it("gives a failed turn its reason and no drawing, and keeps the whole brief for the tooltip", () => {
        const failed = turn({
            id: "x",
            kind: "request",
            state: "failed",
            reason: "13 words",
            context: "  Draw the timeline, 4 rows  ",
        });
        expect(historyRows(talk([failed]), drawings, NOW)[0]).toMatchObject({
            stateText: "Couldn't draw",
            detail: "13 words",
            drawingId: null,
            brief: "Draw the timeline, 4 rows",
            title: "  Draw the timeline, 4 rows  ",
        });
    });

    it("is empty with no talk", () => {
        expect(historyRows(null, drawings, NOW)).toEqual([]);
    });

    describe("an answer typed into an answer box", () => {
        const answer = (forward?: BoardForward, over: Partial<BoardTurn> = {}) =>
            turn({
                id: "a1",
                kind: "answer",
                state: "forwarded",
                question: "12",
                answerto: "How many runs a day?",
                forward,
                ...over,
            });
        const rowOf = (t: BoardTurn) => historyRows(talk([t]), drawings, NOW)[0];

        it("reads Answer: <question>, the words as its brief, by you, sent while the agent has not replied", () => {
            for (const state of ["waiting", "sent"]) {
                expect(rowOf(answer({ state }))).toMatchObject({
                    id: "a1",
                    title: "Answer: How many runs a day?",
                    brief: "12",
                    by: "you",
                    state: "forwarded",
                    stateText: "Sent to the agent",
                    detail: "",
                    drawingId: null,
                    undoable: false,
                    undone: false,
                    marks: null,
                });
            }
        });

        it("has no detail, and reads as sent, for a turn whose forward is not on it yet", () => {
            expect(rowOf(answer(undefined))).toMatchObject({ stateText: "Sent to the agent", detail: "" });
        });

        it("gives the agent's reply, on one line, as its detail once it replied", () => {
            const row = rowOf(answer({ state: "replied", reply: "  Noted:\n twelve  runs\r\na day.  ", replyts: NOW }));
            expect(row).toMatchObject({
                title: "Answer: How many runs a day?",
                brief: "12",
                by: "you",
                state: "forwarded",
                stateText: "Replied",
                detail: "Noted: twelve runs a day.",
            });
        });

        it("has no detail for a reply that is empty", () => {
            expect(rowOf(answer({ state: "replied", reply: "" }))).toMatchObject({ stateText: "Replied", detail: "" });
            expect(rowOf(answer({ state: "replied" }))).toMatchObject({ stateText: "Replied", detail: "" });
        });

        it("reads Not delivered with the reason when the agent is gone", () => {
            expect(rowOf(answer({ state: "agentgone", reason: "the agent's tab is closed" }))).toMatchObject({
                title: "Answer: How many runs a day?",
                by: "you",
                state: "forwarded",
                stateText: "Not delivered",
                detail: "the agent's tab is closed",
            });
            expect(rowOf(answer({ state: "agentgone" }))).toMatchObject({ stateText: "Not delivered", detail: "" });
        });

        it("keeps the whole words as the brief and the question one line in the title", () => {
            const row = rowOf(answer({ state: "sent" }, { question: "  about\ntwelve  ", answerto: "How\nmany?" }));
            expect(row).toMatchObject({ title: "Answer: How many?", brief: "about\ntwelve" });
        });

        it("reads a bare Answer when the turn names no question", () => {
            expect(rowOf(answer({ state: "sent" }, { answerto: undefined })).title).toBe("Answer");
            expect(rowOf(answer({ state: "sent" }, { answerto: "  " })).title).toBe("Answer");
        });

        it("sits among the other turns newest first", () => {
            const rows = historyRows(
                talk([
                    turn({ id: "r", kind: "request", title: "Survey", added: 4 }),
                    answer({ state: "sent" }, { id: "a1" }),
                ]),
                drawings,
                NOW
            );
            expect(rows.map((r) => [r.id, r.by])).toEqual([
                ["a1", "you"],
                ["r", "agent"],
            ]);
        });
    });

    describe("a forwarded question", () => {
        const asked = (forward?: BoardForward) =>
            turn({ id: "q1", kind: "ask", state: "forwarded", question: "why a queue?", forward });
        const rowOf = (t: BoardTurn) => historyRows(talk([t]), drawings, NOW)[0];

        it("keeps its row in every forward state, with no reply or reason read", () => {
            const states: BoardForward[] = [
                { state: "waiting" },
                { state: "sent" },
                { state: "replied", reply: "Because of ordering." },
                { state: "agentgone", reason: "the agent's tab is closed" },
            ];
            for (const f of states) {
                expect(rowOf(asked(f))).toEqual({
                    id: "q1",
                    time: "15:29",
                    title: "why a queue?",
                    brief: "why a queue?",
                    by: "you",
                    state: "forwarded",
                    stateText: "Sent to the agent",
                    detail: "",
                    drawingId: null,
                    undoable: false,
                    undone: false,
                    marks: null,
                });
            }
        });
    });

    it("marks the one row Undo takes back, and a row whose turn was undone", () => {
        const withUndo = (turns: BoardTurn[], turnid: string): BoardTalk => ({
            ...talk(turns),
            undo: { turnid, data: "{}" },
        });
        const rows = historyRows(
            withUndo(
                [
                    turn({ id: "old", title: "Results", added: 3, undonets: NOW - 120_000 }),
                    turn({ id: "late", title: "wavesrv startup", added: 9 }),
                ],
                "late"
            ),
            drawings,
            NOW
        );
        expect(rows.map((r) => [r.id, r.undoable, r.undone])).toEqual([
            ["late", true, false],
            ["old", false, true],
        ]);
    });

    it("offers Undo on no row while a turn is still on its way, and none for a turn that is not the snapshot's", () => {
        const turns = [turn({ id: "a", added: 2 }), turn({ id: "b", state: "answering" })];
        const running = historyRows({ ...talk(turns), undo: { turnid: "a", data: "{}" } }, drawings, NOW);
        expect(running.map((r) => r.undoable)).toEqual([false, false]);
        const other = historyRows(
            { ...talk([turn({ id: "a" })]), undo: { turnid: "gone", data: "{}" } },
            drawings,
            NOW
        );
        expect(other.map((r) => r.undoable)).toEqual([false]);
    });

    describe("marks: the shapes a press shows", () => {
        const marksOf = (t: BoardTurn) => historyRows(talk([t]), drawings, NOW)[0].marks;

        it("gives a new-format edit turn its added and changed shapes, untagged none", () => {
            const edit = turn({
                title: "wavesrv startup",
                drawingid: "f1",
                added: 2,
                changed: 1,
                shapeids: ["n", "n2", "b"],
                marks: { added: ["n", "n2"], changed: ["b"] },
            });
            expect(marksOf(edit)).toEqual({ added: ["n", "n2"], changed: ["b"], untagged: [] });
        });

        it("reads a missing list of marks as empty", () => {
            const addOnly = turn({ title: "wavesrv startup", drawingid: "f1", marks: { added: ["n"] } });
            expect(marksOf(addOnly)).toEqual({ added: ["n"], changed: [], untagged: [] });
            const changeOnly = turn({ title: "wavesrv startup", drawingid: "f1", marks: { changed: ["b"] } });
            expect(marksOf(changeOnly)).toEqual({ added: [], changed: ["b"], untagged: [] });
        });

        it("gives a turn that marked nothing (`marks: {}`, a new drawing or a move) none, shapeids or not", () => {
            const made = turn({ title: "Results", drawingid: "f2", added: 4, shapeids: ["a", "b"], marks: {} });
            expect(marksOf(made)).toBeNull();
            const both = turn({ title: "Results", drawingid: "f2", marks: { added: [], changed: [] } });
            expect(marksOf(both)).toBeNull();
        });

        it("gives a turn from before the landing told them apart its shapeids, untagged", () => {
            const old = turn({ title: "wavesrv startup", drawingid: "f1", added: 1, shapeids: ["a"] });
            expect(marksOf(old)).toEqual({ added: [], changed: [], untagged: ["a"] });
        });

        it("gives a turn from before with no shapeids none", () => {
            expect(marksOf(turn({ title: "wavesrv startup", drawingid: "f1", added: 1 }))).toBeNull();
            expect(marksOf(turn({ title: "wavesrv startup", drawingid: "f1", shapeids: [] }))).toBeNull();
        });

        it("gives an undone turn none", () => {
            const undone = turn({
                title: "wavesrv startup",
                drawingid: "f1",
                undonets: NOW - 60_000,
                shapeids: ["n"],
                marks: { added: ["n"] },
            });
            expect(marksOf(undone)).toBeNull();
        });

        it("gives a turn that is not drawn none, and one whose drawing is gone none", () => {
            const shape = { shapeids: ["n"], marks: { added: ["n"] } };
            for (const state of ["waiting", "answering", "forwarded", "failed", "stopped"]) {
                expect(marksOf(turn({ state, title: "wavesrv startup", drawingid: "f1", ...shape }))).toBeNull();
            }
            expect(marksOf(turn({ title: "Gone drawing", drawingid: "gone", ...shape }))).toBeNull();
        });
    });
});

describe("undoableTurn: the turn Undo takes back", () => {
    const withUndo = (turns: BoardTurn[], turnid = "t1"): BoardTalk => ({
        ...talk(turns),
        undo: { turnid, data: "{}" },
    });

    it("is the snapshot's turn once it is answered", () => {
        expect(undoableTurn(withUndo([turn({ id: "t1" })]))).toBe("t1");
        expect(undoableTurn(withUndo([turn({ id: "t0" }), turn({ id: "t1" })], "t1"))).toBe("t1");
    });

    it("is none without a snapshot, for a talk not read yet, or for a turn the talk does not hold", () => {
        expect(undoableTurn(talk([turn()]))).toBeNull();
        expect(undoableTurn(null)).toBeNull();
        expect(undoableTurn(undefined)).toBeNull();
        expect(undoableTurn(withUndo([turn({ id: "t1" })], "t9"))).toBeNull();
    });

    it("is none for a turn that is not answered, or one already undone", () => {
        for (const state of ["waiting", "answering", "failed", "stopped", "forwarded"]) {
            expect(undoableTurn(withUndo([turn({ id: "t1", state })]))).toBeNull();
        }
        expect(undoableTurn(withUndo([turn({ id: "t1", undonets: NOW })]))).toBeNull();
    });

    it("is none while another turn is waiting or answering, so Undo never races a landing", () => {
        const t = withUndo([turn({ id: "t1" }), turn({ id: "t2", state: "waiting" })]);
        expect(undoableTurn(t)).toBeNull();
        expect(undoableTurn(withUndo([turn({ id: "t1" }), turn({ id: "t2", state: "answering" })]))).toBeNull();
        // a turn that failed or stopped after it holds nothing back
        expect(undoableTurn(withUndo([turn({ id: "t1" }), turn({ id: "t2", state: "failed" })]))).toBe("t1");
    });
});
