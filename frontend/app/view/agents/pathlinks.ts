// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// File paths in plain text: what the terminal's path links, the transcript's inline-code links and the File tab
// resolve. Pure: no React, no Wave runtime.

import { findUrls } from "./composerurls";

export interface PathCandidate {
    text: string; // what the link covers, suffix included: "src/a.ts:12:5"
    start: number; // offset of text in the line
    end: number; // exclusive
    path: string; // the path alone: "src/a.ts"
    line?: number;
    col?: number;
}

// a URL is never a path; it is blanked to spaces so offsets hold
const URL_RE = /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi;
// an optional root (a drive, ~, ./, ../ or a separator), then segments of path characters joined by separators; the
// first may be a dot folder (~/.claude/…)
const PATH_RE = /(?:[A-Za-z]:[\\/]|~[\\/]|\.{1,2}[\\/]|[\\/])?\.?[\w@+-][\w.@+-]*(?:[\\/][\w.@+-]+)*/g;
// what may follow a path: :12, :12:5, a range :12-40 (or 12–40) that opens at its first line, (12) or (12,5)
const SUFFIX_RE = /^(?::(\d+)(?::(\d+)|[-–]\d+)?|\((\d+)(?:,\s*(\d+))?\))/;
// a file name's extension: a letter then 1–9 letters or digits, so ".ts" and ".go" but not "e.g" or "0.4s"
const EXT_RE = /\.[A-Za-z][A-Za-z0-9]{1,9}$/;
const SEP_RE = /[\\/]/;
// inline code without a separator or a line is a path only when it names a source file
const INLINE_EXTS = new Set(
    "ts tsx js jsx mjs cjs json md mdx go rs py css scss html yml yaml toml sql sh ps1 txt tex lock mod sum java kt c h cpp cs rb php swift vue svelte".split(
        " "
    )
);

// well-known file names with no extension, case-sensitive so "the makefile" in prose stays prose. A bare one is a
// candidate like a bare name with an extension: it links only once the file is known to exist
const EXTENSIONLESS_NAMES = new Set([
    "Makefile",
    "Dockerfile",
    "Containerfile",
    "Jenkinsfile",
    "Gemfile",
    "Rakefile",
    "Procfile",
    "Vagrantfile",
    "LICENSE",
    "CODEOWNERS",
]);
// Claude Code shortens a long path in the middle with an ellipsis ("…\servic…\QueryTest.java"), and a TUI cuts a long
// line at its end with one ("sed -n 1,9p docs/specs/2026-11-01-c…"), so what touches one names no file
const BEFORE_ELISION_RE = /…[\\/]?$/;
const AFTER_ELISION_RE = /^[\\/]?…/;

// the token at [start, end) runs into an ellipsis, with at most a separator between ("servic…\a.java", "a/…/b", "spe…")
function touchesElision(text: string, start: number, end: number): boolean {
    return (
        BEFORE_ELISION_RE.test(text.slice(Math.max(0, start - 2), start)) ||
        AFTER_ELISION_RE.test(text.slice(end, end + 3))
    );
}

// an agent also elides with three ASCII dots: in the middle as a segment of its own ("media/.../ZaloDownloads/file"),
// in front (".../deep/a.ts", which the pattern reads from its last two dots as "../deep/a.ts") or at the end ("2026-11-0...")
const DOT_SEGMENT_ELISION_RE = /(?:^|[\\/])\.{3,}(?:[\\/]|$)/;

function dotElided(text: string, start: number, match: string): boolean {
    return DOT_SEGMENT_ELISION_RE.test(match) || /\.{3,}$/.test(match) || text[start - 1] === ".";
}

function isPathToken(token: string): boolean {
    if (token.startsWith("-") || !/[A-Za-z]/.test(token)) {
        return false;
    }
    if (SEP_RE.test(token)) {
        return true;
    }
    if (EXTENSIONLESS_NAMES.has(token)) {
        return true;
    }
    // a bare dot name (.gitignore, ".ts files") is more often talk about a kind of file than a path
    return !token.startsWith(".") && EXT_RE.test(token);
}

export function findPathCandidates(line: string): PathCandidate[] {
    const masked = line.replace(URL_RE, (m) => " ".repeat(m.length));
    const out: PathCandidate[] = [];
    for (const m of masked.matchAll(PATH_RE)) {
        const start = m.index ?? 0;
        // a sentence's full stop is not part of the name
        const token = m[0].replace(/\.+$/, "");
        if (token === "" || !isPathToken(token)) {
            continue;
        }
        if (touchesElision(masked, start, start + token.length) || dotElided(masked, start, m[0])) {
            continue;
        }
        const after = token.length === m[0].length ? masked.slice(start + token.length) : "";
        const s = SUFFIX_RE.exec(after);
        const lineNo = s ? Number(s[1] ?? s[3]) : undefined;
        const colStr = s ? (s[2] ?? s[4]) : undefined;
        const end = start + token.length + (s ? s[0].length : 0);
        out.push({
            text: line.slice(start, end),
            start,
            end,
            path: token,
            ...(lineNo != null ? { line: lineNo } : {}),
            ...(colStr != null ? { col: Number(colStr) } : {}),
        });
    }
    return out;
}

/** Pure: what a click on a terminal path link does. The platform's modifier (Ctrl, or Cmd on a Mac) opens it, as a link
 *  always did; with Shift held too it peeks, the terminal Code peek's gesture. Shift alone, or no modifier, does nothing
 *  (a plain click is a selection, and it keeps being one). */
export function linkGesture(
    e: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
    mac: boolean
): "open" | "peek" | null {
    if (!(mac ? e.metaKey : e.ctrlKey)) {
        return null;
    }
    return e.shiftKey ? "peek" : "open";
}

/** A terminal row's text, and whether xterm wrapped the row above into it. */
export interface TermRow {
    text: string;
    wrapped: boolean;
}

/** A cell: a row's index in the rows given, and a column in it. */
export interface RowCell {
    row: number;
    col: number;
}

export interface SpanningPath {
    text: string;
    path: string;
    line?: number;
    col?: number;
    start: RowCell;
    end: RowCell; // exclusive
}

// how short of the right edge a row may stop and still have been cut there: an agent TUI breaks its own lines a cell or
// two inside the width
const EDGE_SLACK = 2;
const PATH_CHAR_RE = /[\w.@+\\/-]/;

// the next row carries on the path the row above stops on: xterm wrapped it, or the row above runs to the edge on a path
// character and the next one, past its indent, opens on one, as an agent TUI breaks a long path and indents the rest
function continues(above: string, next: TermRow, cols: number): boolean {
    if (next.wrapped) {
        return true;
    }
    const lead = next.text.trimStart();
    return (
        above.length >= cols - EDGE_SLACK && PATH_CHAR_RE.test(above.at(-1) ?? "") && PATH_CHAR_RE.test(lead[0] ?? "")
    );
}

/** Pure: the paths that run on from one row into the next, from rows that are consecutive terminal rows `cols` wide.
 *  A path that sits within one row is findPathCandidates' to find, so it is not returned. */
export function findSpanningPaths(rows: readonly TermRow[], cols: number): SpanningPath[] {
    const out: SpanningPath[] = [];
    let i = 0;
    while (i < rows.length) {
        let text = rows[i].text;
        const at: RowCell[] = Array.from({ length: text.length }, (_, col) => ({ row: i, col }));
        let j = i;
        while (j + 1 < rows.length && continues(rows[j].text, rows[j + 1], cols)) {
            j++;
            const next = rows[j];
            // a TUI's own break indents what follows; xterm's wrap carries on from the first cell
            const indent = next.wrapped ? 0 : next.text.length - next.text.trimStart().length;
            text += next.text.slice(indent);
            for (let col = indent; col < next.text.length; col++) {
                at.push({ row: j, col });
            }
        }
        if (j > i) {
            for (const c of findPathCandidates(text)) {
                const first = at[c.start];
                const last = at[c.end - 1];
                if (first.row === last.row) {
                    continue;
                }
                out.push({
                    text: c.text,
                    path: c.path,
                    ...(c.line != null ? { line: c.line } : {}),
                    ...(c.col != null ? { col: c.col } : {}),
                    start: first,
                    end: { row: last.row, col: last.col + 1 },
                });
            }
        }
        i = j + 1;
    }
    return out;
}

/** Pure: the folders `rows` name, nearest to row `at` first (its own, then one above, one below, ...), once each and at
 *  most `max`: a path with a separator, or the folder of one that names a file. A bare file name an agent gives is often
 *  in one it named a line before ("It's in docs/slide/ as Deck.pptx"). */
export function nearbyFolders(rows: readonly string[], at: number, max = 6): string[] {
    const out: string[] = [];
    const order = [at];
    for (let d = 1; d < rows.length; d++) {
        order.push(at - d, at + d);
    }
    for (const i of order) {
        if (i < 0 || i >= rows.length) {
            continue;
        }
        for (const c of findPathCandidates(rows[i])) {
            if (!SEP_RE.test(c.path)) {
                continue;
            }
            const folder = EXT_RE.test(c.path) ? c.path.replace(/[\\/][^\\/]*$/, "") : c.path;
            if (folder !== "" && !out.includes(folder)) {
                out.push(folder);
                if (out.length >= max) {
                    return out;
                }
            }
        }
    }
    return out;
}

/** Pure: a file name with no folder, which nearbyFolders can place. */
export function isBareName(path: string): boolean {
    return !SEP_RE.test(path) && !path.startsWith("~");
}

export function isAbsolutePath(p: string): boolean {
    return /^(?:[A-Za-z]:[\\/]|[\\/])/.test(p);
}

/** Pure: file:///D:/a%20b.pdf → D:/a b.pdf, file:///home/me/n.md → /home/me/n.md; null for another scheme or a bad escape. */
export function fileUriPath(uri: string): string | null {
    if (!uri.toLowerCase().startsWith("file://")) {
        return null;
    }
    try {
        const path = decodeURIComponent(uri.slice("file://".length).replace(/^localhost(?=\/)/i, ""));
        return /^\/[A-Za-z]:\//.test(path) ? path.slice(1) : path;
    } catch {
        return null;
    }
}

// a leading ~ (alone or before a separator) read as `home`; null for ~ with no home given, or another user's ~name
function expandHome(p: string, home: string | null | undefined): string | null {
    if (!p.startsWith("~")) {
        return p;
    }
    if (!home || !(p.length === 1 || SEP_RE.test(p[1]))) {
        return null;
    }
    return home + p.slice(1);
}

// an absolute path with forward slashes and . / .. folded, or null when it cannot be known here
export function resolvePath(cwd: string | null | undefined, path: string, home?: string | null): string | null {
    // a page's address pasted from a browser (`@file:///D:/x/a.html`) names a path too
    const p = expandHome(fileUriPath(path) ?? path, home);
    if (p == null) {
        return null;
    }
    if (cwd != null) {
        cwd = expandHome(cwd, home);
    }
    let joined: string;
    if (isAbsolutePath(p)) {
        joined = p;
    } else if (cwd != null && isAbsolutePath(cwd)) {
        joined = `${cwd}/${p}`;
    } else {
        return null;
    }
    const drive = /^[A-Za-z]:/.exec(joined)?.[0] ?? "";
    const segs: string[] = [];
    for (const seg of joined.slice(drive.length).split(/[\\/]+/)) {
        if (seg === "" || seg === ".") {
            continue;
        }
        if (seg === "..") {
            segs.pop();
            continue;
        }
        segs.push(seg);
    }
    return `${drive}/${segs.join("/")}`;
}

// the "/a/b" a relative path can be the tail of another path by, or null for a path that names no folder-relative tail
// (absolute, from home, or climbing out with "..")
export function knownPathTail(p: string): string | null {
    if (isAbsolutePath(p) || p.startsWith("~")) {
        return null;
    }
    const segs = p.split(/[\\/]+/).filter((s) => s !== "" && s !== ".");
    return segs.length === 0 || segs.includes("..") ? null : `/${segs.join("/")}`;
}

// every different file in `known` (absolute paths) that a relative path names the tail of, by whole segments, in
// order. Several can be one file: a session moved between machines names it by each machine's path
export function knownPathMatches(p: string, known: readonly string[]): string[] {
    const tail = knownPathTail(p);
    if (tail == null) {
        return [];
    }
    const found = new Set<string>();
    for (const k of known) {
        const norm = k.replace(/\\/g, "/");
        if (norm.endsWith(tail)) {
            found.add(norm);
        }
    }
    return [...found];
}

// the one file in `known` (absolute paths) that a relative path names the tail of, by whole segments, or null when none
// or several do. An agent often names a file from the folder it is working in rather than its own cwd
export function matchKnownPath(p: string, known: readonly string[]): string | null {
    const found = knownPathMatches(p, known);
    return found.length === 1 ? found[0] : null;
}

// the one file of a folder's listing (paths relative to `cwd`, as git lists them) that a relative path names the tail
// of, absolute, or null when none or several do. An agent that read a file through a shell command
// (`sed -n 1,40p apps/portal/content/handbook/x.md`) names it by its end, and no tool of its touched it
export function matchListedPath(p: string, cwd: string, files: readonly string[]): string | null {
    const hit = matchKnownPath(
        p,
        files.map((f) => `/${f}`)
    );
    return hit == null ? null : resolvePath(cwd, hit.slice(1));
}

const DRIVE_RE = /^[A-Za-z]:/;

// a Git Bash path (/d/work) as Windows reads it (D:/work), on an agent that runs on Windows; any other path as it is
function windowsForm(dir: string, onWindows: boolean): string {
    const m = onWindows ? /^\/([A-Za-z])(\/.*)?$/.exec(dir) : null;
    return m ? `${m[1].toUpperCase()}:${m[2] ?? "/"}` : dir;
}

// Pure: the folders a shell command cds into, in order, each against the one before it from `base`, absolute. A cd to
// a variable, to ~ or back (`cd -`) names no folder here and ends the walk.
export function commandCdDirs(command: string, base: string | null, onWindows: boolean): string[] {
    const out: string[] = [];
    const re = /(?:^|[;&|(\n])\s*cd\s+(?:"([^"]*)"|'([^']*)'|([^\s;&|)<>]+))/g;
    let at = base;
    for (const m of command.matchAll(re)) {
        const target = m[1] ?? m[2] ?? m[3];
        if (/[$`]/.test(target) || target === "-" || target.startsWith("~")) {
            break;
        }
        const dir = resolvePath(at == null ? null : windowsForm(at, onWindows), windowsForm(target, onWindows));
        if (dir == null) {
            break;
        }
        out.push(dir);
        at = dir;
    }
    return out;
}

// Pure: the other folders an agent's shell has worked in, from its transcript's raw lines, the most recent first, once
// each, without `cwd`. Claude Code writes the shell's cwd on each line, and it moves when a Bash command cds, so a
// relative path the agent names after `cd sub; ls docs/` is under `sub`, not its own cwd. Claude Code puts the shell
// back in its own folder after a command that cds outside it, so the folders a command's `cd`s name count too: after
// `cd /d/thesis/results; ls e.json` the agent names e.json from there. Lines with neither add none.
export function transcriptCwds(lines: readonly string[], cwd: string | null): string[] {
    const keyOf = (dir: string) => dir.replace(/\\/g, "/");
    const seen = new Set<string>();
    if (cwd != null) {
        seen.add(keyOf(windowsForm(cwd, DRIVE_RE.test(cwd))));
    }
    const out: string[] = [];
    const add = (dir: string) => {
        const key = keyOf(dir);
        if (!seen.has(key)) {
            seen.add(key);
            out.push(dir);
        }
    };
    const parse = (quoted: string): string | null => {
        try {
            const v: unknown = JSON.parse(quoted);
            return typeof v === "string" ? v : null;
        } catch {
            return null;
        }
    };
    const cwdRe = /"cwd":("(?:[^"\\]|\\.)*")/;
    const cmdRe = /"command":("(?:[^"\\]|\\.)*")/g;
    for (let i = lines.length - 1; i >= 0; i--) {
        const m = cwdRe.exec(lines[i]);
        const raw = m == null ? null : parse(m[1]);
        const lineCwd = raw != null && raw !== "" && isAbsolutePath(raw) ? raw : null;
        const onWindows = DRIVE_RE.test(cwd ?? "") || DRIVE_RE.test(lineCwd ?? "");
        const cds: string[] = [];
        if (lines[i].includes('"command":')) {
            for (const c of lines[i].matchAll(cmdRe)) {
                const command = parse(c[1]);
                if (command != null) {
                    cds.push(...commandCdDirs(command, lineCwd ?? cwd, onWindows));
                }
            }
        }
        for (let j = cds.length - 1; j >= 0; j--) {
            add(cds[j]);
        }
        if (lineCwd != null) {
            add(windowsForm(lineCwd, onWindows));
        }
    }
    return out;
}

function hasSourceExt(path: string): boolean {
    return INLINE_EXTS.has(/\.([A-Za-z0-9]+)$/.exec(path)?.[1]?.toLowerCase() ?? "");
}

// a site's page written without its scheme ("example.com/contact"): a host on a common web ending, then a path. The
// endings are few, since a folder can carry one too: ".app" is a Mac bundle and ".js" a package's folder. No ":" past
// the port, so a file with a line ("example.com/a.js:12") is not one
const WEB_ADDRESS_RE =
    /^(?:[a-z0-9-]+\.)+(?:com|org|net|io|dev|ai|co|edu|gov|vn|me|xyz|info)(?::\d+)?\/[\w.~%+,;=@&/?#-]*$/i;

// an address with a part to fill in ("https://example.com/{id}", "https://*.example.com") or cut short opens no page
const UNFINISHED_ADDRESS_RE = /[{}*…]|\.{3}/;

// URL.canParse is not in the webview of a Mac before macOS 14
function parsesAsUrl(text: string): boolean {
    try {
        new URL(text);
        return true;
    } catch {
        return false;
    }
}

/** Pure: the web address inline code is, or null: a full http(s) one as written, else one without its scheme as https.
 *  Without a scheme, one ending in a source file's extension stays a path: a site's own repo folder is named by its host
 *  ("me.github.io/index.html"). */
export function inlineWebAddress(code: string): string | null {
    const text = code.trim();
    if (UNFINISHED_ADDRESS_RE.test(text)) {
        return null;
    }
    if (findUrls(text)[0]?.url === text) {
        return parsesAsUrl(text) ? text : null;
    }
    return WEB_ADDRESS_RE.test(text) && !hasSourceExt(text) ? `https://${text}` : null;
}

// inline code that is exactly one path: with a separator, a line, or a source file's extension
export function inlinePathOf(code: string): PathCandidate | null {
    const text = code.trim();
    if (inlineWebAddress(text) != null) {
        return null;
    }
    const all = findPathCandidates(text);
    if (all.length !== 1 || all[0].start !== 0 || all[0].end !== text.length) {
        return null;
    }
    const c = all[0];
    return SEP_RE.test(c.path) || c.line != null || hasSourceExt(c.path) ? c : null;
}
