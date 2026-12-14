// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The roster the unread counts are kept against (unreadagentsstore.ts unreadRosterAtom): none until it is ready, so a
// dev build with a fixture does not count against the live roster that stands in before the fixture lands, and drop the
// fixture agents' stored counts as gone.

import { atom, createStore, type PrimitiveAtom } from "jotai";
import { describe, expect, it, vi } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import { devRosterReadyAtom } from "./devmock";
import { rosterSeededAtom } from "./liveagents";
import { unreadRosterAtom } from "./unreadagentsstore";

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
// the gate: the roster seeded and, in a dev build, the fixture fetch settled (devmock.ts); its own rule is
// devmock.test.ts's
vi.mock("./devmock", async () => {
    const { atom: make } = await import("jotai");
    return { devRosterReadyAtom: make(false) };
});

const agent = (id: string): AgentVM => ({ id, name: id, task: "", state: "idle", project: "arcterm" });

describe("unreadRosterAtom", () => {
    it("is null while the live roster has seeded but the dev fixture has not landed, and the roster once it is ready", () => {
        const store = createStore();
        const agentsAtom = atom([agent("live")]) as PrimitiveAtom<AgentVM[]>;
        const roster = unreadRosterAtom({ agentsAtom });
        // a dev build with a fixture: the live roster's first read comes before the fixture
        store.set(rosterSeededAtom, true);
        expect(store.get(roster)).toBeNull();
        store.set(agentsAtom, [agent("fixture")]);
        store.set(devRosterReadyAtom as PrimitiveAtom<boolean>, true);
        expect(store.get(roster)?.map((a) => a.id)).toEqual(["fixture"]);
    });
});
