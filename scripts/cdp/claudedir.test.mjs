import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { claudeDir } from "./claudedir.mjs";

describe("claudeDir", () => {
    it("is CLAUDE_CONFIG_DIR when set: where a Final's app reads its sessions", () => {
        expect(claudeDir({ CLAUDE_CONFIG_DIR: "C:/arc-final/stores/ab12cd34/claude" }, "C:/Users/me")).toBe(
            "C:/arc-final/stores/ab12cd34/claude"
        );
    });

    it("is the home's .claude otherwise, as with --live on the person's dev app", () => {
        expect(claudeDir({}, "C:/Users/me")).toBe(join("C:/Users/me", ".claude"));
        expect(claudeDir({ CLAUDE_CONFIG_DIR: "" }, "C:/Users/me")).toBe(join("C:/Users/me", ".claude"));
    });
});
