// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Pure model for the notes: labels, the copied markdown, the editor's one box read as a title and a body, and the
// arm-then-confirm presses. No React, no RPC.

export const NEW_NOTE_KEY = "note:new";
export const NOTE_TITLE_MAX_BYTES = 200; // notestore.maxTitleLen

export function noteKey(id: string): string {
    return `note:${id}`;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function dayMs(day: string): number {
    return Date.parse(`${day}T00:00:00Z`);
}

export function noteDayLabel(day: string, today: string): string {
    const diff = Math.round((dayMs(today) - dayMs(day)) / MS_PER_DAY);
    if (diff === 0) {
        return "today";
    }
    return diff === 1 ? "yesterday" : day;
}

// the note as its file reads
export function noteMarkdown(note: UserNote): string {
    const body = (note.body ?? "").trim();
    return body === "" ? `# ${note.title}\n` : `# ${note.title}\n\n${body}\n`;
}

export interface NoteFields {
    title: string;
    body: string;
}

// The editor is one box: the note's title on its first line, its body under it.
export function noteText(note: { title: string; body?: string }): string {
    const body = (note.body ?? "").trim();
    return body === "" ? note.title : `${note.title}\n${body}`;
}

const HEADING = /^#{1,6}\s+/;
// a first line past the store's title limit is cut to this many characters for the title; the whole line stays in
// the body, so nothing typed is lost
const TITLE_CUT_CHARS = 80;
const TITLE_CUT_BYTES = NOTE_TITLE_MAX_BYTES - 4; // room for the "…"

function cutTitle(line: string): string {
    const enc = new TextEncoder();
    let out = "";
    for (const ch of line) {
        if (out.length >= TITLE_CUT_CHARS || enc.encode(out + ch).length > TITLE_CUT_BYTES) {
            break;
        }
        out += ch;
    }
    return `${out.trimEnd()}…`;
}

// The box's text as the note it saves: its first non-blank line is the title (a markdown heading's #s dropped), the
// rest the body. Null for a box with nothing in it, which saves nothing.
export function parseNoteText(text: string): NoteFields | null {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const at = lines.findIndex((l) => l.trim() !== "");
    if (at < 0) {
        return null;
    }
    const line = lines[at].trim();
    const first = line.replace(HEADING, "").trim() || line;
    const rest = lines
        .slice(at + 1)
        .join("\n")
        .trim();
    if (new TextEncoder().encode(first).length > NOTE_TITLE_MAX_BYTES) {
        return { title: cutTitle(first), body: rest === "" ? first : `${first}\n${rest}` };
    }
    return { title: first, body: rest };
}

// one armed confirmation at a time: a second press of the same key on the same target fires it,
// anything else disarms
export type ArmKey = "del";
export interface Armed {
    key: ArmKey;
    target: string; // a note key
}

export function pressArm(armed: Armed | null, key: ArmKey, target: string): { armed: Armed | null; fire: boolean } {
    if (armed != null && armed.key === key && armed.target === target) {
        return { armed: null, fire: true };
    }
    return { armed: { key, target }, fire: false };
}

// where the selection lands after the note at index i leaves a list of n notes
export function selectionAfterDelete(i: number, n: number): number {
    return Math.max(0, Math.min(i, n - 2));
}
