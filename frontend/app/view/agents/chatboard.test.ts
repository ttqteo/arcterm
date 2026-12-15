import { describe, expect, it } from "vitest";
import type { AgentActionEntry } from "./agentsviewmodel";
import {
    boardCardView,
    boardDrawAnchor,
    boardDrawName,
    boardsDrawn,
    forwardChip,
    newestBoardCards,
    wordsOf,
    type BoardDrawAnchor,
} from "./chatboard";
import type { AgentPart, ChatItem } from "./chatmodel";

describe("boardDrawName", () => {
    it("reads the board of a wsh board draw call, bare or quoted", () => {
        expect(boardDrawName('wsh board draw --board wavesrv-startup --context "how it starts"')).toBe(
            "wavesrv-startup"
        );
        expect(boardDrawName('wsh board draw --board "wavesrv startup" --ask "add the auth key"')).toBe(
            "wavesrv startup"
        );
        expect(boardDrawName("wsh board draw --board 'Auth flow' --ask x")).toBe("Auth flow");
        expect(boardDrawName("wsh board draw --board=startup --ask x")).toBe("startup");
        expect(boardDrawName('wsh board draw --board="Auth flow" --ask x')).toBe("Auth flow");
    });

    it("finds the flag wherever it sits among the others", () => {
        expect(boardDrawName('wsh board draw --ask "one more box" --board startup')).toBe("startup");
        expect(boardDrawName('wsh board draw --context "see --board decoy" --board startup')).toBe("startup");
    });

    it("takes wsh through a path, wsh.exe, quotes, and after cd or an assignment", () => {
        expect(boardDrawName("~/.arc/bin/wsh board draw --board a --ask x")).toBe("a");
        expect(boardDrawName("/c/Users/me/.arc/bin/wsh.exe board draw --board a --ask x")).toBe("a");
        expect(boardDrawName("C:\\Users\\me\\.arc\\bin\\wsh.exe board draw --board a --ask x")).toBe("a");
        expect(boardDrawName('"wsh" board draw --board a --ask x')).toBe("a");
        expect(boardDrawName("'/opt/arc bin/wsh' board draw --board a --ask x")).toBe("a");
        expect(boardDrawName("cd /work/app && wsh board draw --board a --ask x")).toBe("a");
        expect(boardDrawName("cd app; wsh board draw --board a --ask x")).toBe("a");
        expect(boardDrawName("ARC_DEBUG=1 wsh board draw --board a --ask x")).toBe("a");
        expect(boardDrawName("echo start && (wsh board draw --board a --ask x)")).toBe("a");
        expect(boardDrawName('out=$(wsh board draw --board a --ask "x")')).toBe("a");
        expect(boardDrawName("wsh board draw --board a --ask x 2>&1 | tail -3")).toBe("a");
    });

    it("keeps an escaped quote of a quoted name", () => {
        expect(boardDrawName('wsh board draw --board "the \\"auth\\" flow" --ask x')).toBe('the "auth" flow');
    });

    it("reads the line a multi-line command puts it on", () => {
        expect(boardDrawName('wsh board draw \\\n  --board "Auth flow" \\\n  --ask "x"')).toBe("Auth flow");
        expect(boardDrawName("echo hi\nwsh board draw --board a --ask x")).toBe("a");
    });

    it("is not another program's words, nor another wsh command", () => {
        expect(boardDrawName("echo wsh board draw --board a")).toBeNull();
        expect(boardDrawName('grep "wsh board draw" notes.md --board a')).toBeNull();
        expect(boardDrawName("git commit -m 'wsh board draw --board a'")).toBeNull();
        expect(boardDrawName("wsh board list --board a")).toBeNull();
        expect(boardDrawName("wsh boards draw --board a")).toBeNull();
        expect(boardDrawName("wsh board drawing --board a")).toBeNull();
        expect(boardDrawName("mywsh board draw --board a")).toBeNull();
        expect(boardDrawName("wsh council start --board a")).toBeNull();
    });

    it("has no board when the call names none or an empty one", () => {
        expect(boardDrawName('wsh board draw --ask "x"')).toBeNull();
        expect(boardDrawName("wsh board draw --board")).toBeNull();
        expect(boardDrawName('wsh board draw --board "" --ask x')).toBeNull();
        expect(boardDrawName("wsh board draw --board --ask x")).toBeNull();
        expect(boardDrawName("")).toBeNull();
    });
});

const bash = (over: Partial<AgentActionEntry> = {}): AgentActionEntry => ({
    kind: "action",
    verb: "ran",
    target: "",
    ...over,
});

describe("boardDrawAnchor", () => {
    it("reads a finished call from the command its result carries", () => {
        const a = bash({
            target: "Draw how wavesrv starts",
            outcome: "ok",
            detail: {
                kind: "bash",
                command: 'wsh board draw --board wavesrv-startup --context "x"',
                output: 'Drawn on board "wavesrv-startup": +9 shapes, 0 changed, 0 removed.',
                exit: 0,
            },
        });
        expect(boardDrawAnchor(a)).toEqual<BoardDrawAnchor>({ board: "wavesrv-startup" });
    });

    it("reads a call still running, which has no result yet, from its command or its target", () => {
        expect(boardDrawAnchor(bash({ target: "wsh board draw --board startup --ask x" }))).toEqual({
            board: "startup",
        });
        // Claude's Bash `description` is the target, and the command rides beside it
        expect(
            boardDrawAnchor(
                bash({ target: "Draw the startup", command: 'wsh board draw --board startup --context "how"' })
            )
        ).toEqual({ board: "startup" });
    });

    it("is none for a call that never ran or is not wsh board draw", () => {
        expect(
            boardDrawAnchor(bash({ verb: "blocked", outcome: "blocked", target: "wsh board draw --board a --ask x" }))
        ).toBeNull();
        expect(boardDrawAnchor(bash({ target: "wsh council start --feature x" }))).toBeNull();
        // another tool's target is its pattern or a path, never a command
        expect(boardDrawAnchor(bash({ verb: "grep", target: "wsh board draw --board a" }))).toBeNull();
        expect(boardDrawAnchor(bash({ verb: "read", target: "wsh board draw --board a" }))).toBeNull();
    });
});

describe("boardsDrawn", () => {
    const draw = (board: string, n: number): AgentPart => ({ kind: "boarddraw", key: `boarddraw:${n}`, board });

    it("lists each board once, in the order the turn first drew on it", () => {
        expect(boardsDrawn([draw("startup", 1), draw("auth", 3), draw("startup", 5)])).toEqual(["startup", "auth"]);
    });

    it("counts a name by the board find-by-name would find, and keeps the first spelling", () => {
        expect(boardsDrawn([draw("Auth Flow", 1), draw(" auth flow ", 2)])).toEqual(["Auth Flow"]);
    });

    it("skips every part that is not a board draw", () => {
        const parts: AgentPart[] = [{ kind: "prose", text: "hi" }, draw("a", 2)];
        expect(boardsDrawn(parts)).toEqual(["a"]);
        expect(boardsDrawn([])).toEqual([]);
    });
});

describe("newestBoardCards", () => {
    const draw = (board: string, n: number): AgentPart => ({ kind: "boarddraw", key: `boarddraw:${n}`, board });
    const agent = (key: string, ...boards: string[]): ChatItem => ({
        kind: "agent",
        key,
        parts: boards.map((board, n) => draw(board, n)),
    });
    const you = (key: string) => ({ kind: "you", key, text: "hi" }) as unknown as ChatItem;

    it("names the last agent item that drew on each board", () => {
        const items = [agent("a1", "startup"), you("y1"), agent("a2", "startup"), you("y2")];
        expect([...newestBoardCards(items)]).toEqual([["startup", "a2"]]);
    });

    it("counts a name by the board find-by-name would find, in any case and spacing", () => {
        const items = [agent("a1", "Auth Flow"), you("y1"), agent("a2", " auth flow ")];
        expect([...newestBoardCards(items)]).toEqual([["auth flow", "a2"]]);
    });

    it("keeps each board's own newest item when a later turn drew on another board only", () => {
        const items = [agent("a1", "startup", "auth"), you("y1"), agent("a2", "auth"), you("y2"), agent("a3", "login")];
        const newest = newestBoardCards(items);
        expect(newest.get("startup")).toBe("a1");
        expect(newest.get("auth")).toBe("a2");
        expect(newest.get("login")).toBe("a3");
        expect(newest.size).toBe(3);
    });

    it("holds a board drawn in an older turn only, and nothing for items that draw on none", () => {
        const items = [agent("a1", "startup"), you("y1"), agent("a2"), you("y2")];
        expect([...newestBoardCards(items)]).toEqual([["startup", "a1"]]);
        expect(newestBoardCards([you("y1"), agent("a1")]).size).toBe(0);
        expect(newestBoardCards([]).size).toBe(0);
    });
});

describe("boardCardView", () => {
    const info = (over: Partial<BoardInfo> = {}): BoardInfo => ({
        id: "b1",
        name: "wavesrv-startup",
        project: "arcterm",
        path: "/x/b1.excalidraw",
        createdts: 1,
        activets: 2,
        shapes: 9,
        ...over,
    });
    const turn = (over: Partial<BoardTurn> = {}): BoardTurn => ({
        id: "t1",
        ts: 1,
        kind: "request",
        state: "answered",
        ...over,
    });
    const talk = (...turns: BoardTurn[]): BoardTalk => ({ project: "arcterm", boardid: "b1", turns });
    const NOW = 1_000_000;

    it("says the board's name and its shape count", () => {
        expect(boardCardView(info(), talk(turn()), NOW, true)).toEqual({
            name: "wavesrv-startup",
            boardId: "b1",
            project: "arcterm",
            facts: "9 shapes",
            drawing: false,
            undoable: false,
        });
        expect(boardCardView(info({ shapes: 1 }), null, NOW, true)?.facts).toBe("1 shape");
    });

    it("offers Undo only while the board's latest drawn turn can be taken back", () => {
        const undo = (turnid: string): BoardUndo => ({ turnid, data: "{}" });
        // the snapshot is the latest drawn turn's: answered and not undone
        expect(boardCardView(info(), { ...talk(turn({ id: "r2" })), undo: undo("r2") }, NOW, true)?.undoable).toBe(
            true
        );
        // no snapshot (undone, never drawn, or a landing that sent none), and no talk read yet
        expect(boardCardView(info(), talk(turn()), NOW, true)?.undoable).toBe(false);
        expect(boardCardView(info(), null, NOW, true)?.undoable).toBe(false);
        // the turn was undone: its snapshot is gone, and a stale one for it would not offer a second undo
        expect(
            boardCardView(info(), { ...talk(turn({ id: "r2", undonets: 5 })), undo: undo("r2") }, NOW, true)?.undoable
        ).toBe(false);
        // a snapshot for a turn that is not the board's latest drawn one is not a turn the card can take back
        expect(
            boardCardView(info(), { ...talk(turn({ id: "r1" }), turn({ id: "r2" })), undo: undo("r0") }, NOW, true)
                ?.undoable
        ).toBe(false);
    });

    it("offers Undo on the newest card of the board only, an older card keeps its name, facts and Open", () => {
        const withUndo: BoardTalk = { ...talk(turn({ id: "r2" })), undo: { turnid: "r2", data: "{}" } };
        // the same talk, the same board: the newest card can take the turn back, an older one cannot
        expect(boardCardView(info(), withUndo, NOW, true)?.undoable).toBe(true);
        expect(boardCardView(info(), withUndo, NOW, false)).toEqual({
            name: "wavesrv-startup",
            boardId: "b1",
            project: "arcterm",
            facts: "9 shapes",
            drawing: false,
            undoable: false,
        });
        // newest alone is not enough: nothing to take back is nothing to offer
        expect(boardCardView(info(), talk(turn()), NOW, true)?.undoable).toBe(false);
    });

    it("takes Undo away while the drawer is on the agent's next request, so a landing and an Undo never cross", () => {
        const view = boardCardView(
            info(),
            {
                ...talk(turn({ id: "r1" }), turn({ id: "r2", state: "answering" })),
                undo: { turnid: "r1", data: "{}" },
            },
            NOW,
            true
        );
        expect(view).toMatchObject({ drawing: true, undoable: false });
    });

    it("reads drawing… while the board's last request is waiting or answering", () => {
        for (const state of ["waiting", "answering"]) {
            const view = boardCardView(info(), talk(turn({ state })), NOW, true);
            expect(view).toMatchObject({ drawing: true, facts: "9 shapes · drawing…" });
        }
        // a request past the slow mark is still the drawer working
        expect(
            boardCardView(info(), talk(turn({ state: "answering", startedts: NOW - 60_000 })), NOW, true)?.drawing
        ).toBe(true);
    });

    it("reads the last request, not a later ask of yours", () => {
        const view = boardCardView(
            info(),
            talk(turn({ id: "r", state: "answered" }), turn({ id: "a", kind: "ask", state: "answering" })),
            NOW,
            true
        );
        expect(view?.drawing).toBe(false);
        const running = boardCardView(
            info(),
            talk(turn({ id: "r", state: "answering" }), turn({ id: "a", kind: "ask", state: "answered" })),
            NOW,
            true
        );
        expect(running?.drawing).toBe(true);
    });

    it("is not drawing once the last request failed or was stopped", () => {
        expect(boardCardView(info(), talk(turn({ state: "failed" })), NOW, true)?.drawing).toBe(false);
        expect(boardCardView(info(), talk(turn({ state: "stopped" })), NOW, true)?.drawing).toBe(false);
    });

    it("says only drawing… for a board with nothing on it yet", () => {
        expect(boardCardView(info({ shapes: 0 }), talk(turn({ state: "answering" })), NOW, true)?.facts).toBe(
            "drawing…"
        );
        expect(boardCardView(info({ shapes: undefined }), null, NOW, true)?.facts).toBe("0 shapes");
    });

    it("has no card for a board the list does not hold", () => {
        expect(boardCardView(undefined, talk(turn()), NOW, true)).toBeNull();
    });
});

describe("forwardChip", () => {
    it("reads from <board> · on <shapes>", () => {
        expect(forwardChip({ board: "Auth flow", on: "Login box, Token store", turnId: "t1", question: "why?" })).toBe(
            "from Auth flow · on Login box, Token store"
        );
    });

    it("leaves out · on … when nothing was selected", () => {
        expect(forwardChip({ board: "Auth flow", on: "", turnId: "t1", question: "why?" })).toBe("from Auth flow");
    });

    it("reads answer on <board> · to <question> for an answer typed into an answer box", () => {
        expect(
            forwardChip({
                board: "Survey",
                on: "",
                answerTo: "How many runs a day?",
                turnId: "t1",
                question: "12",
            })
        ).toBe("answer on Survey · to How many runs a day?");
    });

    it("reads answer on <board> alone for an answer whose question is empty", () => {
        expect(forwardChip({ board: "Survey", on: "", answerTo: "", turnId: "t1", question: "12" })).toBe(
            "answer on Survey"
        );
    });
});

describe("wordsOf", () => {
    it("is your words without the marker line when the message is a forward", () => {
        expect(wordsOf('[From board "Auth flow" · on Login box · turn t-1]\nwhy two stores?')).toBe("why two stores?");
    });

    it("is the words of an answer without its marker line", () => {
        expect(wordsOf('[Answer on board "Survey" · How many runs a day? · turn t-1]\n12')).toBe("12");
        expect(wordsOf('[Answer on board "Survey 2" · How many runs a day? · turn t-2]\nabout\ntwelve')).toBe(
            "about\ntwelve"
        );
    });

    it("is the message itself otherwise", () => {
        expect(wordsOf("why two stores?")).toBe("why two stores?");
        expect(wordsOf("")).toBe("");
    });
});
