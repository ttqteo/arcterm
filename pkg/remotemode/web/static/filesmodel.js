// Pure logic of the chat's Changes and Files tabs, with no DOM, so filesmodel.test.js can cover it; agentfiles.js draws
// from it. git's own output is parsed by the desk's code (gitview.js).

import { parseGitChanges, parseUnifiedDiff } from "./gitview.js";
import { failReason } from "./model.js";

/** The tabs under the chat's header, in order. */
export const CHAT_TABS = [
    { key: "chat", label: "Chat" },
    { key: "changes", label: "Changes" },
    { key: "files", label: "Files" },
];

// rows of a diff, and lines of a file, drawn before the reader asks for more
export const DIFF_ROWS = 400;
export const FILE_LINES = 1000;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** A path as its last name and the folder it is in ("" at the top). A nested repository's path keeps its slash. */
export function pathParts(path) {
    const cut = path.replace(/\/$/, "").lastIndexOf("/");
    return { name: path.slice(cut + 1), folder: cut < 0 ? "" : path.slice(0, cut) };
}

// what a row says of a file git gives no plain counts for, or that is not a plain edit
const STATUS_WORDS = { "?": "new", A: "new", D: "deleted", R: "renamed", C: "copied", U: "in conflict" };
const NOTE_WORDS = { bin: "binary", repo: "its own repository", dirty: "submodule", uncounted: "" };

/**
 * The Changes tab from /changes: its line ("main · 3 files not committed") and a row per file. counted is whether the
 * row has line counts to show, opens whether it has a diff.
 */
export function changesView(read) {
    if (!read.isrepo) {
        return { line: "This folder is not a git repository.", rows: [] };
    }
    const files = parseGitChanges(read.statusz ?? "", read.numstat ?? "").files;
    // a checkout on no branch is named HEAD by git
    const branch = read.branch === "HEAD" ? "no branch" : read.branch;
    const count = files.length ? `${plural(files.length, "file", "files")} not committed` : "nothing uncommitted";
    const rows = files.map((f) => {
        const { name, folder } = pathParts(f.path);
        const note = read.nocounts ? "" : NOTE_WORDS[f.note];
        return {
            path: f.path,
            name,
            where: [folder, STATUS_WORDS[f.status], note].filter(Boolean).join(" · "),
            adds: f.adds,
            dels: f.dels,
            counted: !read.nocounts && !f.note,
            opens: f.note !== "repo",
        };
    });
    return { line: [branch, count].filter(Boolean).join(" · "), rows };
}

/**
 * A file's diff from /diff: its hunks, each with the line it starts at and its rows ({ sign, text }), or the note that
 * stands for them.
 */
export function diffView(read) {
    if (read.toolarge) {
        return { note: "This diff is too large to show here.", hunks: [] };
    }
    const file = parseUnifiedDiff(read.patch ?? "")?.[0];
    if (file?.binary) {
        return { note: "Binary file.", hunks: [] };
    }
    const hunks = [];
    for (const line of file?.lines ?? []) {
        if (line.hunk) {
            hunks.push({ line: 0, rows: [] });
            continue;
        }
        const hunk = hunks.at(-1);
        hunk.line ||= line.newNo ?? line.oldNo ?? 0;
        hunk.rows.push({ sign: line.sign, text: line.text });
    }
    return hunks.length ? { note: "", hunks } : { note: "No line changes.", hunks: [] };
}

/** The first max rows of the hunks, and how many are left out. */
export function capHunks(hunks, max) {
    const shown = [];
    let left = max;
    for (const h of hunks) {
        if (left <= 0) {
            break;
        }
        shown.push(h.rows.length <= left ? h : { ...h, rows: h.rows.slice(0, left) });
        left -= h.rows.length;
    }
    const total = hunks.reduce((n, h) => n + h.rows.length, 0);
    return { shown, more: Math.max(0, total - max) };
}

/** The folder a folder or a file is in; "" is the agent's own, which has none above it that the phone reads. */
export const upOf = (path) => pathParts(path).folder;

export const joinPath = (folder, name) => (folder ? `${folder}/${name}` : name);

/** What a folder's list leaves out, or why it is empty; "" when it says it all. */
export function folderNote(read) {
    if (read.missing) {
        return "This folder is no longer there.";
    }
    const empty = !read.folders?.length && !read.files?.length;
    const parts = [];
    if (empty) {
        parts.push("Nothing here.");
    }
    if (read.truncated) {
        parts.push("The list is cut: this folder holds more.");
    }
    if (read.ignored) {
        parts.push(`${plural(read.ignored, "entry git ignores is", "entries git ignores are")} not listed.`);
    }
    return parts.join(" ");
}

const KB = 1024;

export function sizeText(bytes) {
    if (bytes < KB) {
        return plural(bytes, "byte", "bytes");
    }
    return bytes < KB * KB ? `${Math.round(bytes / KB)} KB` : `${(bytes / KB / KB).toFixed(1)} MB`;
}

/** What stands for a file with no text to show, "" for one that has some. */
export function fileNote(read) {
    if (read.missing) {
        return "This file is no longer there.";
    }
    if (read.binary) {
        return `Binary file, ${sizeText(read.size)}.`;
    }
    if (read.toolarge) {
        return `Too large to show here: ${sizeText(read.size)}.`;
    }
    return read.text ? "" : "This file is empty.";
}

/** A text's first max lines (the line end after the last is not a line), and how many are left out. */
export function capLines(text, max) {
    const lines = text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
    return { text: lines.slice(0, max).join("\n"), more: Math.max(0, lines.length - max) };
}

/** Why a read did not come. */
export function readNotice(status, body) {
    if (status === 410) {
        return "The agent is gone, so its folder cannot be read.";
    }
    const reason = failReason(status, (body?.reason ?? body?.error ?? "").trim());
    return `Not loaded: ${reason}${/[.!?]$/.test(reason) ? "" : "."}`;
}
