// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The `[rename]` line a session row's rename box writes to waveapp.log when it closes, so a name the person typed and
// later found gone can be traced: was it sent (wavesrv then logs its SetMetaCommand), cancelled with Escape, the same as
// before, or lost because the box went away under the typing (the row moved, remounted or closed) with no Enter or blur
// to save it. Pure: the box sends the line (rowrename.tsx).

export type RenameOutcome =
    // Enter or blur, and the name changed: renameSession was called
    | "saved"
    // Enter or blur on a name equal to the one the box opened on
    | "unchanged"
    // Escape
    | "cancelled"
    // the box unmounted before Enter, blur or Escape: what was typed is not saved
    | "dropped";

export function renameLogLine(tabId: string, outcome: RenameOutcome, draft: string, initial: string): string {
    const edited = draft !== initial ? ` from=${JSON.stringify(initial)}` : "";
    return `[rename] ${outcome} tab=${tabId.slice(0, 8)} name=${JSON.stringify(draft)}${edited}`;
}
