// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    boxLayout,
    boxPlaceholder,
    boxState,
    boxTabPlaceholder,
    type BoxLayoutInput,
    type BoxState,
    type BoxStateInput,
} from "./chatboxstate";

const none: BoxStateInput = { asleep: false, running: false, dragging: false, suggesting: false, bash: false };
const of = (patch: Partial<BoxStateInput>): BoxState => boxState({ ...none, ...patch });

describe("boxState", () => {
    it("is idle with nothing going on", () => {
        expect(of({})).toBe("idle");
    });

    it("is running while the agent works", () => {
        expect(of({ running: true })).toBe("running");
    });

    it("is asleep for a sleeping agent", () => {
        expect(of({ asleep: true })).toBe("asleep");
    });

    it("is bash for a `!` command", () => {
        expect(of({ bash: true })).toBe("bash");
    });

    it("is suggest while the / or @ list is open", () => {
        expect(of({ suggesting: true })).toBe("suggest");
    });

    it("is drop while files are dragged over", () => {
        expect(of({ dragging: true })).toBe("drop");
    });

    describe("precedence: drop > suggest > bash > asleep > running > idle", () => {
        it("dragging while running is drop", () => {
            expect(of({ dragging: true, running: true })).toBe("drop");
        });

        it("dragging beats every other state", () => {
            expect(of({ dragging: true, suggesting: true, bash: true, asleep: true, running: true })).toBe("drop");
        });

        it("suggesting while bash is suggest", () => {
            expect(of({ suggesting: true, bash: true })).toBe("suggest");
        });

        it("suggesting while running is suggest", () => {
            expect(of({ suggesting: true, running: true })).toBe("suggest");
        });

        it("bash while asleep is bash", () => {
            expect(of({ bash: true, asleep: true })).toBe("bash");
        });

        it("bash while running is bash", () => {
            expect(of({ bash: true, running: true })).toBe("bash");
        });

        it("asleep while running is asleep", () => {
            expect(of({ asleep: true, running: true })).toBe("asleep");
        });
    });
});

describe("boxPlaceholder", () => {
    it("idle names the agent and the two triggers", () => {
        expect(boxPlaceholder("idle", "Atlas")).toBe("Reply to Atlas, @ to mention, / for commands");
    });

    it("running says the reply waits for the turn to end", () => {
        expect(boxPlaceholder("running", "Atlas")).toBe("Reply to Atlas; it waits for the turn to end");
    });

    it("asleep says Enter wakes the agent", () => {
        expect(boxPlaceholder("asleep", "Atlas")).toBe("message Atlas to wake it… (Enter)");
    });

    it("asleep with a wake under way says the agent is coming back", () => {
        expect(boxPlaceholder("asleep", "Atlas", null, true)).toBe("waking Atlas…");
        expect(boxPlaceholder("idle", "Atlas", null, true)).toBe("Reply to Atlas, @ to mention, / for commands");
    });

    it("the states that show text over the placeholder fall back to the idle line", () => {
        for (const s of ["drop", "suggest"] as const) {
            expect(boxPlaceholder(s, "Atlas")).toBe("Reply to Atlas, @ to mention, / for commands");
        }
    });

    it("bash says the box takes a shell command and how to leave, over an override", () => {
        expect(boxPlaceholder("bash", "Atlas")).toBe("a command for the agent's shell; Backspace leaves bash mode");
        expect(boxPlaceholder("bash", "Atlas", "Answer question 2 in your own words")).toBe(
            "a command for the agent's shell; Backspace leaves bash mode"
        );
    });

    it("an override wins in every other state", () => {
        const states: BoxState[] = ["idle", "running", "drop", "suggest", "asleep"];
        for (const s of states) {
            expect(boxPlaceholder(s, "Atlas", "Answer question 2 in your own words")).toBe(
                "Answer question 2 in your own words"
            );
        }
    });

    it("a null or empty override is not given", () => {
        expect(boxPlaceholder("idle", "Atlas", null)).toBe("Reply to Atlas, @ to mention, / for commands");
        expect(boxPlaceholder("running", "Atlas", "")).toBe("Reply to Atlas; it waits for the turn to end");
        expect(boxPlaceholder("asleep", "Atlas", undefined)).toBe("message Atlas to wake it… (Enter)");
    });
});

describe("boxPlaceholder with English only on", () => {
    const EN_IDLE = "Write to Atlas in English. Stuck? Vietnamese is fine.";

    it("idle asks for English and says Vietnamese is fine", () => {
        expect(boxPlaceholder("idle", "Atlas", null, false, true)).toBe(EN_IDLE);
    });

    it("running keeps its wait wording and asks for English too", () => {
        expect(boxPlaceholder("running", "Atlas", null, false, true)).toBe(
            "Write to Atlas in English; it waits for the turn to end"
        );
    });

    it("the states that show text over the placeholder fall back to the English idle line", () => {
        for (const s of ["drop", "suggest"] as const) {
            expect(boxPlaceholder(s, "Atlas", null, false, true)).toBe(EN_IDLE);
        }
    });

    it("asleep, waking, bash and an override keep their own words", () => {
        expect(boxPlaceholder("asleep", "Atlas", null, false, true)).toBe("message Atlas to wake it… (Enter)");
        expect(boxPlaceholder("asleep", "Atlas", null, true, true)).toBe("waking Atlas…");
        expect(boxPlaceholder("bash", "Atlas", null, false, true)).toBe(
            "a command for the agent's shell; Backspace leaves bash mode"
        );
        expect(boxPlaceholder("idle", "Atlas", "Answer question 2 in your own words", false, true)).toBe(
            "Answer question 2 in your own words"
        );
    });

    it("off (the default) leaves every line as it was", () => {
        expect(boxPlaceholder("idle", "Atlas", null, false, false)).toBe(
            "Reply to Atlas, @ to mention, / for commands"
        );
        expect(boxPlaceholder("running", "Atlas", null, false, false)).toBe(
            "Reply to Atlas; it waits for the turn to end"
        );
    });
});

describe("boxTabPlaceholder", () => {
    it("names Tab as a key in the idle line", () => {
        expect(boxTabPlaceholder("Atlas")).toEqual([
            "Reply to Atlas, ",
            { key: "Tab" },
            " for suggestions, @ to mention, / for commands",
        ]);
    });

    it("asleep, names Tab and keeps saying a message wakes the agent", () => {
        expect(boxTabPlaceholder("Atlas", true)).toEqual([
            "message Atlas to wake it, ",
            { key: "Tab" },
            " for suggestions… (Enter)",
        ]);
    });
});

describe("boxLayout", () => {
    const plain: BoxLayoutInput = { text: "", attachments: 0, wrapped: false };
    const layout = (patch: Partial<BoxLayoutInput>) => boxLayout({ ...plain, ...patch });

    it("is one row when empty or holding one line, a bash command's too", () => {
        expect(layout({})).toBe("row");
        expect(layout({ text: "merge it into main" })).toBe("row");
        expect(layout({ text: "!ls" })).toBe("row");
    });

    it("grows for several lines or an attachment", () => {
        expect(layout({ text: "first\nsecond" })).toBe("grown");
        expect(layout({ attachments: 1 })).toBe("grown");
        expect(layout({ text: "!ls\n" })).toBe("grown");
    });

    it("stays grown after the text wrapped, until the text is empty", () => {
        expect(layout({ text: "a long line that wrapped", wrapped: true })).toBe("grown");
        expect(layout({ text: "", wrapped: true })).toBe("row");
    });
});
