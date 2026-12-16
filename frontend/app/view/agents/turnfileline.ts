// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which files the light line under a finished turn's answer names (chatturnfiles.tsx): "Changed filetabdiff.tsx,
// chatsteps.ts +24 −9 ›". The names are basenames, as many as fit in a line (at most three, at least one), and the files
// past them are the line's "N more"; the totals are the whole turn's. Pure.

import type { TurnFile } from "./chatsteps";

/** The most files the line names, whatever their width. */
export const MAX_NAMED_FILES = 3;

/** The width, in characters, the named files' basenames and the ", " between them may take. */
export const FILE_LINE_CHARS = 48;

function baseName(path: string): string {
    return path.replace(/\\/g, "/").split("/").pop() || path;
}

/**
 * Pure: the files the line names, how many it leaves to "N more", and the lines the whole turn added and removed. Files
 * are named in order while there are fewer than MAX_NAMED_FILES and their basenames, with ", " between, fit in `maxChars`;
 * the first is named even when its name alone is longer.
 */
export function turnFileLine(
    files: readonly TurnFile[],
    maxChars: number = FILE_LINE_CHARS
): { named: TurnFile[]; more: number; adds: number; dels: number } {
    const named: TurnFile[] = [];
    let used = 0;
    for (const file of files) {
        const width = baseName(file.path).length;
        const next = named.length === 0 ? width : used + 2 + width;
        if (named.length >= MAX_NAMED_FILES || (named.length > 0 && next > maxChars)) {
            break;
        }
        named.push(file);
        used = next;
    }
    return {
        named,
        more: files.length - named.length,
        adds: files.reduce((n, f) => n + f.adds, 0),
        dels: files.reduce((n, f) => n + f.dels, 0),
    };
}
