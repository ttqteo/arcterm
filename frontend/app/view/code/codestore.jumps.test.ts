// frontend/app/view/code/codestore.jumps.test.ts
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// A pending jump carries its path (codePendingJumpAtom), a folder opens in the tree, and the Opening… placeholder
// waits for a slow read. Its own file: these need a stat and a read the test can answer per case, which
// codestore.test.ts's fixed RPC stand-ins do not give.

import { openFileInCode } from "@/app/cockpit/openfilestore";
import { globalStore } from "@/app/store/jotaiStore";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { atom } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { currentEntry, EMPTY_HISTORY } from "./codehistory";
import { codeSearchModeAtom } from "./codesearchstore";
import {
    codeCursorAtom,
    codeExpandedAtom,
    codeFileAtom,
    codeHistoryAtom,
    codeIndexAtom,
    codePendingJumpAtom,
    codePendingLineAtom,
    codeProjectAtom,
    codeViewModeAtom,
    goBack,
    goForward,
    goToLine,
    openInCode,
    openPath,
    setCaretLineReader,
} from "./codestore";

const rpc = vi.hoisted(() => ({
    fileInfo: null as null | ((path: string) => Promise<unknown>),
    fileRead: null as null | ((path: string) => Promise<unknown>),
}));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        FileInfoCommand: (_c: unknown, d: { info: { path: string } }) => rpc.fileInfo(d.info.path),
        FileReadCommand: (_c: unknown, d: { info: { path: string } }) => rpc.fileRead(d.info.path),
        GitListFilesCommand: async () => ({ files: [], isrepo: true }),
        GitChangesCommand: async () => ({ statusz: "", numstat: "" }),
        GitListWorktreesCommand: async () => ({ worktrees: [] }),
    },
}));
vi.mock("@/app/view/agents/projectsstore", async (importOriginal) => {
    const { atom } = await import("jotai");
    return { ...(await importOriginal<object>()), projectsAtom: atom({}) };
});

const PROJECT = { name: "alpha", path: "/repos/alpha" };
// already on Code, so a jump does not move the surface
const model = { surfaceAtom: atom("code") } as unknown as AgentsViewModel;

function textFile(body: string): void {
    rpc.fileInfo = async () => ({ size: body.length, mimetype: "text/plain", modtime: 2 });
    rpc.fileRead = async () => ({ data64: btoa(body) });
}

function seed(paths: string[], open = "src/a.ts"): void {
    globalStore.set(codeProjectAtom, PROJECT);
    globalStore.set(codeIndexAtom, { paths, ignored: [], isRepo: true, truncated: false });
    globalStore.set(codeFileAtom, { kind: "text", path: open, text: "a\n", size: 2, modtime: 1 });
    globalStore.set(codeHistoryAtom, EMPTY_HISTORY);
    globalStore.set(codeExpandedAtom, new Set<string>());
    globalStore.set(codeCursorAtom, null);
    globalStore.set(codePendingJumpAtom, null);
}

beforeEach(() => {
    textFile("x\n");
});

afterEach(() => {
    vi.useRealTimers();
    globalStore.set(codePendingJumpAtom, null);
});

describe("jumps", () => {
    it("openInCode tags the pending jump with its path", async () => {
        seed(["src/a.ts", "src/b.ts"]);
        textFile("b\n");

        await openInCode(model, { projectPath: PROJECT.path, rel: "src/b.ts", line: 9 });

        expect(globalStore.get(codeFileAtom)).toMatchObject({ kind: "text", path: "src/b.ts" });
        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: "src/b.ts", line: 9 });
    });

    it("openInCode carries an anchor", async () => {
        seed(["src/a.ts", "docs/b.md"]);
        textFile("# B\n");

        await openInCode(model, { projectPath: PROJECT.path, rel: "docs/b.md", anchor: "b" });

        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: "docs/b.md", anchor: "b" });
    });

    it("opening another file drops a pending jump for a different path", async () => {
        seed(["src/a.ts", "src/b.ts", "README.md"]);
        globalStore.set(codePendingJumpAtom, { path: "src/b.ts", line: 9 });

        await openPath("src/b.ts");
        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: "src/b.ts", line: 9 });

        await openPath("README.md");
        expect(globalStore.get(codePendingJumpAtom)).toBeNull();
    });

    it("goToLine tags the pending jump with the open file", () => {
        seed(["src/a.ts"]);

        goToLine(152);

        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: "src/a.ts", line: 152 });
    });

    it("a line written to codePendingLineAtom is the open file's, and reads back as a line", () => {
        seed(["src/a.ts"]);

        globalStore.set(codePendingLineAtom, 7);

        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: "src/a.ts", line: 7 });
        expect(globalStore.get(codePendingLineAtom)).toBe(7);
        globalStore.set(codePendingJumpAtom, { path: "src/a.ts", anchor: "x" });
        expect(globalStore.get(codePendingLineAtom)).toBeNull();
        globalStore.set(codePendingLineAtom, null);
        expect(globalStore.get(codePendingJumpAtom)).toBeNull();
    });

    it("a line set before an openPath that passes it lands on the opened file, not the one showing", async () => {
        seed(["src/a.ts", "src/b.ts"]);
        // what Open file does (openfilestore.ts): the line first, then the read
        globalStore.set(codePendingLineAtom, 12);

        await openPath("src/b.ts", { line: 12 });

        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: "src/b.ts", line: 12 });
    });

    it("openPath of a directory reveals the folder and leaves the file and history", async () => {
        seed(["src/a.ts", "docs/x/y.md"]);
        const file = globalStore.get(codeFileAtom);
        const history = globalStore.get(codeHistoryAtom);
        globalStore.set(codeSearchModeAtom, "search");
        const read = vi.fn();
        rpc.fileInfo = async () => ({ isdir: true, mimetype: "directory" });
        rpc.fileRead = read;

        await openPath("docs/x");

        expect(globalStore.get(codeFileAtom)).toBe(file);
        expect(globalStore.get(codeHistoryAtom)).toBe(history);
        expect(read).not.toHaveBeenCalled();
        expect(globalStore.get(codeCursorAtom)).toBe("docs/x");
        expect([...globalStore.get(codeExpandedAtom)]).toEqual(expect.arrayContaining(["docs", "docs/x"]));
        expect(globalStore.get(codeSearchModeAtom)).toBe("files");
    });
});

describe("the Opening… placeholder", () => {
    it("never shows for a quick read: the previous file stays up until the new one lands", async () => {
        seed(["src/a.ts", "src/b.ts"]);
        const seen: string[] = [];
        const unsub = globalStore.sub(codeFileAtom, () => seen.push(globalStore.get(codeFileAtom).kind));

        await openPath("src/b.ts");
        unsub();

        expect(seen).toEqual(["text"]);
        expect(globalStore.get(codeFileAtom)).toMatchObject({ kind: "text", path: "src/b.ts" });
    });

    it("shows for a read slower than its delay", async () => {
        vi.useFakeTimers();
        seed(["src/a.ts", "src/b.ts"]);
        let answer: (v: unknown) => void = () => {};
        rpc.fileInfo = () => new Promise((resolve) => (answer = resolve));

        const opening = openPath("src/b.ts");
        expect(globalStore.get(codeFileAtom)).toMatchObject({ kind: "text", path: "src/a.ts" });
        await vi.advanceTimersByTimeAsync(200);
        expect(globalStore.get(codeFileAtom)).toEqual({ kind: "loading", path: "src/b.ts" });

        answer({ size: 2, mimetype: "text/plain", modtime: 2 });
        await opening;
        expect(globalStore.get(codeFileAtom)).toMatchObject({ kind: "text", path: "src/b.ts" });
    });

    it("belongs to the latest of two opens of one path: the earlier one's answer does not show under it", async () => {
        vi.useFakeTimers();
        seed(["src/a.ts", "src/b.ts"]);
        const answers: ((v: unknown) => void)[] = [];
        rpc.fileInfo = () => new Promise((resolve) => answers.push(resolve));
        rpc.fileRead = async () => ({ data64: btoa("b\n") });
        const seen: string[] = [];
        const unsub = globalStore.sub(codeFileAtom, () => seen.push(globalStore.get(codeFileAtom).kind));

        const first = openPath("src/b.ts");
        const second = openPath("src/b.ts", { pushHistory: false });
        answers[0]({ size: 2, mimetype: "text/plain", modtime: 2 });
        await first;
        await vi.advanceTimersByTimeAsync(200);
        answers[1]({ size: 2, mimetype: "text/plain", modtime: 2 });
        await second;
        unsub();

        // with one token per path, the first showed its text and the second's placeholder then covered it: text, loading, text
        expect(seen).toEqual(["loading", "text"]);
        expect(globalStore.get(codeFileAtom)).toMatchObject({ kind: "text", path: "src/b.ts" });
    });
});

describe("a ledger in Code", () => {
    const LEDGER = ".arc/research.yaml";
    const abs = (rel: string) => `${PROJECT.path}/${rel}`;

    // the editor is mounted, its caret on line 1, whenever the file showing is not the ledger's Preview
    beforeEach(() => {
        // openFileInCode tells a folder from a file by the stat's dir and path
        rpc.fileInfo = async (path) => ({ path, dir: PROJECT.path, size: 2, mimetype: "text/plain", modtime: 2 });
        setCaretLineReader(() => {
            const file = globalStore.get(codeFileAtom);
            const onLedger =
                file.kind !== "none" && file.path === LEDGER && globalStore.get(codeViewModeAtom) === "preview";
            return onLedger ? null : 1;
        });
    });
    afterEach(() => setCaretLineReader(() => null));

    it("comes Back on Ledger after a paper was opened from it at a line", async () => {
        seed([LEDGER, "paper.tex"]);
        await openPath(LEDGER);

        await openFileInCode(model, abs("paper.tex"), false, 12);
        expect(globalStore.get(codeViewModeAtom)).toBe("source");
        await goBack();

        expect(globalStore.get(codeFileAtom)).toMatchObject({ path: LEDGER });
        expect(globalStore.get(codeViewModeAtom)).toBe("preview");
    });

    it("keeps its view while the file opened from it is being read", async () => {
        seed([LEDGER, "paper.tex"]);
        await openPath(LEDGER);
        let answer: (v: unknown) => void;
        rpc.fileRead = () => new Promise((resolve) => (answer = resolve));

        const opening = openFileInCode(model, abs("paper.tex"), false, 12);
        await vi.waitFor(() => expect(answer).toBeDefined());
        expect(globalStore.get(codeViewModeAtom)).toBe("preview");
        answer({ data64: btoa("x\n") });
        await opening;

        expect(globalStore.get(codeViewModeAtom)).toBe("source");
    });

    it("opens in Source when asked for editing", async () => {
        seed([LEDGER]);

        await openFileInCode(model, abs(LEDGER), true);

        expect(globalStore.get(codeViewModeAtom)).toBe("source");
    });

    // codeviewer.tsx's jump effect over a rendered page: a line meant for the file showing is dropped
    function dropJumpsInPreview(): () => void {
        const run = () => {
            const jump = globalStore.get(codePendingJumpAtom);
            const file = globalStore.get(codeFileAtom);
            const shown = file.kind === "text" && jump?.path === file.path;
            if (shown && globalStore.get(codeViewModeAtom) === "preview") {
                globalStore.set(codePendingJumpAtom, null);
            }
        };
        const unsubs = [codePendingJumpAtom, codeFileAtom, codeViewModeAtom].map((a) => globalStore.sub(a, run));
        return () => unsubs.forEach((unsub) => unsub());
    }

    it("keeps the line of an open of the paper already showing in Preview", async () => {
        seed(["paper.html"], "paper.html");
        globalStore.set(codeViewModeAtom, "preview");
        const unsub = dropJumpsInPreview();

        await openFileInCode(model, abs("paper.html"), false, 12);
        unsub();

        expect(globalStore.get(codeViewModeAtom)).toBe("source");
        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: "paper.html", line: 12 });
    });

    it("shows Source for a search hit in the ledger showing as Ledger", async () => {
        seed([LEDGER], LEDGER);
        globalStore.set(codeViewModeAtom, "preview");
        const unsub = dropJumpsInPreview();

        await openInCode(model, { projectPath: PROJECT.path, rel: LEDGER, line: 7 });
        unsub();

        expect(globalStore.get(codeViewModeAtom)).toBe("source");
        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: LEDGER, line: 7 });
    });

    it("comes Back on Ledger after it was opened at a line and switched to Ledger", async () => {
        seed([LEDGER, "paper.tex"]);
        await openPath(LEDGER, { line: 7 });
        globalStore.set(codeViewModeAtom, "preview");

        await openFileInCode(model, abs("paper.tex"), false, 12);
        await goBack();

        expect(globalStore.get(codeViewModeAtom)).toBe("preview");
        expect(globalStore.get(codePendingJumpAtom)).toBeNull();
    });

    it("comes Back in Source at its line when it was left in Source", async () => {
        seed([LEDGER, "paper.tex"]);
        await openPath(LEDGER);
        globalStore.set(codeViewModeAtom, "source");

        await openFileInCode(model, abs("paper.tex"), false, 12);
        await goBack();

        expect(globalStore.get(codeViewModeAtom)).toBe("source");
        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: LEDGER, line: 1 });
    });

    it("walks Back to the ledger's own Ledger entry from a line in it, and Forward to the line", async () => {
        seed([LEDGER]);
        await openPath(LEDGER);
        await openInCode(model, { projectPath: PROJECT.path, rel: LEDGER, line: 7 });
        // the jump leaves the caret on its line
        setCaretLineReader(() => 7);

        await goBack();

        expect(globalStore.get(codeViewModeAtom)).toBe("preview");
        expect(globalStore.get(codePendingJumpAtom)).toBeNull();
        expect(currentEntry(globalStore.get(codeHistoryAtom))).toEqual({ path: LEDGER, line: null });

        await goForward();

        expect(globalStore.get(codeViewModeAtom)).toBe("source");
        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: LEDGER, line: 7 });
    });

    it("comes Forward to a paper opened from it in Source at its line", async () => {
        seed([LEDGER, "paper.html"]);
        await openPath(LEDGER);
        await openFileInCode(model, abs("paper.html"), false, 12);
        // the jump leaves the caret on its line
        setCaretLineReader(() => (globalStore.get(codeViewModeAtom) === "source" ? 12 : null));

        await goBack();
        expect(globalStore.get(codeViewModeAtom)).toBe("preview");
        await goForward();

        expect(globalStore.get(codeViewModeAtom)).toBe("source");
        expect(globalStore.get(codePendingJumpAtom)).toEqual({ path: "paper.html", line: 12 });
    });
});

describe("the view Back and Forward return to", () => {
    const LEDGER = ".arc/research.yaml";

    it.each(["notes.md", "page.html"])("comes Back to %s left in Source after a ledger", async (path) => {
        seed([path, LEDGER]);
        await openPath(path);
        globalStore.set(codeViewModeAtom, "source");

        await openPath(LEDGER);
        expect(globalStore.get(codeViewModeAtom)).toBe("preview");
        await goBack();

        expect(globalStore.get(codeViewModeAtom)).toBe("source");
    });

    it("comes Back in Preview after the next file was switched to Source", async () => {
        seed(["a.md", "b.md"]);
        globalStore.set(codeViewModeAtom, "preview");
        await openPath("a.md");
        await openPath("b.md");
        globalStore.set(codeViewModeAtom, "source");

        await goBack();

        expect(globalStore.get(codeViewModeAtom)).toBe("preview");
    });

    it("leaves the view alone when walking to a file with no Preview", async () => {
        seed(["a.go", "b.md"]);
        globalStore.set(codeViewModeAtom, "preview");
        await openPath("a.go");
        await openPath("b.md");
        globalStore.set(codeViewModeAtom, "source");

        await goBack();

        expect(currentEntry(globalStore.get(codeHistoryAtom))?.view).toBeUndefined();
        expect(globalStore.get(codeViewModeAtom)).toBe("source");
    });

    it("gives an entry whose file never landed no view", async () => {
        seed(["a.md", "b.md"]);
        await openPath("a.md");
        globalStore.set(codeViewModeAtom, "source");
        rpc.fileRead = () => new Promise(() => {});
        void openPath("b.md");
        await vi.waitFor(() => expect(globalStore.get(codeHistoryAtom).stack).toHaveLength(2));
        textFile("x\n");

        await goBack();

        const [, unlanded] = globalStore.get(codeHistoryAtom).stack;
        expect(unlanded.path).toBe("b.md");
        expect(unlanded.view).toBeUndefined();
    });
});
