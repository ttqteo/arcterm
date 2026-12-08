// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure: what a clickable prototype's board tells Arc (its screen, its variant slots) and what Arc tells it back (the
// picks), and the context a mark keeps (docs/superpowers/specs/2026-11-27-prototype-feedback-design.md). The board side
// is the script wavesrv appends to every board page (pkg/canvasserve/boardscript.js).

// board -> Arc: the screen showing and every slot with the letter it shows
export const PROTO_REPORT_MSG = "arc-canvas-proto";
// Arc -> board: the whole map of picks, slot id -> letter
export const SLOT_PICK_MSG = "arc-canvas-slot-pick";

// set on a board's frame while Arc captures it: every overlay inside the frame hides (HIDE_WHILE_CAPTURING)
export const CAPTURE_ATTR = "data-canvas-capturing";
// the class an Arc overlay inside a board frame wears (a chip, a mark, a draft box, the mark layer's outline). Written
// out in full: Tailwind finds a class by its text. invisible, not hidden, so no overlay's box moves while it is gone
export const HIDE_WHILE_CAPTURING = "in-data-[canvas-capturing]:invisible";

export type ProtoSlot = {
    id: string;
    label: string;
    // the variants' letters in the board's order, A first
    letters: string[];
    // the letter the board says it shows; read it through shownLetter
    picked: string;
    // the slot's first visible element, in the board's page CSS px
    rect: { x: number; y: number; w: number; h: number };
};

export type ProtoReport = { screen: string | null; slots: ProtoSlot[] };

export type SlotPicks = Readonly<Record<string, string>>;

export type MarkContext = {
    screen: string | null;
    slots: { id: string; label: string; letter: string }[];
};

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === "object" && v !== null && !Array.isArray(v);
}

function hasOwn(o: object, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(o, key);
}

function slotOf(v: unknown): ProtoSlot | null {
    if (!isRecord(v) || typeof v.id !== "string" || v.id === "" || typeof v.picked !== "string") {
        return null;
    }
    const { letters, rect } = v;
    if (!Array.isArray(letters) || letters.length === 0 || !letters.every((l) => typeof l === "string" && l !== "")) {
        return null;
    }
    if (!isRecord(rect)) {
        return null;
    }
    const { x, y, w, h } = rect;
    if (
        ![x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n)) ||
        (w as number) < 0 ||
        (h as number) < 0
    ) {
        return null;
    }
    return {
        id: v.id,
        label: typeof v.label === "string" && v.label !== "" ? v.label : v.id,
        letters: [...(letters as string[])],
        picked: v.picked,
        rect: { x: x as number, y: y as number, w: w as number, h: h as number },
    };
}

// null for anything that is not a proto report; a slot that is malformed is left out of an otherwise good report
export function protoReport(data: unknown): ProtoReport | null {
    if (!isRecord(data) || data.type !== PROTO_REPORT_MSG || !Array.isArray(data.slots)) {
        return null;
    }
    const slots: ProtoSlot[] = [];
    for (const raw of data.slots) {
        const s = slotOf(raw);
        if (s != null) {
            slots.push(s);
        }
    }
    return { screen: typeof data.screen === "string" && data.screen !== "" ? data.screen : null, slots };
}

export function slotPickMessage(picks: SlotPicks): { type: typeof SLOT_PICK_MSG; picks: Record<string, string> } {
    return { type: SLOT_PICK_MSG, picks: { ...picks } };
}

// What the board shows in a slot. The stored pick never leads: a chip's pressed letter follows the board's report, so a
// click that did not reach the board (it reloaded, or the slot lacks that letter) does not light the wrong letter
export function shownLetter(slot: Pick<ProtoSlot, "letters" | "picked">): string {
    return slot.letters.includes(slot.picked) ? slot.picked : (slot.letters[0] ?? "");
}

// The letter the chip's ‹ or › picks: the one before or after the letter shown, or null past the first or the last
export function steppedLetter(slot: Pick<ProtoSlot, "letters" | "picked">, delta: -1 | 1): string | null {
    const at = slot.letters.indexOf(shownLetter(slot));
    if (at < 0) {
        return null;
    }
    return slot.letters[at + delta] ?? null;
}

// board -> Arc: a key pressed inside the board that is the chips' (Tab, ← or →, outside a field), which the board's
// frame would otherwise keep from arcterm's window
export const PROTO_KEY_MSG = "arc-canvas-key";

export type ChipKeyName = "Tab" | "ArrowLeft" | "ArrowRight" | "Escape";

// null for anything that is not a key message the board may send (Escape stays the board's)
export function protoKey(data: unknown): { key: ChipKeyName; shift: boolean } | null {
    if (!isRecord(data) || data.type !== PROTO_KEY_MSG) {
        return null;
    }
    const { key } = data;
    if (key !== "Tab" && key !== "ArrowLeft" && key !== "ArrowRight") {
        return null;
    }
    return { key, shift: data.shift === true };
}

// board -> Arc: Escape pressed inside the board that its page left alone. The frame keeps it from arcterm's window, so
// the board hands it up and Esc still closes the board modal or the pane around it
export const PROTO_ESCAPE_MSG = "arc-canvas-escape";

export function protoEscape(data: unknown): boolean {
    return isRecord(data) && data.type === PROTO_ESCAPE_MSG;
}

export type ChipKey = { active: string | null; pick: { slotId: string; letter: string } | null };

// A key for the chips: which slot is active after it (the one the keys drive, outlined solid) and the letter it picks,
// or null when the key is not the chips'. `active` is the slot Tab or a click on a chip made active, `hot` the one whose
// chip the pointer is on. The chips have the keys once a slot is active or hot, or when the key came from inside the
// board (`fromBoard`: a click there put the focus in it):
// - Tab and Shift+Tab make the next or the previous slot active, in the board's order and round; the first Tab makes
//   the hot slot active, or the first (Shift: the last)
// - ← and → pick the letter before or after the active slot's (the hot one's, else the first slot's, which becomes
//   active); at the first or the last letter the key is held, so it does not step the boards behind
// - Escape, pressed outside the board, ends the active slot; with none it is not the chips'
export function chipKey(
    report: ProtoReport | null,
    active: string | null,
    hot: string | null,
    key: string,
    shift: boolean,
    fromBoard: boolean
): ChipKey | null {
    const ids = report?.slots.map((s) => s.id) ?? [];
    if (ids.length === 0) {
        return null;
    }
    const on = active != null && ids.includes(active) ? active : null;
    const over = hot != null && ids.includes(hot) ? hot : null;
    if (!fromBoard && on == null && over == null) {
        return null;
    }
    if (key === "Escape") {
        return fromBoard || on == null ? null : { active: null, pick: null };
    }
    if (key === "Tab") {
        if (on == null) {
            return { active: over ?? (shift ? ids[ids.length - 1] : ids[0]), pick: null };
        }
        const at = ids.indexOf(on) + (shift ? -1 : 1);
        return { active: ids[(at + ids.length) % ids.length], pick: null };
    }
    if (shift || (key !== "ArrowLeft" && key !== "ArrowRight")) {
        return null;
    }
    const id = on ?? over ?? ids[0];
    const slot = report!.slots.find((s) => s.id === id)!;
    const letter = steppedLetter(slot, key === "ArrowLeft" ? -1 : 1);
    return { active: id, pick: letter == null ? null : { slotId: id, letter } };
}

// A slot's chip, in its frame's px: its bottom this far over the slot's top, its right edge this far in from the slot's
export const CHIP_GAP = 4;
export const CHIP_INSET = 12;
// the chip's height (a 1px border, 2px padding, a 12px letter at 1.4 with 2px padding), to tell whether it fits above
export const CHIP_H = 27;
// the least room left over the chip above a slot, inside the frame
const CHIP_MIN_TOP = 2;
// the chip's width past its letters: border and padding (6), two steps (19 each), a 2px gap after each child but the last
const CHIP_FRAME_W = 6 + 2 * 19 + 2;
// a letter's button and the gap after it
const CHIP_LETTER_W = 26 + 2;

export type ChipSpot = { place: "above"; right: number; bottom: number } | { place: "label"; right: number };

// Where a slot's chip goes in its frame. Above the slot when the chip fits there inside the frame; else (a slot at the
// page's top) in the label row over the frame, where it hides none of the board: drawn inside the frame it sat on the
// slot's top-right corner, where a pane keeps its actions. In the label row its right edge is no further right than
// `labelRight`, the room the Copy button keeps.
export function chipSpot(rect: ProtoSlot["rect"], scale: number, labelRight: number): ChipSpot {
    const right = Math.round((rect.x + rect.w) * scale) - CHIP_INSET;
    const bottom = Math.round(rect.y * scale) - CHIP_GAP;
    if (bottom >= CHIP_H + CHIP_MIN_TOP) {
        return { place: "above", right, bottom };
    }
    return { place: "label", right: Math.min(right, labelRight) };
}

// Where a label-row chip starts, from its right edge and its letter count, so the board's label stops short of it. An
// estimate a little wide of the drawn chip: the label it cuts only truncates a few px early
export function chipLeft(right: number, letters: number): number {
    return right - CHIP_FRAME_W - letters * CHIP_LETTER_W;
}

// True when a stored pick that a reported slot could show is not what that slot shows (the board reloaded and lost
// it), so the frame sends the picks again. A pick the slot lacks is not one: the board keeps its default for it
export function picksToResend(report: ProtoReport | null, picks: SlotPicks): boolean {
    if (report == null) {
        return false;
    }
    return report.slots.some(
        (s) => hasOwn(picks, s.id) && s.letters.includes(picks[s.id]) && picks[s.id] !== shownLetter(s)
    );
}

export function markContext(report: ProtoReport | null): MarkContext {
    if (report == null) {
        return { screen: null, slots: [] };
    }
    return {
        screen: report.screen,
        slots: report.slots.map((s) => ({ id: s.id, label: s.label, letter: shownLetter(s) })),
    };
}

// two contexts are the same place when they name the same screen and the same letter in each slot, however the board
// ordered or labeled its slots
export function contextKey(ctx: MarkContext): string {
    const slots = ctx.slots.map((s) => [s.id, s.letter]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return JSON.stringify([ctx.screen, slots]);
}

// what the handoff line says about where a mark was drawn: screen "Để sau", slot danh sách = B
export function contextPhrase(ctx: MarkContext): string {
    const parts: string[] = [];
    if (ctx.screen != null) {
        parts.push(`screen ${JSON.stringify(ctx.screen)}`);
    }
    for (const s of ctx.slots) {
        parts.push(`slot ${s.label || s.id} = ${s.letter}`);
    }
    return parts.join(", ");
}

// the header's short form: Để sau · danh sách B
export function protoReadout(report: ProtoReport | null): string {
    const ctx = markContext(report);
    const parts: string[] = [];
    if (ctx.screen != null) {
        parts.push(ctx.screen);
    }
    for (const s of ctx.slots) {
        parts.push(`${s.label || s.id} ${s.letter}`);
    }
    return parts.join(" · ");
}

// where a board's picks are kept: its URL without the query and the hash (the cache-busting ?v= changes on every edit,
// the serve token is stable per folder), so the gallery and an agent's pane share them
export function boardPicksKey(src: string): string {
    return src.replace(/[?#][\s\S]*$/, "");
}
