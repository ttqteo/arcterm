// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    activeFile,
    backFromInitiative,
    CHAT_MIN_PX,
    clampWideWidth,
    closeFile,
    closeSummary,
    contextPanel,
    currentFileView,
    FILE_TABS_MAX,
    fileLabel,
    filePinTarget,
    fileRel,
    filesTreeFits,
    filesTreeShown,
    fileTabFolder,
    fileTabLabel,
    fileViews,
    followFile,
    goBack,
    goForward,
    hasStudyTab,
    holdRailWidth,
    keepFile,
    narrowedWidth,
    nextTab,
    openFile,
    openMode,
    openSummary,
    panelFor,
    previewFile,
    quotePath,
    RAIL_APP_DEFAULT_PX,
    RAIL_BORDER_PX,
    RAIL_BRAINSTORM_DEFAULT_PX,
    RAIL_FILES_DEFAULT_PX,
    RAIL_FILES_TREE_PX,
    RAIL_OVERVIEW_PX,
    RAIL_WIDE_DEFAULT_PX,
    RAIL_WIDE_MIN_PX,
    RAIL_WIDTHS,
    railShows,
    railSummaryShown,
    releaseRailHold,
    selectFile,
    selectTab,
    shownTab,
    TREE_STRIP_PX,
    visibleTabs,
    wideTabOf,
    wideWidthMax,
    type RailHas,
    type RailTab,
} from "./agentrailtabs";

const has = (o: Partial<RailHas> = {}): RailHas => ({
    agent: true,
    tree: false,
    transcript: false,
    ask: false,
    council: false,
    brainstorm: false,
    initiative: false,
    decided: false,
    study: false,
    app: false,
    page: false,
    ...o,
});
// the three booleans the older tests pass: a worktree, a transcript, a council
const h = (tree: boolean, transcript: boolean, council = false): RailHas => has({ tree, transcript, council });

const a = { abs: "D:/repo/src/a.ts", root: "D:/repo", line: 4 };
const b = { abs: "D:/repo/src/b.ts", root: "D:/repo" };
const c = { abs: "D:/repo/src/c.ts", root: "D:/repo" };

describe("panelFor", () => {
    it("starts an unseen agent on the default tab, never on Files or Transcript", () => {
        expect(panelFor({}, "x", "overview").tab).toBe("overview");
        expect(panelFor({}, "x", "tree").tab).toBe("overview");
        expect(panelFor({}, "x", "transcript").tab).toBe("overview");
    });

    it("opens Overview for the File tab an earlier build may have stored, and keeps Changes", () => {
        expect(panelFor({}, "x", "file" as RailTab).tab).toBe("overview");
        expect(panelFor({}, "x", "changes").tab).toBe("changes");
    });

    it("keeps the panel an agent already has", () => {
        const p = selectTab(panelFor({}, "x", "overview"), "tree", h(true, false));
        expect(panelFor({ x: p }, "x", "overview")).toBe(p);
    });
});

describe("the tabs", () => {
    it("lists Overview, then Files while there is a worktree or an open file, then Changes", () => {
        const p = panelFor({}, "x", "overview");
        expect(visibleTabs(p, h(false, false))).toEqual(["overview", "changes"]);
        expect(visibleTabs(p, h(true, false))).toEqual(["overview", "tree", "changes"]);
        const withFile = openFile(p, a);
        // a file open is Files' own: no tab of its own, and a subagent's interior (no tree) still reaches it
        expect(visibleTabs(withFile, h(false, false))).toEqual(["overview", "tree", "changes"]);
        expect(visibleTabs(withFile, h(true, false))).toEqual(["overview", "tree", "changes"]);
    });

    it("keeps Files before Transcript, with or without an open file", () => {
        const p = panelFor({}, "x", "overview");
        expect(visibleTabs(p, h(true, true))).toEqual(["overview", "tree", "changes", "transcript"]);
        expect(visibleTabs(p, h(false, true))).toEqual(["overview", "changes", "transcript"]);
        const withFile = openFile(p, a);
        expect(visibleTabs(withFile, h(true, true))).toEqual(["overview", "tree", "changes", "transcript"]);
        expect(visibleTabs(withFile, h(false, true))).toEqual(["overview", "tree", "changes", "transcript"]);
    });

    it("selects Files and remembers the tab it came from", () => {
        const p = selectTab(panelFor({}, "x", "overview"), "tree", h(true, false));
        expect(p).toMatchObject({ tab: "tree", prevTab: "overview" });
    });

    it("does not select Files without a worktree", () => {
        const p = panelFor({}, "x", "overview");
        expect(selectTab(p, "tree", h(false, false))).toBe(p);
    });

    it("selects Transcript with or without a worktree, and remembers the tab it came from", () => {
        const p = selectTab(panelFor({}, "x", "overview"), "changes", h(true, true));
        expect(selectTab(p, "transcript", h(true, true))).toMatchObject({ tab: "transcript", prevTab: "changes" });
        expect(selectTab(p, "transcript", h(false, true))).toMatchObject({ tab: "transcript", prevTab: "changes" });
    });

    it("does not select Transcript while the agent has no transcript", () => {
        const p = panelFor({}, "x", "overview");
        expect(selectTab(p, "transcript", h(true, false))).toBe(p);
        expect(selectTab(p, "transcript", h(false, false))).toBe(p);
    });

    it("draws Overview for a Files tab that has no worktree to list and no file open, and keeps the stored tab", () => {
        const p = selectTab(panelFor({}, "x", "overview"), "tree", h(true, false));
        expect(shownTab(p, h(true, false))).toBe("tree");
        expect(shownTab(p, h(false, false))).toBe("overview");
        expect(p.tab).toBe("tree");
    });

    it("draws Files for a file open with no worktree to list, and Overview again once it closes", () => {
        const p = selectTab(panelFor({}, "x", "overview"), "tree", h(true, false));
        const opened = openFile(p, a);
        expect(shownTab(opened, h(false, false))).toBe("tree");
        expect(shownTab(closeFile(opened), h(false, false))).toBe("overview");
        expect(shownTab(closeFile(opened), h(true, false))).toBe("tree");
    });

    it("draws Overview for a Transcript tab that has no transcript, and keeps the stored tab", () => {
        const p = selectTab(panelFor({}, "x", "overview"), "transcript", h(true, true));
        expect(shownTab(p, h(true, true))).toBe("transcript");
        expect(shownTab(p, h(true, false))).toBe("overview");
        expect(shownTab(p, h(false, true))).toBe("transcript");
        expect(p.tab).toBe("transcript");
    });

    it("leaves Files for Overview when Files has no worktree", () => {
        const p = selectTab(panelFor({}, "x", "overview"), "tree", h(true, false));
        expect(selectTab(p, "overview", h(false, false))).toMatchObject({ tab: "overview", prevTab: "tree" });
    });

    it("leaves Transcript for Overview when the agent has no transcript", () => {
        const p = selectTab(panelFor({}, "x", "overview"), "transcript", h(true, true));
        expect(selectTab(p, "overview", h(true, false))).toMatchObject({ tab: "overview", prevTab: "transcript" });
    });
});

describe("the open files", () => {
    it("opens a file on Files and remembers the tab it came from", () => {
        const p = openFile(panelFor({}, "x", "overview"), a);
        expect(p).toMatchObject({ tab: "tree", prevTab: "overview" });
        expect(activeFile(p)?.current).toEqual(a);
        expect(activeFile(p)?.preview).toBeUndefined();
        expect(visibleTabs(p, h(false, false))).toEqual(["overview", "tree", "changes"]);
    });

    it("opens a file from Files and stays on Files when it closes", () => {
        const onTree = selectTab(panelFor({}, "x", "overview"), "tree", h(true, false));
        const opened = openFile(onTree, a);
        expect(opened).toMatchObject({ tab: "tree", prevTab: "overview" });
        expect(closeFile(opened).tab).toBe("tree");
    });

    it("opens each file in a tab of its own, the new one on show", () => {
        const p = openFile(openFile(panelFor({}, "x", "overview"), a), b);
        expect(p.files.map((f) => f.current)).toEqual([a, b]);
        expect(activeFile(p)?.current).toEqual(b);
        expect(p.files.map((f) => f.back)).toEqual([[], []]);
        expect(new Set(p.files.map((f) => f.id)).size).toBe(2);
    });

    it("brings back the tab a file is already open in, at the new line, without a second tab", () => {
        const p = openFile(openFile(openFile(panelFor({}, "x", "overview"), a), b), {
            ...a,
            abs: "d:\\repo\\src\\a.ts",
            line: 9,
        });
        expect(p.files).toHaveLength(2);
        expect(p.active).toBe(0);
        expect(activeFile(p)?.current?.line).toBe(9);
        expect(activeFile(p)?.back).toEqual([]);
    });

    it("closes the oldest tab past the cap", () => {
        let p = panelFor({}, "x", "overview");
        for (let i = 0; i <= FILE_TABS_MAX; i++) {
            p = openFile(p, { abs: `D:/repo/${i}.ts`, root: "D:/repo" });
        }
        expect(p.files).toHaveLength(FILE_TABS_MAX);
        expect(p.files[0].current?.abs).toBe("D:/repo/1.ts");
        expect(activeFile(p)?.current?.abs).toBe(`D:/repo/${FILE_TABS_MAX}.ts`);
    });

    it("follows a link in the same tab, with Back and Forward there only", () => {
        let p = followFile(openFile(openFile(panelFor({}, "x", "overview"), c), a), b);
        expect(p.files.map((f) => f.current)).toEqual([c, b]);
        expect(activeFile(p)?.back).toEqual([a]);
        p = goBack(p);
        expect(activeFile(p)?.current).toEqual(a);
        expect(activeFile(p)?.forward).toEqual([b]);
        expect(p.files[0]).toEqual({ id: p.files[0].id, back: [], current: c, forward: [] });
        p = goForward(p);
        expect(activeFile(p)?.current).toEqual(b);
        expect(activeFile(followFile(goBack(p), b))?.forward).toEqual([]);
    });

    it("follows a link to a file another tab shows by bringing that tab forward", () => {
        const p = followFile(openFile(openFile(panelFor({}, "x", "overview"), b), a), b);
        expect(p.files).toHaveLength(2);
        expect(p.active).toBe(0);
        expect(p.files[1].back).toEqual([]);
    });

    it("follows a link into a new tab when no file is open", () => {
        const p = followFile(panelFor({}, "x", "overview"), a);
        expect(p.files.map((f) => f.current)).toEqual([a]);
        expect(p.tab).toBe("tree");
        expect(p.files[0].preview).toBeUndefined();
    });

    it("moves to a new line in the same file without a Back entry", () => {
        const p = followFile(openFile(panelFor({}, "x", "overview"), a), { ...a, abs: "d:\\repo\\src\\a.ts", line: 9 });
        expect(activeFile(p)?.back).toEqual([]);
        expect(activeFile(p)?.current?.line).toBe(9);
    });

    it("opens a file from Transcript on Files, and closing it leaves the panel on Files", () => {
        const onTranscript = selectTab(panelFor({}, "x", "overview"), "transcript", h(true, true));
        const opened = openFile(onTranscript, a);
        expect(opened).toMatchObject({ tab: "tree", prevTab: "transcript" });
        expect(closeFile(opened).tab).toBe("tree");
    });

    it("selects another file's tab and puts the panel on Files", () => {
        const onTree = selectTab(panelFor({}, "x", "overview"), "tree", h(true, false));
        const p = openFile(openFile(onTree, a), b);
        const back = selectFile(p, p.files[0].id);
        expect(back).toMatchObject({ tab: "tree", prevTab: "overview", active: 0 });
        expect(selectFile(back, back.files[0].id)).toBe(back);
        expect(selectFile(back, 999)).toBe(back);
        const fromOverview = selectFile(selectTab(p, "overview", h(true, false)), p.files[0].id);
        expect(fromOverview).toMatchObject({ tab: "tree", prevTab: "overview", active: 0 });
    });

    it("closing the tab on show hands Files to its right neighbour, else its left", () => {
        const p = openFile(openFile(openFile(panelFor({}, "x", "overview"), a), b), c);
        const middle = selectFile(p, p.files[1].id);
        expect(activeFile(closeFile(middle))?.current).toEqual(c);
        expect(activeFile(closeFile(p))?.current).toEqual(b);
        expect(closeFile(p).tab).toBe("tree");
    });

    it("closing another tab keeps the file on show", () => {
        const p = openFile(openFile(openFile(panelFor({}, "x", "overview"), a), b), c);
        const closed = closeFile(p, p.files[0].id);
        expect(closed.files.map((f) => f.current)).toEqual([b, c]);
        expect(activeFile(closed)?.current).toEqual(c);
        expect(closeFile(p, 999)).toBe(p);
    });

    it("closing the last file keeps the stored tab on Files, whatever tab it was opened from", () => {
        const p = closeFile(openFile(panelFor({}, "x", "overview"), a));
        expect(p.tab).toBe("tree");
        expect(p.files).toEqual([]);
        expect(activeFile(p)).toBeNull();
        // an owner with a tree is still on Files, with its empty state; one with none falls back to Overview
        expect(shownTab(p, h(true, false))).toBe("tree");
        expect(shownTab(p, h(false, false))).toBe("overview");
        expect(visibleTabs(p, h(false, false))).toEqual(["overview", "changes"]);
        const fromTranscript = closeFile(
            openFile(selectTab(panelFor({}, "x", "overview"), "transcript", h(true, true)), a)
        );
        expect(fromTranscript.tab).toBe("tree");
    });

    it("closing a file never changes the stored tab", () => {
        const two = openFile(openFile(panelFor({}, "x", "overview"), a), b);
        const away = selectTab(two, "changes", h(true, false));
        expect(closeFile(away, away.files[0].id).tab).toBe("changes");
        expect(closeFile(closeFile(away, away.files[0].id), away.files[1].id).tab).toBe("changes");
    });

    it("has no Files tab to select while no file is open and no worktree", () => {
        const p = panelFor({}, "x", "overview");
        expect(selectTab(p, "tree", h(false, false))).toBe(p);
        expect(selectTab(p, "tree", h(false, true))).toBe(p);
    });

    it("names the tab by the title it was opened with, else by the file name", () => {
        const log = { abs: "C:/tmp/tasks/bwwscwi9k.output", root: null, live: true };
        expect(fileTabLabel(log)).toBe("bwwscwi9k.output");
        expect(fileTabLabel({ ...log, title: ":8100 uvicorn app.main:app" })).toBe(":8100 uvicorn app.main:app");
    });

    it("gives the ⌄ menu a file's folder, none at the root and none for a titled file", () => {
        expect(fileTabFolder(a)).toBe("src");
        expect(fileTabFolder({ abs: "D:/repo/evolab/scripts/run.py", root: "D:/repo" })).toBe("evolab/scripts");
        expect(fileTabFolder({ abs: "C:/elsewhere/x.go", root: "D:/repo" })).toBe("C:/elsewhere");
        expect(fileTabFolder({ abs: "D:/repo/AGENTS.md", root: "D:/repo" })).toBeNull();
        expect(fileTabFolder({ abs: "C:/tmp/tasks/b.output", root: null, title: ":8100 uvicorn" })).toBeNull();
    });

    it("labels a file by its path under the root, else by its absolute path", () => {
        expect(fileLabel(a)).toEqual({ dir: "src/", name: "a.ts" });
        expect(fileLabel({ abs: "C:/elsewhere/x.go", root: "D:/repo" })).toEqual({
            dir: "C:/elsewhere/",
            name: "x.go",
        });
    });

    it("names a file at the root by its name alone, so the File tab's header is never empty", () => {
        expect(fileLabel({ abs: "D:/repo/AGENTS.md", root: "D:/repo" })).toEqual({ dir: "", name: "AGENTS.md" });
    });

    it("gives the path to copy relative to the root, and none for a file outside it or with no root", () => {
        expect(fileRel(a)).toBe("src/a.ts");
        expect(fileRel({ abs: "C:/elsewhere/x.go", root: "D:/repo" })).toBeNull();
        expect(fileRel({ abs: "C:/tmp/tasks/x.output", root: null })).toBeNull();
    });
});

describe("filePinTarget", () => {
    it("pins under the agent's folder first, so the pin lists in its Files tab", () => {
        expect(filePinTarget({ abs: "D:/repo/sub/x.md", root: "D:/repo/sub" }, "D:/repo")).toEqual({
            folder: "D:/repo",
            rel: "sub/x.md",
        });
    });

    it("falls back to the folder the file was opened against", () => {
        expect(filePinTarget(a, "D:/other")).toEqual({ folder: "D:/repo", rel: "src/a.ts" });
        expect(filePinTarget(a, null)).toEqual({ folder: "D:/repo", rel: "src/a.ts" });
    });

    it("has nowhere to pin a file under neither, or a background task's output", () => {
        expect(filePinTarget({ abs: "C:/elsewhere/x.go", root: "D:/repo" }, "D:/repo")).toBeNull();
        expect(filePinTarget({ abs: "D:/repo/out.log", root: "D:/repo", live: true }, "D:/repo")).toBeNull();
    });
});

describe("quotePath", () => {
    it("names the file relative to the agent's folder first, then to the folder it was opened against", () => {
        expect(quotePath({ abs: "D:/repo/sub/x.md", root: "D:/repo/sub" }, "D:/repo")).toBe("sub/x.md");
        expect(quotePath({ abs: "D:\\repo\\src\\a.ts", root: "D:\\repo" }, "D:/other")).toBe("src/a.ts");
    });

    it("names a file under neither, or a background task's output, by its path with / separators", () => {
        expect(quotePath({ abs: "C:\\elsewhere\\x.go", root: "D:/repo" }, "D:/repo")).toBe("C:/elsewhere/x.go");
        expect(quotePath({ abs: "D:/repo/out.log", root: "D:/repo", live: true }, "D:/repo")).toBe("out.log");
    });
});

describe("the preview tab", () => {
    const base = panelFor({}, "x", "overview");
    const preview = (p: ReturnType<typeof panelFor>) => p.files.filter((f) => f.preview === true);

    it("opens a file from the tree as a preview tab, on Files, at the end of the row", () => {
        const p = previewFile(openFile(base, a), b);
        expect(p.files.map((f) => f.current)).toEqual([a, b]);
        expect(p.files.map((f) => f.preview === true)).toEqual([false, true]);
        expect(p).toMatchObject({ tab: "tree", active: 1 });
        expect(activeFile(p)?.back).toEqual([]);
    });

    it("replaces the preview tab's file in place, clearing its Back and Forward", () => {
        const first = previewFile(openFile(base, a), b);
        const id = first.files[1].id;
        // give the preview tab a Back and Forward entry, as a followed link would not (it makes the tab real)
        const withHistory = {
            ...first,
            files: first.files.map((f) => (f.id === id ? { ...f, back: [a], forward: [c] } : f)),
        };
        const next = previewFile(withHistory, c);
        expect(next.files).toHaveLength(2);
        expect(next.files[1]).toEqual({ id, back: [], current: c, forward: [], preview: true });
        expect(next.active).toBe(1);
        // the preview tab keeps its place when another tab opened after it
        const moved = previewFile(openFile(first, { abs: "D:/repo/src/d.ts", root: "D:/repo" }), c);
        expect(moved.files.map((f) => f.current?.abs)).toEqual([a.abs, c.abs, "D:/repo/src/d.ts"]);
        expect(moved.files[1]).toMatchObject({ id, preview: true });
        expect(moved.active).toBe(1);
    });

    it("brings forward a tab already showing the file, as it is", () => {
        const withReal = previewFile(openFile(openFile(base, a), b), c);
        const real = previewFile(withReal, { ...a, line: 99 });
        expect(real.files).toEqual(withReal.files);
        expect(real.active).toBe(0);
        // a real tab stays real; a preview tab stays a preview
        expect(real.files[0].preview).toBeUndefined();
        const again = previewFile(real, { abs: "d:\\repo\\src\\c.ts", root: "D:/repo" });
        expect(again.files).toEqual(withReal.files);
        expect(again.active).toBe(2);
        expect(again.files[2].preview).toBe(true);
    });

    it("gives a tab already showing a ledger the new ref, so the click is a new open", () => {
        const ledger = { abs: "D:/repo/.arc/research.yaml", root: "D:/repo" };
        const opened = followFile(openFile(base, { ...ledger, line: 3 }), a);
        const p = openFile(goBack(opened), b);
        const next = previewFile(p, ledger);
        expect(next.files[0]).toEqual({ ...p.files[0], current: ledger });
        expect(next.files[0].current).toBe(ledger);
        expect(next.active).toBe(0);
        // a preview tab stays a preview
        const preview = previewFile(previewFile(base, ledger), { ...ledger });
        expect(preview.files).toHaveLength(1);
        expect(preview.files[0].preview).toBe(true);
    });

    it("keeps a preview tab as a real one, and does nothing to a real tab", () => {
        const p = previewFile(base, a);
        const id = p.files[0].id;
        const kept = keepFile(p, id);
        expect(kept.files[0].preview).toBeUndefined();
        expect(kept.files[0]).toEqual({ id, back: [], current: a, forward: [] });
        expect(keepFile(kept, id)).toBe(kept);
        expect(keepFile(p, 999)).toBe(p);
        // the next tree click opens a new preview tab beside the kept one
        const next = previewFile(kept, b);
        expect(next.files).toHaveLength(2);
        expect(preview(next).map((f) => f.current)).toEqual([b]);
    });

    it("turns real when the same file is opened from Chat or Changes, line and all", () => {
        const p = openFile(previewFile(base, a), { ...a, line: 12 });
        expect(p.files).toHaveLength(1);
        expect(p.files[0].preview).toBeUndefined();
        expect(p.files[0].current?.line).toBe(12);
    });

    it("leaves a preview tab beside a real open of another file", () => {
        const p = openFile(previewFile(base, a), b);
        expect(p.files.map((f) => f.current)).toEqual([a, b]);
        expect(p.files.map((f) => f.preview === true)).toEqual([true, false]);
        expect(p.active).toBe(1);
        // the next tree click replaces that preview tab, not the real one
        const next = previewFile(p, c);
        expect(next.files.map((f) => f.current)).toEqual([c, b]);
        expect(next.files[0].preview).toBe(true);
    });

    it("counts toward the file limit: the oldest tab closes past it", () => {
        let p = base;
        for (let i = 0; i < FILE_TABS_MAX - 1; i++) {
            p = openFile(p, { abs: `D:/repo/${i}.ts`, root: "D:/repo" });
        }
        p = previewFile(p, { abs: "D:/repo/p.ts", root: "D:/repo" });
        expect(p.files).toHaveLength(FILE_TABS_MAX);
        expect(preview(p)).toHaveLength(1);
        // one more real open closes the oldest tab; the preview tab is one of the five
        p = openFile(p, { abs: "D:/repo/z.ts", root: "D:/repo" });
        expect(p.files).toHaveLength(FILE_TABS_MAX);
        expect(p.files[0].current?.abs).toBe("D:/repo/1.ts");
        expect(preview(p)).toHaveLength(1);
        expect(activeFile(p)?.current?.abs).toBe("D:/repo/z.ts");
    });

    it("opens a new preview tab past the limit by closing the oldest tab", () => {
        let full = base;
        for (let i = 0; i < FILE_TABS_MAX; i++) {
            full = openFile(full, { abs: `D:/repo/r${i}.ts`, root: "D:/repo" });
        }
        expect(preview(full)).toHaveLength(0);
        const added = previewFile(full, { abs: "D:/repo/w.ts", root: "D:/repo" });
        expect(added.files).toHaveLength(FILE_TABS_MAX);
        expect(added.files[FILE_TABS_MAX - 1]).toMatchObject({ preview: true });
        expect(added.files[0].current?.abs).toBe(full.files[1].current?.abs);
        expect(added.active).toBe(FILE_TABS_MAX - 1);
    });

    it("turns real when a link is followed from it, with Back", () => {
        const p = followFile(previewFile(base, a), b);
        expect(p.files).toHaveLength(1);
        expect(p.files[0].preview).toBeUndefined();
        expect(p.files[0].current).toEqual(b);
        expect(p.files[0].back).toEqual([a]);
        expect(p.tab).toBe("tree");
        // a followed link to a line of the same file also keeps the tab
        const sameFile = followFile(previewFile(base, a), { ...a, line: 7 });
        expect(sameFile.files[0].preview).toBeUndefined();
        expect(sameFile.files[0].back).toEqual([]);
    });

    it("follows a link to a file another tab shows by bringing that tab forward, the preview tab left as it was", () => {
        const p = followFile(previewFile(openFile(base, b), a), b);
        expect(p.files).toHaveLength(2);
        expect(p.active).toBe(0);
        expect(p.files.map((f) => f.preview === true)).toEqual([false, true]);
        // a preview tab another tab's link points at turns real, as an open from Chat does
        const toPreview = followFile(openFile(previewFile(base, a), b), a);
        expect(toPreview.active).toBe(0);
        expect(toPreview.files[0].preview).toBeUndefined();
    });

    it("selects a preview tab like any other", () => {
        const two = previewFile(openFile(base, a), b);
        const p = selectFile(selectFile(two, two.files[0].id), two.files[1].id);
        expect(p).toMatchObject({ tab: "tree", active: 1 });
        expect(preview(p)).toHaveLength(1);
    });
});

describe("widths", () => {
    it("leaves Chat its 420px min-width beside the nav, the tree and the panel", () => {
        expect(CHAT_MIN_PX).toBe(420);
        expect(wideWidthMax(1920, 78)).toBe(1920 - 78 - 280 - 420);
        expect(wideWidthMax(1000, 78)).toBe(RAIL_WIDE_MIN_PX);
    });

    it("counts a folded tree as its strip only", () => {
        expect(wideWidthMax(1680, 78, TREE_STRIP_PX)).toBe(1680 - 78 - 20 - 420);
    });

    it("clamps a dragged width between the minimum and the maximum", () => {
        expect(clampWideWidth(200, 900)).toBe(RAIL_WIDE_MIN_PX);
        expect(clampWideWidth(2000, 900)).toBe(900);
        expect(clampWideWidth(Number.NaN, 900)).toBe(RAIL_WIDE_DEFAULT_PX);
    });

    it("narrows a tab dragged past its default to it, and leaves a narrower one", () => {
        expect(narrowedWidth(900, "wide")).toBe(RAIL_WIDE_DEFAULT_PX);
        expect(narrowedWidth(900, "files")).toBe(RAIL_FILES_DEFAULT_PX);
        expect(narrowedWidth(400, "wide")).toBe(400);
    });

    it("gives Transcript the shared wide minimum and default", () => {
        expect(clampWideWidth(200, 900, "transcript")).toBe(RAIL_WIDE_MIN_PX);
        expect(clampWideWidth(2000, 900, "transcript")).toBe(900);
        expect(clampWideWidth(Number.NaN, 900, "transcript")).toBe(RAIL_WIDE_DEFAULT_PX);
        expect(clampWideWidth(Number.NaN, 300, "transcript")).toBe(RAIL_WIDE_MIN_PX);
        expect(clampWideWidth(700, 900, "transcript")).toBe(clampWideWidth(700, 900, "wide"));
        expect(RAIL_WIDTHS.transcript).toEqual(RAIL_WIDTHS.wide);
    });

    it("gives Files a width of its own: 780px by default, 360px at least, the tree strip 250px", () => {
        expect(RAIL_FILES_DEFAULT_PX).toBe(780);
        expect(RAIL_FILES_TREE_PX).toBe(250);
        expect(RAIL_WIDTHS.files).toEqual({ min: RAIL_WIDE_MIN_PX, def: RAIL_FILES_DEFAULT_PX });
        expect(clampWideWidth(Number.NaN, 1200, "files")).toBe(780);
        expect(clampWideWidth(200, 1200, "files")).toBe(RAIL_WIDE_MIN_PX);
        expect(clampWideWidth(2000, 1200, "files")).toBe(1200);
        // the default gives way to a narrow window, so Chat keeps its min-width
        expect(clampWideWidth(Number.NaN, 600, "files")).toBe(600);
        expect(clampWideWidth(Number.NaN, 300, "files")).toBe(RAIL_WIDE_MIN_PX);
        expect(RAIL_WIDTHS.files.def).not.toBe(RAIL_WIDTHS.wide.def);
    });

    it("gives Brainstorm its own default of 600px and File's minimum", () => {
        expect(RAIL_BRAINSTORM_DEFAULT_PX).toBe(600);
        expect(RAIL_WIDTHS.brainstorm).toEqual({ min: RAIL_WIDE_MIN_PX, def: RAIL_BRAINSTORM_DEFAULT_PX });
        expect(clampWideWidth(Number.NaN, 900, "brainstorm")).toBe(600);
        expect(clampWideWidth(200, 900, "brainstorm")).toBe(RAIL_WIDE_MIN_PX);
        expect(clampWideWidth(2000, 900, "brainstorm")).toBe(900);
        // the default gives way to a narrow window, so Chat keeps its min-width
        expect(clampWideWidth(Number.NaN, 500, "brainstorm")).toBe(500);
        expect(clampWideWidth(Number.NaN, 300, "brainstorm")).toBe(RAIL_WIDE_MIN_PX);
    });

    it("widens Files, Transcript, Council, Ask, Summary and Changes with a dragged width, and keeps the rest at Overview's", () => {
        expect(wideTabOf("tree")).toBe("files");
        expect(wideTabOf("transcript")).toBe("transcript");
        expect(wideTabOf("brainstorm")).toBe("brainstorm");
        expect(wideTabOf("council")).toBe("wide");
        expect(wideTabOf("ask")).toBe("wide");
        expect(wideTabOf("summary")).toBe("wide");
        expect(wideTabOf("changes")).toBe("wide");
        expect(wideTabOf("overview")).toBeNull();
    });
});

describe("filesTreeFits and filesTreeShown", () => {
    it("fits the tree while the file keeps its 360px inside the panel's 1px border: 611px and up", () => {
        expect(RAIL_BORDER_PX).toBe(1);
        expect(filesTreeFits(611)).toBe(true);
        expect(filesTreeFits(610)).toBe(false);
        expect(filesTreeFits(RAIL_FILES_DEFAULT_PX)).toBe(true);
        expect(filesTreeFits(RAIL_WIDE_MIN_PX + RAIL_FILES_TREE_PX + RAIL_BORDER_PX)).toBe(true);
        expect(filesTreeFits(RAIL_WIDE_MIN_PX + RAIL_FILES_TREE_PX)).toBe(false);
    });

    it("shows the tree beside an open file while the switch is on and the panel has room", () => {
        const base = { tree: true, fileOpen: true, on: true, width: 611 };
        expect(filesTreeShown(base)).toBe(true);
        expect(filesTreeShown({ ...base, width: 610 })).toBe(false);
        expect(filesTreeShown({ ...base, on: false })).toBe(false);
    });

    it("shows the tree with no file open, whatever the switch and the width say", () => {
        expect(filesTreeShown({ tree: true, fileOpen: false, on: false, width: 300 })).toBe(true);
        expect(filesTreeShown({ tree: true, fileOpen: false, on: true, width: 610 })).toBe(true);
    });

    it("never shows a tree there is none of", () => {
        expect(filesTreeShown({ tree: false, fileOpen: false, on: true, width: 780 })).toBe(false);
        expect(filesTreeShown({ tree: false, fileOpen: true, on: true, width: 780 })).toBe(false);
    });
});

describe("holdRailWidth", () => {
    const max = 1200;
    // the open panel on agent "a": each step is one render, given the shown tab and its own width
    const walk = (steps: { tab: RailTab; own: number; owner?: string; open?: boolean; max?: number }[]) => {
        let held: ReturnType<typeof holdRailWidth> = null;
        return steps.map((s) => {
            held = holdRailWidth(held, { owner: s.owner ?? "a", open: s.open ?? true, max: s.max ?? max, ...s });
            return held?.width ?? null;
        });
    };

    it("opens at the tab's own width", () => {
        expect(walk([{ tab: "overview", own: RAIL_OVERVIEW_PX }])).toEqual([RAIL_OVERVIEW_PX]);
        expect(walk([{ tab: "tree", own: 840 }])).toEqual([840]);
    });

    it("keeps the wider width when a fixed tab opens from a wide one", () => {
        expect(
            walk([
                { tab: "tree", own: 840 },
                { tab: "overview", own: RAIL_OVERVIEW_PX },
                { tab: "decided", own: RAIL_OVERVIEW_PX },
            ])
        ).toEqual([840, 840, 840]);
    });

    it("keeps the wider width when a resizable tab's own width is smaller, and widens for a larger one", () => {
        expect(
            walk([
                { tab: "tree", own: 840 },
                { tab: "ask", own: 530 },
                { tab: "brainstorm", own: 900 },
                { tab: "overview", own: RAIL_OVERVIEW_PX },
            ])
        ).toEqual([840, 840, 900, 900]);
        expect(
            walk([
                { tab: "overview", own: RAIL_OVERVIEW_PX },
                { tab: "ask", own: 530 },
            ])
        ).toEqual([RAIL_OVERVIEW_PX, 530]);
    });

    it("follows a drag on the shown tab, down as well, and holds what the drag left", () => {
        expect(
            walk([
                { tab: "tree", own: 840 },
                { tab: "ask", own: 530 },
                // the grip starts from the 840 shown, so the drag's first width sets Ask's own
                { tab: "ask", own: 700 },
                { tab: "ask", own: 450 },
                { tab: "overview", own: RAIL_OVERVIEW_PX },
            ])
        ).toEqual([840, 840, 700, 450, 450]);
    });

    it("caps the held width at what the window leaves, never under the tab's own", () => {
        expect(
            walk([
                { tab: "tree", own: 840 },
                { tab: "overview", own: RAIL_OVERVIEW_PX, max: 600 },
                { tab: "overview", own: RAIL_OVERVIEW_PX, max: 1200 },
            ])
        ).toEqual([840, 600, 600]);
    });

    it("lets go once the panel is hidden or another agent is shown", () => {
        expect(
            walk([
                { tab: "tree", own: 840 },
                { tab: "overview", own: RAIL_OVERVIEW_PX, open: false },
                { tab: "overview", own: RAIL_OVERVIEW_PX },
            ])
        ).toEqual([840, null, RAIL_OVERVIEW_PX]);
        expect(
            walk([
                { tab: "tree", own: 840 },
                { tab: "overview", own: RAIL_OVERVIEW_PX, owner: "b" },
            ])
        ).toEqual([840, RAIL_OVERVIEW_PX]);
    });

    it("lets go on a double-click of the edge: the shown tab takes its own width, and switches hold from there", () => {
        const at = { owner: "a", open: true, max };
        let held = holdRailWidth(null, { ...at, tab: "tree", own: 840 });
        held = holdRailWidth(held, { ...at, tab: "overview", own: RAIL_OVERVIEW_PX });
        expect(held?.width).toBe(840);
        held = releaseRailHold(held);
        expect(held?.width).toBe(RAIL_OVERVIEW_PX);
        held = holdRailWidth(held, { ...at, tab: "overview", own: RAIL_OVERVIEW_PX });
        expect(held?.width).toBe(RAIL_OVERVIEW_PX);
        held = holdRailWidth(held, { ...at, tab: "ask", own: 530 });
        expect(held?.width).toBe(530);
        expect(releaseRailHold(null)).toBeNull();
    });
});

describe("the Summary tab", () => {
    it("opens on show after Council, and remembers the tab it came from", () => {
        const p = openSummary(openFile(panelFor({}, "x", "overview"), a));
        expect(p.tab).toBe("summary");
        expect(p.prevTab).toBe("tree");
        expect(visibleTabs(p, h(true, true, true))).toEqual([
            "overview",
            "tree",
            "changes",
            "transcript",
            "council",
            "summary",
        ]);
        expect(shownTab(p, h(true, true, true))).toBe("summary");
    });

    it("is never an unseen agent's first tab", () => {
        expect(panelFor({}, "x", "summary").tab).toBe("overview");
    });

    it("opened again, only shows it and keeps where it came from", () => {
        const p = openSummary(panelFor({}, "x", "overview"));
        const away = selectTab(p, "changes", h(false, false));
        const back = openSummary(away);
        expect(back.tab).toBe("summary");
        expect(openSummary(back).prevTab).toBe(back.prevTab);
    });

    it("closes back to the tab it was opened from, and off show leaves the tab on show", () => {
        const p = openSummary(selectTab(panelFor({}, "x", "overview"), "changes", h(false, false)));
        const closed = closeSummary(p);
        expect(closed.summary).toBe(false);
        expect(closed.tab).toBe("changes");
        expect(visibleTabs(closed, h(false, false))).toEqual(["overview", "changes"]);
        const off = selectTab(p, "overview", h(false, false));
        expect(closeSummary(off).tab).toBe("overview");
        expect(closeSummary(closed)).toBe(closed);
    });

    it("stays open while a file opens, and the file's last close leaves the panel on Files", () => {
        const p = openFile(openSummary(panelFor({}, "x", "overview")), a);
        expect(p.summary).toBe(true);
        const closed = closeFile(p);
        expect(closed.summary).toBe(true);
        expect(closed.tab).toBe("tree");
        expect(visibleTabs(closed, h(true, false))).toContain("summary");
    });

    it("draws Overview for a stored Summary tab that is closed", () => {
        const p = { ...panelFor({}, "x", "overview"), tab: "summary" as RailTab };
        expect(shownTab(p, h(false, false))).toBe("overview");
    });
});

describe("nextTab", () => {
    it("moves with the arrows, wrapping, and jumps with Home and End", () => {
        const tabs = ["overview", "tree"] as const;
        expect(nextTab([...tabs], "overview", "ArrowRight")).toBe("tree");
        expect(nextTab([...tabs], "tree", "ArrowRight")).toBe("overview");
        expect(nextTab([...tabs], "overview", "ArrowLeft")).toBe("tree");
        expect(nextTab([...tabs], "tree", "Home")).toBe("overview");
        expect(nextTab([...tabs], "overview", "End")).toBe("tree");
    });

    it("walks the panel's visible tabs, wrapping at both ends", () => {
        const tabs = visibleTabs(openFile(panelFor({}, "x", "overview"), a), h(true, true));
        expect(tabs).toEqual(["overview", "tree", "changes", "transcript"]);
        expect(nextTab(tabs, "overview", "ArrowRight")).toBe("tree");
        expect(nextTab(tabs, "tree", "ArrowRight")).toBe("changes");
        expect(nextTab(tabs, "transcript", "ArrowRight")).toBe("overview");
        expect(nextTab(tabs, "overview", "ArrowLeft")).toBe("transcript");
        expect(nextTab(tabs, "changes", "ArrowLeft")).toBe("tree");
        expect(nextTab(tabs, "tree", "Home")).toBe("overview");
        expect(nextTab(tabs, "tree", "End")).toBe("transcript");
    });
});

describe("the File tab's views", () => {
    it("offers Diff only for a file opened from Files changed", () => {
        expect(fileViews(false, false)).toEqual([]);
        expect(fileViews(true, false)).toEqual(["preview", "source"]);
        expect(fileViews(false, true)).toEqual(["source", "diff"]);
        expect(fileViews(true, true)).toEqual(["preview", "source", "diff"]);
    });

    it("shows the diff while it is chosen, and the file's own view otherwise", () => {
        expect(currentFileView(false, true, "preview", true)).toBe("diff");
        expect(currentFileView(true, true, "preview", false)).toBe("preview");
        expect(currentFileView(false, true, "preview", false)).toBe("source");
    });

    it("never shows a diff it has no base for", () => {
        expect(currentFileView(false, false, "preview", true)).toBe("source");
        expect(currentFileView(true, false, "source", true)).toBe("source");
    });
});

describe("the strip's tabs with files open", () => {
    it("lists no tab per file: the open files fold into Files, whichever tab is on show", () => {
        const p = openFile(openFile(panelFor({}, "x", "overview"), a), b);
        expect(visibleTabs(p, h(true, false))).toEqual(["overview", "tree", "changes"]);
        expect(shownTab(p, h(true, false))).toBe("tree");
        const onChanges = selectTab(p, "changes", h(true, false));
        expect(visibleTabs(onChanges, h(true, false))).toEqual(["overview", "tree", "changes"]);
        expect(shownTab(onChanges, h(true, false))).toBe("changes");
        expect(visibleTabs(panelFor({}, "x", "overview"), h(false, false))).toEqual(["overview", "changes"]);
    });

    it("keeps Transcript after Files, and shows it for the agent that has one only", () => {
        const p = openFile(openFile(panelFor({}, "x", "overview"), a), b);
        const onTranscript = selectTab(p, "transcript", h(true, true));
        expect(shownTab(onTranscript, h(true, true))).toBe("transcript");
        expect(shownTab(onTranscript, h(true, false))).toBe("overview");
        const fresh = panelFor({}, "x", "overview");
        expect(selectTab(fresh, "transcript", h(true, true)).tab).toBe("transcript");
        expect(selectTab(fresh, "transcript", h(true, false))).toBe(fresh);
    });

    it("selects Files again from any tab while files are open, with no worktree too", () => {
        const p = selectTab(openFile(panelFor({}, "x", "overview"), a), "overview", h(false, false));
        expect(selectTab(p, "tree", h(false, false))).toMatchObject({ tab: "tree", prevTab: "overview" });
    });

    it("walks the arrows through Transcript and on round to Overview", () => {
        const p = openFile(selectTab(panelFor({}, "x", "overview"), "changes", h(true, true)), a);
        const tabs = visibleTabs(p, h(true, true));
        expect(nextTab(tabs, "changes", "ArrowRight")).toBe("transcript");
        expect(nextTab(tabs, "transcript", "ArrowRight")).toBe("overview");
    });
});

describe("the Council tab", () => {
    it("shows after Transcript only while the agent has a council", () => {
        const p = panelFor({}, "x", "overview");
        expect(visibleTabs(p, h(true, true, true))).toEqual(["overview", "tree", "changes", "transcript", "council"]);
        expect(visibleTabs(p, h(false, false, true))).toEqual(["overview", "changes", "council"]);
        expect(visibleTabs(p, h(true, true))).not.toContain("council");
    });

    it("is never a default", () => {
        expect(panelFor({}, "x", "council").tab).toBe("overview");
    });

    it("is selected only when there is a council, and falls back to Overview while there is none", () => {
        const p = panelFor({}, "x", "overview");
        expect(selectTab(p, "council", h(true, true))).toBe(p);
        const on = selectTab(p, "council", h(false, false, true));
        expect(on).toMatchObject({ tab: "council", prevTab: "overview" });
        expect(shownTab(on, h(false, false, true))).toBe("council");
        expect(shownTab(on, h(false, false, false))).toBe("overview");
    });

    it("sits after Files when a file is open, and is selected from there", () => {
        const p = openFile(panelFor({}, "x", "overview"), { abs: "D:/a.ts", root: "D:/" });
        expect(visibleTabs(p, h(false, true, true))).toEqual(["overview", "tree", "changes", "transcript", "council"]);
        expect(selectTab(p, "council", h(false, true, true)).tab).toBe("council");
    });
});

describe("the Ask tab", () => {
    const p = panelFor({}, "x", "overview");
    it("shows after Transcript and before Council, only while the agent has a side chat", () => {
        expect(visibleTabs(p, has({ tree: true, transcript: true, ask: true, council: true }))).toEqual([
            "overview",
            "tree",
            "changes",
            "transcript",
            "ask",
            "council",
        ]);
        expect(visibleTabs(p, has({ ask: true }))).toEqual(["overview", "changes", "ask"]);
        expect(visibleTabs(p, has({ tree: true, transcript: true, council: true }))).not.toContain("ask");
    });

    it("sits between Transcript and Council, after Files when a file is open", () => {
        const f = openFile(p, a);
        const all = has({ transcript: true, ask: true, council: true });
        expect(visibleTabs(f, all)).toEqual(["overview", "tree", "changes", "transcript", "ask", "council"]);
    });

    it("is never a stored default", () => {
        expect(panelFor({}, "x", "ask").tab).toBe("overview");
    });

    it("is selected only while there is a side chat, and falls back to Overview when it is gone", () => {
        expect(selectTab(p, "ask", has())).toBe(p);
        const on = selectTab(p, "ask", has({ ask: true }));
        expect(on).toMatchObject({ tab: "ask", prevTab: "overview" });
        expect(shownTab(on, has({ ask: true }))).toBe("ask");
        expect(shownTab(on, has())).toBe("overview");
        expect(on.tab).toBe("ask");
    });

    // what openRailAsk calls: the caller knows the agent has a side chat, so nothing else is claimed
    it("is selected from any tab by what openRailAsk passes, keeping the tab before it as prevTab", () => {
        const ask = { ...has(), ask: true };
        const fromChanges = selectTab(selectTab(p, "changes", has()), "ask", ask);
        expect(fromChanges).toMatchObject({ tab: "ask", prevTab: "changes" });
        const fromFile = selectTab(openFile(p, a), "ask", ask);
        expect(fromFile).toMatchObject({ tab: "ask", prevTab: "tree" });
        expect(selectTab(fromChanges, "ask", ask)).toBe(fromChanges);
    });

    it("widens with the shared wide grip and width, as Council does: an answer reads long", () => {
        expect(wideTabOf("ask")).toBe("wide");
    });
});

describe("brainstorm and initiative tabs", () => {
    const p = panelFor({}, "a", "overview");
    it("list after Council and before Summary, only while the agent has them", () => {
        expect(visibleTabs(p, has())).toEqual(["overview", "changes"]);
        expect(
            visibleTabs({ ...p, summary: true }, has({ council: true, brainstorm: true, initiative: true }))
        ).toEqual(["overview", "changes", "council", "brainstorm", "initiative", "summary"]);
    });
    it("fall back to Overview when the thing is gone, keeping the stored tab", () => {
        const q = selectTab(p, "initiative", has({ initiative: true }));
        expect(q.tab).toBe("initiative");
        expect(shownTab(q, has())).toBe("overview");
        expect(shownTab(q, has({ initiative: true }))).toBe("initiative");
        const r = selectTab(p, "brainstorm", has({ brainstorm: true }));
        expect(shownTab(r, has())).toBe("overview");
        expect(shownTab(r, has({ brainstorm: true }))).toBe("brainstorm");
    });
    // an unseen agent with one opens on it through contextPanel, not panelFor's stored default
    it("are never selected while the agent lacks them, and never a panel's stored default", () => {
        expect(selectTab(p, "initiative", has({ brainstorm: true }))).toBe(p);
        expect(selectTab(p, "brainstorm", has({ initiative: true }))).toBe(p);
        expect(panelFor({}, "a", "brainstorm").tab).toBe("overview");
        expect(panelFor({}, "a", "initiative").tab).toBe("overview");
    });
    it("sit after Council, with Files ahead of them when a file is open", () => {
        const f = openFile(p, a);
        const all = has({ transcript: true, council: true, brainstorm: true, initiative: true });
        expect(visibleTabs(f, all)).toEqual([
            "overview",
            "tree",
            "changes",
            "transcript",
            "council",
            "brainstorm",
            "initiative",
        ]);
        expect(selectTab(p, "brainstorm", all).tab).toBe("brainstorm");
        expect(selectTab(p, "initiative", has({ brainstorm: true }))).toBe(p);
        expect(shownTab(selectTab(p, "initiative", all), all)).toBe("initiative");
    });
    it("Brainstorm takes its own dragged width, Initiative stays at Overview's fixed one", () => {
        expect(wideTabOf("brainstorm")).toBe("brainstorm");
        expect(wideTabOf("initiative")).toBeNull();
    });
    it("toggle back from Initiative to the tab before it, whatever that tab needs", () => {
        const q = selectTab({ ...p, tab: "transcript" }, "initiative", has({ initiative: true }));
        expect(backFromInitiative(q)).toMatchObject({ tab: "transcript", prevTab: "initiative" });
        // opened with nothing before it (prevTab is the tab itself): back is Overview
        expect(backFromInitiative({ ...p, tab: "initiative", prevTab: "initiative" })).toMatchObject({
            tab: "overview",
        });
    });
});

describe("contextPanel", () => {
    const p = panelFor({}, "a", "overview");
    it("opens an unseen agent on Brainstorm while one is attached, else on Initiative while linked", () => {
        expect(contextPanel(undefined, "overview", has({ brainstorm: true, initiative: true }))).toMatchObject({
            tab: "brainstorm",
            auto: true,
        });
        expect(contextPanel(undefined, "overview", has({ initiative: true }))).toMatchObject({
            tab: "initiative",
            auto: true,
        });
    });
    it("opens an unseen agent in a judge pair on Decided, after a brainstorm and before an initiative", () => {
        expect(contextPanel(undefined, "overview", has({ decided: true, initiative: true }))).toMatchObject({
            tab: "decided",
            auto: true,
        });
        expect(contextPanel(undefined, "overview", has({ brainstorm: true, decided: true }))).toMatchObject({
            tab: "brainstorm",
        });
        const auto = contextPanel(undefined, "overview", has({ initiative: true }))!;
        expect(contextPanel(auto, "overview", has({ decided: true, initiative: true }))).toMatchObject({
            tab: "decided",
            prevTab: "initiative",
        });
    });
    it("leaves an agent with neither on its default tab", () => {
        expect(contextPanel(undefined, "overview", has({ tree: true, transcript: true }))).toBeNull();
    });
    it("never moves a panel the person has set", () => {
        expect(contextPanel(p, "overview", has({ brainstorm: true }))).toBeNull();
        const onChanges = selectTab(p, "changes", has());
        expect(contextPanel(onChanges, "overview", has({ initiative: true }))).toBeNull();
    });
    it("follows the context on a panel it set: a brainstorm started after the link moves it to Brainstorm", () => {
        const auto = contextPanel(undefined, "overview", has({ initiative: true }))!;
        const moved = contextPanel(auto, "overview", has({ brainstorm: true, initiative: true }));
        expect(moved).toMatchObject({ tab: "brainstorm", prevTab: "initiative", auto: true });
        expect(contextPanel(moved!, "overview", has({ brainstorm: true, initiative: true }))).toBeNull();
    });
    it("keeps a panel it set when the context goes, which then shows Overview", () => {
        const auto = contextPanel(undefined, "overview", has({ brainstorm: true }))!;
        expect(contextPanel(auto, "overview", has())).toBeNull();
        expect(shownTab(auto, has())).toBe("overview");
    });
});

describe("the Decided tab", () => {
    const p = panelFor({}, "a", "overview");
    it("lists right after Changes, before Transcript, only while the agent is in a pair", () => {
        expect(visibleTabs(p, has())).toEqual(["overview", "changes"]);
        expect(visibleTabs(p, has({ decided: true }))).toEqual(["overview", "changes", "decided"]);
        expect(visibleTabs(p, has({ tree: true, decided: true }))).toEqual(["overview", "tree", "changes", "decided"]);
        expect(
            visibleTabs(
                openSummary(openFile(p, a)),
                has({ tree: true, transcript: true, council: true, brainstorm: true, initiative: true, decided: true })
            )
        ).toEqual([
            "overview",
            "tree",
            "changes",
            "decided",
            "transcript",
            "council",
            "brainstorm",
            "initiative",
            "summary",
        ]);
    });
    it("is selected only while the agent is in a pair, remembering the tab it came from", () => {
        expect(selectTab(p, "decided", has())).toBe(p);
        expect(selectTab(p, "decided", has({ council: true }))).toBe(p);
        expect(selectTab(p, "decided", has({ decided: true }))).toMatchObject({ tab: "decided", prevTab: "overview" });
    });
    it("falls back to Overview when the pair is gone, keeping the stored tab", () => {
        const q = selectTab(p, "decided", has({ decided: true }));
        expect(shownTab(q, has({ decided: true }))).toBe("decided");
        expect(shownTab(q, has())).toBe("overview");
        expect(q.tab).toBe("decided");
    });
    it("is never a panel's default", () => {
        expect(panelFor({}, "a", "decided").tab).toBe("overview");
    });
    it("stays at Overview's fixed width", () => {
        expect(wideTabOf("decided")).toBeNull();
    });
    it("sits after Changes and before Transcript, Files ahead of them when a file is open", () => {
        const f = openFile(p, a);
        const all = has({ transcript: true, decided: true });
        expect(visibleTabs(f, all)).toEqual(["overview", "tree", "changes", "decided", "transcript"]);
        expect(selectTab(p, "decided", all).tab).toBe("decided");
        expect(selectTab(p, "decided", has({ transcript: true }))).toBe(p);
        expect(nextTab(visibleTabs(p, all), "changes", "ArrowRight")).toBe("decided");
    });
});

describe("the Study tab", () => {
    const p = panelFor({}, "a", "overview");
    const all = has({
        tree: true,
        transcript: true,
        ask: true,
        council: true,
        brainstorm: true,
        initiative: true,
        decided: true,
        study: true,
    });
    it("is the last of the panel's own tabs, and only a Claude agent has it", () => {
        expect(visibleTabs(p, has())).toEqual(["overview", "changes"]);
        expect(visibleTabs(p, has({ study: true }))).toEqual(["overview", "changes", "study"]);
        expect(visibleTabs(openSummary(p), all)).toEqual([
            "overview",
            "tree",
            "changes",
            "decided",
            "transcript",
            "ask",
            "council",
            "brainstorm",
            "initiative",
            "summary",
            "study",
        ]);
    });
    it("stays last when a file is open, Files taking its place after Overview", () => {
        const f = openFile(p, a);
        expect(visibleTabs(f, has({ study: true }))).toEqual(["overview", "tree", "changes", "study"]);
    });
    it("is selected from any tab, remembering the one before it, and falls back to Overview without it", () => {
        const on = selectTab(selectTab(p, "changes", has({ study: true })), "study", has({ study: true }));
        expect(on).toMatchObject({ tab: "study", prevTab: "changes" });
        expect(shownTab(on, has({ study: true }))).toBe("study");
        expect(shownTab(on, has())).toBe("overview");
        expect(on.tab).toBe("study");
        expect(selectTab(p, "study", has())).toBe(p);
        expect(nextTab(visibleTabs(p, has({ study: true })), "changes", "ArrowRight")).toBe("study");
        expect(nextTab(visibleTabs(p, has({ study: true })), "study", "ArrowRight")).toBe("overview");
    });
    it("is never an unseen agent's first tab", () => {
        expect(panelFor({}, "a", "study").tab).toBe("overview");
    });
    it("keeps Overview's fixed 300px: it takes no dragged width", () => {
        expect(wideTabOf("study")).toBeNull();
    });
    it("shows for an agent that runs Claude, with the harness unset meaning Claude, and not for another harness or a plain terminal", () => {
        expect(hasStudyTab({ agent: "claude" })).toBe(true);
        expect(hasStudyTab({})).toBe(true);
        expect(hasStudyTab({ agent: "" })).toBe(true);
        expect(hasStudyTab({ agent: "codex" })).toBe(false);
        expect(hasStudyTab({ agent: "claude", kind: "terminal" })).toBe(false);
    });
});

describe("railSummaryShown", () => {
    const base = panelFor({}, "a", "overview");
    it("is on only when the rail is visible and the Summary tab is the one shown", () => {
        const open = openSummary(base);
        expect(railSummaryShown(open, true)).toBe(true);
        expect(railSummaryShown(open, false)).toBe(false);
        expect(railSummaryShown(base, true)).toBe(false);
        expect(railSummaryShown({ ...open, tab: "overview" }, true)).toBe(false);
        expect(railSummaryShown(closeSummary(open), true)).toBe(false);
        expect(railSummaryShown(undefined, true)).toBe(false);
    });
});

describe("railShows", () => {
    const shown = { owner: "a1", tab: "brainstorm" } as const;
    it("is true for the owner's tab while the rail is visible", () => {
        expect(railShows(shown, true, "a1", "brainstorm")).toBe(true);
    });
    it("is false with the rail hidden", () => {
        expect(railShows(shown, false, "a1", "brainstorm")).toBe(false);
    });
    it("is false for another owner's rail or another tab", () => {
        expect(railShows(shown, true, "a2", "brainstorm")).toBe(false);
        expect(railShows(shown, true, "a1", "overview")).toBe(false);
        expect(railShows({ owner: "a1", tab: "tree" }, true, "a1", "brainstorm")).toBe(false);
    });
    it("is false while no rail is drawn", () => {
        expect(railShows(null, true, "a1", "brainstorm")).toBe(false);
    });
});

describe("the App tab (a pinned app's page)", () => {
    const p = panelFor({}, "a", "overview");
    it("comes after every tab of the agent's own, Study included, while an app is open in the rail", () => {
        expect(visibleTabs(p, has())).not.toContain("app");
        expect(visibleTabs(p, has({ study: true, app: true }))).toEqual(["overview", "changes", "study", "app"]);
    });
    it("is selected from any tab and falls back to Overview once the app closes, keeping the stored tab", () => {
        const on = selectTab(p, "app", has({ app: true }));
        expect(on).toMatchObject({ tab: "app", prevTab: "overview" });
        expect(shownTab(on, has({ app: true }))).toBe("app");
        expect(shownTab(on, has())).toBe("overview");
        expect(on.tab).toBe("app");
        expect(selectTab(p, "app", has())).toBe(p);
    });
    it("is never an unseen agent's first tab", () => {
        expect(panelFor({}, "a", "app").tab).toBe("overview");
        expect(contextPanel(undefined, "overview", has({ app: true }))).toBeNull();
    });
    it("keeps a dragged width of its own, wider by default, and leaves Chat its min-width", () => {
        expect(wideTabOf("app")).toBe("app");
        expect(RAIL_WIDTHS.app).toEqual({ min: RAIL_WIDE_MIN_PX, def: RAIL_APP_DEFAULT_PX });
        expect(clampWideWidth(Number.NaN, 2000, "app")).toBe(RAIL_APP_DEFAULT_PX);
        expect(clampWideWidth(100, 2000, "app")).toBe(RAIL_WIDE_MIN_PX);
        const max = wideWidthMax(1400, 78);
        expect(clampWideWidth(5000, max, "app")).toBe(max);
        expect(1400 - 78 - max).toBeGreaterThanOrEqual(CHAT_MIN_PX);
    });
});

describe("the Page tab (the agent's localhost page)", () => {
    const p = panelFor({}, "a", "overview");
    it("comes last, after App, while the agent has a page open", () => {
        expect(visibleTabs(p, has())).not.toContain("page");
        expect(visibleTabs(p, has({ study: true, app: true, page: true }))).toEqual([
            "overview",
            "changes",
            "study",
            "app",
            "page",
        ]);
    });
    it("falls back to Overview once the page is gone, keeping the stored tab", () => {
        const on = selectTab(p, "page", has({ page: true }));
        expect(on).toMatchObject({ tab: "page", prevTab: "overview" });
        expect(shownTab(on, has({ page: true }))).toBe("page");
        expect(shownTab(on, has())).toBe("overview");
        expect(selectTab(p, "page", has())).toBe(p);
    });
    it("is never an unseen agent's first tab", () => {
        expect(panelFor({}, "a", "page").tab).toBe("overview");
    });
    it("keeps a dragged width of its own, with App's default and minimum", () => {
        expect(wideTabOf("page")).toBe("page");
        expect(RAIL_WIDTHS.page).toEqual(RAIL_WIDTHS.app);
        expect(clampWideWidth(Number.NaN, 2000, "page")).toBe(RAIL_APP_DEFAULT_PX);
        expect(clampWideWidth(100, 2000, "page")).toBe(RAIL_WIDE_MIN_PX);
    });
});

describe("which of Preview and Source an open shows", () => {
    const ledger = { abs: "/repo/.arc/research.yaml", root: "/repo" };
    const paper = { abs: "/repo/paper.md", root: "/repo" };

    it("opens a ledger on Ledger whatever the saved markdown choice is", () => {
        expect(openMode(ledger, undefined, "source")).toBe("preview");
    });

    it("opens a ledger on Source when opened at a line", () => {
        expect(openMode({ ...ledger, line: 3 }, undefined, "preview")).toBe("source");
    });

    it("holds the view picked for this open", () => {
        expect(openMode(ledger, "source", "preview")).toBe("source");
        expect(openMode({ ...ledger, line: 3 }, "preview", "source")).toBe("preview");
        expect(openMode({ ...paper, line: 9 }, "source", "preview")).toBe("source");
    });

    it("gives any other file the saved choice, a line or not", () => {
        expect(openMode({ ...paper, line: 9 }, undefined, "preview")).toBe("preview");
        expect(openMode({ abs: "/repo/ci/research.yaml", root: "/repo" }, undefined, "source")).toBe("source");
    });
});
