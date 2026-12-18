// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Agent rail's Brainstorm tab as one timeline (docs/superpowers/specs/2026-11-20-agent-rail-brainstorm-initiative-
// tabs-design.md, canvas board D-timeline): the decisions that are the user's, numbered in the design's order, each with
// the boards of its part under it; boards whose part is not decided yet list after it as Open parts. Pure.

import type { BandBoard, BrainstormBandModel } from "./brainstormband";
import {
    decisionParts,
    paneBack,
    partGist,
    partView,
    type BrainstormFile,
    type MainView,
    type PaneView,
} from "./brainstormmodel";

/** What the wide Brainstorm tab draws (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md P8): `talk` while
 *  the agent asks its design questions (the question, the judge's wait or the writing note, with Decided so far and Boards
 *  folded under it), `review` once the design is done and the center is not on it (a Review the design button and the
 *  decisions it waits on, over the timeline), and `timeline` for everything else: reading, the check, the run, an exited agent, an error, a removed file. */
export type RailBrainstormBody = "talk" | "review" | "timeline";

/** Pure. `talk` is talkInRail (brainstormmodel.ts); `view` is the pane's step (paneView); `main` is what the design's main
 *  area holds with no design opened over it (`mainView(f, false, linePending)`), null while no file has been read; `done`
 *  is the file's `done`; `centerOnBrainstorm` is the agent's mode: the center already shows the brainstorm. */
export function railBrainstormBody(i: {
    talk: boolean;
    view: PaneView;
    main: MainView | null;
    done: boolean;
    centerOnBrainstorm: boolean;
}): RailBrainstormBody {
    if (i.talk) {
        return "talk";
    }
    // the agent writing up a press in the review (main "working") is still the review: the button stays, rather than the
    // tab flipping to the timeline and back for the turn
    const review = i.main === "design" || i.main === "working";
    return i.view === "design" && review && i.done && !i.centerOnBrainstorm ? "review" : "timeline";
}

/** One decision the review waits on, as the tab's review body lists it over the timeline: the agent's guess to confirm, or
 *  a decision changed since the user confirmed it, to keep or put back. */
export type RailWaitingRow = { id: string; title: string; gist: string; view: "guess" | "changed" };

/** The decisions Review the design waits on (notes left out), newest first as the review's Decisions list draws them: the
 *  rows the review body lists, each a link to that row in the review, since the timeline lists only the decisions already
 *  the user's. Pure. */
export function railWaitingRows(f: BrainstormFile | null): RailWaitingRow[] {
    if (f == null) {
        return [];
    }
    return [...decisionParts(f)].reverse().flatMap((p) => {
        const view = partView(f, p);
        return view === "guess" || view === "changed" ? [{ id: p.id, title: p.title, gist: partGist(f, p), view }] : [];
    });
}

/** What Esc does in the tab (docs/superpowers/specs/2026-12-14-brainstorm-in-right-rail-design.md P4): `board` closes the
 *  board open large in the design's dialog in the center, `leave` leaves the design opened over Chat, and `box` is neither,
 *  so the keyboard goes back to Chat's box. The first two are `paneBack`'s step (the one the design's own back control and
 *  agent:brainstorm-back take), read only while the center is on the brainstorm, so the order, the board before the design,
 *  has one source. `s` is the store's state with `exited` (the agent's process has ended), null with no brainstorm. Pure. */
export type RailEscStep = "board" | "leave" | "box";

export function railEscStep(
    s: (Parameters<typeof paneBack>[0] & { mode: "terminal" | "brainstorm" }) | null,
    f: BrainstormFile | null
): RailEscStep {
    const step = s?.mode === "brainstorm" ? paneBack(s, f) : null;
    return step === "board" || step === "leave" ? step : "box";
}

/** The boards the tab's Boards view lists: the open question's part's, in the part's own order, when it has some the model
 *  lists; else every board. `scoped` says which, so the view can say so. Pure. */
export function railBoardsFold(
    m: BrainstormBandModel,
    f: BrainstormFile | null
): { boards: BandBoard[]; scoped: boolean } {
    const partId = f?.question?.part;
    const names = partId ? (f!.parts.find((p) => p.id === partId)?.boards ?? []) : [];
    const byName = new Map(m.boards.map((b) => [b.name, b]));
    const scoped = [...new Set(names)].flatMap((n) => byName.get(n) ?? []);
    return scoped.length > 0 ? { boards: scoped, scoped: true } : { boards: m.boards, scoped: false };
}

export type RailBrainstormRow = {
    id: string;
    n: number;
    title: string;
    gist: string;
    boards: BandBoard[];
    hasNew: boolean;
};

export type RailBrainstormView = {
    rows: RailBrainstormRow[];
    openParts: BandBoard[];
    /** every board in the order the tab draws them, for the board dialog's ← / → */
    boardOrder: string[];
};

/** What the tab says before, or instead of, the timeline: `reading` while a brainstorm is attached and its file has not
 *  been read; `error` when the store holds a read error (it wins over a timeline kept from the last good read, which the
 *  tab still draws under it); `empty` while no decision is the user's (boards of open parts list after it); `timeline`
 *  once one is. Nothing attached has nothing to read, and the tab is not shown then. */
export type RailBrainstormState = "reading" | "error" | "empty" | "timeline";

export function brainstormPaneState(
    attached: boolean,
    model: BrainstormBandModel | null,
    error: string | null
): RailBrainstormState {
    if (error != null) {
        return "error";
    }
    if (model == null) {
        return attached ? "reading" : "empty";
    }
    return model.decided.length === 0 ? "empty" : "timeline";
}

export function railBrainstormRows(m: BrainstormBandModel): RailBrainstormView {
    const byPart = new Map<string, BandBoard[]>();
    for (const b of m.boards) {
        byPart.set(b.part, [...(byPart.get(b.part) ?? []), b]);
    }
    const decidedParts = new Set(m.decided.map((d) => d.title));
    const rows = m.decided.map((d, i) => {
        const boards = byPart.get(d.title) ?? [];
        return { id: d.id, n: i + 1, title: d.title, gist: d.gist, boards, hasNew: boards.some((b) => b.isNew) };
    });
    const openParts = m.boards.filter((b) => !decidedParts.has(b.part));
    // two decisions with one title list the same boards (a board's part is a title): each name steps once
    const boardOrder = [...new Set([...rows.flatMap((r) => r.boards), ...openParts].map((b) => b.name))];
    return { rows, openParts, boardOrder };
}
