// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { beforeEach, describe, expect, it, vi } from "vitest";

const pushToast = vi.hoisted(() => vi.fn());
const addRpc = vi.hoisted(() => vi.fn());
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast }));
vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: { StudyWordAddCommand: addRpc } }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));

import { ADD_REFUSAL, addStudyWord, checkAddWord, MAX_ADD_WORDS } from "./studyaddword";

const card = (word: string): StudyWordEntry => ({
    word,
    added: 1,
    due: 1,
    interval: 0,
    strength: 0,
    reps: 0,
    lapses: 0,
});

beforeEach(() => {
    pushToast.mockReset();
    addRpc.mockReset();
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("checkAddWord", () => {
    it("takes a word or a phrase of up to six words, trimmed", () => {
        expect(checkAddWord("  flaky ")).toEqual({ error: "", word: "flaky" });
        expect(checkAddWord("heads up")).toEqual({ error: "", word: "heads up" });
        expect(MAX_ADD_WORDS).toBe(6);
        expect(checkAddWord("one two three four five six")).toEqual({ error: "", word: "one two three four five six" });
    });
    it("makes a run of spaces and line breaks inside it one space", () => {
        expect(checkAddWord("  heads \n  up\t")).toEqual({ error: "", word: "heads up" });
    });
    it("refuses seven words", () => {
        expect(checkAddWord("one two three four five six seven")).toEqual({ word: "", error: ADD_REFUSAL });
        expect(ADD_REFUSAL).toBe("Pick a word or a short phrase (6 words at most)");
    });
    it("refuses an empty text, however much space is in it", () => {
        expect(checkAddWord("")).toEqual({ word: "", error: ADD_REFUSAL });
        expect(checkAddWord("  \n ")).toEqual({ word: "", error: ADD_REFUSAL });
    });
});

describe("addStudyWord", () => {
    it("sends the word with its sentence and source, and says the meaning comes in a moment", async () => {
        addRpc.mockResolvedValue({ word: card("flaky"), existed: false });
        const res = await addStudyWord({ word: " flaky ", sentence: " This test is flaky. ", source: "hand" });
        expect(res).toEqual({ outcome: "added" });
        expect(addRpc).toHaveBeenCalledTimes(1);
        expect(addRpc.mock.calls[0][1]).toEqual({ word: "flaky", sentence: "This test is flaky.", source: "hand" });
        expect(pushToast).toHaveBeenCalledTimes(1);
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "Added “flaky” to your words. Its meaning comes in a moment.",
                level: "info",
            })
        );
    });

    it("leaves the sentence out when there is none, and sends the Vietnamese of a lookup", async () => {
        addRpc.mockResolvedValue({ word: card("flaky"), existed: false });
        await addStudyWord({ word: "flaky", sentence: "  ", source: "chat" });
        expect(addRpc.mock.calls[0][1]).toEqual({ word: "flaky", source: "chat" });
        await addStudyWord({ word: "flaky", vi: " không ổn định ", source: "lookup" });
        expect(addRpc.mock.calls[1][1]).toEqual({ word: "flaky", vi: "không ổn định", source: "lookup" });
    });

    it("sends the Read tab's source as read", async () => {
        addRpc.mockResolvedValue({ word: card("flaky"), existed: false });
        await addStudyWord({ word: "flaky", sentence: "The test was flaky.", source: "read" });
        expect(addRpc.mock.calls[0][1]).toEqual({ word: "flaky", sentence: "The test was flaky.", source: "read" });
    });

    it("refuses seven words with the line and makes no call", async () => {
        const res = await addStudyWord({ word: "one two three four five six seven", source: "chat" });
        expect(res).toEqual({ outcome: "refused", error: ADD_REFUSAL });
        expect(addRpc).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledWith(expect.objectContaining({ title: ADD_REFUSAL, level: "warn" }));
    });

    it("refuses an empty word and makes no call", async () => {
        const res = await addStudyWord({ word: "   ", source: "hand" });
        expect(res.outcome).toBe("refused");
        expect(addRpc).not.toHaveBeenCalled();
        expect(pushToast).toHaveBeenCalledTimes(1);
    });

    it("says a word the notebook has is already there, which is no failure", async () => {
        addRpc.mockResolvedValue({ word: card("flaky"), existed: true });
        const res = await addStudyWord({ word: "flaky", source: "hand" });
        expect(res).toEqual({ outcome: "existed" });
        expect(pushToast).toHaveBeenCalledTimes(1);
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({ title: "“flaky” is already in your words.", level: "info" })
        );
    });

    it("says why an add nobody asked for happened, and sends the reason nowhere else", async () => {
        addRpc.mockResolvedValue({ word: card("anecdote"), existed: false });
        const res = await addStudyWord({
            word: "anecdote",
            vi: "giai thoại",
            source: "lookup",
            auto: "You looked it up 3 times.",
        });
        expect(res).toEqual({ outcome: "added" });
        expect(addRpc.mock.calls[0][1]).toEqual({ word: "anecdote", vi: "giai thoại", source: "lookup" });
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "Added “anecdote” to your words. Its meaning comes in a moment.",
                message: "You looked it up 3 times.",
            })
        );
    });

    it("shows no toast when an add nobody asked for finds the word already there", async () => {
        addRpc.mockResolvedValue({ word: card("anecdote"), existed: true });
        const res = await addStudyWord({ word: "anecdote", source: "lookup", auto: "You looked it up 3 times." });
        expect(res).toEqual({ outcome: "existed" });
        expect(pushToast).not.toHaveBeenCalled();
    });

    it("gives the reason when the add failed, in the toast and in the result", async () => {
        addRpc.mockRejectedValue(new Error("study: the vault is read-only"));
        const res = await addStudyWord({ word: "flaky", source: "hand" });
        expect(res).toEqual({ outcome: "failed", error: "study: the vault is read-only" });
        expect(pushToast).toHaveBeenCalledTimes(1);
        expect(pushToast).toHaveBeenCalledWith(
            expect.objectContaining({
                title: "Couldn't add “flaky”",
                message: "study: the vault is read-only",
                level: "error",
            })
        );
    });

    it("reads a thrown value that is no Error as its text", async () => {
        addRpc.mockRejectedValue("timed out");
        const res = await addStudyWord({ word: "flaky", source: "lookup" });
        expect(res).toEqual({ outcome: "failed", error: "timed out" });
    });
});
