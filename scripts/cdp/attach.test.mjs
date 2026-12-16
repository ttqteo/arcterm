import { describe, expect, it } from "vitest";
import { SHOT_TIMEOUT_ERROR, commandTimeoutMessage, commandTimeoutMs, findPageByUrl, pickMainTarget, waitFor } from "./attach.mjs";

// an ev that answers from a script of results, one per call; an Error entry throws like a destroyed context
const scripted = (answers) => {
    let calls = 0;
    const ev = async () => {
        const a = answers[Math.min(calls++, answers.length - 1)];
        if (a instanceof Error) throw a;
        return a;
    };
    return { ev, calls: () => calls };
};

const page = (id, url) => ({ id, type: "page", url, webSocketDebuggerUrl: `ws://localhost:9222/devtools/page/${id}` });
const MAIN = page("main", "http://localhost:5174/");
const SIDECAR = page("sidecar", "http://localhost:5174/sidecar.html");
const TRAY = page("tray", "http://localhost:5174/tray.html");
const FILE_WINDOW = page("file-window", "http://localhost:5174/filewindow.html?abs=C%3A%2Fx%2Fa.md&view=preview");

describe("pickMainTarget", () => {
    it("takes the main page when the Sidecar and tray pages are open beside it", () => {
        expect(pickMainTarget([MAIN, SIDECAR, TRAY])).toBe(MAIN);
    });

    it("still takes the main page when the Sidecar page is listed first", () => {
        expect(pickMainTarget([SIDECAR, MAIN])).toBe(MAIN);
        expect(pickMainTarget([SIDECAR, TRAY, MAIN])).toBe(MAIN);
    });

    it("reads a packaged build's host and a query or hash on the page's url the same way", () => {
        const side = page("s", "http://tauri.localhost/sidecar.html?x=1");
        const tray = page("t", "http://tauri.localhost/tray.html#a");
        const main = page("m", "http://tauri.localhost/index.html");
        expect(pickMainTarget([side, tray, main])).toBe(main);
    });

    it("prefers the dev server on :5174, then any other local page", () => {
        const onAnotherPort = page("p", "http://localhost:5199/");
        expect(pickMainTarget([onAnotherPort, MAIN])).toBe(MAIN);
        expect(pickMainTarget([SIDECAR, onAnotherPort])).toBe(onAnotherPort);
        expect(pickMainTarget([page("q", "http://127.0.0.1:5180/#/x")])).toBeDefined();
    });

    it("never takes a remote page, even one whose url holds 'arc' or 'wave' (a person's own Chrome on the port)", () => {
        const search = page("s", "http://mp.vndev/#/search?src=hot&mode=filters");
        const wave = page("w", "https://wave.example.com/");
        expect(pickMainTarget([search, MAIN])).toBe(MAIN);
        expect(pickMainTarget([search, wave])).toBeUndefined();
        expect(pickMainTarget([page("t", "http://localhost.evil.com/")])).toBeUndefined();
    });

    it("never takes a target that is not a page", () => {
        const worker = { id: "w", type: "service_worker", url: "http://localhost:5174/sw.js" };
        expect(pickMainTarget([worker, MAIN])).toBe(MAIN);
        expect(pickMainTarget([worker])).toBeUndefined();
    });

    it("finds no main page when only the Sidecar and tray pages are open", () => {
        expect(pickMainTarget([SIDECAR, TRAY])).toBeUndefined();
        expect(pickMainTarget([])).toBeUndefined();
    });

    it("never takes a file window's page, whatever its query, and finds none when only file windows are open", () => {
        expect(pickMainTarget([FILE_WINDOW, MAIN])).toBe(MAIN);
        expect(pickMainTarget([MAIN, FILE_WINDOW, SIDECAR, TRAY])).toBe(MAIN);
        const packaged = page("f", "http://tauri.localhost/filewindow.html?abs=a&pinned=1#x");
        const main = page("m", "http://tauri.localhost/index.html");
        expect(pickMainTarget([packaged, main])).toBe(main);
        expect(pickMainTarget([FILE_WINDOW])).toBeUndefined();
        expect(pickMainTarget([FILE_WINDOW, page("f2", "http://localhost:5174/filewindow.html")])).toBeUndefined();
    });
});

describe("findPageByUrl", () => {
    it("finds the Sidecar page whatever its place in the list", () => {
        expect(findPageByUrl([MAIN, TRAY, SIDECAR], /\/sidecar\.html/)).toBe(SIDECAR);
        expect(findPageByUrl([SIDECAR, MAIN], "sidecar.html")).toBe(SIDECAR);
    });

    it("finds a file window's page by its query-bearing url, the first of several", () => {
        const second = page("file-window-2", "http://localhost:5174/filewindow.html?abs=b");
        expect(findPageByUrl([MAIN, FILE_WINDOW, second], /\/filewindow\.html(?:[?#]|$)/i)).toBe(FILE_WINDOW);
        expect(findPageByUrl([MAIN, SIDECAR], /\/filewindow\.html(?:[?#]|$)/i)).toBeUndefined();
    });

    it("is undefined when no page matches, and a non-page target never does", () => {
        expect(findPageByUrl([MAIN, TRAY], /sidecar\.html/)).toBeUndefined();
        const worker = { id: "w", type: "service_worker", url: "http://localhost:5174/sidecar.html" };
        expect(findPageByUrl([worker], /sidecar\.html/)).toBeUndefined();
    });
});

describe("waitFor", () => {
    it("keeps polling through a reload's destroyed context until the expression holds", async () => {
        const s = scripted([new Error("Execution context was destroyed"), false, true]);
        expect(await waitFor(s.ev, "x", 1000, 1)).toBe(true);
        expect(s.calls()).toBe(3);
    });

    it("is false once the time runs out on an expression that never holds", async () => {
        const s = scripted([false]);
        expect(await waitFor(s.ev, "x", 20, 5)).toBe(false);
        expect(s.calls()).toBeGreaterThan(1);
    });

    it("answers at once when the expression already holds", async () => {
        const s = scripted([true]);
        expect(await waitFor(s.ev, "x", 0)).toBe(true);
        expect(s.calls()).toBe(1);
    });
});

// a page that is not drawing answers no screenshot: run 0b3a8217 round 2 waited 120 s on each, until the Final ran out of time
describe("commandTimeoutMs", () => {
    it("gives a screenshot far less time than a command that may await an RPC", () => {
        expect(commandTimeoutMs("Page.captureScreenshot")).toBe(30_000);
        expect(commandTimeoutMs("Runtime.evaluate")).toBe(120_000);
    });

    it("says a screenshot that timed out got no frame, in words verify.mjs looks for", () => {
        const msg = commandTimeoutMessage("Page.captureScreenshot", 30_000);
        expect(msg.startsWith(SHOT_TIMEOUT_ERROR)).toBe(true);
        expect(msg).toContain("covered or minimized");
        expect(commandTimeoutMessage("Runtime.evaluate", 5)).toBe("CDP Runtime.evaluate timed out after 5ms");
    });
});
