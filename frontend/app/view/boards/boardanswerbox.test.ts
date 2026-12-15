import type { ExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import { describe, expect, it } from "vitest";
import { answerBoxAt, answerParts, commitAnswer, markSent, partUnder } from "./boardanswerbox";
import { GREY, INK } from "./boardgrid";
import type { BoardPart } from "./boardparts";

function el(over: Record<string, unknown>): ExcalidrawElement {
    return {
        version: 1,
        versionNonce: 1,
        isDeleted: false,
        x: 0,
        y: 0,
        width: 100,
        height: 50,
        ...over,
    } as unknown as ExcalidrawElement;
}

// An answer box as boardgrid.ts lands it: the question over it (a free text), the box (role answer, its customData the
// question, the hint and what was last sent) and the box's bound text, which holds the hint until the person answers.
const QUESTION = "How many runs a day?";
function scene(
    over: { words?: string; original?: string; sent?: string; box?: Record<string, unknown> } = {}
): ExcalidrawElement[] {
    const words = over.words ?? "A number";
    return [
        el({ id: "frame", type: "frame", x: -40, y: -40, width: 400, height: 200 }),
        el({
            id: "q",
            type: "text",
            x: 0,
            y: 0,
            width: 200,
            height: 20,
            text: QUESTION,
            originalText: QUESTION,
            frameId: "frame",
            customData: { role: "answer-question" },
        }),
        el({
            id: "box",
            type: "rectangle",
            x: 0,
            y: 28,
            width: 320,
            height: 44,
            frameId: "frame",
            boundElements: [{ type: "text", id: "words" }],
            customData: { role: "answer", question: QUESTION, hint: "A number", sent: over.sent ?? "", extra: 1 },
            ...over.box,
        }),
        el({
            id: "words",
            type: "text",
            x: 5,
            y: 40,
            width: 70,
            height: 20,
            text: words,
            originalText: over.original ?? words,
            containerId: "box",
            frameId: "frame",
            strokeColor: words === "A number" ? GREY : INK,
        }),
    ];
}

const byId = (els: readonly ExcalidrawElement[], id: string) => els.find((e) => e.id === id)!;

describe("answerBoxAt", () => {
    const els = scene();

    it("finds the box inside and at each of its edges", () => {
        for (const [x, y] of [
            [160, 50],
            [0, 28],
            [320, 28],
            [0, 72],
            [320, 72],
            [160, 28],
            [160, 72],
        ]) {
            expect(answerBoxAt(els, x, y)?.id).toBe("box");
        }
    });

    it("does not find its question, the gap between them, or what lies outside", () => {
        expect(answerBoxAt(els, 50, 10)).toBeNull(); // on the question
        expect(answerBoxAt(els, 50, 24)).toBeNull(); // in the 8px gap
        expect(answerBoxAt(els, 321, 50)).toBeNull();
        expect(answerBoxAt(els, 160, 73)).toBeNull();
        expect(answerBoxAt(els, -1, 50)).toBeNull();
    });

    it("passes over a deleted box, a rectangle that is not an answer, and a box with no live words", () => {
        const gone = scene({ box: { isDeleted: true } });
        expect(answerBoxAt(gone, 160, 50)).toBeNull();
        const plain = scene({ box: { customData: { role: "card" } } });
        expect(answerBoxAt(plain, 160, 50)).toBeNull();
        const noText = scene().map((e) => (e.id === "words" ? el({ ...e, isDeleted: true }) : e));
        expect(answerBoxAt(noText, 160, 50)).toBeNull();
    });

    it("takes the topmost of two answer boxes that overlap", () => {
        const second = [
            el({
                id: "box2",
                type: "rectangle",
                x: 100,
                y: 40,
                width: 100,
                height: 30,
                boundElements: [{ type: "text", id: "words2" }],
                customData: { role: "answer", question: "Q2", hint: "h", sent: "" },
            }),
            el({ id: "words2", type: "text", text: "h", originalText: "h", containerId: "box2" }),
        ];
        expect(answerBoxAt([...els, ...second], 150, 50)?.id).toBe("box2");
        expect(answerBoxAt([...els, ...second], 10, 50)?.id).toBe("box");
    });
});

describe("partUnder", () => {
    // one part around the whole scene's question and box (the frame's 400x200 at -40,-40), another far off to the right
    const parts: BoardPart[] = [
        { id: "p0", label: "Answers", x: -40, y: -40, w: 400, h: 200, ids: ["q", "box", "words"] },
        { id: "p1", label: "Elsewhere", x: 1000, y: 0, w: 100, h: 100, ids: [] },
    ];
    const els = scene();

    it("gives null on a live answer box inside a part: the part's label would cover the box and take the double-click", () => {
        expect(partUnder(parts, els, 160, 50)).toBeNull();
        // the edges count as on the box, as answerBoxAt decides
        expect(partUnder(parts, els, 0, 28)).toBeNull();
        expect(partUnder(parts, els, 320, 72)).toBeNull();
    });

    it("gives the part at a point of it off the box: on the question, in the gap, on the part's margin", () => {
        expect(partUnder(parts, els, 50, 10)).toBe(0);
        expect(partUnder(parts, els, 50, 24)).toBe(0);
        expect(partUnder(parts, els, 340, 100)).toBe(0);
        expect(partUnder(parts, els, 1050, 50)).toBe(1);
    });

    it("gives null at a point in no part", () => {
        expect(partUnder(parts, els, 600, 600)).toBeNull();
        expect(partUnder(parts, els, 160, 400)).toBeNull();
        expect(partUnder([], els, 160, 50)).toBeNull();
    });

    it("does not count a box with no live bound text, a deleted box or a card as an answer box, as answerBoxAt decides", () => {
        const noText = els.map((e) => (e.id === "words" ? el({ ...e, isDeleted: true }) : e));
        expect(partUnder(parts, noText, 160, 50)).toBe(0);
        const gone = scene({ box: { isDeleted: true } });
        expect(partUnder(parts, gone, 160, 50)).toBe(0);
        const plain = scene({ box: { customData: { role: "card" } } });
        expect(partUnder(parts, plain, 160, 50)).toBe(0);
    });
});

describe("answerParts", () => {
    it("reads an unanswered box: the question, hint and sent from the box, its words text, and no words", () => {
        const p = answerParts(scene(), "box")!;
        expect(p.box.id).toBe("box");
        expect(p.text.id).toBe("words");
        expect(p).toMatchObject({ question: QUESTION, hint: "A number", sent: "", words: "", unanswered: true });
    });

    it("reads the person's words from originalText, as typed, over the wrapped text", () => {
        const p = answerParts(scene({ words: "so many\nruns", original: "so many runs" }), "box")!;
        expect(p).toMatchObject({ words: "so many runs", unanswered: false });
    });

    it("is unanswered while the words are the hint wrapped, or empty", () => {
        expect(answerParts(scene({ words: "A\nnumber", original: "A number" }), "box")!.unanswered).toBe(true);
        expect(answerParts(scene({ words: "", original: "" }), "box")!.unanswered).toBe(true);
    });

    it("reads what was last sent", () => {
        expect(answerParts(scene({ words: "12", sent: "12" }), "box")).toMatchObject({ words: "12", sent: "12" });
    });

    it("is null for an id that is not a live answer box", () => {
        expect(answerParts(scene(), "q")).toBeNull();
        expect(answerParts(scene(), "words")).toBeNull();
        expect(answerParts(scene(), "nope")).toBeNull();
    });
});

describe("commitAnswer", () => {
    it("takes new words into the box's text in dark ink, bumps its version, and sends them with the question", () => {
        const els = scene();
        const out = commitAnswer(els, "box", "12", 99);
        const t = byId(out.elements, "words");
        expect(t).toMatchObject({ text: "12", originalText: "12", strokeColor: INK, version: 2, updated: 99 });
        expect(t.versionNonce).not.toBe(1);
        expect(out).toMatchObject({ changed: true, textIds: ["words"], send: { question: QUESTION, words: "12" } });
        // nothing else is touched
        for (const id of ["frame", "q", "box"]) {
            expect(byId(out.elements, id)).toBe(byId(els, id));
        }
    });

    it("trims the words, and keeps a line break inside them", () => {
        const out = commitAnswer(scene(), "box", "  so many\nruns \n", 1);
        expect(byId(out.elements, "words")).toMatchObject({ text: "so many\nruns", originalText: "so many\nruns" });
        expect(out.send?.words).toBe("so many\nruns");
    });

    it("puts the hint back in grey when the field is emptied, and sends nothing", () => {
        const els = scene({ words: "12", sent: "12" });
        for (const typed of ["", "   \n "]) {
            const out = commitAnswer(els, "box", typed, 7);
            expect(byId(out.elements, "words")).toMatchObject({
                text: "A number",
                originalText: "A number",
                strokeColor: GREY,
                version: 2,
            });
            expect(out).toMatchObject({ changed: true, textIds: ["words"], send: null });
            // what was sent stays, so the same words typed again later are not sent twice
            expect((byId(out.elements, "box").customData as { sent: string }).sent).toBe("12");
        }
    });

    it("changes and sends nothing when an unanswered box is left empty", () => {
        const els = scene();
        const out = commitAnswer(els, "box", "  ", 7);
        expect(out).toMatchObject({ changed: false, textIds: [], send: null });
        expect(out.elements).toEqual(els);
        expect(byId(out.elements, "words")).toBe(byId(els, "words"));
    });

    it("changes and sends nothing when the words are those the box shows and they were sent", () => {
        const els = scene({ words: "12", sent: "12" });
        const out = commitAnswer(els, "box", " 12 ", 7);
        expect(out).toMatchObject({ changed: false, textIds: [], send: null });
        for (const e of els) {
            expect(byId(out.elements, e.id)).toBe(e);
        }
    });

    it("sends words the box shows but that never went out (a send that failed), changing nothing on the board", () => {
        const els = scene({ words: "12", sent: "" });
        const out = commitAnswer(els, "box", "12", 7);
        expect(out).toMatchObject({ changed: false, textIds: [], send: { question: QUESTION, words: "12" } });
        expect(byId(out.elements, "words")).toBe(byId(els, "words"));
    });

    it("changes the words but sends nothing when they come back to those last sent", () => {
        const els = scene({ words: "13", sent: "12" });
        const out = commitAnswer(els, "box", "12", 7);
        expect(byId(out.elements, "words")).toMatchObject({ text: "12", originalText: "12", version: 2 });
        expect(out).toMatchObject({ changed: true, textIds: ["words"], send: null });
    });

    it("sends words that differ from the ones last sent", () => {
        const out = commitAnswer(scene({ words: "12", sent: "12" }), "box", "15", 7);
        expect(out).toMatchObject({ changed: true, send: { question: QUESTION, words: "15" } });
    });

    it("takes words equal to the hint as the person's own when the box was unanswered", () => {
        const out = commitAnswer(scene(), "box", "A number", 7);
        expect(byId(out.elements, "words")).toMatchObject({ strokeColor: INK, version: 2 });
        expect(out.send).toEqual({ question: QUESTION, words: "A number" });
    });

    it("does nothing for an id that is not an answer box", () => {
        const els = scene();
        expect(commitAnswer(els, "q", "12", 7)).toMatchObject({ changed: false, textIds: [], send: null });
        expect(commitAnswer(els, "nope", "12", 7)).toMatchObject({ changed: false, send: null });
    });
});

describe("markSent", () => {
    it("sets what was sent on the box, bumps its version, and keeps the rest of its customData", () => {
        const els = scene({ words: "12" });
        const out = markSent(els, "box", "12", 50);
        const box = byId(out, "box");
        expect(box.customData).toEqual({ role: "answer", question: QUESTION, hint: "A number", sent: "12", extra: 1 });
        expect(box).toMatchObject({ version: 2, updated: 50 });
        expect(box.versionNonce).not.toBe(1);
        for (const id of ["frame", "q", "words"]) {
            expect(byId(out, id)).toBe(byId(els, id));
        }
    });

    it("leaves the scene as it is for an id that is not an answer box", () => {
        const els = scene();
        expect(markSent(els, "q", "12", 50)).toEqual(els);
    });
});
