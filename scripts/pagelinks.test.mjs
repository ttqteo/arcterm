// src-tauri/src/pagelinks.js runs in every frame of the main window; here it runs against a stand-in window.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { describe, expect, it } from "vitest";

const source = readFileSync("src-tauri/src/pagelinks.js", "utf8");

// A window that dispatches a click as a browser does at the window: the capture listeners, then the page's own handler
// on the link, then the bubble listeners, each pass over the list as it stands when the pass starts.
function frame({ name = "arc-page-a1", top = {}, parent = top, activation = { isActive: true } } = {}) {
    const listeners = [];
    const opened = [];
    const win = {
        name,
        addEventListener(type, fn, capture = false) {
            if (!listeners.some((l) => l.type === type && l.fn === fn && l.capture === capture)) {
                listeners.push({ type, fn, capture });
            }
        },
        removeEventListener(type, fn, capture = false) {
            const i = listeners.findIndex((l) => l.type === type && l.fn === fn && l.capture === capture);
            if (i >= 0) listeners.splice(i, 1);
        },
        open: (...args) => {
            opened.push(args[0]);
            return args;
        },
        navigator: { userActivation: activation },
        document: { baseURI: "http://localhost:4321/docs/" },
        URL,
        queueMicrotask,
    };
    win.window = win;
    const original = win.open;
    win.top = top ?? win;
    win.parent = parent ?? win;
    vm.runInNewContext(source, win);

    const run = (event, capture) =>
        listeners.filter((l) => l.type === event.type && l.capture === capture).forEach((l) => l.fn(event));

    async function click(href, { onPage, target = "", svg = false, ...init } = {}) {
        const url = new URL(href, win.document.baseURI);
        // an SVG link's properties are SVGAnimatedStrings, and it has no protocol or hostname
        const link = {
            localName: "a",
            getAttribute: (name) => ({ href, target })[name] ?? null,
            ...(svg
                ? { href: { baseVal: href }, target: { baseVal: target } }
                : { href, target, protocol: url.protocol, hostname: url.hostname }),
        };
        const event = {
            type: "click",
            isTrusted: true,
            button: 0,
            ctrlKey: false,
            shiftKey: false,
            altKey: false,
            metaKey: false,
            defaultPrevented: false,
            preventDefault() {
                this.defaultPrevented = true;
            },
            stopped: false,
            stopPropagation() {
                this.stopped = true;
            },
            stopImmediatePropagation() {
                this.stopped = true;
            },
            composedPath: () => [{ localName: "span" }, link, win],
            ...init,
        };
        run(event, true);
        onPage?.(event, win);
        // the microtasks run once the page's handler has returned
        await new Promise((done) => setTimeout(done));
        if (!event.stopped) run(event, false);
        return event;
    }
    return { win, opened, click, original };
}

describe("pagelinks.js", () => {
    it.each(["https://example.com/docs", "http://example.com/", "http://192.168.1.4:3000/", "https://localhost:8443/"])(
        "opens and cancels a clicked outside link: %s",
        async (href) => {
            const page = frame();
            const event = await page.click(href);
            expect(page.opened).toEqual([href]);
            expect(event.defaultPrevented).toBe(true);
        }
    );

    it.each(["http://localhost:5173/about", "http://127.0.0.1:8000/", "mailto:dev@example.com"])(
        "leaves alone %s",
        async (href) => {
            const page = frame();
            expect((await page.click(href)).defaultPrevented).toBe(false);
            expect(page.opened).toEqual([]);
        }
    );

    it.each([
        ["a Ctrl click", { ctrlKey: true }],
        ["a Shift click", { shiftKey: true }],
        ["an Alt click", { altKey: true }],
        ["a Meta click", { metaKey: true }],
        ["a middle click", { button: 1 }],
        ["an untrusted click", { isTrusted: false }],
    ])("leaves alone %s", async (_, init) => {
        const page = frame();
        expect((await page.click("https://example.com/", init)).defaultPrevented).toBe(false);
        expect(page.opened).toEqual([]);
    });

    it("leaves alone a click the page cancelled", async () => {
        const page = frame();
        await page.click("https://example.com/", { onPage: (e) => e.preventDefault() });
        expect(page.opened).toEqual([]);
    });

    it("leaves alone a click the page cancelled on window, listening after the script", async () => {
        const page = frame();
        page.win.addEventListener("click", (e) => e.preventDefault());
        await page.click("https://example.com/");
        await page.click("https://example.com/");
        expect(page.opened).toEqual([]);
    });

    it("opens a link once per click", async () => {
        const page = frame();
        await page.click("https://example.com/a");
        await page.click("https://example.com/b");
        expect(page.opened).toEqual(["https://example.com/a", "https://example.com/b"]);
    });

    it.each(["stopPropagation", "stopImmediatePropagation"])(
        "opens and cancels a link the page stopped with %s, once",
        async (stop) => {
            const page = frame();
            const event = await page.click("https://example.com/", {
                onPage: (e) => {
                    e[stop]();
                    e[stop]();
                },
            });
            expect(page.opened).toEqual(["https://example.com/"]);
            expect(event.defaultPrevented).toBe(true);
        }
    );

    it("leaves alone a click the page stopped and cancelled", async () => {
        const page = frame();
        await page.click("https://example.com/", {
            onPage: (e) => {
                e.stopPropagation();
                e.preventDefault();
            },
        });
        expect(page.opened).toEqual([]);
    });

    it("leaves alone a stopped click on a localhost link", async () => {
        const page = frame();
        const event = await page.click("http://localhost:5173/about", { onPage: (e) => e.stopPropagation() });
        expect(event.defaultPrevented).toBe(false);
        expect(page.opened).toEqual([]);
    });

    it.each([
        ["an app's frame", { name: "arc-app-t1" }],
        ["a frame with another name", { name: "preview" }],
        ["the cockpit's own page", { name: "", top: null }],
        ["a frame nested in a page", { parent: {} }],
    ])("does nothing in %s", async (_, opts) => {
        const page = frame(opts);
        expect((await page.click("https://example.com/")).defaultPrevented).toBe(false);
        expect(page.opened).toEqual([]);
    });

    it("lets window.open through only with a click or key behind it", () => {
        const none = frame({ activation: { isActive: false } });
        expect(none.win.open("https://example.com/")).toBeNull();
        expect(none.opened).toEqual([]);
        const active = frame();
        expect(active.win.open("https://example.com/", "_blank", "noopener")).toEqual([
            "https://example.com/",
            "_blank",
            "noopener",
        ]);
        expect(active.opened).toEqual(["https://example.com/"]);
    });

    it.each(["_self", "_parent", "_TOP"])("lets window.open(url, %s) through with no click", (target) => {
        const page = frame({ activation: { isActive: false } });
        page.win.open("https://example.com/", target);
        expect(page.opened).toEqual(["https://example.com/"]);
    });

    it("leaves window.open as it is where the WebKit cannot say", () => {
        const page = frame({ activation: null });
        page.win.open("https://example.com/");
        expect(page.opened).toEqual(["https://example.com/"]);
    });

    it("cancels a script's click on a _blank link without a click behind it", async () => {
        const none = frame({ activation: { isActive: false } });
        const init = { target: "_blank", isTrusted: false };
        expect((await none.click("https://example.com/", init)).defaultPrevented).toBe(true);
        expect((await none.click("https://example.com/", { ...init, svg: true })).defaultPrevented).toBe(true);
        const active = frame();
        expect((await active.click("https://example.com/", init)).defaultPrevented).toBe(false);
        expect(none.opened).toEqual([]);
    });

    it("opens a clicked outside link in an SVG, and leaves a local or a broken one to the page", async () => {
        const page = frame();
        expect((await page.click("https://example.com/", { svg: true })).defaultPrevented).toBe(true);
        expect((await page.click("/docs", { svg: true })).defaultPrevented).toBe(false);
        expect((await page.click("http://localhost:3000/", { svg: true })).defaultPrevented).toBe(false);
        const broken = { composedPath: () => [{ localName: "a", href: { baseVal: "http://" }, getAttribute: () => null }] };
        expect((await page.click("https://example.com/", broken)).defaultPrevented).toBe(false);
        expect(page.opened).toEqual(["https://example.com/"]);
    });

    it("opens a clicked outside link even when the page has used up its click", async () => {
        const page = frame({ activation: { isActive: false } });
        await page.click("https://example.com/");
        expect(page.opened).toEqual(["https://example.com/"]);
    });

    it("keeps window.open as it was in a frame of another name", () => {
        const page = frame({ name: "preview", activation: { isActive: false } });
        expect(page.win.open).toBe(page.original);
    });
});
