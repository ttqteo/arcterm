import { describe, expect, it } from "vitest";

// navrail.tsx first, as the bundle meets it: in 1.18.4 navrail reached settingsui.tsx through servicemenu, settingsui
// mapped navrail's ITEMS at load before they existed, and the cockpit booted to a black window
describe("nav rail items", () => {
    it("load before settingsui maps them, whichever module comes first", async () => {
        await import("./navrail");
        const { startupLabel } = await import("./settingsui");
        expect(startupLabel("usage")).toBe("Usage");
        expect(startupLabel("last")).toBe("Last opened");
    });
});
