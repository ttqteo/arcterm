// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./ws", () => ({ addWSReconnectHandler: vi.fn(), initGlobalWS: vi.fn(), globalWS: undefined }));
vi.mock("@/app/store/wps", () => ({ setWpsRpcClient: vi.fn(), wpsReconnectHandler: vi.fn() }));
vi.mock("@/util/endpoints", () => ({ getWSServerEndpoint: () => "" }));

import { sendRpcCommand, setDefaultRouter } from "./wshrpcutil-base";

class FakeRouter {
    sent: RpcMessage[] = [];
    recvRpcMessage(msg: RpcMessage): void {
        this.sent.push(msg);
    }
}

let router: FakeRouter;

beforeEach(() => {
    router = new FakeRouter();
    setDefaultRouter(router as any);
});

describe("sendRpcCommand", () => {
    it("forwards the message to the default router", () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        sendRpcCommand(openRpcs, { command: "x", reqid: "r1" });
        expect(router.sent).toEqual([{ command: "x", reqid: "r1" }]);
    });

    it("returns null when the message has no reqid (fire-and-forget)", () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x" });
        expect(gen).toBeNull();
    });
});

describe("rpcResponseGenerator (via sendRpcCommand)", () => {
    it("registers an open rpc, yields response data, then terminates on a non-cont message", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r1" });
        expect(openRpcs.has("r1")).toBe(true);
        openRpcs.get("r1")!.msgFn({ resid: "r1", data: "hello" });
        const first = await gen.next(false);
        expect(first.value).toBe("hello");
        const done = await gen.next(false);
        expect(done.done).toBe(true);
        expect(openRpcs.has("r1")).toBe(false);
    });

    it("throws when a response carries an error", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r2" });
        openRpcs.get("r2")!.msgFn({ resid: "r2", error: "boom" });
        await expect(gen.next(false)).rejects.toThrow("boom");
        expect(openRpcs.has("r2")).toBe(false);
    });

    it("cancels and stops when the consumer signals termination", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r3" });
        router.sent = [];
        openRpcs.get("r3")!.msgFn({ resid: "r3", data: "d1", cont: true });
        await gen.next(false);
        openRpcs.get("r3")!.msgFn({ resid: "r3", data: "d2", cont: true });
        const res = await gen.next(true);
        expect(res.done).toBe(true);
        expect(router.sent.some((m) => m.reqid === "r3" && m.cancel === true)).toBe(true);
        expect(openRpcs.has("r3")).toBe(false);
    });

    it("sends a wire cancel on gen.return() even while parked awaiting the next chunk (quiet stream)", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r5" });
        openRpcs.get("r5")!.msgFn({ resid: "r5", data: "d1", cont: true });
        await gen.next(false); // consume the first chunk -> generator yields "d1"
        router.sent = [];
        // drive one more next() that finds the queue empty -> the generator parks at `await
        // signalPromise`, which never resolves for a quiet stream. return()'s own finally can't fire
        // from here, so a finally-based cancel would be missed; assert the cancel goes out anyway.
        void gen.next(false);
        void gen.return(undefined); // card unmount
        expect(router.sent.some((m) => m.reqid === "r5" && m.cancel === true)).toBe(true);
    });

    // the server answers a cancel with nothing (cancelRequest closes the handler, Finalize then sends no final
    // message), so the parked generator must end itself: left parked, its entry, its timer and the consumer's loop
    // (with the transcript lines it holds) stayed for good, ~950 streams after six hours (census 2026-12-08)
    it("lets go of a stream stopped while parked: the consumer's loop ends and no open rpc entry stays", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r12" });
        openRpcs.get("r12")!.msgFn({ resid: "r12", data: "d1", cont: true });
        let ended = false;
        const loop = (async () => {
            for await (const _chunk of gen) {
                // a live transcript pane draws each chunk
            }
            ended = true;
        })();
        await new Promise((r) => setTimeout(r, 0)); // the loop takes d1 and parks
        void gen.return(undefined); // the pane closes
        const timedOut = new Promise((r) => setTimeout(() => r("still parked"), 50));
        await Promise.race([loop, timedOut]);
        expect(ended).toBe(true);
        expect(openRpcs.size).toBe(0);
    });

    it("does not send a cancel when the stream completes naturally (no return() on normal end)", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r6" });
        router.sent = [];
        openRpcs.get("r6")!.msgFn({ resid: "r6", data: "d1", cont: false }); // final chunk
        await gen.next(false); // yields d1
        const done = await gen.next(false); // sees !cont -> returns (natural completion)
        expect(done.done).toBe(true);
        expect(router.sent.some((m) => m.cancel === true)).toBe(false);
    });

    it("keeps yielding a stream until a chunk without cont ends it", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r7" });
        const msgFn = openRpcs.get("r7")!.msgFn;
        msgFn({ resid: "r7", data: "d1", cont: true });
        msgFn({ resid: "r7", data: "d2", cont: true });
        msgFn({ resid: "r7", data: "d3" });
        expect(await gen.next(false)).toStrictEqual({ value: "d1", done: false });
        expect(await gen.next(false)).toStrictEqual({ value: "d2", done: false });
        expect(await gen.next(false)).toStrictEqual({ value: "d3", done: false });
        expect(await gen.next(false)).toStrictEqual({ value: undefined, done: true });
    });

    it("wakes for a chunk that arrives while the stream is parked", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r8" });
        const msgFn = openRpcs.get("r8")!.msgFn;
        msgFn({ resid: "r8", data: "d1", cont: true });
        await gen.next(false);
        const parked = gen.next(false); // queue empty: waits for the next chunk
        msgFn({ resid: "r8", data: "d2", cont: true });
        const stillParked = new Promise((r) => setTimeout(() => r("still parked"), 50));
        expect(await Promise.race([parked, stillParked])).toStrictEqual({ value: "d2", done: false });
    });

    it("ends without yielding on a final message that carries no data", async () => {
        const openRpcs = new Map<string, ClientRpcEntry>();
        const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r9" });
        openRpcs.get("r9")!.msgFn({ resid: "r9" });
        expect(await gen.next(false)).toStrictEqual({ value: undefined, done: true });
    });

    describe("timeout path", () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());

        it("injects a timeout error when no response arrives", async () => {
            const openRpcs = new Map<string, ClientRpcEntry>();
            const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r4", timeout: 1000 });
            vi.advanceTimersByTime(1000);
            await expect(gen.next(false)).rejects.toThrow(/EC-TIME/);
        });

        // the client gives up, but the router keeps the call's route until an answer passes through it, and a call
        // whose answer never comes (lost in a backlog or across a reconnect) kept it for good: the census showed routed
        // rpcs 14 -> 62 over two hours while the open ones stayed 9-18 (1.17.0, 2026-12-09)
        it("cancels a call it gives up on, so the router lets go of its route", async () => {
            const openRpcs = new Map<string, ClientRpcEntry>();
            const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r13", timeout: 1000 });
            router.sent = [];
            vi.advanceTimersByTime(1000);
            await expect(gen.next(false)).rejects.toThrow(/EC-TIME/);
            expect(router.sent).toEqual([{ reqid: "r13", cancel: true }]);
            expect(openRpcs.size).toBe(0);
        });

        it("sets no timeout when the bound is zero", async () => {
            const openRpcs = new Map<string, ClientRpcEntry>();
            const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r10" }, 0);
            vi.advanceTimersByTime(1000);
            openRpcs.get("r10")!.msgFn({ resid: "r10", data: "late" });
            expect(await gen.next(false)).toStrictEqual({ value: "late", done: false });
        });

        it("clears its timeout once the response lands", async () => {
            const openRpcs = new Map<string, ClientRpcEntry>();
            const gen = sendRpcCommand(openRpcs, { command: "x", reqid: "r11", timeout: 1000 });
            openRpcs.get("r11")!.msgFn({ resid: "r11", data: "v" });
            await gen.next(false);
            expect(await gen.next(false)).toStrictEqual({ value: undefined, done: true });
            expect(vi.getTimerCount()).toBe(0);
        });
    });
});

describe("WshClient.wshRpcCall without a timeout", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    // a lost response (a dropped link, a stale queued command) must not leave the call pending forever:
    // pollers gate on an in-flight flag and would never poll again
    it("rejects once the client-side safety bound passes, without putting a timeout on the wire", async () => {
        const { WshClient } = await import("./wshclient");
        const client = new WshClient("tab:me");
        const call = client.wshRpcCall("x", {}, undefined);
        const settled = expect(call).rejects.toThrow(/EC-TIME/);
        await vi.advanceTimersByTimeAsync(60000);
        await settled;
        expect(router.sent[0].timeout).toBeUndefined();
        expect(client.openRpcs.size).toBe(0);
    });

    // nobody pulls the generator again after the answer, so the cleanup cannot wait for its finally:
    // the cockpit held ~4800 answered calls (and their payloads) after eight hours
    it("lets go of an answered call: no open rpc entry, no pending timer, no cancel on the wire", async () => {
        const { WshClient } = await import("./wshclient");
        const client = new WshClient("tab:me");
        const call = client.wshRpcCall("x", {}, undefined);
        client.recvRpcMessage({ resid: router.sent[0].reqid, data: { rows: [1, 2, 3] } });
        expect(await call).toStrictEqual({ rows: [1, 2, 3] });
        expect(client.openRpcs.size).toBe(0);
        expect(vi.getTimerCount()).toBe(0);
        expect(router.sent.some((m) => m.cancel === true)).toBe(false);
    });
});

describe("the router's routed rpcs", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    async function realRouter() {
        const { WshRouter } = await import("./wshrouter");
        const { WshClient } = await import("./wshclient");
        const upstream: RpcMessage[] = [];
        const real = new WshRouter({ recvRpcMessage: (m: RpcMessage) => upstream.push(m) });
        setDefaultRouter(real);
        const client = new WshClient("tab:me");
        real.registerRoute(client.routeId, client);
        return { real, client, upstream };
    }

    it("return to where they were once a call nobody answers times out", async () => {
        const { real, client } = await realRouter();
        const before = real.rpcMap.size;
        const calls = [1, 2, 3].map(() => client.wshRpcCall("x", {}, { timeout: 1000 }).catch((e: Error) => e));
        expect(real.rpcMap.size).toBe(before + 3);
        await vi.advanceTimersByTimeAsync(1000);
        for (const c of calls) {
            expect(await c).toBeInstanceOf(Error);
        }
        expect(real.rpcMap.size).toBe(before);
        expect(client.openRpcs.size).toBe(0);
    });

    it("return to where they were once an answered call and a stopped stream end", async () => {
        const { real, client, upstream } = await realRouter();
        const before = real.rpcMap.size;
        const call = client.wshRpcCall("x", {}, undefined);
        const stream = client.wshRpcStream("s", {}, undefined);
        void stream.next();
        const callReq = upstream.find((m) => m.command === "x");
        real.recvRpcMessage({ resid: callReq.reqid, data: "ok" });
        expect(await call).toBe("ok");
        void stream.return(undefined);
        expect(real.rpcMap.size).toBe(before);
    });
});
