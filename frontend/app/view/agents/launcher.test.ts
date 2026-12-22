// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    agentRuntime,
    councilCentreProject,
    draftShown,
    filterProjects,
    focusLaunchProject,
    footerLine,
    HOME_NAME,
    HOME_PICK,
    homeOffered,
    launcherKey,
    launcherTitle,
    liveCounts,
    pickedTool,
    primaryLabel,
    projectAfterFilter,
    projectChips,
    projectColumnPicks,
    selectedProject,
    selectedRowId,
    startRows,
    statusLine,
    stepIndex,
    toolAboutLine,
    toolBlocker,
    toolFolder,
    toolRowNote,
    type LauncherKeyCtx,
} from "./launcher";

const claudeOnly = [
    { runtime: "claude", installed: true },
    { runtime: "codex", installed: false },
    { runtime: "opencode", installed: false },
    { runtime: "pi", installed: false },
];
const allFive = ["claude", "codex", "opencode", "pi", "agy"].map((runtime) => ({ runtime, installed: true }));

describe("startRows", () => {
    it("numbers the visible rows: Claude Code, Terminal, Quick run, Orchestrate, Tool, Council", () => {
        expect(startRows(claudeOnly).map((r) => `${r.key} ${r.id}`)).toEqual([
            "1 claude",
            "2 terminal",
            "3 quick",
            "4 orchestrator",
            "5 tool",
            "6 council",
        ]);
    });
    it("numbers 1 to 9 with every runtime installed, and leaves the tenth row (Council) without a digit", () => {
        const rows = startRows(allFive);
        expect(rows.map((r) => r.id)).toEqual([
            "claude",
            "codex",
            "opencode",
            "pi",
            "agy",
            "terminal",
            "quick",
            "orchestrator",
            "tool",
            "council",
        ]);
        expect(rows.at(-2)?.key).toBe("9");
        expect(rows.at(-1)?.key).toBe("");
    });
    it("offers every runtime while the harness list has not loaded", () => {
        expect(startRows([])).toHaveLength(10);
    });
    it("gives run rows their names and shape descriptions, agent rows no description", () => {
        const rows = startRows(claudeOnly);
        expect(rows.filter((r) => r.kind === "run").map((r) => r.name)).toEqual(["Quick run", "Orchestrate"]);
        expect(rows.find((r) => r.id === "quick")?.desc).toBe("one worker, one goal");
        expect(rows.find((r) => r.id === "orchestrator")?.desc).toBe("lead plans, workers fan out");
        expect(rows.find((r) => r.id === "claude")?.desc).toBeNull();
    });
    it("ends with one Tool row and one Council row after the run rows, so no earlier row changes its digit", () => {
        const rows = startRows(claudeOnly);
        expect(rows.filter((r) => r.kind === "tool")).toEqual([
            { id: "tool", kind: "tool", name: "Tool", desc: "lazygit, yazi, btop…", key: "5" },
        ]);
        expect(rows.filter((r) => r.kind === "council")).toEqual([
            {
                id: "council",
                kind: "council",
                name: "Council",
                desc: "a panel of models reviews or brainstorms",
                key: "6",
            },
        ]);
        expect(rows.slice(-2).map((r) => r.kind)).toEqual(["tool", "council"]);
        expect(rows.slice(0, -2).map((r) => r.key)).toEqual(["1", "2", "3", "4"]);
    });
});

describe("agentRuntime", () => {
    it("keeps the remembered runtime while it is offered", () => {
        expect(agentRuntime(startRows(claudeOnly), "terminal")).toBe("terminal");
    });
    it("falls back to the first agent row when the remembered one is not installed", () => {
        expect(agentRuntime(startRows(claudeOnly), "codex")).toBe("claude");
    });
    it("falls back to the first agent row when nothing is remembered", () => {
        expect(agentRuntime(startRows(claudeOnly), null)).toBe("claude");
    });
});

describe("the words for a pick", () => {
    it("an agent pick selects its runtime row, a run pick the shape's row, a tool pick the Tool row", () => {
        expect(selectedRowId("agent", "terminal", "orchestrator")).toBe("terminal");
        expect(selectedRowId("run", "terminal", "orchestrator")).toBe("orchestrator");
        expect(selectedRowId("tool", "terminal", "orchestrator")).toBe("tool");
        expect(selectedRowId("council", "terminal", "orchestrator")).toBe("council");
    });
    it("titles and primary labels follow the pick", () => {
        expect(launcherTitle("agent")).toBe("New agent");
        expect(launcherTitle("run")).toBe("New run");
        expect(launcherTitle("tool")).toBe("Open a tool");
        expect(primaryLabel("agent", "claude")).toBe("Launch agent");
        expect(primaryLabel("agent", "terminal")).toBe("Open terminal");
        expect(primaryLabel("run", "claude")).toBe("Start run");
        expect(launcherTitle("council")).toBe("New council");
        expect(primaryLabel("council", "claude", true)).toBe("Set up council");
    });
    it("primaryLabel says Resume agent for an agent with a session picked", () => {
        expect(primaryLabel("agent", "claude", true)).toBe("Resume agent");
        expect(primaryLabel("agent", "claude", false)).toBe("Launch agent");
        expect(primaryLabel("run", "claude", true)).toBe("Start run");
    });
    it("primaryLabel names the picked tool, and a session is no part of it", () => {
        expect(primaryLabel("tool", "claude", false, "lazygit")).toBe("Open lazygit");
        expect(primaryLabel("tool", "claude", true, "PR dashboard")).toBe("Open PR dashboard");
        expect(primaryLabel("tool", "claude", false, "")).toBe("Open a tool");
    });
});

describe("footerLine", () => {
    const project = { name: "arcterm", path: "/Users/me/arcterm" };
    const base = {
        kind: "agent" as const,
        shape: "quick" as const,
        parallelism: 3,
        project,
        branchNote: "on main",
        blocker: null,
    };
    it("an agent's footer names only the Claude account it runs on, new session or resumed alike", () => {
        expect(footerLine({ ...base, account: "Max 2" })).toEqual({
            lead: "Claude: Max 2",
            strong: "",
            tail: "",
            blocked: false,
        });
        // the folder, the branch and the session title stay in the columns above, not the footer
        expect(footerLine({ ...base, branchNote: "worktree on main-agent", account: "Max 2" })).toEqual(
            footerLine({ ...base, branchNote: "", account: "Max 2" })
        );
    });
    it("an agent with no account to name has an empty footer line", () => {
        expect(footerLine(base)).toEqual({ lead: "", strong: "", tail: "", blocked: false });
        expect(footerLine({ ...base, account: "" })).toEqual({ lead: "", strong: "", tail: "", blocked: false });
    });
    it("an agent's account does not hide a missing project", () => {
        expect(footerLine({ ...base, project: null, account: "Max 2" })).toEqual({
            lead: "Pick a project",
            strong: "",
            tail: "",
            blocked: true,
        });
    });
    it("asks for a project before anything else", () => {
        expect(footerLine({ ...base, project: null })).toEqual({
            lead: "Pick a project",
            strong: "",
            tail: "",
            blocked: true,
        });
    });
    it("shows a run's blocker in place of the summary", () => {
        expect(footerLine({ ...base, kind: "run", blocker: "Write the goal" })).toEqual({
            lead: "Write the goal",
            strong: "",
            tail: "",
            blocked: true,
        });
    });
    it("says where a tool opens and on which branch", () => {
        expect(footerLine({ ...base, kind: "tool" })).toEqual({
            lead: "Opens in ",
            strong: "/Users/me/arcterm",
            tail: " · on main",
            blocked: false,
        });
        expect(footerLine({ ...base, kind: "tool", branchNote: "" }).tail).toBe("");
    });
    it("a tool with no project, or one that cannot open, says so instead", () => {
        expect(footerLine({ ...base, kind: "tool", project: null })).toEqual({
            lead: "Pick a project",
            strong: "",
            tail: "",
            blocked: true,
        });
        expect(footerLine({ ...base, kind: "tool", blocker: "lazydocker is not on PATH" })).toEqual({
            lead: "lazydocker is not on PATH",
            strong: "",
            tail: "",
            blocked: true,
        });
    });
    it("summarises a quick run and an orchestrator run", () => {
        expect(footerLine({ ...base, kind: "run" })).toEqual({
            lead: "Quick run in ",
            strong: "arcterm",
            tail: "",
            blocked: false,
        });
        expect(footerLine({ ...base, kind: "run", shape: "orchestrator" }).lead).toBe("Orchestrator × 3 in ");
    });
    it("names the project a council's Setup opens in, and asks for one when none is picked", () => {
        expect(footerLine({ ...base, kind: "council" })).toEqual({
            lead: "Sets up a council in ",
            strong: "arcterm",
            tail: "",
            blocked: false,
        });
        expect(footerLine({ ...base, kind: "council", project: null }).blocked).toBe(true);
    });
});

describe("the project filter", () => {
    const rows = [{ name: "arcterm" }, { name: "notes" }, { name: "oki_backend" }, { name: "oki_backend_vip" }];
    it("narrows by a case-insensitive substring of the name", () => {
        expect(filterProjects(rows, "OKI").map((r) => r.name)).toEqual(["oki_backend", "oki_backend_vip"]);
    });
    it("is no filter when blank", () => {
        expect(filterProjects(rows, "  ")).toBe(rows);
    });
    it("matches a project by the label its chip shows, as well as its key", () => {
        const labelled = [...rows, { name: "My_Software_Engineer_Resume", label: "resume" }];
        expect(filterProjects(labelled, "RESU").map((r) => r.name)).toEqual(["My_Software_Engineer_Resume"]);
        expect(filterProjects(labelled, "software").map((r) => r.name)).toEqual(["My_Software_Engineer_Resume"]);
    });
    it("keeps the selection while it still matches, else moves to the first match", () => {
        const matches = filterProjects(rows, "oki");
        expect(projectAfterFilter(matches, "oki_backend_vip")).toBe("oki_backend_vip");
        expect(projectAfterFilter(matches, "arcterm")).toBe("oki_backend");
    });
    it("keeps the selection when nothing matches, so clearing the filter finds it where it was", () => {
        expect(projectAfterFilter([], "arcterm")).toBe("arcterm");
    });
    it("selects the picked project, else the first, and nothing with no projects", () => {
        expect(selectedProject(rows, "notes")?.name).toBe("notes");
        expect(selectedProject(rows, "")?.name).toBe("arcterm");
        expect(selectedProject(rows, "unregistered")?.name).toBe("arcterm");
        expect(selectedProject([], "")).toBeNull();
    });
});

describe("Home", () => {
    it("is offered to Claude Code and Terminal agents once the home folder is known", () => {
        expect(homeOffered("agent", "claude", "/Users/me")).toBe(true);
        expect(homeOffered("agent", "terminal", "/Users/me")).toBe(true);
        expect(homeOffered("agent", "codex", "/Users/me")).toBe(false);
        expect(homeOffered("run", "claude", "/Users/me")).toBe(false);
        expect(homeOffered("agent", "claude", "")).toBe(false);
    });

    it("is offered to every tool, whichever agent row was picked last, once the home folder is known", () => {
        expect(homeOffered("tool", "codex", "/Users/me")).toBe(true);
        expect(homeOffered("tool", "claude", "")).toBe(false);
    });

    it("sits after the projects and is filtered by its name", () => {
        const rows = [{ name: "arcterm" }, { name: "notes" }];
        expect(projectColumnPicks(rows, true, "")).toEqual(["arcterm", "notes", HOME_PICK]);
        expect(projectColumnPicks(rows, false, "")).toEqual(["arcterm", "notes"]);
        expect(projectColumnPicks([], true, "FOLD")).toEqual([HOME_PICK]);
        expect(projectColumnPicks([{ name: "notes" }], true, "the")).toEqual(["notes"]);
    });

    it("is never the fallback pick", () => {
        const rows = [{ name: "arcterm" }];
        expect(selectedProject(rows, HOME_PICK)).toEqual({ name: "arcterm" });
        expect(selectedProject([], HOME_PICK)).toBeNull();
    });
});

describe("stepIndex", () => {
    it("wraps both ways", () => {
        expect(stepIndex(4, 3, 1)).toBe(0);
        expect(stepIndex(4, 0, -1)).toBe(3);
    });
    it("starts at the end it heads toward when nothing is selected", () => {
        expect(stepIndex(4, -1, 1)).toBe(0);
        expect(stepIndex(4, -1, -1)).toBe(3);
    });
    it("is -1 for an empty list", () => {
        expect(stepIndex(0, -1, 1)).toBe(-1);
    });
});

describe("draftShown", () => {
    const empty = { task: "", goal: "", planPath: "", prototype: "", attachments: 0 };
    it("a kept task, goal, plan path or prototype is a draft, whichever pick opens", () => {
        expect(draftShown({ ...empty, task: "fix it" })).toBe(true);
        expect(draftShown({ ...empty, goal: "fix it" })).toBe(true);
        expect(draftShown({ ...empty, planPath: "/p/plan.md" })).toBe(true);
        expect(draftShown({ ...empty, prototype: "/c/Main.dc.html" })).toBe(true);
    });
    it("draftShown counts images", () => {
        expect(draftShown({ ...empty, attachments: 1 })).toBe(true);
    });
    it("nothing kept, or only whitespace, is no draft", () => {
        expect(draftShown(empty)).toBe(false);
        expect(draftShown({ ...empty, task: "  \n" })).toBe(false);
    });
});

describe("projectChips", () => {
    const rows = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l"].map((name) => ({ name }));
    it("shows the nine last used and counts the rest as more", () => {
        const { shown, more } = projectChips(rows, "a", "");
        expect(shown.map((p) => p.name)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
        expect(more).toBe(3);
    });
    it("keeps an older pick on screen, after the nine", () => {
        const { shown, more } = projectChips(rows, "k", "");
        expect(shown.map((p) => p.name).slice(-2)).toEqual(["i", "k"]);
        expect(more).toBe(2);
    });
    it("shows every match of a filter, with nothing more", () => {
        expect(projectChips(rows, "a", "x")).toEqual({ shown: rows, more: 0 });
    });
    it("a short list has nothing more", () => {
        expect(projectChips(rows.slice(0, 3), "a", "")).toEqual({ shown: rows.slice(0, 3), more: 0 });
    });

    const day = 24 * 60 * 60 * 1000;
    const now = 100 * day;
    const use = (times: Record<string, number>, live: Record<string, number> = {}) => ({
        times,
        live: new Map(Object.entries(live)),
        now,
    });
    it("keeps the three last used, and folds the rest not used within 7 days into more", () => {
        const { shown, more } = projectChips(rows, "a", "", use({ e: now - 2 * day, f: now - 8 * day }));
        expect(shown.map((p) => p.name)).toEqual(["a", "b", "c", "e"]);
        expect(more).toBe(8);
    });
    it("keeps a project with an awake agent, and the pick, however old", () => {
        const { shown } = projectChips(rows, "j", "", use({}, { g: 2 }));
        expect(shown.map((p) => p.name)).toEqual(["a", "b", "c", "g", "j"]);
    });
    it("counts a use exactly 7 days old as recent", () => {
        const { shown } = projectChips(rows, "a", "", use({ h: now - 7 * day }));
        expect(shown.map((p) => p.name)).toContain("h");
    });
    it("still caps the projects in use at nine, keeping an older pick after them", () => {
        const all = Object.fromEntries(rows.map((r) => [r.name, now]));
        const { shown, more } = projectChips(rows, "l", "", use(all));
        expect(shown.map((p) => p.name)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "i", "l"]);
        expect(more).toBe(2);
    });
    it("a filter shows every match, used or not", () => {
        expect(projectChips(rows, "a", "x", use({}))).toEqual({ shown: rows, more: 0 });
    });
});

describe("liveCounts", () => {
    it("counts one agent per project name, and none for an agent with no project", () => {
        const counts = liveCounts(["arcterm", "thesis", "arcterm", ""]);
        expect(counts.get("arcterm")).toBe(2);
        expect(counts.get("thesis")).toBe(1);
        expect(counts.has("")).toBe(false);
    });
});

describe("launcherKey", () => {
    const at = (
        zone: LauncherKeyCtx["zone"],
        filter = "",
        open: {
            flagMenuOpen?: boolean;
            addMenuOpen?: boolean;
            branchListOpen?: boolean;
            resumePicked?: boolean;
            stepShown?: boolean;
        } = {}
    ): LauncherKeyCtx => ({
        zone,
        startCount: 4,
        projectCount: 2,
        toolCount: 3,
        filter,
        flagMenuOpen: !!open.flagMenuOpen,
        addMenuOpen: !!open.addMenuOpen,
        branchListOpen: !!open.branchListOpen,
        resumePicked: !!open.resumePicked,
        stepShown: !!open.stepShown,
        textField: true,
        homeShown: true,
        third: "resume",
    });
    const key = (k: string, extra: { shift?: boolean; mod?: boolean; paste?: boolean } = {}) => ({
        key: k,
        shift: !!extra.shift,
        mod: !!extra.mod,
        paste: !!extra.paste,
    });

    it("a digit picks the nth project chip while the chips have focus", () => {
        expect(launcherKey(at("project"), key("2"))).toEqual({ kind: "pick-project", index: 1 });
    });
    it("a digit past the last chip does nothing", () => {
        expect(launcherKey(at("project"), key("3"))).toEqual({ kind: "none" });
    });
    it("digits type in a text field", () => {
        expect(launcherKey(at("textarea"), key("3"))).toEqual({ kind: "none" });
        expect(launcherKey(at("input"), key("3"))).toEqual({ kind: "none" });
    });
    it("↑ ↓ walk the projects, whatever else is picked", () => {
        expect(launcherKey(at("project"), key("ArrowDown"))).toEqual({ kind: "move", column: "project", delta: 1 });
        expect(launcherKey(at("project", "ok"), key("ArrowUp"))).toEqual({
            kind: "move",
            column: "project",
            delta: -1,
        });
        // with Tool picked ↓ no longer steps into the tool list: it walks the projects like any other pick
        expect(launcherKey({ ...at("project"), third: "tools" }, key("ArrowDown"))).toEqual({
            kind: "move",
            column: "project",
            delta: 1,
        });
        expect(launcherKey({ ...at("project"), third: null }, key("ArrowUp"))).toEqual({
            kind: "move",
            column: "project",
            delta: -1,
        });
        expect(launcherKey(at("textarea"), key("ArrowDown"))).toEqual({ kind: "none" });
        expect(launcherKey(at("input"), key("ArrowUp"))).toEqual({ kind: "none" });
    });
    it("← steps from the projects into the Tool list when Tool is picked, and does nothing otherwise", () => {
        expect(launcherKey({ ...at("project"), third: "tools" }, key("ArrowLeft"))).toEqual({
            kind: "column",
            to: "third",
        });
        expect(launcherKey(at("project"), key("ArrowLeft"))).toEqual({ kind: "none" });
        expect(launcherKey({ ...at("project"), third: null }, key("ArrowLeft"))).toEqual({ kind: "none" });
        expect(launcherKey(at("textarea"), key("ArrowLeft"))).toEqual({ kind: "none" });
        expect(launcherKey({ ...at("input"), third: "tools" }, key("ArrowLeft"))).toEqual({ kind: "none" });
    });
    it("← and → no longer move the project pick", () => {
        expect(launcherKey(at("project"), key("ArrowRight"))).toEqual({ kind: "none" });
        expect(launcherKey(at("project", "ok"), key("ArrowRight"))).toEqual({ kind: "none" });
        expect(launcherKey({ ...at("project"), third: "tools" }, key("ArrowRight"))).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), key("ArrowLeft"))).toEqual({ kind: "none" });
        expect(launcherKey(at("input"), key("ArrowRight"))).toEqual({ kind: "none" });
    });
    it("→ in the projects opens the picked project's resume step while the agent has sessions there", () => {
        const offered: LauncherKeyCtx = { ...at("project"), resumeOffered: true };
        expect(launcherKey(offered, key("ArrowRight"))).toEqual({ kind: "resume-step" });
        expect(launcherKey({ ...offered, stepShown: true }, key("ArrowRight"))).toEqual({ kind: "none" });
        expect(launcherKey({ ...offered, zone: "tools" }, key("ArrowRight"))).toEqual({
            kind: "column",
            to: "project",
        });
        expect(launcherKey({ ...offered, zone: "task" }, key("ArrowRight"))).toEqual({ kind: "none" });
    });
    it("0 picks Home in the Project column while Home is offered, so the digits never move when a project is added", () => {
        expect(launcherKey(at("project"), key("0"))).toEqual({ kind: "pick-home" });
        expect(launcherKey({ ...at("project"), homeShown: false }, key("0"))).toEqual({ kind: "none" });
        expect(launcherKey(at("resume"), key("0"))).toEqual({ kind: "none" });
    });
    it("with no Task or Goal box, letters filter the Project column", () => {
        const noBox = (filter = "") => ({ ...at("project", filter), textField: false });
        expect(launcherKey(noBox("ok"), key("i"))).toEqual({ kind: "filter", next: "oki" });
        expect(launcherKey(noBox(), key("-"))).toEqual({ kind: "filter", next: "-" });
        expect(launcherKey(noBox(), key(" "))).toEqual({ kind: "filter", next: " " });
    });
    it("with a Task or Goal box, a letter in the project chips or the session list writes into it", () => {
        expect(launcherKey(at("project"), key("i"))).toEqual({ kind: "write" });
        expect(launcherKey(at("project"), key("F", { shift: true }))).toEqual({ kind: "write" });
        expect(launcherKey(at("resume"), key("c"))).toEqual({ kind: "write" });
        expect(launcherKey(at("resume"), key("-"))).toEqual({ kind: "write" });
        // a space, a named key and a key held with Cmd, Ctrl or Alt start no task; the digits still pick
        expect(launcherKey(at("project"), key(" "))).toEqual({ kind: "none" });
        expect(launcherKey(at("resume"), key(" "))).toEqual({ kind: "none" });
        expect(launcherKey(at("resume"), key("Process"))).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), key("f", { mod: true }))).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), key("2"))).toEqual({ kind: "pick-project", index: 1 });
        // the Session column picks its own digits; none reaches the dialog
        expect(launcherKey(at("resume"), key("2"))).toEqual({ kind: "none" });
        // and a letter with no box to land in does nothing there
        expect(launcherKey({ ...at("resume"), textField: false }, key("c"))).toEqual({ kind: "none" });
    });
    it("a named key starts no task, and a letter outside the chips and the lists does nothing", () => {
        expect(launcherKey(at("project"), key("-"))).toEqual({ kind: "write" });
        expect(launcherKey(at("project"), key("Process"))).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), key("Dead"))).toEqual({ kind: "none" });
        expect(launcherKey(at("other"), key("f"))).toEqual({ kind: "none" });
    });
    it("a paste outside a text field writes into the pick's Task or Goal box", () => {
        const paste = key("v", { mod: true, paste: true });
        expect(launcherKey(at("project", "ok"), paste)).toEqual({ kind: "write" });
        expect(launcherKey(at("resume"), paste)).toEqual({ kind: "write" });
        expect(launcherKey(at("other"), paste)).toEqual({ kind: "write" });
        // a text field takes its own paste, and a pick with no box leaves it alone
        expect(launcherKey(at("textarea"), paste)).toEqual({ kind: "none" });
        expect(launcherKey(at("input"), paste)).toEqual({ kind: "none" });
        expect(launcherKey({ ...at("project"), textField: false }, paste)).toEqual({ kind: "none" });
    });
    it("Backspace shortens the filter and does nothing on an empty one", () => {
        const noBox = (filter = "") => ({ ...at("project", filter), textField: false });
        expect(launcherKey(noBox("oki"), key("Backspace"))).toEqual({ kind: "filter", next: "ok" });
        expect(launcherKey(noBox(), key("Backspace"))).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), key("Backspace"))).toEqual({ kind: "none" });
    });
    it("Enter launches from the chips, a list or a one-line field, not from a textarea or a button", () => {
        expect(launcherKey(at("tools"), key("Enter"))).toEqual({ kind: "launch" });
        expect(launcherKey(at("project"), key("Enter"))).toEqual({ kind: "launch" });
        expect(launcherKey(at("input"), key("Enter"))).toEqual({ kind: "launch" });
        expect(launcherKey(at("textarea"), key("Enter"))).toEqual({ kind: "none" });
        expect(launcherKey(at("other"), key("Enter"))).toEqual({ kind: "none" });
    });
    it("in the Task box at the top, Enter launches and Shift+Enter is its newline", () => {
        expect(launcherKey(at("task"), key("Enter"))).toEqual({ kind: "launch" });
        expect(launcherKey(at("task"), key("Enter", { shift: true }))).toEqual({ kind: "none" });
        // a picked session's Shift+Enter stays the newline here
        expect(launcherKey(at("task", "", { resumePicked: true }), key("Enter", { shift: true }))).toEqual({
            kind: "none",
        });
        // ModalShell keeps Mod+Enter
        expect(launcherKey(at("task"), key("Enter", { mod: true }))).toEqual({ kind: "none" });
    });
    it("an IME's Enter and Escape are its own, in the Task box or anywhere", () => {
        expect(launcherKey(at("task"), { ...key("Enter"), composing: true })).toEqual({ kind: "none" });
        expect(launcherKey(at("task"), { ...key("Escape"), composing: true })).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), { ...key("Enter"), composing: true })).toEqual({ kind: "none" });
    });
    it("Alt+digit picks a Start row (the agent chips, then the footer's runs, Tool and Council); plain digits type", () => {
        expect(launcherKey(at("task"), { ...key("2", { mod: true }), altDigit: 2 })).toEqual({
            kind: "pick-start",
            index: 1,
        });
        // Option+1 on a Mac types ¡: the digit is the key's code
        expect(launcherKey(at("task"), { ...key("¡", { mod: true }), altDigit: 1 })).toEqual({
            kind: "pick-start",
            index: 0,
        });
        expect(launcherKey(at("task"), { ...key("5", { mod: true }), altDigit: 5 })).toEqual({ kind: "none" });
        expect(launcherKey(at("task"), { ...key("0", { mod: true }), altDigit: 0 })).toEqual({ kind: "none" });
        expect(launcherKey(at("task"), key("3"))).toEqual({ kind: "none" });
        expect(launcherKey(at("task"), key("f"))).toEqual({ kind: "none" });
        expect(launcherKey(at("task"), key("ArrowDown"))).toEqual({ kind: "none" });
        // from the chips and the lists too, but not from a field where Option+digit types a character
        expect(launcherKey(at("project"), { ...key("3", { mod: true }), altDigit: 3 })).toEqual({
            kind: "pick-start",
            index: 2,
        });
        expect(launcherKey(at("resume"), { ...key("1", { mod: true }), altDigit: 1 })).toEqual({
            kind: "pick-start",
            index: 0,
        });
        expect(launcherKey(at("input"), { ...key("1", { mod: true }), altDigit: 1 })).toEqual({ kind: "none" });
        expect(launcherKey(at("textarea"), { ...key("1", { mod: true }), altDigit: 1 })).toEqual({ kind: "none" });
    });
    it("Alt+R opens the resume step while the agent has sessions here, and not over a field or the step itself", () => {
        const altR = { ...key("®", { mod: true }), altR: true };
        const offered: LauncherKeyCtx = { ...at("task"), resumeOffered: true };
        expect(launcherKey(offered, altR)).toEqual({ kind: "resume-step" });
        expect(launcherKey({ ...offered, zone: "project" }, altR)).toEqual({ kind: "resume-step" });
        expect(launcherKey(at("task"), altR)).toEqual({ kind: "none" });
        expect(launcherKey({ ...offered, zone: "input" }, altR)).toEqual({ kind: "none" });
        expect(launcherKey({ ...offered, stepShown: true }, altR)).toEqual({ kind: "none" });
    });
    it("↑ in an empty Task box opens the resume step, and not with text in it or with Shift", () => {
        const offered: LauncherKeyCtx = { ...at("task"), resumeOffered: true, taskEmpty: true };
        expect(launcherKey(offered, key("ArrowUp"))).toEqual({ kind: "resume-step" });
        expect(launcherKey({ ...offered, taskEmpty: false }, key("ArrowUp"))).toEqual({ kind: "none" });
        expect(launcherKey({ ...offered, resumeOffered: false }, key("ArrowUp"))).toEqual({ kind: "none" });
        expect(launcherKey({ ...offered, stepShown: true }, key("ArrowUp"))).toEqual({ kind: "none" });
        expect(launcherKey(offered, key("ArrowUp", { shift: true }))).toEqual({ kind: "none" });
        expect(launcherKey(offered, key("ArrowUp", { mod: true }))).toEqual({ kind: "none" });
        expect(launcherKey({ ...offered, zone: "textarea" }, key("ArrowUp"))).toEqual({ kind: "none" });
    });
    it("Alt+M cycles a claude launch's model, in the resume step too, and not over a field", () => {
        const altM = { ...key("µ", { mod: true }), altM: true };
        const offered: LauncherKeyCtx = { ...at("task"), modelOffered: true };
        expect(launcherKey(offered, altM)).toEqual({ kind: "cycle-model" });
        expect(launcherKey({ ...offered, zone: "resume", stepShown: true }, altM)).toEqual({ kind: "cycle-model" });
        expect(launcherKey(at("task"), altM)).toEqual({ kind: "none" });
        expect(launcherKey({ ...offered, zone: "input" }, altM)).toEqual({ kind: "none" });
        expect(launcherKey({ ...offered, zone: "textarea" }, altM)).toEqual({ kind: "none" });
    });
    it("the open model menu's digits pick its models, not a project, and not over a field", () => {
        const open: LauncherKeyCtx = { ...at("other"), projectCount: 5, modelMenuOpen: true, modelCount: 4 };
        expect(launcherKey(open, key("1"))).toEqual({ kind: "pick-model", index: 0 });
        expect(launcherKey(open, key("4"))).toEqual({ kind: "pick-model", index: 3 });
        expect(launcherKey(open, key("5"))).toEqual({ kind: "none" });
        expect(launcherKey({ ...open, zone: "input" }, key("2"))).toEqual({ kind: "none" });
    });
    it("Escape shuts the open model menu before the dialog", () => {
        expect(launcherKey({ ...at("other"), modelMenuOpen: true }, key("Escape"))).toEqual({
            kind: "dismiss-inner",
            what: "model",
        });
    });
    it("the Task box takes its own paste", () => {
        expect(launcherKey(at("task"), key("v", { mod: true, paste: true }))).toEqual({ kind: "none" });
    });
    it("Enter in the resume zone launches", () => {
        expect(launcherKey(at("resume"), key("Enter"))).toEqual({ kind: "launch" });
        // the list handles its own arrows; the dialog's column navigation must not see them
        expect(launcherKey(at("resume"), key("ArrowDown"))).toEqual({ kind: "none" });
        expect(launcherKey(at("resume"), key("ArrowUp"))).toEqual({ kind: "none" });
        expect(launcherKey(at("resume"), key("3"))).toEqual({ kind: "none" });
    });
    it("Shift+Enter on a picked session never resumes it", () => {
        const picked = at("resume", "", { resumePicked: true });
        expect(launcherKey(picked, key("Enter", { shift: true }))).toEqual({ kind: "none" });
        expect(launcherKey(picked, key("Enter"))).toEqual({ kind: "launch" });
        // the New session row has no session to resume
        expect(launcherKey(at("resume"), key("Enter", { shift: true }))).toEqual({ kind: "launch" });
    });
    it("in the Tool list a letter picks the nth tool, a for the first", () => {
        expect(launcherKey(at("tools"), key("a"))).toEqual({ kind: "pick-tool", index: 0 });
        expect(launcherKey(at("tools"), key("c"))).toEqual({ kind: "pick-tool", index: 2 });
        expect(launcherKey(at("tools"), key("C", { shift: true }))).toEqual({ kind: "pick-tool", index: 2 });
    });
    it("a letter past the last tool, a digit or a space does nothing in the Tool list", () => {
        expect(launcherKey(at("tools"), key("d"))).toEqual({ kind: "none" });
        expect(launcherKey(at("tools"), key("z"))).toEqual({ kind: "none" });
        expect(launcherKey(at("tools"), key("1"))).toEqual({ kind: "none" });
        expect(launcherKey(at("tools"), key(" "))).toEqual({ kind: "none" });
        expect(launcherKey(at("tools"), key("Process"))).toEqual({ kind: "none" });
        expect(launcherKey({ ...at("tools"), toolCount: 0 }, key("a"))).toEqual({ kind: "none" });
    });
    it("↑ ↓ move in the Tool list, → steps back to the projects and ← does nothing", () => {
        expect(launcherKey(at("tools"), key("ArrowDown"))).toEqual({ kind: "move", column: "tools", delta: 1 });
        expect(launcherKey(at("tools"), key("ArrowUp"))).toEqual({ kind: "move", column: "tools", delta: -1 });
        expect(launcherKey(at("tools"), key("ArrowLeft"))).toEqual({ kind: "none" });
        expect(launcherKey(at("tools"), key("ArrowRight"))).toEqual({ kind: "column", to: "project" });
    });
    it("Enter in the Tool list opens the picked tool; Escape and a modified key behave as everywhere", () => {
        expect(launcherKey(at("tools"), key("Enter"))).toEqual({ kind: "launch" });
        expect(launcherKey(at("tools"), key("Escape"))).toEqual({ kind: "close" });
        expect(launcherKey(at("tools"), key("a", { mod: true }))).toEqual({ kind: "none" });
        // a Tool pick has no Task or Goal box for a paste to land in
        expect(launcherKey({ ...at("tools"), textField: false }, key("v", { mod: true, paste: true }))).toEqual({
            kind: "none",
        });
    });
    it("Tab is no action: the dialog's focus trap takes it before asking", () => {
        expect(launcherKey(at("textarea"), key("Tab"))).toEqual({ kind: "none" });
        expect(launcherKey(at("project", "ok"), key("Tab", { shift: true }))).toEqual({ kind: "none" });
    });
    it("Escape with the flag menu open closes the menu wherever focus is", () => {
        // the menu can be open while focus is in the Task box
        expect(launcherKey(at("textarea", "", { flagMenuOpen: true }), key("Escape"))).toEqual({
            kind: "dismiss-inner",
            what: "flags",
        });
        expect(launcherKey(at("project", "", { flagMenuOpen: true }), key("Escape"))).toEqual({
            kind: "dismiss-inner",
            what: "flags",
        });
    });
    it("Escape closes the flag list, then the + menu it stands beside, then the dialog, wherever focus is", () => {
        for (const zone of ["task", "project", "other"] as const) {
            const esc = (open: { flagMenuOpen?: boolean; addMenuOpen?: boolean }) =>
                launcherKey(at(zone, "", open), key("Escape"));
            expect(esc({ flagMenuOpen: true, addMenuOpen: true })).toEqual({ kind: "dismiss-inner", what: "flags" });
            expect(esc({ addMenuOpen: true })).toEqual({ kind: "dismiss-inner", what: "add" });
            expect(esc({})).toEqual({ kind: "close" });
        }
    });
    it("Escape closes the innermost open thing: flag menu, branch list, model menu, filter, then the dialog", () => {
        const both = { flagMenuOpen: true, branchListOpen: true };
        expect(launcherKey(at("input", "", both), key("Escape"))).toEqual({ kind: "dismiss-inner", what: "flags" });
        expect(launcherKey(at("other", "", { branchListOpen: true }), key("Escape"))).toEqual({
            kind: "dismiss-inner",
            what: "branches",
        });
        // the account is a submenu of the model menu now: one Escape shuts the whole menu
        expect(launcherKey({ ...at("other", "oki"), modelMenuOpen: true }, key("Escape"))).toEqual({
            kind: "dismiss-inner",
            what: "model",
        });
        expect(launcherKey(at("project", "oki"), key("Escape"))).toEqual({ kind: "dismiss-inner", what: "filter" });
        expect(launcherKey(at("project"), key("Escape"))).toEqual({ kind: "close" });
        expect(launcherKey(at("textarea"), key("Escape"))).toEqual({ kind: "close" });
        expect(launcherKey(at("other"), key("Escape"))).toEqual({ kind: "close" });
    });
    it("/ in the Project column opens its search box, with a Task box or without one", () => {
        expect(launcherKey(at("project"), key("/"))).toEqual({ kind: "search-project" });
        expect(launcherKey({ ...at("project"), textField: false }, key("/"))).toEqual({ kind: "search-project" });
        // with a filter already typed, / still opens the box rather than joining the filter
        expect(launcherKey({ ...at("project", "oki"), textField: false }, key("/"))).toEqual({
            kind: "search-project",
        });
    });
    it("/ outside the project chips is not a search key: the session list starts the task, a box types it", () => {
        expect(launcherKey(at("resume"), key("/"))).toEqual({ kind: "write" });
        expect(launcherKey(at("input"), key("/"))).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), key("/", { mod: true }))).toEqual({ kind: "none" });
    });
    it("Escape with the Project box open closes it first, with or without a filter, then the dialog", () => {
        const open = (filter: string): LauncherKeyCtx => ({ ...at("project", filter), projectSearchOpen: true });
        expect(launcherKey(open(""), key("Escape"))).toEqual({ kind: "dismiss-inner", what: "filter" });
        expect(launcherKey(open("oki"), key("Escape"))).toEqual({ kind: "dismiss-inner", what: "filter" });
        // a menu is still the innermost thing
        expect(launcherKey({ ...open("oki"), flagMenuOpen: true }, key("Escape"))).toEqual({
            kind: "dismiss-inner",
            what: "flags",
        });
        expect(launcherKey({ ...at("project"), projectSearchOpen: false }, key("Escape"))).toEqual({ kind: "close" });
    });
    it("Escape in the resume step closes the menus first, then the dialog at once", () => {
        const step = (extra: Partial<LauncherKeyCtx> = {}): LauncherKeyCtx => ({
            ...at("resume", "", { resumePicked: true }),
            ...extra,
        });
        expect(launcherKey(step({ modelMenuOpen: true }), key("Escape"))).toEqual({
            kind: "dismiss-inner",
            what: "model",
        });
        expect(launcherKey(step(), key("Escape"))).toEqual({ kind: "close" });
        expect(launcherKey(step({ zone: "task" }), key("Escape"))).toEqual({ kind: "close" });
    });
    it("in the resume step Shift+Enter does nothing: there is no second button, and it must not resume", () => {
        const ctx: LauncherKeyCtx = at("resume", "", { resumePicked: true, stepShown: true });
        expect(launcherKey(ctx, key("Enter", { shift: true }))).toEqual({ kind: "none" });
        expect(launcherKey({ ...ctx, zone: "task" }, key("Enter", { shift: true }))).toEqual({ kind: "none" });
        expect(launcherKey(ctx, key("Enter"))).toEqual({ kind: "launch" });
    });
    it("Alt+← is the footer's Back from anywhere in the resume step, the Task box included", () => {
        const altLeft = { ...key("ArrowLeft", { mod: true }), altLeft: true };
        for (const zone of ["resume", "task", "textarea", "project"] as const) {
            expect(launcherKey(at(zone, "", { resumePicked: true, stepShown: true }), altLeft)).toEqual({
                kind: "back",
            });
        }
        // without the step there is no Back: the key is left to the browser
        expect(launcherKey(at("task", "", { resumePicked: true }), altLeft)).toEqual({ kind: "none" });
    });
    it("leaves modified keys alone: Mod+Enter is the dialog's submit, Mod+digit and Mod+Tab are not picks", () => {
        expect(launcherKey(at("project"), key("Enter", { mod: true }))).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), key("1", { mod: true }))).toEqual({ kind: "none" });
        expect(launcherKey(at("project"), key("Tab", { mod: true }))).toEqual({ kind: "none" });
    });
});

describe("the Tool pick", () => {
    const tools = [{ id: "lazygit" }, { id: "yazi" }, { id: "btop" }];
    it("keeps the remembered tool while it is listed, else the first", () => {
        expect(pickedTool(tools, "yazi")?.id).toBe("yazi");
        expect(pickedTool(tools, "gone")?.id).toBe("lazygit");
        expect(pickedTool(tools, null)?.id).toBe("lazygit");
    });
    it("picks nothing from an empty list", () => {
        expect(pickedTool([], "yazi")).toBeNull();
    });

    it("opens in the picked project, or Home for a tool that lives there or when Home is picked", () => {
        const project = { name: "arcterm", path: "/Users/me/arcterm" };
        const home = { name: HOME_NAME, path: "/Users/me" };
        expect(toolFolder({ opensin: "agent" }, project, "/Users/me")).toEqual(project);
        expect(toolFolder({ opensin: "root" }, project, "/Users/me")).toEqual(project);
        expect(toolFolder({ opensin: "home" }, project, "/Users/me")).toEqual(home);
        expect(toolFolder({ opensin: "agent" }, home, "/Users/me")).toEqual(home);
    });
    it("has no folder until the project, or the home folder a home tool needs, is known", () => {
        expect(toolFolder({ opensin: "agent" }, null, "/Users/me")).toBeNull();
        expect(toolFolder({ opensin: "home" }, { name: "a", path: "/a" }, "")).toBeNull();
        expect(toolFolder(null, { name: "a", path: "/a" }, "/Users/me")).toEqual({ name: "a", path: "/a" });
    });
    it("a pinned app opens in its own folder whatever is picked", () => {
        const app = { opensin: "agent", dir: "/Users/me/dev/portfolio-journal/" };
        expect(toolFolder(app, { name: "arcterm", path: "/x" }, "/Users/me")).toEqual({
            name: "portfolio-journal",
            path: "/Users/me/dev/portfolio-journal/",
        });
        expect(toolFolder(app, null, "")?.name).toBe("portfolio-journal");
        expect(toolFolder({ opensin: "home", dir: "D:\\code\\hong" }, null, "")?.name).toBe("hong");
    });

    it("a row's note is the category, or what is missing", () => {
        expect(toolRowNote({ category: "Git", found: true })).toBe("Git");
        expect(toolRowNote({ category: "Yours", found: true })).toBe("Yours");
        expect(toolRowNote({ category: "Containers", found: false })).toBe("not installed");
        expect(toolRowNote({ category: "Yours", found: false })).toBe("not on PATH");
    });

    it("blocks the launch while the list is unread and on a tool that is not on PATH", () => {
        expect(toolBlocker(null, "loading")).toBe("Reading the tool list…");
        expect(toolBlocker(null, "error")).toBe("Could not read the tool list");
        expect(toolBlocker(null, "ready")).toBe("No tool to open");
        expect(toolBlocker({ name: "lazygit", found: true }, "ready")).toBeNull();
        expect(toolBlocker({ name: "lazydocker", found: false }, "ready")).toBe("lazydocker is not on PATH");
    });

    it("about: where the tool runs, and what to do about one that is not on PATH", () => {
        expect(toolAboutLine({ opensin: "agent", found: true }, false)).toBe(
            "Runs in the project's root. To open it in an agent's worktree, use Tool on that agent."
        );
        expect(toolAboutLine({ opensin: "root", found: true }, false)).toBe("Runs in the project's root.");
        expect(toolAboutLine({ opensin: "home", found: true }, false)).toBe("Runs in your home folder.");
        expect(toolAboutLine({ opensin: "agent", found: true }, true)).toBe(
            "Runs in No folder, an empty folder of its own."
        );
        expect(
            toolAboutLine({ opensin: "agent", found: true, dir: "~/hong", url: "http://127.0.0.1:8386" }, true)
        ).toBe("Runs in its own folder, whatever project is picked, and shows its page once it answers.");
        expect(toolAboutLine({ opensin: "root", found: false }, false)).toBe(
            "Runs in the project's root. Not found on PATH: Setup → Tools can install it or fix its command."
        );
    });
});

describe("focusLaunchProject", () => {
    const names = ["arcterm", "notes", "IT2058_EdgeAI"];
    it("starts New on the project of the agent or terminal in focus", () => {
        expect(focusLaunchProject("notes", names)).toBe("notes");
    });
    it("leaves the dialog's own pick when the focused one is in no registered project", () => {
        expect(focusLaunchProject("", names)).toBeNull();
        expect(focusLaunchProject("scratch", names)).toBeNull();
    });
    it("starts New on the project whose Overview is in the centre, over the focused agent's", () => {
        expect(focusLaunchProject("arcterm", names, "notes")).toBe("notes");
        expect(focusLaunchProject("", names, "notes")).toBe("notes");
    });
    it("falls back to the focused agent's project when the Overview's is not registered", () => {
        expect(focusLaunchProject("arcterm", names, "gone")).toBe("arcterm");
    });
    it("starts New on the app bar's project over the focused agent's, which the filter may hide", () => {
        expect(focusLaunchProject("arcterm", names, "", "notes")).toBe("notes");
        expect(focusLaunchProject("", names, "", "notes")).toBe("notes");
    });
    it("keeps the Overview's project over the app bar's", () => {
        expect(focusLaunchProject("arcterm", names, "IT2058_EdgeAI", "notes")).toBe("IT2058_EdgeAI");
    });
    it("falls back to the focused agent's project when the app bar's is not registered", () => {
        expect(focusLaunchProject("arcterm", names, "", "gone")).toBe("arcterm");
    });
});

describe("councilCentreProject", () => {
    const rows = [
        { name: "arcterm", path: "/Users/me/dev/arcterm" },
        { name: "notes", path: "C:\\Users\\me\\notes" },
    ];
    it("names the project of the council on screen", () => {
        expect(councilCentreProject("discussion", null, "/Users/me/dev/arcterm", rows)).toBe("arcterm");
        expect(councilCentreProject("summary", "/elsewhere", "/Users/me/dev/arcterm/", rows)).toBe("arcterm");
    });
    it("names Setup's project while Setup shows, whichever council was open before", () => {
        expect(councilCentreProject("setup", "c:/users/me/notes", "/Users/me/dev/arcterm", rows)).toBe("notes");
    });
    it("names none for a council in no registered project, or none shown", () => {
        expect(councilCentreProject("map", null, "/tmp/scratch", rows)).toBe("");
        expect(councilCentreProject("discussion", null, undefined, rows)).toBe("");
        expect(councilCentreProject("setup", null, "/Users/me/dev/arcterm", rows)).toBe("");
    });
});

describe("statusLine", () => {
    it("gives null when there is nothing to say", () => {
        expect(statusLine({ error: null, ram: null })).toBeNull();
    });
    it("shows an error first, in error tone, whatever else is set", () => {
        expect(statusLine({ error: "Could not create the worktree", ram: "Low memory" })).toEqual({
            tone: "error",
            kind: "error",
            text: "Could not create the worktree",
        });
    });
    it("shows the low-memory line, in warning tone", () => {
        expect(statusLine({ error: null, ram: "Low memory: 1.2 GB free" })).toEqual({
            tone: "warning",
            kind: "ram",
            text: "Low memory: 1.2 GB free",
        });
    });
    it("treats an empty error or ram text as none", () => {
        expect(statusLine({ error: "", ram: "" })).toBeNull();
        expect(statusLine({ error: "", ram: "Low memory" })?.kind).toBe("ram");
    });
});
