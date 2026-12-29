// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The pure model of Chat's folded turn (docs/superpowers/specs/2026-12-16-chat-calm-work-design.md): a finished turn's
// work and the replies between its tool calls fold into one "Worked for 3m 12s +225 −118 ›" line, and only the final answer
// shows under it. This module decides, for the whole conversation, which parts and rows fold, where each fold's line
// draws, what it reads, and which turn each agent item belongs to (the files, boards and canvas peek hang off a turn's last
// agent item). No React: chatconversation.tsx draws it, and workedline.tsx is the line.
//
// A turn is what placeStepLists already means by one (chatsteplist.ts startsTurn): it starts at a message of yours or a
// card arcterm sent, and a compaction, an interruption or a /btw does not end it, so a turn spanning several agent items
// folds as one. A background task's `notification` marker also opens a turn, so the reply it wakes does not join the one
// that ended before it. The turn under way (the last one, while Chat is `active`) folds nothing, and neither does a last turn
// that ended while work it started still runs (`heldOpen`, bgactivity.ts holdsTurnOpen): it folds when that work ends.
//
// Inside a finished turn, everything up to its last `work` part folds, and everything after it is the answer, which stays.
// A long reply that opens a turn of yours, before any tool, stays too (LONG_REPLY_CHARS), and the line draws under it.
// A card that waits on or reports to the person (`ask`, `handoff`, `docreview`, `verdict`, a run's card) stays where it is
// and splits the turn: each side of it folds only if it holds a `work` part, and reads its own time and counts. A part the
// agent only sent to another agent (`agentsend`, `agentanswer`) folds with the rest, and so do the two parts that draw
// nothing where they sit (`councilstart`, `boarddraw`), which neither split nor show.

import { wakesAgent, type AgentPart, type ChatItem } from "./chatmodel";
import { startsTurn, STEPS_LANG, stepsKey, stepsPartKey, withoutFences, type PlacedSteps } from "./chatsteplist";
import { editCounts, succeeded } from "./chatsteps";
import { workedFor, type WorkItem } from "./compacttimeline";

export interface Fold {
    key: string; // the opening item's key, plus `.${side}` for side > 0
    turn: string; // the key of the item that opened the turn (a you / sent item, a notification marker), else the turn's first item
    side: number; // 0 for the turn's first fold; n for the fold after the n-th outside card
    line: string; // part key "<item key>#<p>": the line draws just before this part, in its item
    parts: readonly string[]; // the part keys it folds, in order
    items: readonly string[]; // whole rows it folds (markers, a /btw, its side-chat link, an agent item every part of which folds, never the line's own item; the turn's last agent item only when nothing is drawn under it: `drawsUnder`)
    steps: string | null; // the prose part key whose step list draws above the line (lifted), or null
    time: string; // workedFor(...) per spec decision 5
    edits: { adds: number; dels: number } | null; // null when nothing it holds edited
    failed: number;
}

export interface TurnFolds {
    folds: readonly Fold[];
    byPart: ReadonlyMap<string, Fold>; // a folded part's key -> its fold
    byItem: ReadonlyMap<string, Fold>; // a folded row's item key -> its fold
    lineAt: ReadonlyMap<string, Fold>; // a part key -> the fold whose line draws before it
    turns: ReadonlyMap<string, { parts: readonly AgentPart[]; live: boolean }>; // each turn's last agent item key -> every agent part of the turn
    endOf: ReadonlyMap<string, string>; // every agent item key -> its turn's last agent item key
}

// an agent part with its key (stepsPartKey) and the index, in the conversation's items, of the row that holds it
interface Placed {
    part: AgentPart;
    key: string;
    row: number;
}

// the cards that wait on or report to the person: they stay out of a fold and split the turn around them
const OUTSIDE = new Set<AgentPart["kind"]>(["verdict", "handoff", "docreview", "ask", "runstart"]);

// the parts that draw nothing where they sit (chatmodel.ts: their cards are elsewhere), which a line is never drawn at
const NO_DRAW = new Set<AgentPart["kind"]>(["boarddraw", "councilstart"]);

// How long the reply that opens a turn is, in characters, to count as an answer to your message rather than a "let me look
// at the file first". A message you queue while the agent works ends the turn before it, often on a tool: with its opening
// reply folded, the answer you were reading went away and the turn showed nothing but its line.
export const LONG_REPLY_CHARS = 400;

// how many of a turn's first parts are the long reply that opens it: the prose before anything else, when a message of
// yours opened the turn and the text (step lists aside, which are not something said) is long enough; else 0
function openingReply(opener: ChatItem | null, flat: readonly Placed[]): number {
    if (opener?.kind !== "you") {
        return 0;
    }
    let count = 0;
    let chars = 0;
    for (const { part } of flat) {
        if (part.kind !== "prose") {
            break;
        }
        count++;
        chars += withoutFences(part.text, [STEPS_LANG]).trim().length;
    }
    return chars >= LONG_REPLY_CHARS ? count : 0;
}

function defaultStaysOut(part: AgentPart): boolean {
    return OUTSIDE.has(part.kind);
}

// a turn starts at a message of yours or a card arcterm sent (startsTurn), and at a notice that woke the agent (wakesAgent)
function opensTurn(item: ChatItem): boolean {
    return startsTurn(item) || wakesAgent(item);
}

// the time a message of yours was sent, when its record carried one
function sentAt(item: ChatItem | null): number | undefined {
    return item != null && item.kind === "you" && "at" in item ? item.at : undefined;
}

// the timestamps a stretch of tools holds: each call's start and, when its result landed, its end
function pushStamps(work: WorkItem, out: number[]): void {
    for (const a of work.actions) {
        if (a.startedAt != null && Number.isFinite(a.startedAt)) {
            out.push(a.startedAt);
            if (a.durationMs != null) {
                out.push(a.startedAt + a.durationMs);
            }
        }
    }
}

// The line's time (spec decision 5): the wall clock from `start` (the message that opened the turn, for its first side, else
// the earliest member) to the latest member, the answer's included for the last side; with no clock, the summed tool time.
function foldTime(startAt: number | undefined, stamps: number[], answerAt: number[], works: WorkItem[]): string {
    let first = Infinity;
    for (const t of stamps) {
        first = Math.min(first, t);
    }
    let last = -Infinity;
    for (const t of [...stamps, ...answerAt]) {
        last = Math.max(last, t);
    }
    const start = startAt ?? (Number.isFinite(first) ? first : undefined);
    const end = Number.isFinite(last) ? last : undefined;
    if (start != null && end != null && end > start) {
        return workedFor(end - start);
    }
    return workedFor(works.reduce((n, w) => n + w.durationMs, 0));
}

/**
 * Pure: the folds of a conversation, and the turn each agent item belongs to. `live` is Chat's `active`: the last turn is
 * under way, and folds nothing; its `turns` entry says so. `heldOpen` is a last turn that is over but folds nothing yet: its
 * `turns` entry is not live, so its files, boards and canvas peek draw. `placed` is placeStepLists' result, which says what
 * the step list a fold lifts is. `staysOut` says whether a part that is neither prose nor work is a card that stays outside the fold and
 * splits the turn (default: verdict, handoff, docreview, ask and runstart), so the caller can let a runstart that draws no
 * card fold. `drawsUnder` says whether anything is drawn under a turn's last agent item (its boards, canvas peek and files
 * line), given every agent part of the turn; it is asked only when that item's parts all fold, and when it says no the item
 * folds whole, as any middle row does, rather than stay as an empty row with its gap (default: yes, the row stays). Every
 * turn with an agent item has a `turns` entry, folded or not.
 */
export function foldTurns(
    items: readonly ChatItem[],
    opts: {
        live: boolean;
        heldOpen?: boolean;
        placed?: ReadonlyMap<string, PlacedSteps | null>;
        staysOut?: (part: AgentPart, partKey: string) => boolean;
        drawsUnder?: (parts: readonly AgentPart[]) => boolean;
    }
): TurnFolds {
    const staysOut = opts.staysOut ?? defaultStaysOut;
    const drawsUnder = opts.drawsUnder ?? (() => true);
    const folds: Fold[] = [];
    const byPart = new Map<string, Fold>();
    const byItem = new Map<string, Fold>();
    const lineAt = new Map<string, Fold>();
    const turns = new Map<string, { parts: readonly AgentPart[]; live: boolean }>();
    const endOf = new Map<string, string>();

    const starts: number[] = [];
    items.forEach((item, i) => {
        if (i === 0 || opensTurn(item)) {
            starts.push(i);
        }
    });
    starts.forEach((from, k) => {
        const to = k + 1 < starts.length ? starts[k + 1] : items.length;
        const flat: Placed[] = [];
        const agentRows: number[] = [];
        for (let row = from; row < to; row++) {
            const item = items[row];
            if (item.kind === "agent") {
                agentRows.push(row);
                item.parts.forEach((part, p) => flat.push({ part, key: stepsPartKey(item.key, p), row }));
            }
        }
        if (agentRows.length === 0) {
            return;
        }
        const lastKey = items[agentRows[agentRows.length - 1]].key;
        for (const row of agentRows) {
            endOf.set(items[row].key, lastKey);
        }
        const last = k === starts.length - 1;
        const live = opts.live && last;
        turns.set(lastKey, { parts: flat.map((f) => f.part), live });
        if (live || (last && opts.heldOpen)) {
            return;
        }
        const opener = opensTurn(items[from]) ? items[from] : null;
        const endRow = agentRows[agentRows.length - 1];
        for (const fold of foldsOfTurn(
            items,
            items[from].key,
            opener,
            flat,
            endRow,
            staysOut,
            drawsUnder,
            opts.placed
        )) {
            folds.push(fold);
            fold.parts.forEach((key) => byPart.set(key, fold));
            fold.items.forEach((key) => byItem.set(key, fold));
            lineAt.set(fold.line, fold);
        }
    });
    return { folds, byPart, byItem, lineAt, turns, endOf };
}

// the folds of one finished turn, whose agent parts are `flat`, in order; `endRow` is the row of its last agent item
function foldsOfTurn(
    items: readonly ChatItem[],
    turn: string,
    opener: ChatItem | null,
    flat: readonly Placed[],
    endRow: number,
    staysOut: (part: AgentPart, partKey: string) => boolean,
    drawsUnder: (parts: readonly AgentPart[]) => boolean,
    placed: ReadonlyMap<string, PlacedSteps | null> | undefined
): Fold[] {
    let lastWork = -1;
    for (let i = flat.length - 1; i >= 0; i--) {
        if (flat[i].part.kind === "work") {
            lastWork = i;
            break;
        }
    }
    if (lastWork < 0) {
        return [];
    }
    const outside = (f: Placed) => f.part.kind !== "prose" && f.part.kind !== "work" && staysOut(f.part, f.key);
    // the last work part ends the fold, and so do the agent's own cards that follow it before any reply of its
    let end = lastWork;
    while (end + 1 < flat.length && flat[end + 1].part.kind !== "prose" && !outside(flat[end + 1])) {
        end++;
    }
    // the sides of the cards that stay out; the last side holds the last work part
    const sides: { side: number; members: Placed[] }[] = [];
    let side = 0;
    let members: Placed[] = [];
    for (let i = openingReply(opener, flat); i <= end; i++) {
        if (outside(flat[i])) {
            sides.push({ side, members });
            members = [];
            side++;
            continue;
        }
        members.push(flat[i]);
    }
    sides.push({ side, members });

    const answerAt: number[] = [];
    for (const f of flat.slice(lastWork + 1)) {
        if (f.part.kind === "prose" && f.part.at != null) {
            answerAt.push(f.part.at);
        }
    }
    const out: Fold[] = [];
    sides.forEach(({ side: n, members: held }, s) => {
        const works: WorkItem[] = [];
        const stamps: number[] = [];
        for (const m of held) {
            if (m.part.kind === "work") {
                works.push(m.part.work);
                pushStamps(m.part.work, stamps);
            } else if (m.part.kind === "prose" && m.part.at != null) {
                stamps.push(m.part.at);
            }
        }
        // a side with no tools hides nothing worth hiding
        if (works.length === 0) {
            return;
        }
        let adds = 0;
        let dels = 0;
        let edited = false;
        let failed = 0;
        for (const w of works) {
            for (const a of w.actions) {
                if (a.outcome === "fail") {
                    failed++;
                }
                const c = succeeded(a) ? editCounts(a) : null;
                if (c != null) {
                    edited = true;
                    adds += c.adds;
                    dels += c.dels;
                }
            }
        }
        const lineAtPart = held.find((m) => !NO_DRAW.has(m.part.kind)) ?? held[0];
        const keys = new Set(held.map((m) => m.key));
        let steps: string | null = null;
        if (placed != null) {
            steps = held.find((m) => m.part.kind === "prose" && placed.get(m.key) != null)?.key ?? null;
        }
        out.push({
            key: n === 0 ? turn : `${turn}.${n}`,
            turn,
            side: n,
            line: lineAtPart.key,
            parts: held.map((m) => m.key),
            items: rowsOf(items, held, lineAtPart.row, endRow, keys, () => drawsUnder(flat.map((f) => f.part))),
            steps,
            time: foldTime(n === 0 ? sentAt(opener) : undefined, stamps, s === sides.length - 1 ? answerAt : [], works),
            edits: edited ? { adds, dels } : null,
            failed,
        });
    });
    return out;
}

// The whole rows a fold hides: from its first part's row to its last, every agent item all of whose parts fold (not the
// row that carries the line, nor the turn's last agent item while `drawsUnder` says its files, boards or canvas peek are
// drawn under it; with nothing under it that row folds whole like any other, so no empty row is left in the column with its
// gap: the follow-ups spec's decision 1), and the compaction or interruption markers, the /btw and its side-chat link
// strictly inside (spec decision 1): the same kinds before the span or after it stay in view, as an Interrupted divider
// that ends the turn does. `drawsUnder` is asked only for that last row, and only when all its parts fold.
function rowsOf(
    items: readonly ChatItem[],
    held: readonly Placed[],
    lineRow: number,
    endRow: number,
    keys: ReadonlySet<string>,
    drawsUnder: () => boolean
): string[] {
    let first = Infinity;
    let last = -Infinity;
    for (const m of held) {
        first = Math.min(first, m.row);
        last = Math.max(last, m.row);
    }
    const out: string[] = [];
    for (let row = first; row <= last; row++) {
        const item = items[row];
        if (item.kind === "agent") {
            if (
                row !== lineRow &&
                item.parts.every((_, p) => keys.has(stepsPartKey(item.key, p))) &&
                (row !== endRow || !drawsUnder())
            ) {
                out.push(item.key);
            }
        } else if (row > first && row < last && hidesInside(item)) {
            out.push(item.key);
        }
    }
    return out;
}

// what sits between a turn's agent items without being the agent's: a compaction or an interruption, a /btw's answer and
// the link to its side chat
function hidesInside(item: ChatItem): boolean {
    if (item.kind === "marker") {
        return item.item.kind === "compaction" || item.item.kind === "interrupted";
    }
    return (
        item.kind === "you" && (("btw" in item && item.btw != null) || ("sideChat" in item && item.sideChat != null))
    );
}

/**
 * Pure: `placed` with the step list of each fold's lifted part left out, which the fold draws above its line instead. The
 * same map when no fold lifts one (most conversations), so nothing that reads it is handed a new one for nothing.
 */
export function withoutLifted(
    placed: ReadonlyMap<string, PlacedSteps | null>,
    folds: TurnFolds
): ReadonlyMap<string, PlacedSteps | null> {
    let out: Map<string, PlacedSteps | null> | null = null;
    for (const fold of folds.folds) {
        if (fold.steps != null && placed.get(fold.steps) !== null) {
            out ??= new Map(placed);
            out.set(fold.steps, null);
        }
    }
    return out ?? placed;
}

// the item a fold's line draws in: its part key without the part's index
function lineItemOf(fold: Fold): string {
    return fold.line.slice(0, fold.line.lastIndexOf("#"));
}

// the result of the last foldsDrawn that cut a fold, per `all` and the cut it made, so a render that draws the same
// window again is handed the same object (nothing it feeds is rebuilt)
const drawnCut = new WeakMap<TurnFolds, { cut: string; out: TurnFolds }>();

/**
 * Pure: the folds whose line is drawn, for the items `visible` that the conversation draws. A fold whose line item is not
 * drawn while another of its members is (a window that starts inside its turn, a folded judge round over the line's item)
 * is left out, so its parts draw as they were rather than hide with no line to open them by. A fold none of whose members
 * is drawn (a turn above the window) is not left out: nothing drawn reads it, and finding it costs nothing in a conversation
 * of thousands of folds. The same object when every fold a drawn item belongs to has its line, and the same object again for
 * the same `all` and the same cut.
 */
export function foldsDrawn(all: TurnFolds, visible: readonly ChatItem[]): TurnFolds {
    if (all.folds.length === 0) {
        return all;
    }
    const drawn = new Set(visible.map((item) => item.key));
    // the folds a drawn row or part belongs to: only those can be left without their line
    const touched = new Set<Fold>();
    for (const item of visible) {
        const row = all.byItem.get(item.key);
        if (row != null) {
            touched.add(row);
        }
        if (item.kind === "agent") {
            item.parts.forEach((_, p) => {
                const fold = all.byPart.get(stepsPartKey(item.key, p));
                if (fold != null) {
                    touched.add(fold);
                }
            });
        }
    }
    const cut = [...touched].filter((fold) => !drawn.has(lineItemOf(fold)));
    if (cut.length === 0) {
        return all;
    }
    const signature = cut.map((fold) => fold.key).join("\u0001");
    const before = drawnCut.get(all);
    if (before?.cut === signature) {
        return before.out;
    }
    const gone = new Set(cut);
    const kept = (by: ReadonlyMap<string, Fold>) => new Map([...by].filter(([, fold]) => !gone.has(fold)));
    const out: TurnFolds = {
        ...all,
        folds: all.folds.filter((fold) => !gone.has(fold)),
        byPart: kept(all.byPart),
        byItem: kept(all.byItem),
        lineAt: kept(all.lineAt),
    };
    drawnCut.set(all, { cut: signature, out });
    return out;
}

/**
 * Pure: what an item draws of the folds, as one string for its kept element to be compared by: which of its parts and
 * whether its whole row fold and whether each fold is open, the line it carries with the step list above it, and whether the
 * turn it ends is the one under way (which has no files line yet). "" for an item with none. It is the value of the folds,
 * never their objects, so folds rebuilt with the same contents (every block that lands rebuilds them) leave a kept element
 * as it was.
 */
export function foldStateOf(
    item: ChatItem,
    folds: TurnFolds,
    view: {
        open: (fold: Fold) => boolean;
        steps: ReadonlyMap<string, PlacedSteps | null>; // placeStepLists' result, for the lifted lists
        keyOffset: number;
    }
): string {
    let out = "";
    const row = folds.byItem.get(item.key);
    if (row != null) {
        out += `row:${row.key}:${view.open(row)}\n`;
    }
    if (item.kind !== "agent") {
        return out;
    }
    item.parts.forEach((_, p) => {
        const key = stepsPartKey(item.key, p);
        const fold = folds.byPart.get(key);
        if (fold != null) {
            out += `part:${p}:${fold.key}:${view.open(fold)}\n`;
        }
        const line = folds.lineAt.get(key);
        if (line != null) {
            const lifted = line.steps != null ? view.steps.get(line.steps) : null;
            const list = lifted != null ? `${lifted.phase}\n${stepsKey(lifted.steps)}` : "";
            out += `line:${p}:${line.key}:${view.open(line)}:${line.time}:${line.edits?.adds}:${line.edits?.dels}:${line.failed}:${view.keyOffset}:${list}\n`;
        }
    });
    const turn = folds.turns.get(item.key);
    return turn != null ? `${out}turn:${turn.live}\n` : out;
}

/**
 * Pure: the key an opened fold is kept under (chatfoldstore.ts): the entry index of the item that opened the turn less
 * `keyOffset` (an item's key moves with entries put in front of the first one, so an open fold stays with its turn), plus
 * `.n` for the n-th side of a turn a card split. A turn key that holds no index is used whole.
 */
export function foldStoreKey(fold: Fold, keyOffset: number): string {
    const m = /^[^:]*:(\d+)/.exec(fold.turn);
    const base = m != null ? String(Number(m[1]) - keyOffset) : fold.turn;
    return fold.side > 0 ? `${base}.${fold.side}` : base;
}
