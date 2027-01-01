// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// chatwindow.ts against a fixture like chat-switch-back's (scripts/cdp/scenarios-chat-switch-back.mjs has 100 turns, this
// test builds its own with 90): turns of a typed question, 28 Read calls and a reply, every record with a uuid. The test
// replays the reads the app makes (the last 50 lines, the fill to 300, Show earlier as a read of the 10 turns before the
// window, the 2,000 lines kept on leaving, a 2,000-line earlier read, an append) through the repo's own projectTranscript,
// chatItems and railtranscriptmodel, and the render of chatconversation.tsx through the module: what the window draws is
// read off the same items the Chat has.

import { describe, expect, it } from "vitest";
import type { AgentEntry } from "./agentsviewmodel";
import {
    CHAT_EARLIER_TURNS,
    CHAT_FOLLOW_TURNS,
    CHAT_RENDER_STEP,
    chatItems,
    earlierTurnStart,
    shownItems,
    type ChatItem,
} from "./chatmodel";
import {
    drawnCount,
    entryKey,
    itemAtEntry,
    itemHolding,
    keyIndex,
    openWindow,
    stableKey,
    startsAtEntry,
    windowOnItems,
    type ChatWindow,
} from "./chatwindow";
import {
    appendLines,
    firstWindow,
    keyOffsetAfter,
    prependChunk,
    tailWindow,
    type LoadedWindow,
    type ReadAnswer,
} from "./railtranscriptmodel";
import { anchorOf, type PlaceAnchor } from "./transcriptplace";
import { projectTranscript } from "./transcriptprojection";

const TURNS = 90;
const TOOLS = 28;
const PER_TURN = 2 + 2 * TOOLS; // a question, 28 calls with their results, a reply
const FIRST_LINES = 50; // transcriptviewcache.ts FIRST_LINES / FILL_LINES, railtranscript.tsx CHUNK_LINES
const FILL_LINES = 300;
const CHUNK_LINES = 2000;

// ---- the fixture: the scenario's turnLines, with the uuid of a record named by its line (sb-1 is the first) ----------

const uuidAt = (turn: number, k: number) => `sb-${(turn - 1) * PER_TURN + k + 1}`;

const record = (type: "user" | "assistant", message: object, uuid: string) =>
    JSON.stringify({
        type,
        timestamp: "2026-12-16T10:00:00.000Z",
        cwd: "C:\\fixture",
        sessionId: "switch-back",
        uuid,
        message,
    });

function turnLines(turn: number): string[] {
    const lines = [
        record("user", { role: "user", content: `Question ${turn}: walk me through part ${turn}.` }, uuidAt(turn, 0)),
    ];
    for (let k = 0; k < TOOLS; k++) {
        const id = `toolu_${turn}_${k}`;
        const input = { file_path: `C:\\src\\part${turn}\\file${k}.ts` };
        lines.push(
            record(
                "assistant",
                { role: "assistant", content: [{ type: "tool_use", id, name: "Read", input }] },
                uuidAt(turn, 1 + 2 * k)
            ),
            record(
                "user",
                { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: `contents of file ${k}` }] },
                uuidAt(turn, 2 + 2 * k)
            )
        );
    }
    const body = Array.from({ length: 12 }, (_, p) => `Turn ${turn}, point ${p + 1}: one line of the reply.`);
    lines.push(
        record(
            "assistant",
            { role: "assistant", content: [{ type: "text", text: [...body, `End of turn ${turn}.`].join("\n\n") }] },
            uuidAt(turn, PER_TURN - 1)
        )
    );
    return lines;
}

function fixture(turns: number): string[] {
    const lines: string[] = [];
    for (let t = 1; t <= turns; t++) {
        lines.push(...turnLines(t));
    }
    return lines;
}

// ---- wavesrv: what a read of the file answers (transcriptindex.go) ------------------------------------------------------

// ClaudeStartsTurn: a user record with typed text (a tool result is a user record too, with no text of the person's)
function startsTurn(line: string): boolean {
    const rec = JSON.parse(line);
    return rec.type === "user" && typeof rec.message?.content === "string";
}

// turnWindow: the lines of a read kept in a sliding window of at most maxLines, which also starts no earlier than the
// turns-th last line that starts a turn
function turnWindow(lines: string[], maxLines: number, turns: number): string[] {
    let window: string[] = [];
    let starts: number[] = [];
    for (const text of lines) {
        window.push(text);
        let drop = 0;
        if (maxLines > 0 && window.length > maxLines) {
            drop = 1;
        }
        if (startsTurn(text)) {
            starts.push(window.length - 1);
            if (starts.length > turns) {
                drop = Math.max(drop, starts[starts.length - turns]);
            }
        }
        if (drop > 0) {
            window = window.slice(drop);
            starts = starts.filter((at) => at >= drop).map((at) => at - drop);
        }
    }
    return window;
}

const bytes = (file: string[]) => file.reduce((n, line) => n + line.length + 1, 0);

// readIndexedWindow: the last `maxLines` lines before `before` (the end of the file when absent), or, with `turns`, the
// window of those lines that holds that many turns
function read(file: string[], maxLines: number, before?: number, turns?: number): ReadAnswer {
    const total = file.length;
    const upTo = before != null && before > 0 && before < total ? before : total;
    let from = Math.max(0, upTo - maxLines);
    let lines: string[];
    if (turns != null && turns > 0) {
        from = Math.max(0, from - maxLines);
        lines = turnWindow(file.slice(from, upTo), maxLines, turns);
    } else {
        lines = file.slice(from, upTo);
    }
    return { lines, start: upTo - lines.length, total, end: bytes(file) };
}

// ---- railtranscript.tsx: the window the reader holds, and the entries and keyOffset Chat is given ----------------------

interface View {
    win: LoadedWindow;
    entries: AgentEntry[];
    keyOffset: number;
}

function readTail(file: string[], lines: number): View {
    const win = firstWindow(read(file, lines));
    return { win, entries: projectTranscript(win.lines), keyOffset: 0 };
}

function loadBefore(file: string[], view: View, lines: number, turns?: number): View {
    const next = prependChunk(view.win, read(file, lines, view.win.start, turns));
    if (next === "reread") {
        throw new Error("the chunk does not end where the window starts");
    }
    const entries = projectTranscript(next.lines);
    return { win: next, entries, keyOffset: keyOffsetAfter(view.keyOffset, view.entries.length, entries.length) };
}

// the lines written since the window's end: the whole window is projected again, the keyOffset stays
function readAppend(file: string[], view: View): View {
    const next = appendLines(view.win, { lines: file.slice(view.win.start + view.win.lines.length), end: bytes(file) });
    if (next === "reread") {
        throw new Error("the file was replaced");
    }
    return { ...view, win: next, entries: projectTranscript(next.lines) };
}

// the cache keeps the last CHUNK_LINES lines of a window on leaving, the keys moved back by the entries the trim took
function leave(view: View): View {
    const win = tailWindow(view.win, CHUNK_LINES);
    const entries = projectTranscript(win.lines);
    return { win, entries, keyOffset: keyOffsetAfter(view.keyOffset, view.entries.length, entries.length) };
}

// the first read and the fill after it, as a switch to a long agent does
function openAtEnd(file: string[]): View {
    const first = readTail(file, FIRST_LINES);
    return loadBefore(file, first, FILL_LINES - first.win.lines.length);
}

// ---- chatconversation.tsx: the window state, the drawn-from effect, Show earlier ---------------------------------------

const isTurn = (item: ChatItem) => item.kind === "you" && !("command" in item);

interface Chat {
    view: View;
    items: ChatItem[];
    win: ChatWindow;
    // the drawn-from effect with its dep as it is now (entryKey) and as it was (the raw key): the last [deps] it ran on,
    // and the anchor each kept
    ran: { entry: unknown[]; raw: unknown[] };
    kept: PlaceAnchor | undefined;
    keptByRawKey: PlaceAnchor | undefined;
}

function mount(view: View, drawnFrom: PlaceAnchor | undefined): Chat {
    const items = chatItems(view.entries);
    const chat: Chat = {
        view,
        items,
        win: openWindow(items, view.entries, view.keyOffset, drawnFrom),
        ran: { entry: [], raw: [] },
        kept: undefined,
        keptByRawKey: undefined,
    };
    commit(chat);
    return chat;
}

const drawn = (chat: Chat): ChatItem[] => shownItems(chat.items, drawnCount(chat.win, chat.items.length));
const questions = (items: ChatItem[]) => items.filter(isTurn).length;

// a render: the window is fitted to the items at once (the update during the render), then the effects run
function commit(chat: Chat, follows = false): void {
    const fitted = windowOnItems(chat.win, chat.items, chat.view.entries, chat.view.keyOffset, isTurn, follows);
    if (fitted !== chat.win) {
        chat.win = fitted;
        expect(windowOnItems(chat.win, chat.items, chat.view.entries, chat.view.keyOffset, isTurn, follows)).toBe(
            chat.win
        );
    }
    const first = drawn(chat)[0];
    const keepsPlace = chat.win.exact && chat.win.reach == null && first != null;
    const anchor = first != null ? anchorOf(chat.view.entries, keyIndex(first.key)) : undefined;
    const entry = [
        chat.win.exact,
        chat.win.reach,
        first != null ? entryKey(first.key, chat.view.keyOffset) : undefined,
    ];
    const raw = [chat.win.exact, chat.win.reach, first?.key];
    if (!sameDeps(chat.ran.entry, entry)) {
        chat.ran.entry = entry;
        chat.kept = keepsPlace ? anchor : chat.kept;
    }
    if (!sameDeps(chat.ran.raw, raw)) {
        chat.ran.raw = raw;
        chat.keptByRawKey = keepsPlace ? anchor : chat.keptByRawKey;
    }
}

const sameDeps = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((x, i) => Object.is(x, b[i]));

// what the reader's window gave Chat: new entries
function put(chat: Chat, view: View, follows = false): void {
    chat.view = view;
    chat.items = chatItems(view.entries);
    commit(chat, follows);
}

// Show earlier, as showEarlier does it: it returns the earlier lines still to be read (none when the items above held the turns)
function pressShowEarlier(chat: Chat): boolean {
    const windowed = drawn(chat);
    const hidden = chat.items.length - windowed.length;
    const start = earlierTurnStart(chat.items, hidden, CHAT_EARLIER_TURNS, isTurn);
    if (start != null) {
        chat.win = { ...chat.win, shown: chat.items.length - start, exact: true, arrived: 0, reach: undefined };
        commit(chat);
        return false;
    }
    chat.win = { ...chat.win, shown: windowed.length, asked: true, exact: true, arrived: 0, reach: undefined };
    commit(chat);
    return true;
}

// the read of the 10 turns before the window (loadEarlier with `turns`), landed
const loadTurns = (chat: Chat, file: string[]) =>
    put(chat, loadBefore(file, chat.view, CHUNK_LINES, CHAT_EARLIER_TURNS));

function showEarlier(chat: Chat, file: string[]): void {
    if (pressShowEarlier(chat)) {
        loadTurns(chat, file);
    }
}

// the entry and the question the first drawn item stands at
function head(chat: Chat) {
    const first = drawn(chat)[0];
    return { raw: first.key, entry: entryKey(first.key, chat.view.keyOffset) };
}

// ---- the cases ------------------------------------------------------------------------------------------------------

describe("the window names an entry by its index less keyOffset", () => {
    it("reads the index a key starts with, and names the entry the same across a load in front", () => {
        expect(keyIndex("you:12")).toBe(12);
        expect(keyIndex("agent:0")).toBe(0);
        expect(entryKey("you:12", 0)).toBe(12);
        // 30 entries put in front: the index moves by 30, the keyOffset by 30, the name stays
        expect(entryKey("you:42", 30)).toBe(entryKey("you:12", 0));
        // the trim on leaving moves the keyOffset the other way
        expect(entryKey("agent:3", -10)).toBe(13);
    });

    it("holds an entry in the last item starting at or before it, passing over the link to a side chat", () => {
        const link = {
            kind: "you",
            key: "you:btw:c1",
            command: "/btw why",
            sideChat: { chatId: "c1", question: "why" },
        } as ChatItem;
        const items = [
            { kind: "you", key: "you:0" },
            link,
            { kind: "agent", key: "agent:3" },
            { kind: "you", key: "you:9" },
        ] as ChatItem[];
        expect(itemHolding(items, 0)).toBe(0);
        expect(itemHolding(items, 2)).toBe(0);
        expect(itemHolding(items, 3)).toBe(2);
        expect(itemHolding(items, 8)).toBe(2);
        expect(itemHolding(items, 100)).toBe(3);
        expect(itemHolding([link], 5)).toBe(-1);
        expect(itemHolding(items, -1)).toBe(-1);
    });

    it("finds the item starting at an entry, never the link to a side chat", () => {
        const link = {
            kind: "you",
            key: "you:btw:c1",
            command: "/btw why",
            sideChat: { chatId: "c1", question: "why" },
        } as ChatItem;
        const items = [
            { kind: "you", key: "you:10" },
            link,
            { kind: "agent", key: "agent:13" },
            { kind: "you", key: "you:20" },
        ] as ChatItem[];
        expect(itemAtEntry(items, 10, 0)).toBe(0);
        expect(itemAtEntry(items, 13, 0)).toBe(2);
        expect(itemAtEntry(items, 20, 0)).toBe(3);
        // 5 entries are counted in front of these: the entry named 5 starts at index 10
        expect(itemAtEntry(items, 5, 5)).toBe(0);
        expect(itemAtEntry(items, 15, 5)).toBe(3);
        // an entry no item starts at (inside the first item) is none, as is one the window no longer holds
        expect(itemAtEntry(items, 11, 0)).toBe(-1);
        expect(itemAtEntry(items, 10, 5)).toBe(-1);
        expect(itemAtEntry([], 0, 0)).toBe(-1);
        // the link has no index, so no entry names it
        expect(itemAtEntry([link], 0, 0)).toBe(-1);
        for (let entry = -3; entry < 25; entry++) {
            for (const offset of [0, 5]) {
                expect(itemAtEntry(items, entry, offset)).not.toBe(1);
            }
        }
    });

    it("draws a step on the first load, and the same window while neither the items nor the keyOffset changed", () => {
        const empty = openWindow([], [], 0, undefined);
        const fresh = { shown: CHAT_RENDER_STEP, offset: 0, asked: false, exact: false, arrived: 0 };
        expect(empty).toEqual({ ...fresh, len: 0 });
        expect(windowOnItems(empty, [], [], 0, isTurn)).toBe(empty);

        const view = readTail(fixture(TURNS), 3 * PER_TURN);
        const items = chatItems(view.entries);
        const loaded = windowOnItems(empty, items, view.entries, 0, isTurn);
        expect(loaded).toEqual({ ...fresh, len: items.length });
        expect(windowOnItems(loaded, items, view.entries, 0, isTurn)).toBe(loaded);
        // a keyOffset that moved is a load in front, even when it left the count as it was
        expect(windowOnItems(loaded, items, view.entries, 7, isTurn)).not.toBe(loaded);
        expect(windowOnItems(loaded, items, view.entries, 7, isTurn).offset).toBe(7);
    });

    it("draws at least a step of items until the reader chose how far up, and exactly `shown` after", () => {
        const win = openWindow([], [], 0, undefined);
        expect(drawnCount({ ...win, shown: 5 }, 12)).toBe(12);
        expect(drawnCount({ ...win, shown: 30 }, 500)).toBe(CHAT_RENDER_STEP);
        expect(drawnCount({ ...win, shown: 5, exact: true }, 12)).toBe(5);
        expect(drawnCount({ ...win, shown: 30, exact: true }, 500)).toBe(30);
    });
});

// the agent item holding the reply of a turn of the fixture (its first line is "Turn N, point 1")
const replyOfTurn = (turn: number) => (item: ChatItem) =>
    item.kind === "agent" && item.parts.some((p) => p.kind === "prose" && p.text.includes(`Turn ${turn}, point 1:`));

describe("an item is named by the entry it starts at, across a load in front", () => {
    const lost = {
        kind: "you",
        key: "you:lost:1700000000000",
        command: "! ls",
        lost: "not run",
    } as unknown as ChatItem;
    const link = {
        kind: "you",
        key: "you:btw:c1",
        command: "/btw why",
        sideChat: { chatId: "c1", question: "why" },
    } as ChatItem;

    it("reads the entry index a key starts with, and none from a key that starts at no entry", () => {
        expect(keyIndex("agent:12")).toBe(12);
        expect(keyIndex("you:12.ran3")).toBe(12);
        expect(keyIndex("agent:340#2")).toBe(340);
        expect(keyIndex("you:btw:x")).toBeNaN();
        // a side chat's id may be all digits: it is not an entry's index
        expect(keyIndex("you:btw:123")).toBeNaN();
        expect(keyIndex("you:lost:1700000000000")).toBeNaN();
        expect(startsAtEntry("agent:12")).toBe(true);
        expect(startsAtEntry("you:12.ran3")).toBe(true);
        expect(startsAtEntry("you:btw:x")).toBe(false);
        expect(startsAtEntry("you:lost:1700000000000")).toBe(false);
    });

    it("rewrites the index after the kind to the index less keyOffset, keeping the kind and the suffix", () => {
        for (const [key, at300, at30] of [
            ["agent:340", "agent:40", "agent:310"],
            ["agent:340#2", "agent:40#2", "agent:310#2"],
            ["you:312.ran1", "you:12.ran1", "you:282.ran1"],
            ["you:btw:x", "you:btw:x", "you:btw:x"],
            ["you:lost:1700000000000", "you:lost:1700000000000", "you:lost:1700000000000"],
        ]) {
            expect(stableKey(key, 0)).toBe(key);
            expect(stableKey(key, 300)).toBe(at300);
            expect(stableKey(key, 30)).toBe(at30);
        }
        // the trim on leaving moves the keyOffset the other way
        expect(stableKey("agent:12", -10)).toBe("agent:22");
        // the same entry as entryKey names
        expect(stableKey("you:42", 30)).toBe("you:12");
        expect(Number(stableKey("you:42", 30).split(":")[1])).toBe(entryKey("you:42", 30));
    });

    it("keeps the name of an item across the 10 turns a press of Show earlier puts in front, where its raw key moves", () => {
        const file = fixture(TURNS);
        const chat = mount(openAtEnd(file), undefined);
        // the first press loads a window that starts on a prompt (Question 76); the second loads 10 turns before it
        showEarlier(chat, file);
        const before = { items: chat.items, offset: chat.view.keyOffset };
        const reply = before.items.find(replyOfTurn(80));
        expect(reply).toBeDefined();
        showEarlier(chat, file);
        const moved = chat.view.keyOffset - before.offset;
        expect(moved).toBe(10 * 30);

        const same = chat.items.find(replyOfTurn(80))!;
        expect(same.key).toBe(`agent:${keyIndex(reply!.key) + moved}`);
        // the raw key is another entry's now: the reply 10 turns above, which the same key named before
        const named = chat.items.find((item) => item.key === reply!.key)!;
        expect(replyOfTurn(70)(named)).toBe(true);
        expect(stableKey(same.key, chat.view.keyOffset)).toBe(stableKey(reply!.key, before.offset));
        expect(stableKey(named.key, chat.view.keyOffset)).not.toBe(stableKey(reply!.key, before.offset));
        // a part of the reply (a fold the reader pressed is kept under it) is named as the item is
        expect(stableKey(`${same.key}#2`, chat.view.keyOffset)).toBe(`${stableKey(reply!.key, before.offset)}#2`);
        // and so is the question before it, whatever its raw key (a window loaded from a prompt starts at you:0 each time)
        const ask = (items: ChatItem[]) =>
            items.find((item) => "text" in item && item.text.startsWith("Question 80:"))!;
        expect(stableKey(ask(chat.items).key, chat.view.keyOffset)).toBe(
            stableKey(ask(before.items).key, before.offset)
        );
    });

    it("holds an entry in the last item starting at or before it, passing over a lost `!` and a side chat's link", () => {
        const items = [
            { kind: "you", key: "you:2" },
            lost,
            link,
            { kind: "agent", key: "agent:3" },
            { ...lost, key: "you:lost:1700000000001" },
            { kind: "you", key: "you:9.ran0", command: "! pwd" },
            { kind: "you", key: "you:9" },
            { kind: "agent", key: "agent:10" },
        ] as ChatItem[];
        expect(itemHolding(items, 1)).toBe(-1);
        expect(itemHolding(items, 2)).toBe(0);
        // the lost `!` and the link before the entry do not end the search
        expect(itemHolding(items, 3)).toBe(3);
        expect(itemHolding(items, 8)).toBe(3);
        // a `!` run while the agent slept starts at its message's entry: the last of the items starting there holds it
        expect(itemHolding(items, 9)).toBe(6);
        expect(itemHolding(items, 100)).toBe(7);
        expect(itemHolding([lost, link], 5)).toBe(-1);
        // a lost `!` first in the window leaves the item after it found
        expect(itemHolding([lost, { kind: "agent", key: "agent:4" } as ChatItem], 4)).toBe(1);
    });

    it("finds the item starting at an entry, never a lost `!` or a side chat's link", () => {
        const items = [
            { kind: "you", key: "you:2" },
            lost,
            link,
            { kind: "agent", key: "agent:3" },
            { kind: "you", key: "you:9.ran0", command: "! pwd" },
            { kind: "you", key: "you:9" },
        ] as ChatItem[];
        expect(itemAtEntry(items, 2, 0)).toBe(0);
        expect(itemAtEntry(items, 3, 0)).toBe(3);
        // the first of the items starting at the message's entry, its `!` run over it
        expect(itemAtEntry(items, 9, 0)).toBe(4);
        expect(itemAtEntry(items, 4, 5)).toBe(4);
        expect(itemAtEntry(items, 8, 0)).toBe(-1);
        for (let entry = -3; entry < 14; entry++) {
            for (const offset of [0, 5]) {
                expect([1, 2]).not.toContain(itemAtEntry(items, entry, offset));
            }
        }
    });
});

describe("back on a long agent drawn far up with Show earlier", () => {
    const file = fixture(TURNS);

    function pressed(presses: number) {
        const chat = mount(openAtEnd(file), undefined);
        const heads = [];
        for (let p = 0; p < presses; p++) {
            showEarlier(chat, file);
            heads.push(head(chat));
        }
        return { chat, heads };
    }

    it("reads the fixture as the scenario does: a fill of 300 lines, then a press reads the 10 turns before it", () => {
        const first = openAtEnd(file);
        expect(first.win.lines.length).toBe(FILL_LINES);
        const chat = mount(first, undefined);
        showEarlier(chat, file);
        // the window the press loaded starts on a prompt: Question 76, ten turns above Question 85, which the fill cut
        expect(chat.view.win.lines[0]).toContain("Question 76:");
        expect(questions(drawn(chat))).toBe(15);
    });

    it("names the first drawn item differently after every press, though its raw key is you:0 each time", () => {
        const { chat, heads } = pressed(6);
        expect(heads.map((h) => h.raw)).toEqual(Array(6).fill("you:0"));
        expect(new Set(heads.map((h) => h.entry)).size).toBe(6);
        // each press drew 10 turns more, from Question 86 (the fill held the last 5) up to Question 26
        expect(questions(drawn(chat))).toBe(5 + 6 * CHAT_EARLIER_TURNS);
        // the anchor kept names Question 26's record; the raw-key dep stopped at Question 76's, the first press
        expect(chat.kept).toEqual({ uuid: uuidAt(26, 0), back: 0 });
        expect(chat.keptByRawKey).toEqual({ uuid: uuidAt(76, 0), back: 0 });
    });

    it("draws the 65 turns again over the 2,000 lines kept on leaving, where the raw-key dep drew 15", () => {
        const { chat } = pressed(6);
        const left = leave(chat.view);
        expect(left.win.lines.length).toBe(CHUNK_LINES);
        // Question 26 is above the lines kept, Question 76 is in them
        expect(left.win.start).toBeGreaterThan(chat.view.win.start);
        expect(left.win.lines.join("\n")).not.toContain("Question 26:");
        expect(left.win.lines.join("\n")).toContain("Question 76:");

        // HEAD's anchor: Question 76 is in the 2,000 lines, so the Chat draws from there and has nothing more to read
        const stuck = mount(left, chat.keptByRawKey);
        expect(stuck.win.reach).toBeUndefined();
        expect(stuck.win.exact).toBe(true);
        expect(drawn(stuck).length).toBe(30);
        expect(questions(drawn(stuck))).toBe(15);

        // the anchor kept now is above them: the Chat reaches for it, then draws from it
        const back = mount(left, chat.kept);
        expect(back.win.reach).toEqual(chat.kept);
        expect(back.win.exact).toBe(false);
        put(back, loadBefore(file, back.view, CHUNK_LINES));
        expect(back.win.reach).toBeUndefined();
        expect(back.win.exact).toBe(true);
        expect(drawn(back).length).toBe(130);
        expect(questions(drawn(back))).toBe(65);
        expect(drawn(back)[0].key.startsWith("you:")).toBe(true);
        expect(back.kept).toEqual({ uuid: uuidAt(26, 0), back: 0 });
    });

    it("keeps the first drawn item when a turn ends, and draws the new one on top", () => {
        const { chat } = pressed(6);
        const back = mount(leave(chat.view), chat.kept);
        put(back, loadBefore(file, back.view, CHUNK_LINES));
        const before = head(back);
        const entriesBefore = back.view.entries;
        const offsetBefore = back.view.keyOffset;
        expect(drawn(back).length).toBe(130);

        const next = [...file, ...turnLines(TURNS + 1)];
        put(back, readAppend(next, back.view));
        // the whole window is projected again: every entry is a new object (HEAD took that for a load in front and kept
        // 130 items, dropping Question 26), and the keyOffset is the one it was
        expect(back.view.entries[0]).not.toBe(entriesBefore[0]);
        expect(back.view.keyOffset).toBe(offsetBefore);
        expect(head(back)).toEqual(before);
        expect(drawn(back).length).toBe(132);
        expect(questions(drawn(back))).toBe(66);
        expect(back.kept).toEqual({ uuid: uuidAt(26, 0), back: 0 });
    });

    it("keeps an ask through a turn ending while its lines are read, and then draws 10 more turns", () => {
        const chat = mount(openAtEnd(file), undefined);
        const before = questions(drawn(chat));
        // the 10 turns above the drawn are not loaded: the reader asked, and the lines are being read
        expect(pressShowEarlier(chat)).toBe(true);
        expect(chat.win.asked).toBe(true);

        const next = [...file, ...turnLines(TURNS + 1)];
        put(chat, readAppend(next, chat.view));
        expect(chat.win.asked).toBe(true);
        const drawnWhenLoaded = questions(drawn(chat));
        expect(drawnWhenLoaded).toBe(before + 1);

        loadTurns(chat, next);
        expect(chat.win.asked).toBe(false);
        expect(questions(drawn(chat))).toBe(drawnWhenLoaded + CHAT_EARLIER_TURNS);
        expect(drawn(chat)[0].key).toBe("you:0");
    });

    it("finds the first unread turn by its entry after 2,000 lines were read in front, where its raw key does not", () => {
        // a 91st question was written: the 2,000 lines kept on leaving end with it, and the reach for the unread turns reads
        // 2,000 lines more in front
        const next = [...file, ...turnLines(TURNS + 1)];
        const tail = readTail(next, CHUNK_LINES);
        const itemsBefore = chatItems(tail.entries);
        const isQuestion91 = (item: ChatItem) => "text" in item && item.text.startsWith("Question 91:");
        const q91Before = itemsBefore.findIndex(isQuestion91);
        expect(q91Before).toBeGreaterThan(0);
        const rawKey = itemsBefore[q91Before].key;
        const entry = entryKey(rawKey, tail.keyOffset);
        expect(itemAtEntry(itemsBefore, entry, tail.keyOffset)).toBe(q91Before);

        const view = loadBefore(next, tail, CHUNK_LINES);
        expect(view.keyOffset).toBeGreaterThan(0);
        const itemsAfter = chatItems(view.entries);
        const at = itemAtEntry(itemsAfter, entry, view.keyOffset);
        expect(at).toBeGreaterThan(q91Before);
        expect(isQuestion91(itemsAfter[at])).toBe(true);
        // the raw key, as the rule held it, names no item or another one: it is not Question 91's any more
        const rawAt = itemsAfter.findIndex((item) => item.key === rawKey);
        expect(rawAt).not.toBe(at);
        expect(rawAt < 0 || !isQuestion91(itemsAfter[rawAt])).toBe(true);
    });

    it("is the same window when the lines are projected again to the same items (new entry objects, same keyOffset)", () => {
        const chat = mount(openAtEnd(file), undefined);
        pressShowEarlier(chat);
        const win = chat.win;
        const entries = chat.view.entries;
        put(chat, { ...chat.view, entries: projectTranscript(chat.view.win.lines) });
        expect(chat.view.entries[0]).not.toBe(entries[0]);
        expect(chat.win).toBe(win);
    });
});

describe("a Chat followed at its end for a long time", () => {
    const start = fixture(TURNS);

    // `turns` more turns end one at a time, each read as the app appends it; the most questions drawn on the way
    function follow(chat: Chat, file: string[], turns: number, follows: boolean): { file: string[]; most: number } {
        let most = 0;
        const from = file.length / PER_TURN;
        for (let t = 1; t <= turns; t++) {
            file = [...file, ...turnLines(from + t)];
            put(chat, readAppend(file, chat.view), follows);
            most = Math.max(most, questions(drawn(chat)));
        }
        return { file, most };
    }

    it("draws a bounded number of turns however many end while the reader is at the end", () => {
        const chat = mount(openAtEnd(start), undefined);
        const { most } = follow(chat, start, 50, true);
        expect(most).toBe(CHAT_FOLLOW_TURNS);
        // what is drawn starts at a question, and the last turn is the newest
        expect(drawn(chat)[0].key.startsWith("you:")).toBe(true);
        expect(drawn(chat).at(-1)).toBe(chat.items.at(-1));
        // nothing is kept as the reader's own choice: a mount again draws its default part
        expect(chat.win.exact).toBe(false);
        expect(chat.kept).toBeUndefined();
    });

    it("keeps the last 10 turns when it lets go of the ones above", () => {
        const chat = mount(openAtEnd(start), undefined);
        const before = questions(drawn(chat));
        const { file } = follow(chat, start, CHAT_FOLLOW_TURNS - before, true);
        expect(questions(drawn(chat))).toBe(CHAT_FOLLOW_TURNS);
        follow(chat, file, 1, true);
        expect(questions(drawn(chat))).toBe(CHAT_EARLIER_TURNS);
    });

    it("lets go of nothing while the reader is above the end", () => {
        const chat = mount(openAtEnd(start), undefined);
        const first = head(chat);
        const before = questions(drawn(chat));
        follow(chat, start, 30, false);
        expect(head(chat)).toEqual(first);
        expect(questions(drawn(chat))).toBe(before + 30);
    });

    it("keeps the turns the reader drew with Show earlier until as many new ones ended as it follows", () => {
        const chat = mount(openAtEnd(start), undefined);
        showEarlier(chat, start);
        showEarlier(chat, start);
        const first = head(chat);
        const chosen = questions(drawn(chat));
        expect(chosen).toBeGreaterThan(CHAT_FOLLOW_TURNS);
        const { file } = follow(chat, start, CHAT_FOLLOW_TURNS, true);
        expect(head(chat)).toEqual(first);
        expect(questions(drawn(chat))).toBe(chosen + CHAT_FOLLOW_TURNS);
        follow(chat, file, 1, true);
        expect(questions(drawn(chat))).toBe(CHAT_EARLIER_TURNS);
        expect(chat.win.exact).toBe(false);
    });

    it("lets go of nothing while earlier lines the reader asked for are read", () => {
        const chat = mount(openAtEnd(start), undefined);
        const first = head(chat);
        const before = questions(drawn(chat));
        expect(pressShowEarlier(chat)).toBe(true);
        follow(chat, start, CHAT_FOLLOW_TURNS + 4, true);
        expect(chat.win.asked).toBe(true);
        expect(head(chat)).toEqual(first);
        expect(questions(drawn(chat))).toBe(before + CHAT_FOLLOW_TURNS + 4);
    });

    it("draws the turns above again on Show earlier", () => {
        const chat = mount(openAtEnd(start), undefined);
        const { file } = follow(chat, start, 30, true);
        const before = questions(drawn(chat));
        showEarlier(chat, file);
        expect(questions(drawn(chat))).toBe(before + CHAT_EARLIER_TURNS);
        expect(chat.win.exact).toBe(true);
    });
});
