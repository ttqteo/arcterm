// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    canSend,
    closeUseIt,
    failed,
    openUseIt,
    sendUseIt,
    sending,
    sent,
    setUseItDraft,
    startUseIt,
    studyUseItAtom,
    useItFixRows,
    withDraft,
    type UseItState,
} from "./studyuseit";

type Pending = { resolve: (v: CommandStudyUseItRtnData) => void; reject: (e: Error) => void; data: any };
const calls: Pending[] = [];

vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        StudyUseItCommand: (_client: unknown, data: unknown) =>
            new Promise<CommandStudyUseItRtnData>((resolve, reject) => calls.push({ resolve, reject, data })),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe("the step's transitions", () => {
    it("opens empty for a word: no draft, nothing sent, no answer, no error", () => {
        expect(openUseIt("flaky")).toEqual({ word: "flaky", draft: "", busy: false, result: null, error: null });
    });

    it("takes a draft, until the sentence is on its way or answered", () => {
        const open = openUseIt("flaky");
        const typed = withDraft(open, "The flaky test");
        expect(typed.draft).toBe("The flaky test");
        expect(withDraft(sending(typed), "changed").draft).toBe("The flaky test");
        expect(withDraft(sent(sending(typed), { verdict: "good", used: true }), "changed").draft).toBe(
            "The flaky test"
        );
    });

    it("sends only a sentence with a letter in it, once, and not after it was answered", () => {
        const open = openUseIt("flaky");
        expect(canSend(open)).toBe(false);
        expect(canSend(withDraft(open, "   \n "))).toBe(false);
        const typed = withDraft(open, "  The flaky test failed.  ");
        expect(canSend(typed)).toBe(true);
        expect(canSend(sending(typed))).toBe(false);
        expect(canSend(sent(sending(typed), { verdict: "good" }))).toBe(false);
    });

    it("keeps the draft when the call fails, shows why, and lets the person send again", () => {
        const typed = withDraft(openUseIt("flaky"), "The flaky test failed.");
        const failedState = failed(sending(typed), "no model");
        expect(failedState).toEqual({ ...typed, busy: false, error: "no model" });
        expect(canSend(failedState)).toBe(true);
        expect(sending(failedState).error).toBeNull();
    });

    it("keeps the answer with the draft it answered", () => {
        const typed = withDraft(openUseIt("flaky"), "The flaky test failed.");
        const done = sent(sending(typed), { verdict: "fix", better: "The flaky test failed.", used: true });
        expect(done).toMatchObject({ busy: false, error: null, draft: "The flaky test failed." });
        expect(done.result).toEqual({ verdict: "fix", better: "The flaky test failed.", used: true });
    });
});

describe("useItFixRows", () => {
    it("draws a fix with its kind's label and the tip its mode asks for", () => {
        const rows = useItFixRows([
            { wrong: "a bugs", right: "a bug", kind: "plural", tip: "full", why: "one bug" },
            { wrong: "fix the bug", right: "fix the bug in the parser", kind: "article", tip: "chip" },
        ]);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toMatchObject({
            wrong: "a bugs",
            right: "a bug",
            why: "one bug",
            label: "Plurals",
            mode: "full",
        });
        expect(rows[0].tip?.id).toBe("mistake-plural");
        expect(rows[1]).toMatchObject({ label: "Articles (a/the)", mode: "chip" });
        expect(rows[1].tip?.id).toBe("mistake-article");
    });

    it("draws no tip for kind other, for an old fix with no mode, or for text that is not a kind id", () => {
        const rows = useItFixRows([
            { wrong: "x", right: "y", kind: "other", tip: "full" },
            { wrong: "x", right: "y", kind: "plural" },
            { wrong: "x", right: "y", kind: "something odd", tip: "chip" },
            { wrong: "x", right: "y" },
        ]);
        expect(rows.map((r) => r.tip)).toEqual([null, null, null, null]);
        expect(rows.map((r) => r.mode)).toEqual([null, null, null, null]);
        expect(rows[0].label).toBe("Other");
        expect(rows[2].label).toBe("something odd");
        expect(rows[3].label).toBe("");
    });

    it("is empty for no fixes", () => {
        expect(useItFixRows(undefined)).toEqual([]);
        expect(useItFixRows([])).toEqual([]);
    });
});

describe("the step in the store", () => {
    beforeEach(() => {
        calls.length = 0;
        globalStore.set(studyUseItAtom, null);
    });

    const state = (): UseItState | null => globalStore.get(studyUseItAtom);

    it("opens for a graded word and closes", () => {
        startUseIt("flaky");
        expect(state()).toEqual(openUseIt("flaky"));
        closeUseIt();
        expect(state()).toBeNull();
    });

    it("sends the trimmed sentence with the word, and holds the answer when it lands", async () => {
        startUseIt("flaky");
        setUseItDraft("  The flaky test failed again.  ");
        const done = sendUseIt();
        expect(state()?.busy).toBe(true);
        expect(calls).toHaveLength(1);
        expect(calls[0].data).toEqual({ word: "flaky", sentence: "The flaky test failed again." });
        calls[0].resolve({ verdict: "good", good: "Clear.", used: true });
        await done;
        expect(state()).toMatchObject({ busy: false, error: null, result: { verdict: "good", used: true } });
    });

    it("sends nothing for an empty draft, and not twice while one is on its way", async () => {
        startUseIt("flaky");
        void sendUseIt();
        expect(calls).toHaveLength(0);
        setUseItDraft("The flaky test failed.");
        const first = sendUseIt();
        void sendUseIt();
        expect(calls).toHaveLength(1);
        calls[0].resolve({ verdict: "good" });
        await first;
    });

    it("shows the error and keeps the draft when the call fails", async () => {
        startUseIt("flaky");
        setUseItDraft("The flaky test failed.");
        const done = sendUseIt();
        calls[0].reject(new Error("no model"));
        await done;
        expect(state()).toMatchObject({
            busy: false,
            error: "no model",
            draft: "The flaky test failed.",
            result: null,
        });
    });

    it("drops an answer that lands after the step closed or moved to another word", async () => {
        startUseIt("flaky");
        setUseItDraft("The flaky test failed.");
        const done = sendUseIt();
        closeUseIt();
        calls[0].resolve({ verdict: "good", used: true });
        await done;
        expect(state()).toBeNull();

        startUseIt("flaky");
        setUseItDraft("The flaky test failed.");
        const again = sendUseIt();
        startUseIt("scope");
        calls[1].resolve({ verdict: "good", used: true });
        await again;
        await flush();
        expect(state()).toEqual(openUseIt("scope"));
    });

    it("does nothing when no step is open", async () => {
        setUseItDraft("text");
        await sendUseIt();
        expect(state()).toBeNull();
        expect(calls).toHaveLength(0);
    });
});
