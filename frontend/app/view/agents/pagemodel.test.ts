// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    addressShown,
    allowedPageUrl,
    frameLoad,
    hasFrame,
    keptAddress,
    movedPage,
    nextPortState,
    openedPages,
    pageAgentOf,
    pageClickTarget,
    pageClickTip,
    pageFrameKey,
    pageFrameName,
    pageHostPort,
    portDot,
    portTip,
    prunedPages,
    readTypedAddress,
    reloadsInPlace,
    steppedAcross,
    type PortState,
} from "./pagemodel";

const HERE = "http://localhost:4321/docs";

describe("which address may show", () => {
    it("takes http on localhost or 127.0.0.1, on any port, with no user or password", () => {
        expect(allowedPageUrl("http://localhost:4321/docs?a=1#x")).toBe("http://localhost:4321/docs?a=1#x");
        expect(allowedPageUrl("http://127.0.0.1:8080")).toBe("http://127.0.0.1:8080/");
        expect(allowedPageUrl("http://localhost")).toBe("http://localhost/");
        for (const no of [
            "https://localhost:4321",
            "http://example.com",
            "http://127.0.0.2:4321",
            "http://u:p@localhost:4321",
            "http://u@localhost:4321",
            "localhost:4321/x",
            "chrome-error://chromewebdata/",
            "file:///c/a.html",
            "",
            undefined,
        ]) {
            expect(allowedPageUrl(no)).toBeNull();
        }
    });
});

describe("a typed address", () => {
    it("keeps the port for a path, and reads one without http:// as http", () => {
        expect(readTypedAddress("/docs", "http://localhost:4321/a")).toEqual({ to: "page", url: HERE });
        expect(readTypedAddress("  localhost:4321/docs ", "http://127.0.0.1:1/")).toEqual({ to: "page", url: HERE });
        expect(readTypedAddress("127.0.0.1:9000", HERE)).toEqual({ to: "page", url: "http://127.0.0.1:9000/" });
    });
    it("sends https and another host to the browser", () => {
        expect(readTypedAddress("https://localhost:4321", HERE)).toEqual({
            to: "browser",
            url: "https://localhost:4321/",
        });
        expect(readTypedAddress("example.com/a", HERE)).toEqual({ to: "browser", url: "http://example.com/a" });
        expect(readTypedAddress("//example.com/a", HERE)).toEqual({ to: "browser", url: "http://example.com/a" });
    });
    it("takes a scheme only at the start, so an address with another in it is read", () => {
        const local = "localhost:4321/login?next=http://localhost:4321/home";
        expect(readTypedAddress(local, HERE)).toEqual({ to: "page", url: `http://${local}` });
        expect(readTypedAddress("example.com/share?u=https://a.b/c", HERE)).toEqual({
            to: "browser",
            url: "http://example.com/share?u=https://a.b/c",
        });
    });
    it("does nothing with nonsense or another scheme", () => {
        expect(readTypedAddress("", HERE)).toBeNull();
        expect(readTypedAddress("hello world", HERE)).toBeNull();
        expect(readTypedAddress("file:///c/a.html", HERE)).toBeNull();
    });
});

describe("which click goes where", () => {
    it("opens the browser on Ctrl+click on Windows and Cmd+click on a Mac, else the panel", () => {
        expect(pageClickTarget({ ctrlKey: false, metaKey: false }, false)).toBe("page");
        expect(pageClickTarget({ ctrlKey: true, metaKey: false }, false)).toBe("browser");
        expect(pageClickTarget({ ctrlKey: false, metaKey: true }, false)).toBe("page");
        expect(pageClickTarget({ ctrlKey: false, metaKey: true }, true)).toBe("browser");
        expect(pageClickTarget({ ctrlKey: true, metaKey: false }, true)).toBe("page");
    });
    it("names both ways in the tip", () => {
        expect(pageClickTip(HERE, false)).toBe(`${HERE}\nClick to open beside the agent · Ctrl+click for the browser`);
        expect(pageClickTip(HERE, true)).toContain("Cmd+click for the browser");
    });
});

describe("the address", () => {
    it("is shown without its scheme, and without a lone slash", () => {
        expect(addressShown("http://localhost:4321/")).toBe("localhost:4321");
        expect(addressShown(HERE)).toBe("localhost:4321/docs");
        expect(addressShown("http://localhost:4321/?a=1#b")).toBe("localhost:4321/?a=1#b");
    });
    it("gives the port check its host and port", () => {
        expect(pageHostPort(HERE)).toEqual({ host: "localhost", port: 4321 });
        expect(pageHostPort("http://127.0.0.1/")).toEqual({ host: "127.0.0.1", port: 80 });
    });
    it("keeps the last one that may show, through a blocked page and a host that cannot say", () => {
        expect(keptAddress(HERE, "http://localhost:4321/a")).toBe("http://localhost:4321/a");
        expect(keptAddress(HERE, "chrome-error://chromewebdata/")).toBe(HERE);
        expect(keptAddress(HERE, "https://example.com/")).toBe(HERE);
        expect(keptAddress(HERE, null)).toBe(HERE);
    });
    it("reloads in place only a page that may show", () => {
        expect(reloadsInPlace(HERE)).toBe(true);
        expect(reloadsInPlace("chrome-error://chromewebdata/")).toBe(false);
        expect(reloadsInPlace(null)).toBe(false);
    });
    it("tells a new document from a move to a section of the same one", () => {
        expect(frameLoad(HERE, "http://localhost:4321/a")).toBe("src");
        expect(frameLoad(HERE, HERE)).toBe("src");
        expect(frameLoad(HERE, `${HERE}#top`)).toBe("anchor");
        expect(frameLoad(`${HERE}#a`, `${HERE}#b`)).toBe("anchor");
        // setting the same address with a section again would not load it
        expect(frameLoad(`${HERE}#a`, `${HERE}#a`)).toBe("remount");
    });
});

describe("the port's answers", () => {
    const run = (answers: boolean[]) => {
        let state: PortState = "checking";
        const seen: string[] = [];
        for (const a of answers) {
            const next = nextPortState(state, a);
            state = next.state;
            seen.push(`${state}${next.loadAgain ? "+load" : ""}`);
        }
        return seen;
    };

    it("shows the card while nothing ever answered, and the page once it does", () => {
        expect(run([false, false, true])).toEqual(["never", "never", "up"]);
    });
    it("leaves the page grey while the server is down, and loads it again when it is back", () => {
        expect(run([true, true, false, false, true, true])).toEqual(["up", "up", "down", "down", "up+load", "up"]);
    });
    it("has a frame once it has answered, and a dot and tip for each state", () => {
        expect((["checking", "never", "up", "down"] as const).map(hasFrame)).toEqual([false, false, true, true]);
        expect((["checking", "never", "up", "down"] as const).map(portDot)).toEqual(["checking", "down", "up", "down"]);
        expect(portTip("up", "localhost:4321")).toBe("The server answers");
        expect(portTip("down", "localhost:4321")).toBe("Nothing answers on localhost:4321");
        expect(portTip("never", "localhost:4321")).toBe("Nothing answers on localhost:4321");
        expect(portTip("checking", "localhost:4321")).toBe("Checking localhost:4321");
    });
});

const OTHER = "http://localhost:4322/other";

describe("a page that moves by itself", () => {
    const at = (url: string, behind: string[] = [], ahead: string[] = []) => ({
        ...openedPages({}, "a", url).a,
        port: "up" as PortState,
        behind,
        ahead,
    });

    it("keeps the address it left on another port, and nothing on its own", () => {
        expect(movedPage(at(HERE), OTHER)).toEqual(at(OTHER, [HERE]));
        expect(movedPage(at(HERE), "http://localhost:4321/x")).toEqual(at("http://localhost:4321/x"));
    });
    it("has nothing ahead any more", () => {
        expect(movedPage(at(HERE, [], [OTHER]), "http://localhost:4321/x").ahead).toEqual([]);
    });
    it("is not loaded a second time when the server it left had stopped", () => {
        const stopped = { ...at(HERE), port: "down" as const };
        const moved = movedPage(stopped, OTHER);
        expect(nextPortState(moved.port, true).loadAgain).toBe(false);
        const back = steppedAcross({ ...moved, port: "down" }, -1)!;
        expect(nextPortState(back.port, true).loadAgain).toBe(false);
        // on its own port the server is still the one that stopped
        expect(movedPage(stopped, "http://localhost:4321/x").port).toBe("down");
    });
    it("goes back over each port it left, and forward again", () => {
        const third = "http://127.0.0.1:4322/third";
        const far = movedPage(movedPage(at(HERE), OTHER), third);
        const back = steppedAcross(far, -1)!;
        expect(back).toEqual({ ...at(OTHER, [HERE], [third]), nav: 1 });
        const first = steppedAcross(back, -1)!;
        expect(first).toEqual({ ...at(HERE, [], [third, OTHER]), nav: 2 });
        expect(steppedAcross(first, -1)).toBeNull();
        expect(steppedAcross(steppedAcross(first, 1)!, 1)).toEqual({ ...far, nav: 4 });
    });
});

describe("one page per agent", () => {
    const first = openedPages({}, "a", HERE);
    it("starts one unasked", () => {
        expect(first.a).toEqual({ url: HERE, nav: 0, frame: 0, port: "checking", behind: [], ahead: [] });
    });
    it("keeps the frame and goes to the address on the same host and port", () => {
        const up = { a: { ...first.a, port: "up" as const, behind: [OTHER], ahead: [OTHER] } };
        expect(openedPages(up, "a", "http://localhost:4321/x").a).toEqual({
            url: "http://localhost:4321/x",
            nav: 1,
            frame: 0,
            port: "up",
            behind: [OTHER],
            ahead: [],
        });
    });
    it("starts afresh on another host or port", () => {
        const up = { a: { ...first.a, nav: 3, port: "up" as const, behind: [OTHER], ahead: [OTHER] } };
        expect(openedPages(up, "a", "http://127.0.0.1:4321/").a).toEqual({
            url: "http://127.0.0.1:4321/",
            nav: 0,
            frame: 1,
            port: "checking",
            behind: [],
            ahead: [],
        });
        const other = openedPages(up, "a", "http://localhost:4322/");
        expect(other.a).toMatchObject({ frame: 1, port: "checking" });
        expect(openedPages(other, "a", "http://localhost:4321/").a.frame).toBe(2);
    });
    it("drops the pages of agents that left, and keeps the rest as they were", () => {
        const two = openedPages(first, "b", HERE);
        expect(Object.keys(prunedPages(two, new Set(["b"])))).toEqual(["b"]);
        expect(prunedPages(two, new Set(["a", "b"]))).toBe(two);
    });
});

describe("the frame's names", () => {
    it("names the frame and its key by the agent, and reads the key back", () => {
        expect(pageFrameName("a1")).toBe("arc-page-a1");
        expect(pageFrameKey("a1")).toBe("page:a1");
        expect(pageAgentOf("page:a1")).toBe("a1");
        expect(pageAgentOf("t1")).toBeNull();
        expect(pageAgentOf(null)).toBeNull();
    });
});
