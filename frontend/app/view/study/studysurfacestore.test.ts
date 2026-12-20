// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    endReviewRound,
    openStudyTab,
    startReviewOf,
    studyDailyFirstAtom,
    studyReviewOnlyAtom,
    studyTabAtom,
    type StudyTab,
} from "./studysurfacestore";

vi.mock("@/app/store/wshclientapi", () => ({ RpcApi: {} }));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/cockpit/notificationstore", () => ({ pushToast: vi.fn() }));
vi.mock("@/app/store/wps", () => ({ waveEventSubscribeSingle: () => () => {} }));
vi.mock("@/app/store/ws", () => ({ addWSReconnectHandler: () => {}, removeWSReconnectHandler: () => {} }));

beforeEach(() => {
    globalStore.set(studyDailyFirstAtom, false);
    globalStore.set(studyReviewOnlyAtom, null);
    globalStore.set(studyTabAtom, "overview");
});

describe("the day's words first (Learn them)", () => {
    it("is off until Learn them asks for it", () => {
        expect(globalStore.get(studyDailyFirstAtom)).toBe(false);
    });

    it("turns on for the Words tab opened with the flag, and sends nothing but the tab", () => {
        openStudyTab("words", undefined, true);
        expect(globalStore.get(studyDailyFirstAtom)).toBe(true);
        expect(globalStore.get(studyTabAtom)).toBe("words");
    });

    it("turns off for Words opened without the flag (a tab click, the arrows, an address)", () => {
        openStudyTab("words", undefined, true);
        openStudyTab("words");
        expect(globalStore.get(studyDailyFirstAtom)).toBe(false);
        openStudyTab("words", undefined, true);
        openStudyTab("words", undefined, false);
        expect(globalStore.get(studyDailyFirstAtom)).toBe(false);
    });

    it("turns off for any other tab, even when asked for", () => {
        const others: StudyTab[] = ["overview", "read", "tips", "test"];
        for (const tab of others) {
            openStudyTab("words", undefined, true);
            openStudyTab(tab, undefined, true);
            expect(globalStore.get(studyDailyFirstAtom)).toBe(false);
        }
    });

    it("turns off when a named round starts, and the round keeps its own order", () => {
        openStudyTab("words", undefined, true);
        startReviewOf(["flaky", "strip"]);
        expect(globalStore.get(studyDailyFirstAtom)).toBe(false);
        expect(globalStore.get(studyReviewOnlyAtom)).toEqual(["flaky", "strip"]);
    });

    it("turns off when a named round ends, back to the plain queue", () => {
        startReviewOf(["flaky"]);
        globalStore.set(studyDailyFirstAtom, true);
        endReviewRound();
        expect(globalStore.get(studyDailyFirstAtom)).toBe(false);
        expect(globalStore.get(studyReviewOnlyAtom)).toBeNull();
    });

    it("ends with the next tab click, on another tab or on Words again", () => {
        openStudyTab("words", undefined, true);
        openStudyTab("overview");
        expect(globalStore.get(studyDailyFirstAtom)).toBe(false);
        openStudyTab("words");
        expect(globalStore.get(studyDailyFirstAtom)).toBe(false);
    });
});
