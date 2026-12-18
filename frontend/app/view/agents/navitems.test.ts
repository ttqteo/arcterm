import { describe, expect, it } from "vitest";

// navrail.tsx first, as the bundle meets it: in 1.18.4 navrail reached settingsui.tsx through servicemenu, settingsui
// mapped navrail's ITEMS at load before they existed, and the cockpit booted to a black window. A load error fails the
// file here. The imports are static so their cold load (navrail's ~2,300 modules, 26 s alone) runs while vitest
// collects the file, which nothing times: in a hook or a case it raced that step's timeout under a loaded Verify.
import "./navrail";
import { startupLabel } from "./settingsui";

describe("nav rail items", () => {
    it("load before settingsui maps them, whichever module comes first", () => {
        expect(startupLabel("usage")).toBe("Usage");
        expect(startupLabel("last")).toBe("Last opened");
    });
});
