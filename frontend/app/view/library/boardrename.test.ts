// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import { boardRenameTo } from "./boardrename";

describe("boardRenameTo", () => {
    it("sends the trimmed draft", () => {
        expect(boardRenameTo("  auth-flow ", "auth-flow-draft")).toBe("auth-flow");
    });
    it("is no rename when blank or unchanged", () => {
        expect(boardRenameTo("   ", "Flow")).toBeNull();
        expect(boardRenameTo(" Flow ", "Flow")).toBeNull();
    });
    it("a change of case is a rename", () => {
        expect(boardRenameTo("flow", "Flow")).toBe("flow");
    });
});
