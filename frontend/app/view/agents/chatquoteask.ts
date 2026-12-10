// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Ask privately from Chat's selection menu (chatquotemenu.tsx): the pure part. How wide the floating bar is with Ask
// beside Reply and Copy, and how a selected passage is worded when it is staged as the question's quote
// (sidechatstore.ts setPendingQuote). The way in is the selection menu and the `a` key, and only there: there is no
// button that opens an empty side chat. (chatask.ts is the AskUserQuestion card's view, a different thing.)

// one button's width: its icon and its key hint (↩ `q`, copy `c`, ask `a`)
export const BTN_W = 38;
// the gap between two buttons of the bar
export const BTN_GAP = 2;

/** Pure: the floating bar's width with `buttons` buttons side by side: two (Reply, Copy) in the menu of a council's chat
 *  and the File tab, three where Ask is offered, four in Chat with Add to words. */
export function barWidth(buttons: number): number {
    return buttons <= 0 ? 0 : BTN_W * buttons + BTN_GAP * (buttons - 1);
}

/** Pure: the selection as the side chat's staged passage. Its lines stay as they were (an indent and a line break are
 *  what make a code passage or a list read as one to the model), but a non-breaking space is a space, a CRLF a newline,
 *  the spaces a line ends with are dropped, a run of blank lines is one blank line, and the blank edges are trimmed.
 *  "" for a selection of no words. The pane draws it with its line breaks kept and folds it to three lines with CSS
 *  (sidechatmodel.quoteText); wavesrv cuts it to its own cap (pkg/sidechat MaxQuoteChars). */
export function askQuote(selection: string): string {
    const out: string[] = [];
    for (const line of selection.replace(/\r\n?/g, "\n").replace(/\xa0/g, " ").split("\n")) {
        const kept = line.replace(/\s+$/, "");
        if (kept === "" && out[out.length - 1] === "") {
            continue;
        }
        out.push(kept);
    }
    return out.join("\n").trim();
}
