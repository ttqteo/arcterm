// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Entry of the phone page's code colouring (pkg/remotemode/web/static/highlight.js, built by
// scripts/sync-remote-web.mjs): the desk's own, one array of tokens per line, or null for a language that is shown
// plain. The page loads it when a chat first draws a code block, so a chat with none never pays for it.

import { highlightCode, highlightRows, isPlainLang, langOfPath, type CodeToken } from "./highlight";
import { shellLine } from "./shellhighlight";

const SHELLS = new Set(["bash", "sh", "zsh", "shell", "console"]);

export function codeTokens(code: string, lang: string): CodeToken[][] | null {
    if (SHELLS.has(lang.toLowerCase())) {
        return code.split("\n").map(shellLine);
    }
    return isPlainLang(lang) ? null : highlightCode(code, lang);
}

/** A file's text in the colours its name says, or null for one shown plain. */
export function fileTokens(text: string, path: string): CodeToken[][] | null {
    return codeTokens(text, langOfPath(path));
}

/** A diff hunk's rows ({ sign, text }) in the colours of the file's language, one array of tokens per row. */
export const rowTokens = highlightRows;
