// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RpcApi } from "@/app/store/wshclientapi";
import {
    eventSubjectCounts,
    getFileSubject,
    handleWaveEvent,
    publishFileEvent,
    setWpsRpcClient,
    waveEventSubscribeSingle,
    waveEventUnsubscribe,
} from "./wps";

const win = vi.hoisted(() => ({ preview: false }));

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { EventSubCommand: vi.fn(), EventUnsubCommand: vi.fn() },
}));
vi.mock("@/app/store/windowtype", () => ({ isPreviewWindow: () => win.preview }));

function deterministicCrypto() {
    let n = 0;
    return { randomUUID: () => "id-" + ++n };
}

const client = { routeId: "wps-test" } as any;

describe("wps subscribe/unsubscribe", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        setWpsRpcClient(client);
        vi.stubGlobal("crypto", deterministicCrypto() as any);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        win.preview = false;
    });

    it("still unsubscribes the other events when one batch id is unknown", () => {
        const h1 = vi.fn();
        const h2 = vi.fn();
        waveEventSubscribeSingle({ eventType: "e1" as any, handler: h1 }); // id-1
        waveEventSubscribeSingle({ eventType: "e2" as any, handler: h2 }); // id-2
        // unknown id first (would abort the loop under the old `return`); valid e2 sub second
        waveEventUnsubscribe({ id: "id-999", eventType: "e2" }, { id: "id-2", eventType: "e2" });
        // e2 emptied -> unsubscribed server-side even though an earlier batch entry was unknown
        expect((RpcApi.EventUnsubCommand as any)).toHaveBeenCalledWith(expect.anything(), "e2", expect.anything());
        // and the unsubscribed handler no longer receives events, while the untouched one still does
        handleWaveEvent({ event: "e2" } as any);
        expect(h2).not.toHaveBeenCalled();
        handleWaveEvent({ event: "e1" } as any);
        expect(h1).toHaveBeenCalledTimes(1);
    });

    it("subscribes a scoped handler to just its scope", () => {
        waveEventSubscribeSingle({ eventType: "scoped" as any, scope: "block:1", handler: vi.fn() });
        expect(RpcApi.EventUnsubCommand).not.toHaveBeenCalled();
        expect(RpcApi.EventSubCommand).toHaveBeenCalledExactlyOnceWith(
            client,
            { event: "scoped", scopes: ["block:1"], allscopes: false },
            { noresponse: true }
        );
    });

    it("subscribes an unscoped handler to all scopes", () => {
        waveEventSubscribeSingle({ eventType: "unscoped" as any, handler: vi.fn() });
        expect(RpcApi.EventSubCommand).toHaveBeenCalledExactlyOnceWith(
            client,
            { event: "unscoped", scopes: [], allscopes: true },
            { noresponse: true }
        );
    });

    it("widens to all scopes once an unscoped handler joins a scoped one", () => {
        waveEventSubscribeSingle({ eventType: "widen" as any, scope: "block:1", handler: vi.fn() });
        waveEventSubscribeSingle({ eventType: "widen" as any, handler: vi.fn() });
        expect(RpcApi.EventSubCommand).toHaveBeenLastCalledWith(
            client,
            { event: "widen", scopes: [], allscopes: true },
            { noresponse: true }
        );
    });

    it("unsubscribes server-side once the last handler leaves", () => {
        const unsub = waveEventSubscribeSingle({ eventType: "last" as any, handler: vi.fn() });
        unsub();
        expect(RpcApi.EventUnsubCommand).toHaveBeenCalledExactlyOnceWith(client, "last", { noresponse: true });
    });

    it("sends nothing to the server from a preview window", () => {
        win.preview = true;
        const unsub = waveEventSubscribeSingle({ eventType: "preview" as any, handler: vi.fn() });
        unsub();
        expect(RpcApi.EventSubCommand).not.toHaveBeenCalled();
        expect(RpcApi.EventUnsubCommand).not.toHaveBeenCalled();
    });

    it("ignores an unsubscribe for an event nobody subscribed to", () => {
        expect(() => waveEventUnsubscribe({ id: "id-1", eventType: "never" })).not.toThrow();
        expect(RpcApi.EventSubCommand).not.toHaveBeenCalled();
        expect(RpcApi.EventUnsubCommand).not.toHaveBeenCalled();
    });

    it("removes only the handler whose id matches and keeps the event subscribed", () => {
        const first = vi.fn();
        const second = vi.fn();
        waveEventSubscribeSingle({ eventType: "pair" as any, handler: first }); // id-1
        waveEventSubscribeSingle({ eventType: "pair" as any, handler: second }); // id-2
        waveEventUnsubscribe({ id: "id-2", eventType: "pair" });
        handleWaveEvent({ event: "pair" } as any);
        expect(first).toHaveBeenCalledTimes(1);
        expect(second).not.toHaveBeenCalled();
        expect(RpcApi.EventUnsubCommand).not.toHaveBeenCalled();
        expect(RpcApi.EventSubCommand).toHaveBeenCalledTimes(3);
        expect(RpcApi.EventSubCommand).toHaveBeenLastCalledWith(
            client,
            { event: "pair", scopes: [], allscopes: true },
            { noresponse: true }
        );
    });

    it("keeps every handler when the id is unknown", () => {
        const first = vi.fn();
        const second = vi.fn();
        waveEventSubscribeSingle({ eventType: "keep" as any, handler: first });
        waveEventSubscribeSingle({ eventType: "keep" as any, handler: second });
        waveEventUnsubscribe({ id: "id-999", eventType: "keep" });
        handleWaveEvent({ event: "keep" } as any);
        expect(first).toHaveBeenCalledTimes(1);
        expect(second).toHaveBeenCalledTimes(1);
        expect(RpcApi.EventSubCommand).toHaveBeenCalledTimes(2);
    });
});

// The blockfile handler (global.ts) used getFileSubject to hand each event on, which made a subject per zone and took a
// reference per event that nothing released: the census showed file subjects 6 -> 37 over two hours (1.17.0,
// 2026-12-09) and 79 for 22 mounted terminals in another session. Holding one is the pane's (termwrap) business only.
describe("file subjects", () => {
    const event = (zoneid: string, data64 = "eA=="): WSFileEventData =>
        ({ zoneid, filename: "term", fileop: "append", data64 }) as WSFileEventData;

    it("keeps nothing for an event no pane holds a subject for", () => {
        publishFileEvent(event("zone-unheld"));
        publishFileEvent(event("zone-unheld"));
        expect(eventSubjectCounts().files).toBe(0);
    });

    it("hands each event to the pane holding the subject, and lets go when the pane closes", () => {
        const subject = getFileSubject("zone-pane", "term");
        const got: WSFileEventData[] = [];
        subject.subscribe((d) => got.push(d));
        for (let i = 0; i < 5; i++) {
            publishFileEvent(event("zone-pane"));
        }
        publishFileEvent(event("zone-other"));
        expect(got).toHaveLength(5);
        expect(eventSubjectCounts().files).toBe(1);
        subject.release();
        expect(eventSubjectCounts().files).toBe(0);
        expect(subject.closed || subject.isStopped).toBe(true);
    });

    it("keeps a subject two holders share until the last lets go", () => {
        const pane = getFileSubject("zone-shared", "term");
        const signin = getFileSubject("zone-shared", "term");
        const got: string[] = [];
        signin.subscribe(() => got.push("signin"));
        pane.release();
        publishFileEvent(event("zone-shared"));
        expect(got).toEqual(["signin"]);
        expect(eventSubjectCounts().files).toBe(1);
        signin.release();
        expect(eventSubjectCounts().files).toBe(0);
    });
});
