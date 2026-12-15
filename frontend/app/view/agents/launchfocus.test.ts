// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { opensNewAgent, startedInBackgroundToast } from "./launchfocus";

describe("opensNewAgent", () => {
    it("opens an agent started with no task: it waits for your first words", () => {
        expect(opensNewAgent("", "a1")).toBe(true);
        expect(opensNewAgent("  \n\t ", "a1")).toBe(true);
    });

    it("leaves you on the agent in view when the new one starts with a task", () => {
        expect(opensNewAgent("fix the login bug", "a1")).toBe(false);
        expect(opensNewAgent("\nAttached images:\nC:/a.png", "a1")).toBe(false);
    });

    it("opens it with a task too when no agent is in view: there is nothing to stay on", () => {
        expect(opensNewAgent("fix the login bug", undefined)).toBe(true);
    });
});

describe("startedInBackgroundToast", () => {
    it("names the agent that started", () => {
        expect(startedInBackgroundToast("Fix the login bug")).toStrictEqual({
            title: "Started “Fix the login bug”",
            message: "It works in the background. Open it here or from its row.",
        });
    });

    it("says a new agent when it has no name yet", () => {
        expect(startedInBackgroundToast("  ").title).toBe("Started a new agent");
    });
});
