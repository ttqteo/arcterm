// The Changes and Files tabs of an agent's chat: what is not committed in the folder it works in, and that folder, one
// level at a time. Read-only, and read only when the reader asks: a tab when it is opened, a folder, a file or a diff
// when it is tapped, and Refresh. Every string from the server goes in as text, never as markup.

import { highlighter, lineNodes, tokenNodes } from "./colour.js";
import {
    capHunks,
    capLines,
    changesView,
    DIFF_ROWS,
    diffView,
    FILE_LINES,
    fileNote,
    folderNote,
    joinPath,
    readNotice,
    upOf,
} from "./filesmodel.js";

const ICON_CHEVRON_RIGHT = '<path d="M9 6l6 6-6 6"></path>';
const ICON_UP = '<path d="M12 19V6M6 11l6-6 6 6"></path>';
const ICON_FOLDER = '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path>';
const ICON_FILE =
    '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"></path><path d="M14 3v5h5"></path>';
const ICON_REFRESH = '<path d="M20 11a8 8 0 1 0-2.3 6.3"></path><path d="M20 5v6h-6"></path>';

const MINUS = "−";

/**
 * The two tabs of one agent. ui carries the page's h and icon, and base is the agent's API path. Returns their panes
 * ({ changes, files }), show(key), called when a pane comes on screen, which reads it, and close().
 */
export function openAgentFiles(base, { h, icon }) {
    let closed = false;
    const changesPane = h("div", { class: "main files", role: "tabpanel", "aria-label": "Changes", hidden: true });
    const filesPane = h("div", { class: "main files", role: "tabpanel", "aria-label": "Files", hidden: true });
    changesPane.dataset.chatPane = "changes";
    filesPane.dataset.chatPane = "files";

    // { data, error }: what the server said, or why it did not. Null once the chat closed.
    async function read(what, params) {
        let res = null;
        let body = null;
        try {
            const query = params ? `?${new URLSearchParams(params)}` : "";
            res = await fetch(`${base}/${what}${query}`, { cache: "no-store", redirect: "manual" });
            body = await res.json().catch(() => null);
        } catch {
            // worded below as not reachable
        }
        if (closed) {
            return null;
        }
        return res?.ok && body ? { data: body, error: "" } : { data: null, error: readNotice(res?.status, body) };
    }

    const note = (text, props) => h("div", { class: "blank-text", ...props }, text);
    const failed = (text) => h("div", { class: "send-error", role: "alert", "data-files-error": true }, text);
    const more = (n, one, many, onclick) =>
        h(
            "button",
            { type: "button", class: "files-more", "data-files-more": true, onclick },
            `Show ${n} more ${n === 1 ? one : many}`
        );

    // the line over a pane's content, with Refresh at its end
    function head(text, busy, onRefresh) {
        return h(
            "div",
            { class: "files-head" },
            h("span", { class: "files-line", "data-files-line": true }, text),
            h(
                "button",
                {
                    type: "button",
                    class: "icon-btn",
                    "aria-label": "Refresh",
                    "data-files-refresh": true,
                    disabled: busy,
                    onclick: onRefresh,
                },
                icon(ICON_REFRESH, 16)
            )
        );
    }

    // ---- Changes ----

    // diffs: path -> { data, error, rows } of a file whose diff was opened; open holds the ones shown
    const ch = { data: null, error: "", busy: false, asked: 0, diffs: new Map(), open: new Set() };

    async function readChanges() {
        const asked = ++ch.asked;
        ch.busy = true;
        drawChanges();
        const got = await read("changes");
        if (!got || asked !== ch.asked) {
            return;
        }
        ch.busy = false;
        ch.error = got.error;
        if (got.data) {
            ch.data = changesView(got.data);
            const listed = new Set(ch.data.rows.map((r) => r.path));
            // a diff read before may be old: the ones shown are read again, the others when they are opened
            ch.open = new Set([...ch.open].filter((path) => listed.has(path)));
            ch.diffs = new Map([...ch.diffs].filter(([path]) => ch.open.has(path)));
            ch.open.forEach(readDiff);
        }
        drawChanges();
    }

    async function readDiff(path) {
        const slot = { rows: DIFF_ROWS, data: null, ...ch.diffs.get(path), error: "" };
        ch.diffs.set(path, slot);
        const got = await read("diff", { path });
        if (!got || ch.diffs.get(path) !== slot) {
            return;
        }
        slot.error = got.error;
        slot.data = got.data ? diffView(got.data) : slot.data;
        drawChanges();
    }

    function toggleDiff(path) {
        if (ch.open.has(path)) {
            ch.open.delete(path);
        } else {
            ch.open.add(path);
            readDiff(path);
        }
        drawChanges();
    }

    function diffNodes(path) {
        const slot = ch.diffs.get(path);
        if (slot?.error) {
            return failed(slot.error);
        }
        if (!slot?.data) {
            return note("Loading the diff…", { role: "status" });
        }
        if (slot.data.note) {
            return note(slot.data.note);
        }
        const { shown, more: left } = capHunks(slot.data.hunks, slot.rows);
        return [
            shown.map((hunk) => [h("div", { class: "diff-at" }, `Line ${hunk.line}`), hunkNode(hunk, path)]),
            left
                ? more(left, "line", "lines", () => {
                      slot.rows = Infinity;
                      drawChanges();
                  })
                : null,
        ];
    }

    // a hunk's rows, plain at once and in the file's colours when the colouring is here
    function hunkNode(hunk, path) {
        const texts = hunk.rows.map((row) => h("span", { class: "diff-text" }, row.text));
        highlighter().then((lib) => {
            lib?.rowTokens(hunk.rows, path).forEach((tokens, i) => texts[i].replaceChildren(...tokenNodes(tokens)));
        });
        return h(
            "div",
            { class: "diff-rows" },
            hunk.rows.map((row, i) =>
                h(
                    "div",
                    { class: "diff-row", "data-sign": row.sign || null },
                    h("span", { class: "diff-sign" }, row.sign === "-" ? MINUS : row.sign),
                    texts[i]
                )
            )
        );
    }

    function changeRow(row) {
        const open = ch.open.has(row.path);
        const inside = [
            h(
                "span",
                { class: "file-text" },
                h("span", { class: "file-name" }, row.name),
                row.where ? h("span", { class: "file-where" }, row.where) : null
            ),
            row.counted
                ? h(
                      "span",
                      { class: "file-counts" },
                      h("span", { class: "adds" }, `+${row.adds}`),
                      " ",
                      h("span", { class: "dels" }, `${MINUS}${row.dels}`)
                  )
                : null,
        ];
        if (!row.opens) {
            return h(
                "div",
                { class: "file-item" },
                h("div", { class: "file-row", "data-change-row": row.path }, inside)
            );
        }
        return h(
            "div",
            { class: "file-item" },
            h(
                "button",
                {
                    type: "button",
                    class: "file-row",
                    "data-change-row": row.path,
                    "aria-expanded": String(open),
                    onclick: () => toggleDiff(row.path),
                },
                inside,
                h("span", { class: "chev", "aria-hidden": "true" }, icon(ICON_CHEVRON_RIGHT, 13))
            ),
            open ? h("div", { class: "file-diff", "data-change-diff": row.path }, diffNodes(row.path)) : null
        );
    }

    function drawChanges() {
        const at = changesPane.scrollTop;
        const rows = ch.data?.rows ?? [];
        const line = ch.data?.line ?? (ch.busy ? "Reading the changes…" : "");
        const parts = [
            head(line, ch.busy, readChanges),
            ch.error ? failed(ch.error) : null,
            rows.length ? h("div", { class: "file-list" }, rows.map(changeRow)) : null,
        ];
        changesPane.replaceChildren(...parts.filter(Boolean));
        changesPane.scrollTop = at;
    }

    // ---- Files ----

    // folders: path -> what was read of it, drawn again on the way up while it is read anew; tops: where each was left
    const fl = { path: "", file: null, error: "", busy: false, asked: 0, folders: new Map(), tops: new Map() };

    async function readFolder() {
        const asked = ++fl.asked;
        const path = fl.path;
        fl.busy = true;
        fl.error = "";
        drawFiles();
        const got = await read("folder", { path });
        if (!got || asked !== fl.asked) {
            return;
        }
        fl.busy = false;
        fl.error = got.error;
        if (got.data) {
            fl.folders.set(path, got.data);
        }
        drawFiles();
    }

    async function readFile() {
        const asked = ++fl.asked;
        const file = fl.file;
        fl.busy = true;
        fl.error = "";
        drawFiles();
        const got = await read("file", { path: file.path });
        if (!got || asked !== fl.asked) {
            return;
        }
        fl.busy = false;
        fl.error = got.error;
        file.data = got.data ?? file.data;
        drawFiles();
    }

    function openFolder(path) {
        fl.tops.set(fl.path, filesPane.scrollTop);
        fl.path = path;
        readFolder();
        filesPane.scrollTop = 0;
    }

    function openFile(path) {
        fl.tops.set(fl.path, filesPane.scrollTop);
        fl.file = { path, data: null, lines: FILE_LINES };
        readFile();
        filesPane.scrollTop = 0;
    }

    // out of a file to its folder, which stands as it was, or out of a folder to the one above, read again
    function goUp() {
        if (fl.file) {
            fl.file = null;
            fl.asked++;
            fl.busy = false;
            fl.error = "";
            drawFiles();
        } else {
            fl.path = upOf(fl.path);
            readFolder();
        }
        filesPane.scrollTop = fl.tops.get(fl.path) ?? 0;
    }

    function entry(name, folder) {
        const path = joinPath(fl.path, name);
        return h(
            "button",
            {
                type: "button",
                class: "file-row",
                "data-folder-row": folder ? path : null,
                "data-file-row": folder ? null : path,
                onclick: () => (folder ? openFolder(path) : openFile(path)),
            },
            h(
                "span",
                { class: folder ? "file-icon folder" : "file-icon", "aria-hidden": "true" },
                icon(folder ? ICON_FOLDER : ICON_FILE, 16, 1.8)
            ),
            h("span", { class: "file-text" }, h("span", { class: "file-name" }, name)),
            folder ? h("span", { class: "chev", "aria-hidden": "true" }, icon(ICON_CHEVRON_RIGHT, 13)) : null
        );
    }

    function upRow() {
        const above = fl.file ? fl.path : upOf(fl.path);
        return h(
            "button",
            { type: "button", class: "file-row", "data-files-up": true, onclick: goUp },
            h("span", { class: "file-icon", "aria-hidden": "true" }, icon(ICON_UP, 16)),
            h(
                "span",
                { class: "file-text" },
                h("span", { class: "file-name" }, "Up"),
                h("span", { class: "file-where" }, above || "The agent's folder")
            )
        );
    }

    function folderNodes() {
        const data = fl.folders.get(fl.path);
        if (!data) {
            return [
                fl.path ? h("div", { class: "file-list" }, upRow()) : null,
                fl.busy ? note("Loading…", { role: "status" }) : null,
            ];
        }
        const rows = [
            fl.path ? upRow() : null,
            ...(data.folders ?? []).map((name) => entry(name, true)),
            ...(data.files ?? []).map((name) => entry(name, false)),
        ].filter(Boolean);
        const said = folderNote(data);
        return [
            rows.length ? h("div", { class: "file-list" }, rows) : null,
            said ? note(said, { "data-folder-note": true }) : null,
        ];
    }

    function fileNodes(file) {
        const up = h("div", { class: "file-list" }, upRow());
        if (!file.data) {
            return [up, fl.busy ? note("Loading…", { role: "status" }) : null];
        }
        const said = fileNote(file.data);
        if (said) {
            return [up, note(said, { "data-file-note": true })];
        }
        const { text, more: left } = capLines(file.data.text, file.lines);
        const pre = h("pre", { class: "reply-code", "data-file-body": file.path }, text);
        highlighter().then((lib) => {
            const lines = lib?.fileTokens(text, file.path);
            if (lines) {
                pre.replaceChildren(...lineNodes(lines));
            }
        });
        const rest = () => {
            file.lines = Infinity;
            drawFiles();
        };
        return [up, h("div", { class: "code" }, pre), left ? more(left, "line", "lines", rest) : null];
    }

    function drawFiles() {
        const at = filesPane.scrollTop;
        const file = fl.file;
        const parts = [
            head(file ? file.path : fl.path || "The agent's folder", fl.busy, file ? readFile : readFolder),
            fl.error ? failed(fl.error) : null,
            ...(file ? fileNodes(file) : folderNodes()),
        ];
        filesPane.replaceChildren(...parts.filter(Boolean));
        filesPane.scrollTop = at;
    }

    return {
        changes: changesPane,
        files: filesPane,
        show(key) {
            if (key === "changes") {
                readChanges();
            } else if (key === "files" && !fl.file) {
                readFolder();
            }
        },
        close() {
            closed = true;
        },
    };
}
