// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure: the Canvas card at the end of a finished turn that wrote design boards or opened a canvas (`wsh ui reveal`)
// (.superpowers/design/chat-canvas-peek/project/A-canvas-card.dc.html): which canvas the turn drew on, which of its
// boards the card shows, and the rows its board modal steps through. The card itself is chatcanvaspeekcard.tsx.

import { parseCanvasPath, type CanvasBoard } from "./canvasmodel";
import { wshCalls } from "./chatboard";
import type { CanvasPick } from "./chatcanvaspick";
import type { AgentPart } from "./chatmodel";
import { succeeded, turnFileAbs, type TurnFile } from "./chatsteps";

/** The canvas a turn drew on: its topic, the project it lives in, and its boards in the order the turn first touched them.
 *  No boards: the turn opened the canvas and its edits named none, so the card shows the whole canvas. */
export type TurnCanvas = { topic: string; cwd: string; boards: string[] };

/** A canvas a turn opened for you, with the board when the command named one. */
export type CanvasReveal = { topic: string; board?: string };

// a heredoc's text (`python3 - <<'EOF' … EOF`): a script's quotes would swallow the commands after it, and a `wsh` line in
// it is text. The rest of the line it opens on stays
const HEREDOC = /<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1([^\n]*)\n(?:[\s\S]*?\n)??[ \t]*\2(?=\r?\n|$)/g;
const REVEAL_TARGET = /^canvas:([^/\\]+)(?:[/\\](.+))?$/;

/** Pure: the canvas a command opens with `wsh ui reveal canvas:<topic>[/<board>]`, the last one when it opens several, or
 *  null for any other command. */
export function canvasRevealed(command: string): CanvasReveal | null {
    // the check every Bash call of a long transcript pays
    if (!command.includes("canvas:") || !command.includes("reveal")) {
        return null;
    }
    let last: CanvasReveal | null = null;
    for (const words of wshCalls(command.replace(HEREDOC, "$3"))) {
        const m = words[0] === "ui" && words[1] === "reveal" ? REVEAL_TARGET.exec(words[2] ?? "") : null;
        if (m != null) {
            last = m[2]
                ? { topic: m[1], board: /\.dc\.html$/i.test(m[2]) ? m[2] : `${m[2]}.dc.html` }
                : { topic: m[1] };
        }
    }
    return last;
}

/** Pure: the canvas a turn opened last, or null. A call that failed or was refused opened none. */
export function turnReveal(parts: readonly AgentPart[]): CanvasReveal | null {
    let last: CanvasReveal | null = null;
    for (const part of parts) {
        if (part.kind !== "work") {
            continue;
        }
        for (const a of part.work.actions) {
            if (a.detail?.kind === "bash" && succeeded(a)) {
                last = canvasRevealed(a.detail.command ?? a.command ?? a.target) ?? last;
            }
        }
    }
    return last;
}

/** Pure: the canvas a turn drew on, or null when it drew on none. The canvas it opened (`revealed`) is the one: it is what
 *  the agent says is ready, and the boards may be written by a script or a subagent, which no edit of the turn shows. Its
 *  boards are then the ones the turn's edits wrote, else the one the command named, else none (the whole canvas). A turn
 *  that opened none is said to have drawn on the canvas it wrote more boards of (the first one on a tie): one card, not
 *  one per canvas. A file outside `<project>/.superpowers/design/<topic>/project/` (canvas.json itself, a board moved to
 *  `unchosen/`) is no board. Known limit: a turn that wrote some boards by edits and others by a script shows the first. */
export function turnCanvas(
    files: readonly TurnFile[],
    cwd: string | null | undefined,
    revealed: CanvasReveal | null = null
): TurnCanvas | null {
    const byTopic = new Map<string, TurnCanvas>();
    for (const f of files) {
        const abs = turnFileAbs(f.path, cwd);
        const at = abs != null ? parseCanvasPath(abs) : null;
        if (at == null) {
            continue;
        }
        const seen = byTopic.get(at.topic) ?? { topic: at.topic, cwd: at.cwd, boards: [] };
        if (!seen.boards.includes(at.board)) {
            seen.boards.push(at.board);
        }
        byTopic.set(at.topic, seen);
    }
    if (revealed != null) {
        const wrote = byTopic.get(revealed.topic);
        if (wrote != null) {
            return wrote;
        }
        if (cwd != null && cwd !== "") {
            return { topic: revealed.topic, cwd, boards: revealed.board != null ? [revealed.board] : [] };
        }
    }
    let best: TurnCanvas | null = null;
    for (const c of byTopic.values()) {
        if (best == null || c.boards.length > best.boards.length) {
            best = c;
        }
    }
    return best;
}

/** Pure: the boards the card shows, from the canvas's own list (canvas.json, as the poller last read it): the ones the
 *  turn wrote, in canvas.json's order, or all of them when the turn named none. A board canvas.json no longer lists (an option moved to `unchosen/` once picked,
 *  a board deleted) is left out. */
export function peekBoards(boards: readonly CanvasBoard[], named: readonly string[]): CanvasBoard[] {
    if (named.length === 0) {
        return [...boards];
    }
    const want = new Set(named);
    return boards.filter((b) => want.has(b.name));
}

/** Pure: a board as the card's tile and the modal's tab name it: its title as the agent wrote it, else its file name. */
export function peekTitle(b: CanvasBoard): string {
    return b.title?.trim() || b.name.replace(/\.dc\.html$/i, "");
}

/** Pure: the boards as the board modal takes them (chatcanvaspickmodal.tsx): no letters, since nothing is picked here,
 *  and the topic where the quick pick has its question. */
export function peekPick(topic: string, boards: readonly CanvasBoard[]): CanvasPick {
    return { question: topic, rows: boards.map((b) => ({ letter: "", title: peekTitle(b), board: b.name })) };
}
