// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { ErrorInfo, RootOptions } from "react-dom/client";

// how many lines of React's component stack a log line keeps: the innermost components name the view that threw, the
// rest climb to the root through providers nobody reads
const COMPONENT_STACK_LINES = 12;

/** The waveapp.log line for an error a view threw while it rendered: the error's own stack, then the components it threw
 * in, innermost first, so the next crash names its view (a minified bundle's stack alone names none). `kind`: "caught"
 * when a boundary drew its fallback, "uncaught" when none did and the root went blank. */
export function renderErrorLine(
    where: string,
    kind: "caught" | "uncaught",
    error: unknown,
    componentStack: string | null | undefined
): string {
    const err = error as { message?: unknown; stack?: unknown } | null | undefined;
    const message = err?.message != null ? String(err.message) : String(error);
    const stack = typeof err?.stack === "string" ? err.stack : "";
    const head = stack.includes(message) ? stack : `${message}\n${stack}`;
    const components = (componentStack ?? "")
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l !== "");
    const kept = components.slice(0, COMPONENT_STACK_LINES);
    const more = components.length - kept.length;
    const tail =
        kept.length === 0 ? "" : `\ncomponents:\n    ${kept.join("\n    ")}${more > 0 ? `\n    … ${more} more` : ""}`;
    return `RENDER ERROR (${kind}, ${where}): ${head.trimEnd()}${tail}`;
}

/** createRoot's options that write every render error, caught by a boundary or not, to `log` with its component stack.
 * Without them React reports an uncaught one to window "error" with no component named, and a caught one only to the
 * console, which waveapp.log never sees. */
export function renderErrorRootOptions(where: string, log: (line: string) => void): RootOptions {
    const report = (kind: "caught" | "uncaught") => (error: unknown, info: ErrorInfo) => {
        console.error(error);
        try {
            log(renderErrorLine(where, kind, error, info?.componentStack));
        } catch {
            // logging never breaks the page
        }
    };
    return { onCaughtError: report("caught"), onUncaughtError: report("uncaught") };
}
