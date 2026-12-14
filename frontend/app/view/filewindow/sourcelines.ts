// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// A file's text as coloured lines for the file window's Source view, which draws them itself where the File tab loads
// Monaco: highlight.js through highlightCode (the grammars Markdown's code blocks use), the grammar picked by the
// file's extension. Past 300 KB colouring is not worth the wait and the lines stay plain.

import { highlightCode, type CodeToken } from "@/app/view/agents/highlight";

// a file longer than this many characters keeps plain lines
const MAX_COLOURED_CHARS = 300 * 1024;
const PLAIN = "text-syntax-ident";

// File names that carry their language in the name rather than an extension (as codeclassify.ts's NAME_LANGUAGES).
const NAME_LANGS: [RegExp, string][] = [
    [/^(?:Makefile|GNUmakefile)$/i, "makefile"],
    [/^(?:Dockerfile|Containerfile)(?:\..+)?$/i, "dockerfile"],
    [/^\.(?:bashrc|bash_profile|bash_aliases|zshrc|zprofile|zshenv|profile|envrc)$/i, "bash"],
    [/^\.env(?:\..+)?$|.\.env$|^\.npmrc$|^\.(?:git|docker|npm|prettier|eslint)ignore$|^CODEOWNERS$/i, "ini"],
];
// Extensions highlight.js has no grammar for but another one reads well: JSON with comments or one value per line.
const EXT_ALIASES: Record<string, string> = {
    jsonc: "json",
    json5: "json",
    jsonl: "json",
    ndjson: "json",
    conf: "ini",
    cfg: "ini",
};
// text with no code in it: its numbers and quotes are not coloured
const PLAIN_EXTS = new Set(["txt", "text", "log", "csv", "tsv"]);

// The highlight.js name or alias for a path, or undefined for plain text. An extension highlight.js does not know
// falls back to highlightCode's lexical pass (strings, numbers, comments), so it is passed on as it is.
function grammarFor(path: string): string | undefined {
    const name = path.split(/[\\/]/).pop() ?? "";
    const byName = NAME_LANGS.find(([re]) => re.test(name));
    if (byName != null) {
        return byName[1];
    }
    const dot = name.lastIndexOf(".");
    // no extension, or a dot-file with nothing after it: a README, a LICENSE
    if (dot <= 0) {
        return undefined;
    }
    const ext = name.slice(dot + 1).toLowerCase();
    return PLAIN_EXTS.has(ext) ? undefined : (EXT_ALIASES[ext] ?? ext);
}

// one token a line, so a long file costs a row each and no more
function plainLines(lines: string[]): CodeToken[][] {
    return lines.map((l) => [{ t: l === "" ? " " : l, cls: PLAIN }]);
}

// One token list per line of `text`, a file's `\r\n` read as `\n`. The empty line after a last newline is no line.
export function sourceLines(text: string, path: string): CodeToken[][] {
    let body = text.replace(/\r\n?/g, "\n");
    if (body.endsWith("\n")) {
        body = body.slice(0, -1);
    }
    const lang = grammarFor(path);
    if (lang == null || body.length > MAX_COLOURED_CHARS) {
        return plainLines(body.split("\n"));
    }
    return highlightCode(body, lang);
}
