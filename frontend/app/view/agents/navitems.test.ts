import { beforeAll, describe, expect, it } from "vitest";

describe("nav rail items", () => {
    let startupLabel: (typeof import("./settingsui"))["startupLabel"];

    // the imports sit in the hook, so the cold transform of the module graph is paid under the hook's timeout and no
    // case's timeout depends on machine load.
    // navrail.tsx first, as the bundle meets it: in 1.18.4 navrail reached settingsui.tsx through servicemenu, settingsui
    // mapped navrail's ITEMS at load before they existed, and the cockpit booted to a black window
    beforeAll(async () => {
        await import("./navrail");
        ({ startupLabel } = await import("./settingsui"));
    }, 120000);

    it("load before settingsui maps them, whichever module comes first", () => {
        expect(startupLabel("usage")).toBe("Usage");
        expect(startupLabel("last")).toBe("Last opened");
    });
});
