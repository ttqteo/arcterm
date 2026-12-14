// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { FileRef } from "@/app/view/agents/agentrailtabs";
import type { DiffBase } from "@/app/view/code/codedifftarget";
import { setPlatform } from "@/util/platformutil";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invokeMock = vi.fn();
const pushToastMock = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...a: unknown[]) => invokeMock(...a) }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: (...a: unknown[]) => pushToastMock(...a) }));

import { fileWindowQuery, parseFileWindowQuery } from "./filewindowquery";
import { codeFileWindowTarget, fileWindowMenuItems, fileWindowTargetOfRef, openFileWindow } from "./openfilewindow";

beforeEach(() => {
    invokeMock.mockReset();
    pushToastMock.mockReset();
    setPlatform("win32");
});
afterEach(() => vi.restoreAllMocks());

describe("openFileWindow", () => {
    it("asks the host for a window with the target as its query", async () => {
        invokeMock.mockResolvedValue("file-window-1");
        const t = { abs: "C:\\p\\a b.md", root: "C:\\p", view: "preview" as const };
        await openFileWindow(t);
        expect(invokeMock).toHaveBeenCalledWith("open_file_window", { query: fileWindowQuery(t) });
        expect(pushToastMock).not.toHaveBeenCalled();
    });

    it("logs a refusal and shows it as a toast, then resolves", async () => {
        const err = vi.spyOn(console, "error").mockImplementation(() => {});
        invokeMock.mockRejectedValue("A file window is a window of the Tauri host");
        await expect(openFileWindow({ abs: "/a.md", view: "source" })).resolves.toBeUndefined();
        expect(err).toHaveBeenCalled();
        expect(pushToastMock).toHaveBeenCalledTimes(1);
        expect(pushToastMock.mock.calls[0][0]).toMatchObject({
            level: "error",
            message: "A file window is a window of the Tauri host",
        });
    });
});

describe("fileWindowMenuItems", () => {
    it("is empty for no target", () => {
        expect(fileWindowMenuItems(null)).toEqual([]);
    });

    it("is the Open in new window row and a separator under it", () => {
        const items = fileWindowMenuItems({ abs: "/a.md", view: "preview" });
        expect(items).toHaveLength(2);
        expect(items[0].label).toBe("Open in new window");
        expect(items[0].attrs).toEqual({ "data-file-new-window": "" });
        expect(items[1].type).toBe("separator");
    });

    it("opens the target when the row is clicked", () => {
        invokeMock.mockResolvedValue("file-window-1");
        const t = { abs: "/a.md", view: "source" as const, line: 9 };
        fileWindowMenuItems(t)[0].click?.();
        expect(invokeMock).toHaveBeenCalledWith("open_file_window", { query: fileWindowQuery(t) });
    });
});

describe("fileWindowTargetOfRef", () => {
    it("is null for a background task's Live log", () => {
        expect(fileWindowTargetOfRef({ abs: "/tmp/out.log", root: null, live: true }, "source")).toBeNull();
    });

    it("carries the ref's file, root and line at the view given", () => {
        const ref: FileRef = { abs: "/p/a.md", root: "/p", line: 12 };
        expect(fileWindowTargetOfRef(ref, "preview")).toEqual({
            abs: "/p/a.md",
            root: "/p",
            line: 12,
            view: "preview",
        });
    });

    it("keeps a null root, and has no line for a ref with none", () => {
        const t = fileWindowTargetOfRef({ abs: "/p/a.md", root: null }, "source");
        expect(t).toEqual({ abs: "/p/a.md", root: null, view: "source" });
        expect(t).not.toHaveProperty("line");
        expect(t).not.toHaveProperty("diff");
    });

    it("keeps a Files changed diff with its range end", () => {
        const ref: FileRef = {
            abs: "/p/a.go",
            root: "/p",
            diff: { rel: "a.go", base: "abc123", cwd: "/q", end: "def456" },
        };
        const t = fileWindowTargetOfRef(ref, "diff");
        expect(t).toEqual({
            abs: "/p/a.go",
            root: "/p",
            view: "diff",
            diff: { rel: "a.go", base: "abc123", cwd: "/q", end: "def456" },
        });
        // and it survives the trip into the window's page
        expect(parseFileWindowQuery(fileWindowQuery(t!))?.diff).toEqual(ref.diff);
    });
});

describe("codeFileWindowTarget", () => {
    const usable: DiffBase = { kind: "usable", branch: "main", sha: "9f8e7d6c5b4a" };
    const base = {
        projectPath: "C:\\work\\arcterm",
        rel: "docs/guide/notes.md",
        mode: "preview" as const,
        plain: false,
        caretLine: 31 as number | null,
        diffTarget: "head" as const,
        diffBase: null as DiffBase | null,
    };

    it("joins the project and the path into the file, with the project as root", () => {
        const t = codeFileWindowTarget(base);
        expect(t.abs).toBe("C:\\work\\arcterm\\docs\\guide\\notes.md");
        expect(t.root).toBe("C:\\work\\arcterm");
        expect(t.view).toBe("preview");
        expect(t.diff).toEqual({ cwd: "C:\\work\\arcterm", rel: "docs/guide/notes.md", base: "" });
    });

    it("opens Source for the PDF mode, whose file is the built PDF, not this one", () => {
        const t = codeFileWindowTarget({ ...base, mode: "pdf", rel: "paper/main.tex" });
        expect(t.view).toBe("source");
        expect(t.abs).toBe("C:\\work\\arcterm\\paper\\main.tex");
        expect(t).not.toHaveProperty("line");
    });

    it("keeps the caret line only in Source", () => {
        expect(codeFileWindowTarget({ ...base, mode: "source" }).line).toBe(31);
        expect(codeFileWindowTarget({ ...base, mode: "source", caretLine: null })).not.toHaveProperty("line");
        for (const mode of ["preview", "diff", "pdf"] as const)
            expect(codeFileWindowTarget({ ...base, mode }), mode).not.toHaveProperty("line");
    });

    it("gives a plain folder's file no diff", () => {
        const t = codeFileWindowTarget({ ...base, mode: "source", plain: true });
        expect(t).not.toHaveProperty("diff");
        expect(t.view).toBe("source");
    });

    it("carries the branch base's commit when Code's Diff is against a usable base", () => {
        const t = codeFileWindowTarget({ ...base, mode: "diff", diffTarget: "base", diffBase: usable });
        expect(t.view).toBe("diff");
        expect(t.diff).toEqual({ cwd: "C:\\work\\arcterm", rel: "docs/guide/notes.md", base: "9f8e7d6c5b4a" });
    });

    it("carries HEAD for a Diff against HEAD, even with a usable base probed", () => {
        const t = codeFileWindowTarget({ ...base, mode: "diff", diffTarget: "head", diffBase: usable });
        expect(t.diff?.base).toBe("");
    });

    it("carries HEAD for a Diff against the copy on disk, which has no meaning in the window", () => {
        const t = codeFileWindowTarget({ ...base, mode: "diff", diffTarget: "disk", diffBase: usable });
        expect(t.diff?.base).toBe("");
    });

    it("carries HEAD when the branch base is skipped or errored", () => {
        for (const diffBase of [
            { kind: "skip" },
            { kind: "error", message: "no merge-base" },
            null,
        ] as (DiffBase | null)[]) {
            const t = codeFileWindowTarget({ ...base, mode: "diff", diffTarget: "base", diffBase });
            expect(t.diff?.base, JSON.stringify(diffBase)).toBe("");
        }
    });

    it("takes the base's commit only in Diff", () => {
        const t = codeFileWindowTarget({ ...base, mode: "source", diffTarget: "base", diffBase: usable });
        expect(t.diff?.base).toBe("");
    });

    it("joins with slashes off Windows", () => {
        setPlatform("darwin");
        const t = codeFileWindowTarget({ ...base, projectPath: "/Users/u/arcterm" });
        expect(t.abs).toBe("/Users/u/arcterm/docs/guide/notes.md");
    });
});
