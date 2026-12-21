// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it, vi } from "vitest";
import { renderErrorLine, renderErrorRootOptions } from "./rendererror";

describe("renderErrorLine", () => {
    it("names the view the error was thrown in, innermost component first", () => {
        const err = new TypeError("Cannot read properties of undefined (reading 'startsWith')");
        err.stack = "TypeError: Cannot read properties of undefined (reading 'startsWith')\n    at Pn (api.js:1:2)";
        const line = renderErrorLine("main", "caught", err, "\n    at MdLink\n    at Markdown\n    at FileTab\n");
        expect(line).toBe(
            "RENDER ERROR (caught, main): TypeError: Cannot read properties of undefined (reading 'startsWith')\n" +
                "    at Pn (api.js:1:2)\n" +
                "components:\n    at MdLink\n    at Markdown\n    at FileTab"
        );
    });

    it("puts the message first when the stack leaves it out (WebKit)", () => {
        const err = new Error("boom");
        err.stack = "Pn@api.js:1:2";
        expect(renderErrorLine("sidecar", "uncaught", err, null)).toBe(
            "RENDER ERROR (uncaught, sidecar): boom\nPn@api.js:1:2"
        );
    });

    it("keeps 12 components and counts the rest", () => {
        const stack = Array.from({ length: 15 }, (_, i) => `    at C${i}`).join("\n");
        const line = renderErrorLine("main", "caught", new Error("x"), stack);
        expect(line).toContain("    at C11\n    … 3 more");
        expect(line).not.toContain("at C12");
    });

    it("reads a thrown value that is not an Error", () => {
        expect(renderErrorLine("main", "caught", "plain", undefined)).toBe("RENDER ERROR (caught, main): plain");
    });
});

describe("renderErrorRootOptions", () => {
    it("logs caught and uncaught errors with their component stack, and survives a log that throws", () => {
        const lines: string[] = [];
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        const opts = renderErrorRootOptions("main", (l) => lines.push(l));
        opts.onCaughtError!(new Error("a"), { componentStack: "\n    at FileTab" });
        opts.onUncaughtError!(new Error("b"), { componentStack: "\n    at CockpitRoot" });
        expect(lines[0]).toMatch(/^RENDER ERROR \(caught, main\): Error: a[\s\S]*at FileTab$/);
        expect(lines[1]).toMatch(/^RENDER ERROR \(uncaught, main\): Error: b[\s\S]*at CockpitRoot$/);

        const throwing = renderErrorRootOptions("main", () => {
            throw new Error("no host");
        });
        expect(() => throwing.onCaughtError!(new Error("c"), { componentStack: "" })).not.toThrow();
        spy.mockRestore();
    });
});
