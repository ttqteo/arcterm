import { describe, expect, it } from "vitest";
import { parseBoardForward } from "./boardforwardmarker";

// the strings are the ones boardforward.Marker writes (pkg/boardforward/boardforward_test.go)
describe("parseBoardForward", () => {
    it("reads a marker with a selection", () => {
        expect(
            parseBoardForward('[From board "Auth flow" · on Login box, Token store · turn t-1]\nwhy two stores?')
        ).toEqual({ board: "Auth flow", on: "Login box, Token store", turnId: "t-1", question: "why two stores?" });
    });

    it("reads a marker with nothing selected", () => {
        expect(parseBoardForward('[From board "Auth flow" · turn t-2]\nwhat is this?')).toEqual({
            board: "Auth flow",
            on: "",
            turnId: "t-2",
            question: "what is this?",
        });
    });

    it("keeps every line of your words", () => {
        expect(
            parseBoardForward('[From board "Auth flow" · on Login box · turn t-3]\nline one\nline two')?.question
        ).toBe("line one\nline two");
    });

    it("reads a marker with no words after it", () => {
        expect(parseBoardForward('[From board "Auth flow" · turn t-4]')).toEqual({
            board: "Auth flow",
            on: "",
            turnId: "t-4",
            question: "",
        });
    });

    it("takes a board named like a command, and a name holding the separators, as written", () => {
        expect(parseBoardForward('[From board "/clear" · on /etc · turn t-5]\n/compact')).toMatchObject({
            board: "/clear",
            on: "/etc",
            question: "/compact",
        });
        expect(parseBoardForward('[From board "A · turn B" · on x · turn t-6]\nq')).toMatchObject({
            board: "A · turn B",
            on: "x",
            turnId: "t-6",
        });
    });

    it("leaves a message that is not a marker alone", () => {
        expect(parseBoardForward("why two stores?")).toBeNull();
        expect(parseBoardForward('[From board "Auth flow" · on x]\nq')).toBeNull();
        expect(parseBoardForward('[From board "Auth flow" · turn ]\nq')).toBeNull();
        expect(parseBoardForward('[From board "Auth flow · turn t-7]\nq')).toBeNull();
        expect(parseBoardForward('the line [From board "A" · turn t-8]')).toBeNull();
    });

    it("leaves a forwarded question without an answerTo", () => {
        expect(parseBoardForward('[From board "Auth flow" · turn t-2]\nwhat is this?')?.answerTo).toBeUndefined();
    });
});

// the strings are the ones boardforward.AnswerMarker writes (pkg/boardforward/boardforward_test.go)
describe("parseBoardForward: an answer typed into an answer box", () => {
    it("reads the board, the question it answers and the words", () => {
        expect(parseBoardForward('[Answer on board "Survey" · How many runs a day? · turn t-1]\n12')).toEqual({
            board: "Survey",
            on: "",
            answerTo: "How many runs a day?",
            turnId: "t-1",
            question: "12",
        });
    });

    it("keeps every line of the words", () => {
        expect(
            parseBoardForward('[Answer on board "Survey 2" · How many runs a day? · turn t-2]\nabout\ntwelve')
        ).toMatchObject({
            board: "Survey 2",
            answerTo: "How many runs a day?",
            turnId: "t-2",
            question: "about\ntwelve",
        });
    });

    it("keeps Vietnamese as written", () => {
        expect(
            parseBoardForward('[Answer on board "Khảo sát" · Mỗi ngày chạy mấy lần? · turn t-3]\nKhoảng mười hai')
        ).toMatchObject({
            board: "Khảo sát",
            answerTo: "Mỗi ngày chạy mấy lần?",
            turnId: "t-3",
            question: "Khoảng mười hai",
        });
    });

    it("reads an answer with no words after the head", () => {
        expect(parseBoardForward('[Answer on board "Survey" · How many? · turn t-4]')).toMatchObject({
            board: "Survey",
            answerTo: "How many?",
            turnId: "t-4",
            question: "",
        });
    });

    it("takes a board named like a command as written", () => {
        expect(parseBoardForward('[Answer on board "/clear" · /etc · turn t-5]\n/compact')).toMatchObject({
            board: "/clear",
            answerTo: "/etc",
            question: "/compact",
        });
    });

    it("takes a question holding the separators as written, the turn id from the line's end", () => {
        expect(parseBoardForward('[Answer on board "Survey" · Runs · per day? · turn t-6]\n12')).toMatchObject({
            board: "Survey",
            answerTo: "Runs · per day?",
            turnId: "t-6",
        });
        expect(parseBoardForward('[Answer on board "Survey" · Why · turn B? · turn t-7]\n12')).toMatchObject({
            board: "Survey",
            answerTo: "Why · turn B?",
            turnId: "t-7",
        });
        expect(parseBoardForward('[Answer on board "A · turn B" · q · turn t-8]\nw')).toMatchObject({
            board: "A · turn B",
            answerTo: "q",
            turnId: "t-8",
        });
    });

    it("leaves a malformed answer marker alone", () => {
        // no question
        expect(parseBoardForward('[Answer on board "Survey" · turn t-1]\n12')).toBeNull();
        // no turn id, an empty one, or one with a space
        expect(parseBoardForward('[Answer on board "Survey" · How many?]\n12')).toBeNull();
        expect(parseBoardForward('[Answer on board "Survey" · How many? · turn ]\n12')).toBeNull();
        expect(parseBoardForward('[Answer on board "Survey" · How many? · turn t 1]\n12')).toBeNull();
        // no closing bracket, no closing quote, a head that is not at the start
        expect(parseBoardForward('[Answer on board "Survey" · How many? · turn t-1\n12')).toBeNull();
        expect(parseBoardForward('[Answer on board "Survey · How many? · turn t-1]\n12')).toBeNull();
        expect(parseBoardForward('the line [Answer on board "A" · q · turn t-2]')).toBeNull();
        // another head
        expect(parseBoardForward('[Answer from board "A" · q · turn t-3]\nw')).toBeNull();
    });
});
