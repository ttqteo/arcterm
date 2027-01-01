import { describe, expect, it } from "vitest";
import {
    splitRules,
    tuiDialog,
    tuiEffort,
    tuiPermissionOptions,
    tuiPromptUp,
    tuiSafeguardsGoesOn,
    tuiScreenTail,
    tuiSelectYes,
} from "./tuiscreen";
import fixtures from "./tuiscreen.fixtures.json";

// The screen as readTermLines gives it on a live terminal: each full-width rule, solid or dashed, joined to the row after
// it, which xterm marked a wrap (read off Claude Code 2.1.3xx on 2026-11-17: "────…────❯ ", "────…──── ⏵⏵ auto mode on").
function joinRules(lines: string[]): string[] {
    const out: string[] = [];
    for (let i = 0; i < lines.length; i++) {
        if (/^\s*(─{8,}|╌{8,})\s*$/.test(lines[i]) && i + 1 < lines.length && lines[i + 1].trim() !== "") {
            out.push(lines[i] + lines[i + 1]);
            i++;
        } else {
            out.push(lines[i]);
        }
    }
    return out;
}

describe("a screen whose rules came back joined to the row after them", () => {
    const screens = Object.entries(fixtures) as [string, string[]][];
    it("joins something in the captured screens, so the cases below test the join", () => {
        expect(screens.filter(([, l]) => joinRules(l).length < l.length).length).toBeGreaterThan(5);
    });
    it.each(screens)("%s reads the same as drawn", (_, lines) => {
        const joined = joinRules(lines);
        expect(tuiPromptUp(joined)).toBe(tuiPromptUp(lines));
        expect(tuiDialog(joined)).toEqual(tuiDialog(lines));
        expect(tuiScreenTail(joined)).toEqual(tuiScreenTail(lines));
    });
    it("keeps a rule with nothing after it as it is", () => {
        expect(splitRules(["─".repeat(20), "╌".repeat(20) + "  "])).toEqual(["─".repeat(20), "╌".repeat(20) + "  "]);
    });
    it("splits a dashed rule off the command it framed", () => {
        expect(splitRules(["╌".repeat(12) + "  echo hi"])).toEqual(["╌".repeat(12), "  echo hi"]);
    });
});

// every screen here was captured off Claude Code 2.1.319 (tuiscreen.fixtures.json), not written by hand
describe("tuiPromptUp", () => {
    it("sees the footer in every captured screen but the ones a dialog covers", () => {
        const covered = ["bashDialog", "editDialog", "pausedDialog", "pausedDialog352"];
        for (const [name, lines] of Object.entries(fixtures) as [string, string[]][]) {
            expect([name, tuiPromptUp(lines)]).toEqual([name, !covered.includes(name)]);
            expect([name, tuiPromptUp(joinRules(lines))]).toEqual([name, !covered.includes(name)]);
        }
    });
    it("is false for an empty screen and for a box with no footer under it", () => {
        expect(tuiPromptUp([])).toBe(false);
        expect(tuiPromptUp(["", "─".repeat(40), "❯ /mo", "─".repeat(40), "  /model  Set the AI model"])).toBe(false);
    });
    it("sees a footer whatever its mode words are", () => {
        expect(tuiPromptUp(["❯", "  ⏵⏵ careful mode on (shift+tab to cycle)"])).toBe(true);
    });
    it("ignores a glyph quoted mid-row in the conversation", () => {
        expect(tuiPromptUp(["the footer says ⏵⏵ auto mode on", "", "  > ____"])).toBe(false);
    });
});

describe("tuiEffort", () => {
    it("reads the effort line over the input box", () => {
        expect(tuiEffort(fixtures.bypass)).toBe("medium");
    });
    it("is null when the line does not show", () => {
        expect(tuiEffort(fixtures.idle)).toBeNull();
        expect(tuiEffort([])).toBeNull();
    });
    it("reads every level by its glyph's line", () => {
        for (const [glyph, level] of [
            ["○", "low"],
            ["●", "high"],
            ["◉", "xhigh"],
            ["◈", "max"],
        ]) {
            expect(tuiEffort([`        ${glyph} ${level} · /effort`, "─".repeat(40), "❯", "─".repeat(40)])).toBe(level);
        }
    });
    it("ignores an effort line quoted mid-row in the conversation", () => {
        expect(tuiEffort(["it showed ◐ medium · /effort then", "❯"])).toBeNull();
    });
});

describe("tuiPermissionOptions", () => {
    it("lists the Bash dialog's options in screen order, numbered from 1, cursor mark stripped", () => {
        expect(tuiPermissionOptions(fixtures.bashDialog)).toEqual([
            { n: 1, label: "Yes" },
            {
                n: 2,
                label: "Yes, and always allow access to /private/tmp/arcterm-capture/a-longer-directory-name-so-the-option-wraps/project from this project",
            },
            { n: 3, label: "Yes, and switch to auto mode · auto mode handles these prompts for you" },
            { n: 4, label: "No" },
        ]);
    });
    it("lists the edit dialog's options", () => {
        expect(tuiPermissionOptions(fixtures.editDialog)).toEqual([
            { n: 1, label: "Yes" },
            {
                n: 2,
                label: "Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)",
            },
            { n: 3, label: "No" },
        ]);
    });
    it("is empty on the idle screen and on []", () => {
        expect(tuiPermissionOptions(fixtures.idle)).toEqual([]);
        expect(tuiPermissionOptions([])).toEqual([]);
    });
    it("joins a label that wraps onto the next row into one", () => {
        const wrapped = tuiPermissionOptions(fixtures.bashDialog)[1].label;
        expect(wrapped.endsWith("project from this project")).toBe(true);
    });
    it("takes the option under the cursor wherever the cursor sits", () => {
        const lines = [" Do you want to proceed?", "   1. Yes", " ❯ 2. Yes, always", "   3. No", "", " Esc to cancel"];
        expect(tuiPermissionOptions(lines)).toEqual([
            { n: 1, label: "Yes" },
            { n: 2, label: "Yes, always" },
            { n: 3, label: "No" },
        ]);
    });
    it("does not read a numbered list in Claude's reply as a dialog", () => {
        const lines = ["⏺ Steps:", "  1. Install it", "  2. Run it", "", ...fixtures.idle];
        expect(tuiPermissionOptions(lines)).toEqual([]);
    });
});

describe("tuiSelectYes", () => {
    // the Artifact tool's delete consent, laid out as Claude Code 2.1.325 drew it (written from a screenshot, not a capture)
    const artifactDelete = [
        " Artifact(delete · https://claude.ai/artifact/AEM9Fe36i45qw9ra56kSCn)",
        "   ⎿  Waiting…",
        "─────────────────────────────────────────────",
        ' Permanently delete "Oracle Audit Worksheet"?',
        "",
        " ❯ No",
        "   Yes",
        "",
        " Esc to cancel · Tab to amend",
        "",
    ];
    it("moves one row down from No to Yes on the Artifact delete list", () => {
        expect(tuiSelectYes(artifactDelete)).toEqual({ moves: 1, label: "Yes" });
    });
    it("counts from wherever the cursor sits", () => {
        const lines = [" Allow Claude to change it?", "", "   No", " ❯ Yes", "", " Esc to cancel"];
        expect(tuiSelectYes(lines)).toEqual({ moves: 0, label: "Yes" });
        const up = [" Allow?", "   Yes", "   Maybe", " ❯ No", "", " Esc to cancel"];
        expect(tuiSelectYes(up)).toEqual({ moves: -2, label: "Yes" });
    });
    it("reads a numbered dialog by its numbers", () => {
        expect(tuiSelectYes(fixtures.bashDialog)).toEqual({ moves: 0, label: "Yes" });
        const lines = [" Do you want to proceed?", "   1. No", " ❯ 2. Maybe", "   3. Yes, once", "", " Esc to cancel"];
        expect(tuiSelectYes(lines)).toEqual({ moves: 1, label: "Yes, once" });
    });
    it("is null with no list, no Yes, or only the input prompt on screen", () => {
        expect(tuiSelectYes([])).toBeNull();
        expect(tuiSelectYes(fixtures.idle)).toBeNull();
        expect(tuiSelectYes([" Pick one", "", " ❯ No", "   Cancel", ""])).toBeNull();
        expect(tuiSelectYes(["❯ yes please", ""])).toBeNull();
    });
    it("does not take a line of the question for an option", () => {
        // the question sits at the cursor's own indent but past a blank row
        const lines = ["   Yes or no?", "", " ❯ No", "   Yes", ""];
        expect(tuiSelectYes(lines)).toEqual({ moves: 1, label: "Yes" });
    });
});

// the safeguards' pause menu, transcribed row by row from a screenshot of Claude Code 2.1.325 (an 80-column screen)
const RULE = "─".repeat(80);
const pausedDialog = [
    "> tl-861a8776f1b3b7cbd683d93a7b8aea1a77da7dddc73c8cb3",
    "",
    "● Opus 5.5's safeguards stopped the response above · continuing once with that noted",
    "",
    RULE,
    " Session paused",
    "",
    " Opus 5.5's safeguards flagged this session. You may be seeing this for the first",
    " time: Opus 5.5 is more capable and has stronger safeguards as a result, which",
    " can sometimes flag non-cybersecurity work. We're improving these safeguards.",
    "",
    " Details: `[cyber]`",
    "",
    " ❯ 1. Switch to Opus 4.8",
    "   2. Edit prompt and retry with Opus 5.5",
    "",
];

// Claude Code's folder trust prompt as a screenshot of it showed it (2026-11-17, a 130-column screen), the permission
// list shortened
const trustDialog = [
    "",
    "─".repeat(130),
    " Accessing workspace:",
    "",
    " d:\\projects\\mit\\lab-report",
    "",
    " Quick safety check: Is this a project you created or one you trust? (Like your own code, a well-known open source project, or",
    " work from your team). If not, take a moment to review what's in this folder first.",
    "",
    " Claude Code'll be able to read, edit, and execute files here.",
    "",
    " ⚠ This folder pre-approves 411 tool permissions in .claude/settings.json and .claude/settings.local.json:",
    "   Bash(python -c \"import deltataint.orchestrator; print\\('impo…, Bash(ls -d */), and 367 more",
    " These will apply without asking. Only proceed if you trust this configuration.",
    "",
    " Trusting this folder loads .claude/settings.json and .claude/settings.local.json.",
    " Security guide",
    "",
    "   No, exit",
    " ❯ Yes, I trust this folder",
    "",
    " Enter to confirm · Esc to cancel",
    "",
];

describe("tuiDialog", () => {
    // fixtures.pausedDialog is the real screen: Claude Code 2.1.325's PTY output replayed through xterm (130x52,
    // alternate buffer), the prompt's words swapped out
    it("reads the captured safeguards pause off the whole screen", () => {
        const dialog = tuiDialog(fixtures.pausedDialog);
        expect(dialog?.title).toBe("Session paused");
        expect(dialog?.body).toHaveLength(2);
        // four rows wrapped at the screen's edge, one paragraph
        expect(dialog?.body[0]).toMatch(
            /^Opus 5\.5's safeguards flagged this session\. .* and has stronger safeguards .* learn more: https:\/\/support\.claude\.com\/en\/articles\/8106465$/
        );
        expect(dialog?.body[1]).toBe("Details: `[cyber]`");
        expect(dialog?.options).toEqual([
            { n: 1, label: "Switch to Opus 4.8" },
            { n: 2, label: "Edit prompt and retry with Opus 5.5" },
        ]);
        expect(dialog?.cursor).toBe(1);
    });
    // fixtures.pausedDialog352: Claude Code 2.1.352's pause (128x55, 2026-12-18), read one row per screen row. It pads
    // the "❯ 1." row to the screen's edge and runs on into "2.", so xterm marks the "2." row a wrap; joined, the two
    // options read as one and no dialog showed while the agent read working
    it("reads 2.1.352's pause off its rows as drawn, rows padded to the screen's edge included", () => {
        const dialog = tuiDialog(fixtures.pausedDialog352);
        expect(dialog?.title).toBe("Session paused");
        expect(dialog?.body).toEqual([
            expect.stringMatching(/^Opus 5\.5's safeguards flagged .* learn more$/),
            "Details: `[cyber]`",
        ]);
        expect(dialog?.options).toEqual([
            { n: 1, label: "Switch to Opus 4.8" },
            { n: 2, label: "Edit prompt and retry with Opus 5.5" },
        ]);
        expect(dialog?.cursor).toBe(1);
    });
    it("misses it on the bottom 40 rows: the dialog sits at the top of a tall screen", () => {
        // why the card reads the whole screen (2026-11-16: the card saw no rule and fell back to the screen's foot)
        expect(tuiDialog(fixtures.pausedDialog.slice(-40))).toBeNull();
    });
    it("reads a dialog no hook reports: its title, its text as paragraphs and its options", () => {
        expect(tuiDialog(pausedDialog)).toEqual({
            title: "Session paused",
            body: [
                "Opus 5.5's safeguards flagged this session. You may be seeing this for the first time: Opus 5.5 is " +
                    "more capable and has stronger safeguards as a result, which can sometimes flag non-cybersecurity " +
                    "work. We're improving these safeguards.",
                "Details: `[cyber]`",
            ],
            options: [
                { n: 1, label: "Switch to Opus 4.8" },
                { n: 2, label: "Edit prompt and retry with Opus 5.5" },
            ],
            cursor: 1,
        });
    });
    it("reads a permission dialog the same way, its dashed rules dropped", () => {
        const dialog = tuiDialog(fixtures.bashDialog);
        expect(dialog?.title).toBe("Bash command");
        expect(dialog?.body).toContain("echo hi > x.txt");
        expect(dialog?.body.at(-1)).toBe("Do you want to proceed?");
        expect(dialog?.options).toHaveLength(4);
    });
    it("keeps the cursor's option", () => {
        const moved = pausedDialog.map((row) =>
            row.startsWith(" ❯ 1.")
                ? "   1. Switch to Opus 4.8"
                : row.startsWith("   2.")
                  ? " ❯ 2. Edit prompt and retry with Opus 5.5"
                  : row
        );
        expect(tuiDialog(moved)?.cursor).toBe(2);
    });
    it("reads the folder trust prompt, whose options have no numbers", () => {
        // the trust prompt a resumed agent met on 2026-11-17: Claude Code draws it before it loads any hook, so the
        // agent kept its last state (working) and Chat showed nothing
        const dialog = tuiDialog(trustDialog);
        expect(dialog?.title).toBe("Accessing workspace:");
        expect(dialog?.body[0]).toBe("d:\\projects\\mit\\lab-report");
        expect(dialog?.body.at(-1)).toBe("Security guide");
        expect(dialog?.options).toEqual([
            { n: 1, label: "No, exit" },
            { n: 2, label: "Yes, I trust this folder" },
        ]);
        expect(dialog?.cursor).toBe(2);
        expect(dialog?.plain).toBe(true);
    });
    it("reads 2.1.358's folder trust prompt, its cursor on No", () => {
        // the rows a resumed agent's stored output draws (2027-01-01, 101 columns)
        const dialog = tuiDialog([
            "",
            "─".repeat(101),
            " Trust this folder?",
            "",
            " /Users/x/lab-report",
            "",
            " Files here can run code without asking. Learn more: https://code.claude.com/docs/en/permissions",
            "",
            " ❯ No, exit",
            "   Yes, I trust this folder",
            "",
            " enter to confirm · esc to cancel",
            "",
        ]);
        expect(dialog?.title).toBe("Trust this folder?");
        expect(dialog?.body[0]).toBe("/Users/x/lab-report");
        expect(dialog?.options).toEqual([
            { n: 1, label: "No, exit" },
            { n: 2, label: "Yes, I trust this folder" },
        ]);
        expect(dialog?.cursor).toBe(1);
        expect(dialog?.plain).toBe(true);
    });
    it("leaves the numbered dialogs unmarked plain", () => {
        expect(tuiDialog(pausedDialog)?.plain).toBeUndefined();
    });
    it("never reads the input box's ❯ as a plain list", () => {
        // a prompt typed over two rows sits at the label's column, under a rule, but the mode line shows
        const box = [RULE, "❯ first line", "  second line", RULE, "  ⏵⏵ auto mode on (shift+tab to cycle)"];
        expect(tuiDialog(box)).toBeNull();
        expect(tuiDialog(box.slice(0, 4))).toBeNull();
    });
    it("is null on a screen with no dialog", () => {
        expect(tuiDialog(fixtures.idle)).toBeNull();
        expect(tuiDialog(fixtures.working)).toBeNull();
    });
    it("is null for options with no rule over them", () => {
        expect(tuiDialog(pausedDialog.filter((row) => row !== RULE))).toBeNull();
    });
    it("reads the title readTermLines joins onto the full-width rule", () => {
        // xterm marks the row after a full-width rule as its wrap, and the screen reader joins the two
        const joined = pausedDialog.flatMap((row, i) =>
            row === RULE ? [RULE + pausedDialog[i + 1]] : pausedDialog[i - 1] === RULE ? [] : [row]
        );
        expect(joined).toContain(RULE + " Session paused");
        expect(tuiDialog(joined)).toEqual(tuiDialog(pausedDialog));
    });
});

describe("tuiScreenTail", () => {
    it("gives the rows under the last rule, the one it swallowed too", () => {
        const form = ["older reply", RULE + " Enter your API key", "", "   > ____", " Enter to submit · Esc to cancel"];
        expect(tuiScreenTail(form)).toEqual([" Enter your API key", "   > ____", " Enter to submit · Esc to cancel"]);
    });
    it("gives the last rows with no rule on screen", () => {
        expect(tuiScreenTail(["a", "", "b", "Press Enter to continue…", ""])).toEqual([
            "a",
            "b",
            "Press Enter to continue…",
        ]);
    });
});

describe("tuiSafeguardsGoesOn", () => {
    const screen = fixtures.safeguardsFallback;
    const boxAt = screen.findIndex((row) => row.startsWith("─"));
    it("reads the fallback model's notice as the last message, the box not drawn", () => {
        expect(tuiSafeguardsGoesOn(screen.slice(0, boxAt))).toBe(true);
    });
    it("reads the retry notice as the last message", () => {
        const retryAt = screen.findIndex((row) => row.includes("continuing once"));
        expect(tuiSafeguardsGoesOn(screen.slice(0, retryAt + 1))).toBe(true);
    });
    it("reads nothing under the box's rule, nor under 2.1.325's pause menu", () => {
        expect(tuiSafeguardsGoesOn(screen)).toBe(false);
        expect(tuiSafeguardsGoesOn(fixtures.pausedDialog)).toBe(false);
    });
    it("reads nothing once a later message follows the notice", () => {
        expect(tuiSafeguardsGoesOn([...screen.slice(0, boxAt), "● Route A it is."])).toBe(false);
    });
});
