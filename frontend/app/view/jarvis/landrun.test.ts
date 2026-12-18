// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { afterEach, describe, expect, it, vi } from "vitest";

const landRun = vi.fn();
const pushModal = vi.fn();
const loadAttention = vi.fn();

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: { LandRunCommand: (...a: any[]) => landRun(...a) },
}));
vi.mock("@/app/store/modalmodel", () => ({
    modalsModel: { pushModal: (...a: any[]) => pushModal(...a) },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/view/agents/attentionstore", () => ({ loadAttention: (...a: any[]) => loadAttention(...a) }));

import { confirmForceLand, landAgain, landOutcome } from "./landrun";

afterEach(() => vi.resetAllMocks());

describe("landAgain", () => {
    const sent = () => landRun.mock.calls[0][1];

    it("sends a plain retry with neither force nor carry, and reloads the attention list", async () => {
        landRun.mockResolvedValue({ state: "landed" });
        await expect(landAgain("ch1", "r1")).resolves.toEqual({ failed: false, text: "Landed." });
        expect(sent()).toEqual({ channelid: "ch1", runid: "r1" });
        expect(landRun.mock.calls[0][2]).toEqual({ timeout: expect.any(Number) });
        expect(loadAttention).toHaveBeenCalledTimes(1);
    });

    it("sends force alone on a failed final stage", async () => {
        landRun.mockResolvedValue({ state: "landed" });
        await landAgain("ch1", "r1", true);
        expect(sent()).toEqual({ channelid: "ch1", runid: "r1", force: true });
    });

    // Land anyway on an overlap hold: the press names the files whose unsaved edits it keeps (decision 13)
    it("sends the files a Land anyway press carries, with force", async () => {
        landRun.mockResolvedValue({ state: "landed" });
        await landAgain("ch1", "r1", true, ["src/app.ts", "src/util.ts"]);
        expect(sent()).toEqual({
            channelid: "ch1",
            runid: "r1",
            force: true,
            carry: ["src/app.ts", "src/util.ts"],
        });
    });

    // the server refuses a carry without force, so a plain retry never sends one
    it("never sends a carry without force, nor an empty one", async () => {
        landRun.mockResolvedValue({ state: "landed" });
        await landAgain("ch1", "r1", false, ["src/app.ts"]);
        expect(sent()).toEqual({ channelid: "ch1", runid: "r1" });
        landRun.mockClear();
        await landAgain("ch1", "r1", true, []);
        expect(sent()).toEqual({ channelid: "ch1", runid: "r1", force: true });
        landRun.mockClear();
        await landAgain("ch1", "r1", true, undefined);
        expect(sent()).toEqual({ channelid: "ch1", runid: "r1", force: true });
    });
});

describe("confirmForceLand", () => {
    const shown = () => {
        expect(pushModal).toHaveBeenCalledTimes(1);
        const [name, props] = pushModal.mock.calls[0];
        expect(name).toBe("ConfirmModal");
        return props;
    };

    it("asks as it always did on a failed final stage: the check did not pass, and it is destructive", () => {
        const onConfirm = vi.fn();
        confirmForceLand("ship it", undefined, onConfirm);
        expect(shown()).toEqual({
            title: "Land anyway",
            message:
                'The final stage failed on "ship it". Land its branch into the base as it is, without that check passing?',
            confirmLabel: "Land anyway",
            destructive: true,
            onConfirm,
        });
    });

    it("reads as today for an empty overlap, and names an unnamed run as this run", () => {
        confirmForceLand("", [], vi.fn());
        expect(shown().message).toBe(
            "The final stage failed on this run. Land its branch into the base as it is, without that check passing?"
        );
        expect(shown().destructive).toBe(true);
    });

    it("on an overlap hold names the files and says the edits are put back on top of the merged files", () => {
        const onConfirm = vi.fn();
        confirmForceLand("ship it", ["src/app.ts"], onConfirm);
        expect(shown()).toEqual({
            title: "Land anyway",
            message:
                'Lands "ship it" now. The unsaved edits to src/app.ts are kept and put back on top of the merged files. An edit that clashes stops the land.',
            confirmLabel: "Land anyway",
            // the carry keeps every edit, so nothing here is thrown away
            destructive: false,
            onConfirm,
        });
    });

    it("lists several files, and names an unnamed run as this run", () => {
        confirmForceLand("", ["src/app.ts", "docs/a.md"], vi.fn());
        expect(shown().message).toBe(
            "Lands this run now. The unsaved edits to src/app.ts, docs/a.md are kept and put back on top of the merged files. An edit that clashes stops the land."
        );
    });
});

describe("landOutcome", () => {
    it("reads a landed run as done, with its merge commit", () => {
        expect(landOutcome({ state: "landed", commit: "af6760b07d6b6c13" })).toEqual({
            failed: false,
            text: "Landed as af6760b0.",
        });
        expect(landOutcome({ state: "landed" })).toEqual({ failed: false, text: "Landed." });
    });

    it("reads a held land as a failure that names the reason", () => {
        expect(landOutcome({ state: "held", reason: "a merge is in progress" })).toEqual({
            failed: true,
            text: "Still held: a merge is in progress",
        });
        expect(landOutcome({ state: "held" }).text).toBe("Still held: the engine gave no reason");
    });

    it("never reads a missing or unfinished land as landed", () => {
        expect(landOutcome(null).failed).toBe(true);
        expect(landOutcome({ state: "pending" })).toEqual({ failed: true, text: "The land ended pending." });
    });

    // the server queues a land whose project has another in its turn, and a conflict goes to a resolver: neither
    // failed, and neither is landed, so each says what happens next instead of "The land ended queued."
    it("reads a land in line or being resolved as under way, not failed and not landed", () => {
        expect(landOutcome({ state: "queued", queuedts: 20 })).toEqual({
            failed: false,
            pending: true,
            text: "In line to land. It lands by itself when its turn comes.",
        });
        expect(landOutcome({ state: "resolving", conflicts: ["CHANGELOG.md", "docs/open-issues.md"] })).toEqual({
            failed: false,
            pending: true,
            text: "A resolver is merging the base in (CHANGELOG.md, docs/open-issues.md). It lands by itself once that is done.",
        });
        expect(landOutcome({ state: "resolving" }).text).toBe(
            "A resolver is merging the base in. It lands by itself once that is done."
        );
    });

    it("marks only a land still to come as pending", () => {
        expect(landOutcome({ state: "landed" }).pending).toBeUndefined();
        expect(landOutcome({ state: "held" }).pending).toBeUndefined();
    });
});
