// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { atom } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
const openExternal = vi.fn();
vi.mock("@tauri-apps/api/core", () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}) }));
vi.mock("@/app/store/global", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/app/store/global")>()),
    getApi: () => ({ openExternal }),
}));

import { railPanelsAtom } from "./agentrailstore";
import type { AgentsViewModel } from "./agents";
import { appLoadingAtom, appSeenAtom, appSlotAtom, lastAppRect, setAppLoading, setAppSlot } from "./appstore";
import {
    checkPagePort,
    closePage,
    openPage,
    openPageInBrowser,
    pagesAtom,
    prunePages,
    reloadPage,
    submitPageAddress,
    trackPageAddress,
} from "./pagestore";
import { railVisibleAtom } from "./railstore";

const HERE = "http://localhost:4321/docs";
const model = {
    focusIdAtom: atom<string | undefined>(undefined),
    surfaceAtom: atom("cockpit"),
} as unknown as AgentsViewModel;

// what the host answers, per command
let address: string | null = HERE;
let answers = true;
let reloads = true;

beforeEach(() => {
    address = HERE;
    answers = true;
    reloads = true;
    openExternal.mockReset();
    invoke.mockReset();
    invoke.mockImplementation((cmd: string) => {
        const by: Record<string, unknown> = {
            app_frame_address: address,
            port_answers: answers,
            app_frame_action: reloads,
        };
        return Promise.resolve(by[cmd]);
    });
    globalStore.set(pagesAtom, {});
    globalStore.set(appLoadingAtom, {});
    globalStore.set(appSeenAtom, {});
});

const page = () => globalStore.get(pagesAtom).a;

describe("openPage", () => {
    it("shows the agent and its panel on the Page tab, one page per agent", () => {
        openPage(model, "a", HERE);
        openPage(model, "a", "http://localhost:4321/x");
        expect(Object.keys(globalStore.get(pagesAtom))).toEqual(["a"]);
        expect(page()).toMatchObject({ url: "http://localhost:4321/x", nav: 1 });
        expect(globalStore.get(railPanelsAtom).a.tab).toBe("page");
        expect(globalStore.get(railVisibleAtom)).toBe(true);
        expect(globalStore.get(model.focusIdAtom)).toBe("a");
        expect(globalStore.get(model.surfaceAtom)).toBe("agent");
    });
});

describe("the port's answers", () => {
    it("asks for the page's host and port, and loads it again when the server is back", async () => {
        openPage(model, "a", HERE);
        await checkPagePort("a");
        expect(invoke).toHaveBeenCalledWith("port_answers", { host: "localhost", port: 4321 });
        expect(page()).toMatchObject({ port: "up", nav: 0 });
        answers = false;
        await checkPagePort("a");
        expect(page().port).toBe("down");
        answers = true;
        await checkPagePort("a");
        expect(page()).toMatchObject({ port: "up", nav: 1 });
    });
});

describe("the tracked address", () => {
    it("follows the frame, and keeps the last one that may show", async () => {
        openPage(model, "a", HERE);
        address = "http://localhost:4321/next";
        await trackPageAddress("a");
        expect(page()).toMatchObject({ url: "http://localhost:4321/next", nav: 0 });
        address = "chrome-error://chromewebdata/";
        await trackPageAddress("a");
        expect(page().url).toBe("http://localhost:4321/next");
        expect(invoke).toHaveBeenCalledWith("app_frame_address", { name: "arc-page-a" });
    });
    it("changes only the url on another port, so the frame stays", async () => {
        openPage(model, "a", HERE);
        const before = page();
        address = "http://localhost:4322/from-a";
        await trackPageAddress("a");
        expect(page()).toEqual({ ...before, url: address });
    });
    it("drops a read that a newer navigation overtook", async () => {
        openPage(model, "a", HERE);
        const tracked = trackPageAddress("a");
        submitPageAddress("a", "/typed");
        await tracked;
        expect(page().url).toBe("http://localhost:4321/typed");
    });
    it("is not read while the page loads", async () => {
        openPage(model, "a", HERE);
        setAppLoading("page:a", true);
        address = "http://localhost:4321/old";
        await trackPageAddress("a");
        expect(page().url).toBe(HERE);
    });
});

describe("Reload", () => {
    const actions = () => invoke.mock.calls.filter((c) => c[0] === "app_frame_action");

    it("reloads a page that may show where it is", async () => {
        openPage(model, "a", HERE);
        await reloadPage("a");
        expect(actions()).toEqual([["app_frame_action", { name: "arc-page-a", action: "reload" }]]);
        expect(page().nav).toBe(0);
    });
    it("loads the kept address for a blocked page, without reloading it", async () => {
        openPage(model, "a", HERE);
        address = "chrome-error://chromewebdata/";
        await reloadPage("a");
        expect(actions()).toEqual([]);
        expect(page()).toMatchObject({ url: HERE, nav: 1 });
    });
    it("loads the kept address where the host cannot", async () => {
        openPage(model, "a", HERE);
        address = null;
        await reloadPage("a");
        expect(page().nav).toBe(1);
        address = HERE;
        reloads = false;
        await reloadPage("a");
        expect(page().nav).toBe(2);
    });
});

describe("the header", () => {
    it("goes to a typed local address, and sends another to the browser", () => {
        openPage(model, "a", HERE);
        submitPageAddress("a", "/x");
        expect(page().url).toBe("http://localhost:4321/x");
        submitPageAddress("a", "example.com");
        expect(openExternal).toHaveBeenCalledWith("http://example.com/");
        expect(page().url).toBe("http://localhost:4321/x");
    });
    it("opens in the browser the address the frame is on", async () => {
        openPage(model, "a", HERE);
        address = "http://localhost:4321/moved";
        await openPageInBrowser("a");
        expect(openExternal).toHaveBeenCalledWith("http://localhost:4321/moved");
    });
});

describe("a page that goes", () => {
    const shown = () => {
        openPage(model, "a", HERE);
        const rect = { left: 1, top: 2, width: 3, height: 4 };
        setAppSlot({ tabId: "page:a", rect });
        setAppLoading("page:a", true);
        globalStore.set(appSeenAtom, { "page:a": 5 });
    };
    const expectGone = () => {
        expect(page()).toBeUndefined();
        expect(globalStore.get(appSlotAtom)).toBeNull();
        expect(globalStore.get(appLoadingAtom)).toEqual({});
        expect(globalStore.get(appSeenAtom)).toEqual({});
        expect(lastAppRect("page:a")).toBeNull();
    };

    it("goes with its seen, loading and rect entries when closed", () => {
        shown();
        closePage("a");
        expectGone();
    });
    it("goes when its agent leaves the roster", () => {
        shown();
        openPage(model, "b", HERE);
        prunePages(new Set(["b"]));
        expectGone();
        expect(globalStore.get(pagesAtom).b).toBeDefined();
    });
});
