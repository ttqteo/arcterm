// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { globalStore } from "@/app/store/jotaiStore";
import { describe, expect, it } from "vitest";
import {
    contextWarningAtom,
    limitRowShows,
    limitWarningAtom,
    setContextWarning,
    setLimitWarning,
    setWarningsOpen,
    warningsOpenAtom,
} from "./chatwarnings";

describe("limitRowShows", () => {
    it("draws the limit's row when it is the only warning", () => {
        expect(limitRowShows({ limit: true, context: false, open: false })).toBe(true);
    });
    it("holds it behind +1 while the context line is up", () => {
        expect(limitRowShows({ limit: true, context: true, open: false })).toBe(false);
        expect(limitRowShows({ limit: true, context: true, open: true })).toBe(true);
    });
    it("draws nothing with no limit warning", () => {
        expect(limitRowShows({ limit: false, context: true, open: true })).toBe(false);
    });
});

describe("what the two warnings tell each other", () => {
    it("folds back when the context line goes, for that agent alone", () => {
        setContextWarning("a1", true);
        setContextWarning("a2", true);
        setWarningsOpen("a1", true);
        setWarningsOpen("a2", true);
        setContextWarning("a1", false);
        expect([...globalStore.get(contextWarningAtom)]).toEqual(["a2"]);
        expect([...globalStore.get(warningsOpenAtom)]).toEqual(["a2"]);
    });
    it("keeps an agent's limit words until they go", () => {
        setLimitWarning("a1", "weekly 80%");
        const held = globalStore.get(limitWarningAtom);
        setLimitWarning("a1", "weekly 80%");
        expect(globalStore.get(limitWarningAtom)).toBe(held);
        setLimitWarning("a1", null);
        expect(globalStore.get(limitWarningAtom)).toEqual({});
    });
});
