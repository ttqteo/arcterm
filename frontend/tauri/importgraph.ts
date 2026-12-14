// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Test-only: the files an entry module reaches through its static imports, so a test can pin what a page pulls in at
// load (a window that must not carry the agents view, Monaco or the boot). Reads the sources with node `fs`, and uses
// the TypeScript parser, so an import-looking line in a comment or a string is not one. Not part of any bundle.
//
// What counts as an edge: `import … from`, `import "x"`, `export … from`, `export * from`, and `import x = require()`.
// What does not: `import type`, `export type … from`, an import whose every specifier is `type` (TypeScript drops all
// of those), and a dynamic `import()` (a lazy chunk, not part of the load). An import whose bindings are only used as
// types but written as values is not seen here: the walk is an upper bound, never a miss.

import { existsSync, readFileSync, statSync } from "fs";
import { dirname, isAbsolute, join, relative, resolve } from "path";
import ts from "typescript";
import { fileURLToPath } from "url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

// vite.config.ts and tsconfig.json "paths": `@/app/*` → frontend/app/*, and so on
const ALIASES: [string, string][] = [
    ["@/app/", "frontend/app/"],
    ["@/store/", "frontend/app/store/"],
    ["@/view/", "frontend/app/view/"],
    ["@/element/", "frontend/app/element/"],
    ["@/util/", "frontend/util/"],
];

const SOURCE_EXT = [".ts", ".tsx", ".js", ".jsx", ".mjs"];
const PARSED = new Set(SOURCE_EXT);

function isFile(abs: string): boolean {
    return existsSync(abs) && statSync(abs).isFile();
}

// `a/b.ts`, `a/b` + an extension, or `a/b/index` + an extension
function resolveFile(abs: string): string | null {
    if (isFile(abs)) {
        return abs;
    }
    for (const ext of SOURCE_EXT) {
        if (isFile(abs + ext)) {
            return abs + ext;
        }
    }
    for (const ext of SOURCE_EXT) {
        const index = join(abs, "index" + ext);
        if (isFile(index)) {
            return index;
        }
    }
    return null;
}

// `react` → react, `@scope/pkg/sub` → @scope/pkg, `node:fs` → node:fs
function packageName(spec: string): string {
    const parts = spec.split("/");
    return spec.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
}

function extOf(file: string): string {
    const i = file.lastIndexOf(".");
    return i < 0 ? "" : file.slice(i);
}

function scriptKind(file: string): ts.ScriptKind {
    switch (extOf(file)) {
        case ".tsx":
            return ts.ScriptKind.TSX;
        case ".jsx":
            return ts.ScriptKind.JSX;
        case ".js":
        case ".mjs":
            return ts.ScriptKind.JS;
        default:
            return ts.ScriptKind.TS;
    }
}

// the module specifiers `file` loads with its static imports and re-exports
function specifiersOf(file: string, text: string): string[] {
    const out: string[] = [];
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, scriptKind(file));
    for (const st of source.statements) {
        if (ts.isImportDeclaration(st) && ts.isStringLiteral(st.moduleSpecifier)) {
            const clause = st.importClause;
            if (clause != null) {
                if (clause.isTypeOnly) {
                    continue;
                }
                const named = clause.namedBindings;
                const onlyTypes =
                    clause.name == null &&
                    named != null &&
                    ts.isNamedImports(named) &&
                    named.elements.length > 0 &&
                    named.elements.every((el) => el.isTypeOnly);
                if (onlyTypes) {
                    continue;
                }
            }
            out.push(st.moduleSpecifier.text);
        } else if (ts.isExportDeclaration(st) && st.moduleSpecifier != null && ts.isStringLiteral(st.moduleSpecifier)) {
            if (st.isTypeOnly) {
                continue;
            }
            const named = st.exportClause;
            if (
                named != null &&
                ts.isNamedExports(named) &&
                named.elements.length > 0 &&
                named.elements.every((el) => el.isTypeOnly)
            ) {
                continue;
            }
            out.push(st.moduleSpecifier.text);
        } else if (
            ts.isImportEqualsDeclaration(st) &&
            !st.isTypeOnly &&
            ts.isExternalModuleReference(st.moduleReference) &&
            ts.isStringLiteral(st.moduleReference.expression)
        ) {
            out.push(st.moduleReference.expression.text);
        }
    }
    return out;
}

/**
 * The files `entry` reaches through static imports, the entry included: repo-relative paths with `/`, plus each bare
 * package (or `node:` module) it reaches as its package name. A package is not walked into. `entry` is a path
 * relative to `root`, or absolute; `root` is the repo root unless a test builds a tree of its own.
 * A relative or alias import that resolves to no file throws, naming the importer.
 */
export function staticImports(entry: string, root: string = REPO_ROOT): Set<string> {
    const seen = new Set<string>();
    const rel = (abs: string) => relative(root, abs).split("\\").join("/");
    const resolveSpec = (spec: string, from: string): string | null => {
        const bare = spec.split("?")[0];
        const alias = ALIASES.find(([prefix]) => bare.startsWith(prefix));
        let base: string;
        if (alias != null) {
            base = join(root, alias[1], bare.slice(alias[0].length));
        } else if (bare.startsWith(".") || isAbsolute(bare)) {
            base = resolve(dirname(from), bare);
        } else {
            return null;
        }
        const file = resolveFile(base);
        if (file == null) {
            throw new Error(`${rel(from)} imports "${spec}", which resolves to no file`);
        }
        return file;
    };
    const visit = (file: string) => {
        const key = rel(file);
        if (seen.has(key)) {
            return;
        }
        seen.add(key);
        if (!PARSED.has(extOf(file))) {
            return;
        }
        for (const spec of specifiersOf(file, readFileSync(file, "utf8"))) {
            const next = resolveSpec(spec, file);
            if (next != null) {
                visit(next);
            } else {
                seen.add(packageName(spec));
            }
        }
    };
    const start = resolveFile(isAbsolute(entry) ? entry : resolve(root, entry));
    if (start == null) {
        throw new Error(`entry ${entry} is not a file`);
    }
    visit(start);
    return seen;
}
