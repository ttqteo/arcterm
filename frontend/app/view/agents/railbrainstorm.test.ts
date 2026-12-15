import { describe, expect, it } from "vitest";
import type { BrainstormBandModel } from "./brainstormband";
import type { BrainstormFile } from "./brainstormmodel";
import {
    brainstormPaneState,
    railBoardsFold,
    railBrainstormBody,
    railBrainstormRows,
    railEscStep,
    railWaitingRows,
} from "./railbrainstorm";

const model = (o: Partial<BrainstormBandModel> = {}): BrainstormBandModel => ({
    title: "Lịch 3 ngày tới trên Overview",
    newCount: 0,
    boards: [],
    decided: [],
    ...o,
});

describe("railBrainstormBody", () => {
    // a design the user is done with: the pane's view is the design, with no question or writing under it
    const done = { talk: false, view: "design", main: "design", done: true, centerOnBrainstorm: false } as const;
    it("draws the talk view for a question, the judge's wait and the agent writing", () => {
        for (const main of ["question", "judging", "working"] as const) {
            expect(railBrainstormBody({ ...done, talk: true, main, done: false })).toBe("talk");
        }
    });
    it("offers Review the design for a done design while the center is not on the brainstorm", () => {
        expect(railBrainstormBody(done)).toBe("review");
    });
    it("stays the review while the agent writes up a press in it", () => {
        expect(railBrainstormBody({ ...done, main: "working" })).toBe("review");
    });
    it("keeps the timeline once the center shows the brainstorm", () => {
        expect(railBrainstormBody({ ...done, centerOnBrainstorm: true })).toBe("timeline");
    });
    it("keeps the timeline for a design that is not done", () => {
        expect(railBrainstormBody({ ...done, done: false })).toBe("timeline");
    });
    it("keeps the timeline for the check, the run, an exited agent, an error and a removed file", () => {
        for (const view of ["check", "run", "exited", "error", "removed"] as const) {
            expect(railBrainstormBody({ ...done, view })).toBe("timeline");
        }
    });
    it("keeps the timeline while the file is being read", () => {
        expect(railBrainstormBody({ ...done, main: null, done: false })).toBe("timeline");
    });
    it("keeps the timeline for a question that is not the talk phase's, as in the builder check", () => {
        expect(railBrainstormBody({ ...done, view: "check", main: "question", done: false })).toBe("timeline");
    });
});

describe("railBoardsFold", () => {
    const board = (name: string, part: string) => ({ name, part, isNew: false });
    const boards = [board("a.dc.html", "Vị trí"), board("b.dc.html", "Vị trí"), board("c.dc.html", "Màu")];
    const file = (question: string | null, parts: { id: string; boards?: string[] }[]) =>
        ({
            question: question == null ? null : { n: 1, text: "?", part: question },
            parts: parts.map((p) => ({ id: p.id, title: p.id, boards: p.boards })),
        }) as unknown as BrainstormFile;
    it("lists the open question's part's boards, in that part's order", () => {
        const f = file("loc", [
            { id: "loc", boards: ["b.dc.html", "a.dc.html"] },
            { id: "col", boards: ["c.dc.html"] },
        ]);
        const r = railBoardsFold(model({ boards }), f);
        expect(r.scoped).toBe(true);
        expect(r.boards.map((b) => b.name)).toEqual(["b.dc.html", "a.dc.html"]);
    });
    it("lists every board when the question's part has none", () => {
        const f = file("loc", [{ id: "loc" }, { id: "col", boards: ["c.dc.html"] }]);
        const r = railBoardsFold(model({ boards }), f);
        expect(r.scoped).toBe(false);
        expect(r.boards.map((b) => b.name)).toEqual(["a.dc.html", "b.dc.html", "c.dc.html"]);
    });
    it("lists every board when no question is open or the question names no part", () => {
        expect(railBoardsFold(model({ boards }), file(null, [{ id: "loc", boards: ["a.dc.html"] }])).scoped).toBe(
            false
        );
        expect(railBoardsFold(model({ boards }), file("", [{ id: "loc", boards: ["a.dc.html"] }])).scoped).toBe(false);
    });
    it("skips a board the part names that the model does not list", () => {
        const f = file("loc", [{ id: "loc", boards: ["gone.dc.html", "a.dc.html"] }]);
        expect(railBoardsFold(model({ boards }), f).boards.map((b) => b.name)).toEqual(["a.dc.html"]);
    });
    it("is empty with no boards, and with no file read", () => {
        expect(railBoardsFold(model(), file("loc", [{ id: "loc", boards: ["a.dc.html"] }])).boards).toEqual([]);
        expect(railBoardsFold(model({ boards }), null).boards.map((b) => b.name)).toEqual([
            "a.dc.html",
            "b.dc.html",
            "c.dc.html",
        ]);
    });
});

describe("railBrainstormRows", () => {
    it("numbers the decisions in the design's order and hangs each board under its part", () => {
        const r = railBrainstormRows(
            model({
                decided: [
                    { id: "p1", title: "Mục đích", gist: "Overview có thêm khối lịch." },
                    { id: "p5", title: "Vị trí", gist: "Cột trái." },
                ],
                boards: [{ name: "A-left.dc.html", part: "Vị trí", isNew: false }],
            })
        );
        expect(r.rows.map((x) => [x.n, x.title, x.boards.map((b) => b.name)])).toEqual([
            [1, "Mục đích", []],
            [2, "Vị trí", ["A-left.dc.html"]],
        ]);
        expect(r.openParts).toEqual([]);
    });
    it("marks a decision whose board is new", () => {
        const r = railBrainstormRows(
            model({
                decided: [{ id: "p6", title: "Lịch 30 ngày", gist: "Lưới 5 tuần." }],
                boards: [{ name: "M-B.dc.html", part: "Lịch 30 ngày", isNew: true }],
                newCount: 1,
            })
        );
        expect(r.rows[0].hasNew).toBe(true);
    });
    it("lists boards of undecided parts under Open parts, in board order", () => {
        const r = railBrainstormRows(
            model({ boards: [{ name: "Q.dc.html", part: "Bấm vào một ngày", isNew: true }], newCount: 1 })
        );
        expect(r.rows).toEqual([]);
        expect(r.openParts.map((b) => b.name)).toEqual(["Q.dc.html"]);
    });
    it("orders every board for ← / → as drawn: timeline first, then Open parts", () => {
        const r = railBrainstormRows(
            model({
                decided: [{ id: "p1", title: "A", gist: "" }],
                boards: [
                    { name: "open.dc.html", part: "Z", isNew: false },
                    { name: "a.dc.html", part: "A", isNew: false },
                ],
            })
        );
        expect(r.boardOrder).toEqual(["a.dc.html", "open.dc.html"]);
    });
    it("steps a board once when two decisions share its part's title", () => {
        const r = railBrainstormRows(
            model({
                decided: [
                    { id: "p1", title: "A", gist: "" },
                    { id: "p2", title: "A", gist: "" },
                ],
                boards: [
                    { name: "a.dc.html", part: "A", isNew: false },
                    { name: "b.dc.html", part: "A", isNew: false },
                ],
            })
        );
        expect(r.boardOrder).toEqual(["a.dc.html", "b.dc.html"]);
    });
});

describe("railWaitingRows", () => {
    const part = (id: string, state: string, over: Record<string, unknown> = {}) => ({
        id,
        title: `Title ${id}`,
        state,
        body: `Body of ${id}.`,
        ...over,
    });
    const file = (parts: ReturnType<typeof part>[]) =>
        ({
            v: 1,
            title: "T",
            spec: "",
            question: null,
            working: null,
            parts,
            history: [],
            done: true,
            check: null,
            run: null,
        }) as unknown as BrainstormFile;
    it("lists the agent's guesses and the changed decisions, newest first as the review does, and leaves out the rest", () => {
        const rows = railWaitingRows(
            file([
                part("intent", "yours"),
                part("moments", "guess", { was: "Old text.", why: "your message" }),
                part("ids", "guess", { gist: "Keep ids per drawing." }),
                part("finding", "guess", { kind: "note" }),
            ])
        );
        expect(rows).toEqual([
            { id: "ids", title: "Title ids", gist: "Keep ids per drawing.", view: "guess" },
            { id: "moments", title: "Title moments", gist: "Body of moments.", view: "changed" },
        ]);
    });
    it("puts Left to the builder first, as the review does (the design's order keeps it last)", () => {
        const rows = railWaitingRows(file([part("builder", "guess"), part("a", "guess"), part("b", "yours")]));
        expect(rows.map((r) => r.id)).toEqual(["builder", "a"]);
    });
    it("is empty with every decision yours, and with no file", () => {
        expect(railWaitingRows(file([part("intent", "yours")]))).toEqual([]);
        expect(railWaitingRows(null)).toEqual([]);
    });
});

describe("brainstormPaneState", () => {
    const decided = [{ id: "p1", title: "A", gist: "" }];
    it("reads the file while a brainstorm is attached and its file has not been read", () => {
        expect(brainstormPaneState(true, null, null)).toBe("reading");
    });
    it("shows the store's error over everything else, a stale timeline included", () => {
        expect(brainstormPaneState(true, null, "brainstorm.json is not valid JSON")).toBe("error");
        expect(brainstormPaneState(true, model({ decided }), "brainstorm.json is not valid JSON")).toBe("error");
    });
    it("says nothing is decided while the file has no decision of the user's, boards or not", () => {
        expect(brainstormPaneState(true, model(), null)).toBe("empty");
        expect(
            brainstormPaneState(true, model({ boards: [{ name: "Q.dc.html", part: "Z", isNew: true }] }), null)
        ).toBe("empty");
    });
    it("draws the timeline once a decision is the user's", () => {
        expect(brainstormPaneState(true, model({ decided }), null)).toBe("timeline");
    });
    it("has nothing to read with no brainstorm attached", () => {
        expect(brainstormPaneState(false, null, null)).toBe("empty");
    });
});

describe("railEscStep", () => {
    const asking: BrainstormFile = {
        v: 1,
        title: "Lag alerts",
        spec: "",
        question: { n: 1, text: "Which way?", part: "a" },
        working: null,
        parts: [],
        history: [],
        done: false,
        check: null,
        run: null,
    };
    // the store's state as the tab reads it: the center on the design opened over Chat, no board open
    const state = {
        mode: "brainstorm" as "terminal" | "brainstorm",
        file: asking as BrainstormFile | null,
        error: null,
        removed: false,
        exited: false,
        showDesign: false,
        board: null as string | null,
        designOpen: false,
        sent: null,
    };

    it("leaves the design opened over Chat in the talk phase", () => {
        expect(railEscStep(state, state.file)).toBe("leave");
    });
    it("closes a board open in the design's dialog first, and the design stays", () => {
        expect(railEscStep({ ...state, board: "B.dc.html" }, state.file)).toBe("board");
        // with the board closed, the next press leaves the design
        expect(railEscStep({ ...state, board: null }, state.file)).toBe("leave");
    });
    it("closes an open board after the talk phase too, where the center shows the design", () => {
        const done = { ...asking, question: null, done: true };
        expect(railEscStep({ ...state, file: done, board: "B.dc.html" }, done)).toBe("board");
    });
    it("gives the keyboard to Chat's box when the center is not on the brainstorm", () => {
        expect(railEscStep({ ...state, mode: "terminal" }, state.file)).toBe("box");
        // a board kept in the store while the center shows Chat is not drawn in the design's dialog
        expect(railEscStep({ ...state, mode: "terminal", board: "B.dc.html" }, state.file)).toBe("box");
    });
    it("gives the keyboard to Chat's box when there is no brainstorm, or no step to take", () => {
        expect(railEscStep(null, null)).toBe("box");
        expect(railEscStep({ ...state, file: null }, null)).toBe("box");
        expect(railEscStep({ ...state, exited: true }, state.file)).toBe("box");
    });
});
