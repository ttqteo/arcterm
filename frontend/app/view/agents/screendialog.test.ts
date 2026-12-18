import { describe, expect, it } from "vitest";
import type { AgentEntry } from "./agentsviewmodel";
import {
    dialogPickKeys,
    editsPrompt,
    footLogLine,
    lastPromptText,
    sameCard,
    sameDialog,
    screenCardOf,
    screenWatched,
    type ScreenCard,
} from "./screendialog";
import type { TuiDialog } from "./tuiscreen";
import fixtures from "./tuiscreen.fixtures.json";

const dialog = (title: string, labels: string[], cursor = 1): TuiDialog => ({
    title,
    body: [],
    options: labels.map((label, i) => ({ n: i + 1, label })),
    cursor,
});

const RULE = "─".repeat(80);
const paused = [RULE + " Session paused", "", " Text.", "", " ❯ 1. Switch to Opus 4.8", "   2. Edit prompt and retry"];
// a form no reader knows, covering the mode line
const form = ["reply", RULE + " Enter your API key", "", "   > ____", " Enter to submit · Esc to cancel"];

describe("screenWatched", () => {
    it("reads the screen in any state while no other card answers", () => {
        expect(screenWatched({}, false, false)).toBe(true);
    });
    it("leaves a permission request to its card and an ask to its choices", () => {
        expect(screenWatched({}, true, false)).toBe(false);
        expect(screenWatched({}, false, true)).toBe(false);
    });
    it("never reads a sleeping agent's screen", () => {
        expect(screenWatched({ sleeping: {} }, false, false)).toBe(false);
    });
});

describe("screenCardOf (footer joined to its rule)", () => {
    it("draws no terminal card while the mode line shows, even joined to the box's rule", () => {
        const rule = "─".repeat(60);
        const lines = [rule, "❯", rule + "  ⏵⏵ auto mode on (shift+tab to cycle) · ← 3 agents"];
        expect(screenCardOf(lines, "waiting")).toBeNull();
    });
    it("draws no terminal card for a mode line whose words no reader knows", () => {
        const rule = "─".repeat(60);
        const lines = [rule, "❯", rule, "  ⏵⏵ careful mode on (shift+tab to cycle)"];
        expect(screenCardOf(lines, "asking")).toBeNull();
    });
});

describe("screenCardOf", () => {
    it("draws a dialog in any state, idle and working included", () => {
        for (const state of ["asking", "waiting", "idle", "working", undefined]) {
            expect(screenCardOf(paused, state)?.kind).toBe("dialog");
        }
    });
    it("draws the foot of the screen while the agent waits on the person", () => {
        expect(screenCardOf(form, "asking")).toEqual({
            kind: "terminal",
            rows: [" Enter your API key", "   > ____", " Enter to submit · Esc to cancel"],
        });
        expect(screenCardOf(form, "waiting")?.kind).toBe("terminal");
    });
    it("draws nothing else when the agent does not wait on the person", () => {
        expect(screenCardOf(form, "idle")).toBeNull();
        expect(screenCardOf(form, "working")).toBeNull();
    });
    it("draws nothing while the mode line shows: the prompt is up", () => {
        expect(screenCardOf(fixtures.idle, "asking")).toBeNull();
    });
    it("draws the captured safeguards pause as its dialog, not as the foot of the screen", () => {
        const card = screenCardOf(fixtures.pausedDialog, "asking");
        expect(card?.kind).toBe("dialog");
        expect(card?.kind === "dialog" && card.dialog.title).toBe("Session paused");
    });
    it("draws 2.1.352's pause while the agent reads working (its retry's state)", () => {
        const card = screenCardOf(fixtures.pausedDialog352, "working");
        expect(card?.kind === "dialog" && card.dialog.options.length).toBe(2);
    });
    it("draws nothing with no screen to read", () => {
        expect(screenCardOf(null, "asking")).toBeNull();
    });
});

// Claude Code 2.1.332 after the safeguards stopped a judge's reply: it retried, then answered with Opus 4.8, while the
// judge read asking. The fixture is the screen with its box back; the card read it without the box and its mode line.
describe("screenCardOf (safeguards going on by themselves)", () => {
    const screen = fixtures.safeguardsFallback;
    const boxAt = screen.findIndex((row) => row.startsWith("─"));
    const retryAt = screen.findIndex((row) => row.includes("continuing once with that noted"));
    const retrying = [...screen.slice(0, retryAt + 1), "", "* Tomfoolering… (4s · thinking)"];
    const fellBack = screen.slice(0, boxAt);

    it("draws nothing while the safeguards' retry is the last message, its box not drawn", () => {
        expect(screenCardOf(retrying, "asking")).toBeNull();
        expect(screenCardOf(retrying, "waiting")).toBeNull();
    });
    it("draws nothing while the fallback model's notice is the last message", () => {
        expect(screenCardOf(fellBack, "asking")).toBeNull();
    });
    it("draws nothing for the captured screen, its mode line up", () => {
        expect(screenCardOf(screen, "asking")).toBeNull();
    });
    it("draws the foot again once a later message follows the notice", () => {
        const asks = [...retrying, "", "● Which route do you take?"];
        expect(screenCardOf(asks, "asking")?.kind).toBe("terminal");
    });
    it("draws a form under its own rule, the notice above it", () => {
        expect(screenCardOf([...retrying, ...form], "asking")?.kind).toBe("terminal");
    });
});

describe("sameCard", () => {
    const d = (title: string): ScreenCard => ({ kind: "dialog", dialog: dialog(title, ["a", "b"]) });
    it("matches the same dialog, and the foot of the screen whatever it shows", () => {
        expect(sameCard(d("x"), d("x"))).toBe(true);
        expect(sameCard({ kind: "terminal", rows: ["a"] }, { kind: "terminal", rows: ["b"] })).toBe(true);
    });
    it("tells different cards apart", () => {
        expect(sameCard(d("x"), d("y"))).toBe(false);
        expect(sameCard(d("x"), { kind: "terminal", rows: ["a"] })).toBe(false);
        expect(sameCard(null, d("x"))).toBe(false);
    });
});

describe("sameDialog", () => {
    it("matches the same title and options, wherever the cursor is", () => {
        expect(sameDialog(dialog("Session paused", ["a", "b"]), dialog("Session paused", ["a", "b"], 2))).toBe(true);
    });
    it("tells different dialogs apart", () => {
        expect(sameDialog(dialog("Session paused", ["a", "b"]), dialog("Bash command", ["a", "b"]))).toBe(false);
        expect(sameDialog(dialog("x", ["a", "b"]), dialog("x", ["a", "c"]))).toBe(false);
        expect(sameDialog(null, dialog("x", ["a", "b"]))).toBe(false);
    });
});

describe("dialogPickKeys", () => {
    it("types the option's digit", () => {
        expect(dialogPickKeys({ cursor: 1 }, 2)).toBe("2");
    });
    it("walks the arrows past 9", () => {
        expect(dialogPickKeys({ cursor: 8 }, 10)).toBe("\x1b[B\x1b[B\r");
    });
    it("walks the arrows in a plain list, which takes no digit", () => {
        expect(dialogPickKeys({ cursor: 2, plain: true }, 1)).toBe("\x1b[A\r");
        expect(dialogPickKeys({ cursor: 2, plain: true }, 2)).toBe("\r");
    });
});

describe("editsPrompt", () => {
    it("knows the option that puts the prompt back to edit", () => {
        expect(editsPrompt("Edit prompt and retry with Opus 5.5")).toBe(true);
        expect(editsPrompt("Edit your prompt")).toBe(true);
    });
    it("leaves every other option alone", () => {
        expect(editsPrompt("Switch to Opus 4.8")).toBe(false);
        expect(editsPrompt("Yes, allow edits")).toBe(false);
    });
});

describe("lastPromptText", () => {
    it("gives the person's last message", () => {
        const entries: AgentEntry[] = [
            { kind: "user", text: "first" },
            { kind: "message", text: "reply" } as AgentEntry,
            { kind: "user", text: "newkey from amd" },
        ];
        expect(lastPromptText(entries)).toBe("newkey from amd");
    });
    it("is null with no message", () => {
        expect(lastPromptText([])).toBeNull();
    });
});

describe("footLogLine", () => {
    it("says where the rule, the title and the cursor sat from the bottom, the terminals, and the read's last rows", () => {
        const line = footLogLine("abcdef0123456789", "asking", ["pasted text", ...paused, ""], [{ rows: 40 }]);
        expect(line).toContain("[screen-card] foot block=abcdef01 state=asking read=8 rule=6 paused=6 option=2 ");
        expect(line).toContain('terms=[{"rows":40}]');
        expect(line).toContain('tail=["pasted text","' + RULE + ' Session paused"," Text."');
    });
    it("reads -1 for what the screen does not show, and keeps the last rows only, each cut short", () => {
        const rows = Array.from({ length: 30 }, (_, i) => `row ${i} ` + "x".repeat(200));
        const line = footLogLine("b", undefined, rows, []);
        expect(line).toContain("state= read=30 rule=-1 paused=-1 option=-1 terms=[] ");
        const tail = JSON.parse(line.slice(line.indexOf("tail=") + 5));
        expect(tail).toHaveLength(24);
        expect(tail[0]).toMatch(/^row 6 /);
        expect(tail[0]).toHaveLength(160);
    });
});
