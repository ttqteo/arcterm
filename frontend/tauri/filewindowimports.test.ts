// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// What a file window's page loads (docs/superpowers/specs/2026-12-14-file-window-design.md, decision 1): it is a document
// viewer on a wsh client, so its static imports must not reach the cockpit, the boot, Monaco or xterm. One new import in
// a shared module (the Markdown renderer, the File tab's frames) can pull all of them back in; this walk is the alarm.

import { describe, expect, it } from "vitest";
import { staticImports } from "./importgraph";

const graph = staticImports("frontend/tauri/filewindow.tsx");

// a module the page must never load, by repo path
const FORBIDDEN_FILES = [
    "frontend/app/view/agents/agents.tsx",
    "frontend/app/view/agents/agentsviewmodel.ts",
    "frontend/app/boot/boot-core.ts",
    "frontend/app/view/code/codestore.ts",
    "frontend/app/cockpit/cockpit-root.tsx",
];

// a repo folder or a package it must never load, by prefix
// the deck and Word libraries and what they pull in load when the first such file opens (pptxdeck.ts, docxfile.ts), never
// with the page
const FORBIDDEN_PREFIXES = [
    "frontend/app/monaco/",
    "@xterm/",
    "monaco-editor",
    "@aiden0z/",
    "echarts",
    "docx-preview",
    "jszip",
];

describe("the file window's page", () => {
    it("starts at its own entry and reaches the app it draws, the viewer's pieces and the wsh client", () => {
        expect(graph.has("frontend/tauri/filewindow.tsx")).toBe(true);
        expect(graph.has("frontend/app/view/filewindow/filewindowapp.tsx")).toBe(true);
        expect(graph.has("frontend/app/view/filewindow/filewindowtitlebar.tsx")).toBe(true);
        expect(graph.has("frontend/app/view/agents/mddoccore.tsx")).toBe(true);
        expect(graph.has("frontend/app/view/filewindow/sourceview.tsx")).toBe(true);
        expect(graph.has("frontend/app/view/filewindow/diffview.tsx")).toBe(true);
        expect(graph.has("frontend/app/view/agents/pptxframe.tsx")).toBe(true);
        expect(graph.has("frontend/app/view/agents/docxframe.tsx")).toBe(true);
        expect(graph.has("frontend/app/view/research/ledgerview.tsx")).toBe(true);
        expect(graph.has("frontend/app/store/wshrpcutil.ts")).toBe(true);
    });

    it.each(FORBIDDEN_FILES)("does not reach %s", (file) => {
        expect(graph.has(file)).toBe(false);
    });

    it("does not reach Monaco, its wrappers, xterm or an Office library", () => {
        const reached = [...graph].filter((m) => FORBIDDEN_PREFIXES.some((p) => m.startsWith(p)));
        expect(reached).toEqual([]);
    });
});
