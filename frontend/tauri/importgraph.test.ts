// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join } from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { staticImports } from "./importgraph";

let root = "";

function put(rel: string, text: string) {
    const abs = join(root, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
}

beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "importgraph-"));
});

afterAll(() => {
    rmSync(root, { recursive: true, force: true });
});

describe("staticImports on a fixture tree", () => {
    it("follows relative paths with .ts, .tsx and index, and keeps the entry itself", () => {
        put(
            "fx1/entry.ts",
            `import { a } from "./a";\nimport B from "./b";\nimport "./dir";\nexport const x = a + B;\n`
        );
        put("fx1/a.ts", `export const a = 1;\n`);
        put("fx1/b.tsx", `export default 2;\n`);
        put("fx1/dir/index.ts", `export const d = 3;\n`);
        expect([...staticImports("fx1/entry.ts", root)].sort()).toEqual([
            "fx1/a.ts",
            "fx1/b.tsx",
            "fx1/dir/index.ts",
            "fx1/entry.ts",
        ]);
    });

    it("skips type imports, type re-exports and imports whose specifiers are all types", () => {
        put(
            "fx2/entry.ts",
            [
                `import type { A } from "./type-import";`,
                `import type Whole from "./type-default";`,
                `export type { B } from "./type-reexport";`,
                `import { type C, type D } from "./inline-types";`,
                `import { value, type E } from "./mixed";`,
                `export const v: A | Whole | B | C | D | E = value;`,
            ].join("\n")
        );
        for (const f of ["type-import", "type-default", "type-reexport", "inline-types", "mixed"]) {
            put(`fx2/${f}.ts`, `export const value = 1;\n`);
        }
        expect([...staticImports("fx2/entry.ts", root)].sort()).toEqual(["fx2/entry.ts", "fx2/mixed.ts"]);
    });

    it("skips a dynamic import() but follows the static imports of the file that makes it", () => {
        put(
            "fx3/entry.ts",
            `import { s } from "./static";\nexport const lazy = () => import("./lazy");\nexport const t = s;\n`
        );
        put("fx3/static.ts", `export const s = 1;\n`);
        put("fx3/lazy.ts", `import { deep } from "./deep";\nexport const l = deep;\n`);
        put("fx3/deep.ts", `export const deep = 1;\n`);
        expect([...staticImports("fx3/entry.ts", root)].sort()).toEqual(["fx3/entry.ts", "fx3/static.ts"]);
    });

    it("follows export-from and export-star", () => {
        put("fx4/entry.ts", `export { a } from "./a";\nexport * from "./b";\nexport * as c from "./c";\n`);
        for (const f of ["a", "b", "c"]) {
            put(`fx4/${f}.ts`, `export const a = 1;\n`);
        }
        expect([...staticImports("fx4/entry.ts", root)].sort()).toEqual([
            "fx4/a.ts",
            "fx4/b.ts",
            "fx4/c.ts",
            "fx4/entry.ts",
        ]);
    });

    it("resolves the aliases vite.config.ts and tsconfig.json name", () => {
        put(
            "fx5/entry.ts",
            [
                `import { a } from "@/app/aa";`,
                `import { s } from "@/store/ss";`,
                `import { v } from "@/view/vv";`,
                `import { e } from "@/element/ee";`,
                `import { u } from "@/util/uu";`,
                `export const all = [a, s, v, e, u];`,
            ].join("\n")
        );
        put("frontend/app/aa.ts", `export const a = 1;\n`);
        put("frontend/app/store/ss.ts", `export const s = 1;\n`);
        put("frontend/app/view/vv/index.tsx", `export const v = 1;\n`);
        put("frontend/app/element/ee.tsx", `export const e = 1;\n`);
        put("frontend/util/uu.ts", `export const u = 1;\n`);
        expect([...staticImports("fx5/entry.ts", root)].sort()).toEqual([
            "frontend/app/aa.ts",
            "frontend/app/element/ee.tsx",
            "frontend/app/store/ss.ts",
            "frontend/app/view/vv/index.tsx",
            "frontend/util/uu.ts",
            "fx5/entry.ts",
        ]);
    });

    it("keeps a bare package as its package name and does not look inside it", () => {
        put(
            "fx6/entry.ts",
            [
                `import React from "react";`,
                `import { X } from "lucide-react";`,
                `import "@xterm/xterm/css/xterm.css";`,
                `import { editor } from "monaco-editor/esm/vs/editor/editor.api";`,
                `import { readFileSync } from "node:fs";`,
                `export const all = [React, X, editor, readFileSync];`,
            ].join("\n")
        );
        expect([...staticImports("fx6/entry.ts", root)].sort()).toEqual([
            "@xterm/xterm",
            "fx6/entry.ts",
            "lucide-react",
            "monaco-editor",
            "node:fs",
            "react",
        ]);
    });

    it("keeps a style or data file an entry imports, without parsing it, and drops a ?query", () => {
        put("fx7/entry.ts", `import "./look.scss";\nimport raw from "./note.txt?raw";\nexport default raw;\n`);
        put("fx7/look.scss", `@import "./nothing-here";\n`);
        put("fx7/note.txt", `hello\n`);
        expect([...staticImports("fx7/entry.ts", root)].sort()).toEqual([
            "fx7/entry.ts",
            "fx7/look.scss",
            "fx7/note.txt",
        ]);
    });

    it("ends on a cycle", () => {
        put("fx8/entry.ts", `import { b } from "./b";\nexport const a = b;\n`);
        put("fx8/b.ts", `import { a } from "./entry";\nexport const b = a;\n`);
        expect([...staticImports("fx8/entry.ts", root)].sort()).toEqual(["fx8/b.ts", "fx8/entry.ts"]);
    });

    it("reads imports, not text that looks like one in a comment or a string", () => {
        put(
            "fx9/entry.ts",
            [
                `// import { a } from "./in-comment";`,
                `/* import { b } from "./in-block-comment"; */`,
                `export const text = 'import { c } from "./in-string"';`,
                `export const tpl = \`import { d } from "./in-template"\`;`,
            ].join("\n")
        );
        for (const f of ["in-comment", "in-block-comment", "in-string", "in-template"]) {
            put(`fx9/${f}.ts`, `export const z = 1;\n`);
        }
        expect([...staticImports("fx9/entry.ts", root)]).toEqual(["fx9/entry.ts"]);
    });

    it("names the importer when a relative import resolves to nothing", () => {
        put("fx10/entry.ts", `import { gone } from "./gone";\nexport const g = gone;\n`);
        expect(() => staticImports("fx10/entry.ts", root)).toThrow(/fx10\/entry\.ts.*\.\/gone/);
    });
});

describe("the Markdown renderer's static imports", () => {
    const graph = staticImports("frontend/app/element/markdown.tsx");

    it("start at the renderer and reach the diagram, drawn through its toolbar", () => {
        expect(graph.has("frontend/app/element/markdown.tsx")).toBe(true);
        expect(graph.has("frontend/app/element/mermaid.tsx")).toBe(true);
        expect(graph.has("frontend/app/element/mermaidtoolbar.tsx")).toBe(true);
    });

    it("stop at the diagram viewer, which is loaded when a diagram is expanded", () => {
        expect(graph.has("frontend/app/element/mermaidviewer.tsx")).toBe(false);
    });

    it("reach neither the agents view nor the modal shell", () => {
        expect(graph.has("frontend/app/view/agents/agentsviewmodel.ts")).toBe(false);
        expect(graph.has("frontend/app/view/agents/agents.tsx")).toBe(false);
        expect(graph.has("frontend/app/modals/modalshell.tsx")).toBe(false);
    });
});
