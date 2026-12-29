// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Which `@…` words in a message are file mentions, the one rule the chat box (its pills) and your sent bubble (the same
// pills, drawn back from the text) share. Pure. A mention is an `@` at the start of the text or after whitespace or an
// opening bracket, then a path: `@src/app.ts`, `@D:\x\y.pdf`, `@README.md`, or a quoted `@"C:/My Files/a b.md"`. It
// must look like a path (a separator, or a name ending in an extension), so `@alice` and an email are text; trailing
// punctuation (`,` `.` `)` …) is not part of it. The `@` file picker (launchermention.ts) writes `@<path>` and a space.

import { fileUriPath } from "./pathlinks";

export interface MentionToken {
    /** where the `@` is */
    start: number;
    /** just past the path (past the closing quote of a quoted one) */
    end: number;
    path: string;
}

const LEADING = /[\s([{]/;
const PATH_LIKE = /[\\/]|\.[A-Za-z0-9]{1,8}$/;
const TRAILING_PUNCT = /[.,;:!?)\]}'"]+$/;

/** Pure: the file mentions in `text`, in order. With `caret`, a token the caret is in or at the end of (still being
 *  typed) is left out, and so is one the caret stands in the trailing punctuation of (`@src/app.|`: the extension may
 *  follow); one followed by a space the caret has passed is kept. */
export function mentionTokens(text: string, caret?: number): MentionToken[] {
    const out: MentionToken[] = [];
    for (let i = 0; i < text.length; i++) {
        if (text[i] !== "@" || (i > 0 && !LEADING.test(text[i - 1]))) {
            continue;
        }
        let path: string;
        let end: number;
        // where the word the caret would still be typing ends: past a trailing `.` too, so `@src/app.` with the caret
        // after the `.` is a path whose extension is on its way, not `@src/app` and a full stop
        let typing: number;
        if (text[i + 1] === '"') {
            const close = text.indexOf('"', i + 2);
            if (close < 0) {
                continue;
            }
            path = text.slice(i + 2, close);
            end = close + 1;
            typing = end;
        } else {
            const word = /^\S+/.exec(text.slice(i + 1))?.[0] ?? "";
            path = word.replace(TRAILING_PUNCT, "");
            end = i + 1 + path.length;
            typing = i + 1 + word.length;
        }
        if (path === "" || path.includes("@") || !PATH_LIKE.test(path.replace(/[\\/]+$/, "") || path)) {
            continue;
        }
        if (caret != null && caret > i && caret <= typing) {
            continue;
        }
        out.push({ start: i, end, path });
        i = end - 1;
    }
    return out;
}

/** Pure: whether text right after a mention needs a space in front to stay out of its path: anything but whitespace or
 *  the punctuation a mention ends at would join the path (`@a/b.json` + `đọc` is a mention of `a/b.jsonđọc`). */
export function gapAfterMention(text: string): boolean {
    return text !== "" && !/^\s/.test(text) && !TRAILING_PUNCT.test(text[0]);
}

/** Pure: whether text right before a mention needs a space at its end for the `@` to start one (`đọc@a/b.json` is no
 *  mention). */
export function gapBeforeMention(text: string): boolean {
    return text !== "" && !LEADING.test(text[text.length - 1]);
}

/** Pure: the name a pill shows for a path, its last segment. */
export function mentionBaseName(path: string): string {
    return (
        path
            .replace(/[\\/]+$/, "")
            .split(/[\\/]/)
            .pop() || path
    );
}

/** What a pill shows: `folder` (empty, or ending in its separator) before `name`. */
export interface MentionLabel {
    folder: string;
    name: string;
}

// a path that starts at a root rather than in the agent's folder: `/…`, `~`, `C:…`, `\\server\…`
const ABSOLUTE = /^(?:[\\/]|~(?:[\\/]|$)|[A-Za-z]:)/;
// the folders a pill keeps between its first and its last before it puts `…` there
const FOLDER_KEEP = 3;

// a path with `~` read as `home`, separators as `/`, no trailing one, lower case for a drive path (Windows ignores case)
function comparable(path: string, home: string): string {
    let p = path;
    if (home !== "" && /^~(?:[\\/]|$)/.test(p)) {
        p = home + p.slice(1);
    }
    p = p.replace(/\\/g, "/").replace(/\/+$/, "");
    return /^[A-Za-z]:/.test(p) || p.startsWith("//") ? p.toLowerCase() : p;
}

function within(path: string, root: string): boolean {
    return root !== "" && (path === root || path.startsWith(root + "/"));
}

/** Pure: how a pill labels `path`. A file of the agent's own (a relative path, or one under any of `roots`, its folder
 *  and its project's) is its name alone, as it always was. One outside them is named whole, so `~/Downloads` and the
 *  project's own `Downloads` are told apart: the home folder (`home`, "" while unknown) as `~`, the separators as written,
 *  and a folder deeper than three steps cut to its first and last (`~/…/services/foo.ts`). A file URL is labelled as the
 *  path it names. */
export function mentionLabel(written: string, roots: readonly string[], home: string): MentionLabel {
    const path = fileUriPath(written) ?? written;
    const name = mentionBaseName(path);
    if (!ABSOLUTE.test(path)) {
        return { folder: "", name };
    }
    const abs = comparable(path, home);
    if (roots.some((r) => r !== "" && within(abs, comparable(r, home)))) {
        return { folder: "", name };
    }
    let shown = path.replace(/[\\/]+$/, "");
    if (home !== "" && within(comparable(shown, ""), comparable(home, ""))) {
        shown = "~" + shown.slice(home.replace(/[\\/]+$/, "").length);
    }
    const cut = Math.max(shown.lastIndexOf("/"), shown.lastIndexOf("\\")) + 1;
    if (cut === 0) {
        return { folder: "", name: shown };
    }
    const sep = shown[cut - 1];
    const steps = shown.slice(0, cut - 1).split(/[\\/]/);
    const folder =
        steps.length > FOLDER_KEEP ? `${steps[0]}${sep}…${sep}${steps[steps.length - 1]}${sep}` : shown.slice(0, cut);
    return { folder, name: shown.slice(cut) };
}
