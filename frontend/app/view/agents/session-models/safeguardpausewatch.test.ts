import { describe, expect, it } from "vitest";
import { tuiDialog } from "../tuiscreen";
import fixtures from "../tuiscreen.fixtures.json";
import { dialogKey, watchesSafeguardPause } from "./safeguardpausewatch";

describe("watchesSafeguardPause", () => {
    it("watches the working wavesrv made of a Claude Notification over a safeguards retry", () => {
        expect(watchesSafeguardPause({ agent: "claude", state: "working", hook: "Notification" })).toBe(true);
    });
    it("watches no other report", () => {
        expect(watchesSafeguardPause({ agent: "claude", state: "working", hook: "PreToolUse" })).toBe(false);
        expect(watchesSafeguardPause({ agent: "claude", state: "waiting", hook: "Notification" })).toBe(false);
        expect(watchesSafeguardPause({ agent: "claude", state: "waiting", hook: "ScreenDialog" })).toBe(false);
        expect(watchesSafeguardPause({ agent: "claude", state: "idle", hook: "Stop" })).toBe(false);
        expect(watchesSafeguardPause({ agent: "codex", state: "working", hook: "Notification" })).toBe(false);
        expect(watchesSafeguardPause(null)).toBe(false);
    });
});

describe("dialogKey", () => {
    it("names the 2.1.352 pause by its title and options, and no dialog by nothing", () => {
        expect(dialogKey(tuiDialog(fixtures.pausedDialog352))).toBe(
            "Session paused\nSwitch to Opus 4.8\nEdit prompt and retry with Opus 5.5"
        );
        expect(dialogKey(tuiDialog(fixtures.idle))).toBe("");
        expect(dialogKey(null)).toBe("");
    });
});
