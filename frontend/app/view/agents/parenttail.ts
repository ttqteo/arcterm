// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The parent transcript window subagentsstore.ts reads Task spawns, background tasks and compactions from. The first
// read takes the tail; every later one asks only for the bytes after the window's end and appends them, keeping the
// last `maxLines`. Re-reading the whole 2000-line tail on every refresh sent 4-5 MB per working agent every few
// seconds into the webview (208 such reads in 25 minutes, near 1 GB of JSON parsed), which held the cockpit's
// WebContent at 1.4 GB on an 8 GB Mac.

import { appendLines, firstWindow, tailWindow, type LoadedWindow, type Reread } from "./railtranscriptmodel";

/** A window held for one transcript path. */
export interface ParentTail {
    path: string;
    win: LoadedWindow;
}

/** Pure: the read to ask for `path`, given what is held. The tail when nothing usable is held (another path, or a
 *  window with no complete line to read on from); otherwise the bytes after its end. */
export function parentTailAsk(
    path: string,
    held: ParentTail | undefined,
    maxLines: number
): CommandGetAgentTranscriptData {
    if (held == null || held.path !== path || held.win.end <= 0) {
        return { path, maxlines: maxLines, tasksdir: true };
    }
    return { path, frombyte: held.win.end, tasksdir: true };
}

/** Pure: the window after `answer`, which answers `asked`, cut to its last `maxLines`; "reread" when an append cannot
 *  join it (the file was replaced or truncated), and the caller asks for the tail again. */
export function parentTailAfter(
    held: ParentTail | undefined,
    asked: CommandGetAgentTranscriptData,
    answer: CommandGetAgentTranscriptRtnData,
    maxLines: number
): LoadedWindow | Reread {
    const lines = answer.lines ?? [];
    if (asked.frombyte == null || held == null) {
        return tailWindow(
            firstWindow({ lines, start: answer.start, total: answer.total, end: answer.end, partial: answer.partial }),
            maxLines
        );
    }
    const next = appendLines(held.win, { lines, end: answer.end, reset: answer.reset });
    return next === "reread" ? next : tailWindow(next, maxLines);
}
