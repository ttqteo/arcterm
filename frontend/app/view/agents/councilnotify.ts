// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The notice a council gives when it ends (councilnotifysync.tsx draws it): what the toast says, whether the person is
// already looking at the council, and the unread set the Agent tree's dot reads. Pure: no atoms, no rpc.

import { answerLine } from "./notifyevents";

const LIVE = new Set(["running", "awaiting-you"]);
const ENDED_TITLE: Record<string, string> = {
    done: "Council done",
    stopped: "Council stopped",
    failed: "Council failed",
};

/** Pure: what a toast for an ended council says, the one rule for it: the answer, else the first sentence of the
 *  summary's text, else the error (else the feature, so the toast is never empty). A brief row (council.Brief) cuts the
 *  text, so a line past the cut is not found in it: `noticeNeedsWhole` says when to read the whole council instead. */
export function endedBody(council: Council): string {
    const answer = council.summary?.answer?.trim() ?? "";
    return answer || answerLine(council.summary?.text ?? "") || (council.error ?? "").trim() || council.feature.trim();
}

/** Pure: whether the body of a notice for `council` should be read from the whole council, not from this one. True when
 *  there is no answer (a brief row keeps it whole) and there is text (a brief row keeps only its first 1,000 runes, so
 *  the line `endedBody` reads may lie past them). The text is not trimmed: a cut that holds only white space is still a
 *  cut of a text that says more. */
export function noticeNeedsWhole(council: Council): boolean {
    return (council.summary?.answer?.trim() ?? "") === "" && (council.summary?.text ?? "") !== "";
}

/** Pure: the toast a council that just ended gets, or null. Only a council that was running or waiting on you and now
 *  is done, stopped or failed says anything, and not one the person is looking at (`viewing`); `prev` undefined is
 *  the first load, which says nothing. The body is `endedBody`'s. */
export function endedNotice(
    prev: Council | undefined,
    next: Council,
    viewing: boolean
): { title: string; body: string } | null {
    const title = ENDED_TITLE[next.state];
    if (prev == null || title == null || !LIVE.has(prev.state) || viewing) {
        return null;
    }
    return { title, body: endedBody(next) };
}

/** Pure: what a notice does. The toast follows Settings → In-app toasts (`toastsOn`); the unread dot marks the council
 *  whenever there is a notice, whatever that setting says. */
export function noticeRoute(
    notice: { title: string; body: string } | null,
    toastsOn: boolean
): { toast: boolean; unread: boolean } {
    return { toast: notice != null && toastsOn, unread: notice != null };
}

/** Library's side of what is on screen: which tab shows, which view Conversations shows (`conv`: its list, or one session, run,
 *  council or pair at full width) and which council the `council` view has open. */
export interface LibraryShown {
    tab: string;
    conv: string;
    selected: string | null;
}

/** Pure: whether the person is looking at council `id`: the Agent surface shows its Discussion, Summary or Map (`center`,
 *  `view` and `selected` are Agent's centre column), or the Library surface has it open in Conversations' `council` view
 *  (`library`; without it Library shows no council). The state comes in as arguments so this imports no store. */
export function viewingCouncil(
    surface: string,
    center: string,
    view: string,
    selected: string | null,
    id: string,
    library?: LibraryShown
): boolean {
    if (surface === "library") {
        return (
            library != null && library.tab === "conversations" && library.conv === "council" && library.selected === id
        );
    }
    return surface === "agent" && center === "council" && view !== "setup" && selected === id;
}

/** Pure: the unread set with `id` added; the same set when it is already in. */
export function markUnread(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
    return set.has(id) ? set : new Set([...set, id]);
}

/** Pure: the unread set without `id`; the same set when it was not in. */
export function markRead(set: ReadonlySet<string>, id: string): ReadonlySet<string> {
    if (!set.has(id)) {
        return set;
    }
    const out = new Set(set);
    out.delete(id);
    return out;
}
