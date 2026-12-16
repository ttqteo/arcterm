// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import type { Binding, KeyContext } from "@/app/store/keybindings/types";
import { THEMES } from "@/app/view/agents/themes";
import { describe, expect, it, vi } from "vitest";
import {
    brainstormLaunchOpts,
    buildBrainstormItems,
    buildCommandItems,
    buildExtraItems,
    buildThemeItems,
    commandGroups,
    postCloseContext,
    START_BINDINGS,
    START_DEFS,
    startDefs,
} from "./palette-commands";

const bind = (over: Partial<Binding> & Pick<Binding, "id" | "keys" | "label">): Binding => ({
    group: "Global",
    run: () => {},
    ...over,
});

// The guard shape most cockpit bindings use: only while the user is looking at a surface, not typing
// into a field and not behind a modal.
const navigate = (ctx: KeyContext) => !ctx.editable && !ctx.modalOpen;

describe("postCloseContext", () => {
    it("describes the posture one frame after the palette closes", () => {
        expect(postCloseContext("usage")).toEqual({
            surface: "usage",
            editable: false,
            modalOpen: false,
            leader: null,
        });
    });
    it("passes a navigate guard that the palette's own live context would fail", () => {
        const live: KeyContext = { surface: "usage", editable: true, modalOpen: true, leader: null };
        expect(navigate(postCloseContext("usage"))).toBe(true);
        expect(navigate(live)).toBe(false);
    });
});

describe("buildCommandItems", () => {
    const ctx = postCloseContext("usage");

    it("omits bindings tagged paletteHidden", () => {
        const items = buildCommandItems(
            [bind({ id: "list:next", keys: "j", label: "Next item", paletteHidden: true })],
            ctx
        );
        expect(items).toEqual([]);
    });

    it("omits bindings whose guard rejects the post-close context", () => {
        const items = buildCommandItems(
            [bind({ id: "only-code", keys: "Ctrl:s", label: "Save", when: (c) => c.surface === "code" })],
            ctx
        );
        expect(items).toEqual([]);
    });

    it("keeps bindings with no guard at all", () => {
        const items = buildCommandItems([bind({ id: "new-agent", keys: "Ctrl:n", label: "New agent" })], ctx);
        expect(items.map((i) => i.key)).toEqual(["new-agent"]);
    });

    it("collapses same-labelled bindings, keeping the leader sequence", () => {
        const items = buildCommandItems(
            [
                bind({ id: "cycle-agent-next", keys: "Ctrl:Tab", label: "Next agent" }),
                bind({ id: "agent:next", keys: "ArrowRight", label: "Next agent" }),
                bind({ id: "go:next", keys: "g n", label: "Next agent" }),
            ],
            ctx
        );
        expect(items).toHaveLength(1);
        expect(items[0].keys).toBe("g n");
    });

    it("prefers a modifier chord over a bare posture key", () => {
        const items = buildCommandItems(
            [
                bind({ id: "agent:next", keys: "ArrowRight", label: "Next agent" }),
                bind({ id: "cycle-agent-next", keys: "Ctrl:Tab", label: "Next agent" }),
            ],
            ctx
        );
        expect(items[0].keys).toBe("Ctrl:Tab");
    });

    it("runs the binding with the post-close context, not the live one", () => {
        const run = vi.fn();
        const items = buildCommandItems([bind({ id: "x", keys: "Ctrl:x", label: "X", run })], ctx);
        items[0].run();
        expect(run).toHaveBeenCalledWith(ctx);
    });

    it("carries destructive from the binding, and nothing when unset", () => {
        const items = buildCommandItems(
            [
                bind({ id: "code:save", keys: "Ctrl:s", label: "Save", destructive: true }),
                bind({ id: "help", keys: "Shift:?", label: "Keyboard shortcuts" }),
            ],
            ctx
        );
        expect(items.map((i) => [i.key, i.destructive])).toEqual([
            ["code:save", true],
            ["help", undefined],
        ]);
    });

    it("returns the binding's own result from run, so a caller can tell it did not act", () => {
        const items = buildCommandItems([bind({ id: "noop", keys: "z", label: "No-op", run: () => false })], ctx);
        expect(items[0].run()).toBe(false);
    });
});

describe("buildExtraItems", () => {
    const deps = () => ({
        openNewProject: vi.fn(),
        newStudyAgent: vi.fn(),
        openToolPicker: vi.fn(),
        reloadWindow: vi.fn(),
        jarvisHidden: false,
        showJarvis: vi.fn(),
        openUsage: vi.fn(),
        openJobs: vi.fn(),
        openServers: vi.fn(),
        version: "1.18.36" as string | null,
        openAbout: vi.fn(),
    });

    it("offers the chordless modals and one drill row each for themes and open brainstorms", () => {
        const items = buildExtraItems(deps());
        expect(items.map((i) => [i.key, i.drill])).toEqual([
            ["cmd:new-project", undefined],
            ["cmd:new-study-agent", undefined],
            ["cmd:open-tool", undefined],
            ["cmd:reload-window", undefined],
            ["cmd:usage-ram", undefined],
            ["cmd:jobs", undefined],
            ["cmd:servers", undefined],
            ["cmd:theme", "theme"],
            ["cmd:resume-brainstorm", "brainstorm"],
            ["cmd:about", undefined],
        ]);
        expect(items.find((i) => i.key === "cmd:resume-brainstorm")).toMatchObject({
            title: "Resume brainstorm…",
            group: "Global",
        });
    });
    it("reloads the window from Reload the window, a row with no chord", () => {
        const d = deps();
        buildExtraItems(d)
            .find((i) => i.key === "cmd:reload-window")
            ?.run();
        expect(d.reloadWindow).toHaveBeenCalled();
    });
    it("carries no chord", () => {
        expect(buildExtraItems(deps()).every((i) => i.keys == null)).toBe(true);
    });
    it("opens New project", () => {
        const d = deps();
        buildExtraItems(d)[0].run();
        expect(d.openNewProject).toHaveBeenCalled();
    });
    it("lists New study agent, a row with no chord, and starts the study agent from it", () => {
        const d = deps();
        const item = buildExtraItems(d).find((i) => i.key === "cmd:new-study-agent");
        expect(item).toMatchObject({ title: "New study agent", group: "Global" });
        expect(item?.keys).toBeUndefined();
        expect(item?.drill).toBeUndefined();
        item?.run();
        expect(d.newStudyAgent).toHaveBeenCalledTimes(1);
        expect(d.openNewProject).not.toHaveBeenCalled();
    });
    it("lists Show Jarvis only while Jarvis is hidden, and it shows Jarvis", () => {
        expect(buildExtraItems(deps()).some((i) => i.key === "cmd:show-jarvis")).toBe(false);
        const d = { ...deps(), jarvisHidden: true };
        const item = buildExtraItems(d).find((i) => i.key === "cmd:show-jarvis");
        expect(item).toMatchObject({ title: "Show Jarvis", group: "Global" });
        item?.run();
        expect(d.showJarvis).toHaveBeenCalled();
    });
    it("opens the Consumers panel from Usage & RAM and the Jobs popover from Jobs, whatever the width", () => {
        const d = deps();
        const items = buildExtraItems(d);
        const usage = items.find((i) => i.key === "cmd:usage-ram");
        const jobs = items.find((i) => i.key === "cmd:jobs");
        expect(usage).toMatchObject({ title: "Usage & RAM", group: "Global" });
        expect(jobs).toMatchObject({ title: "Jobs", group: "Global" });
        usage?.run();
        expect(d.openUsage).toHaveBeenCalledTimes(1);
        expect(d.openJobs).not.toHaveBeenCalled();
        jobs?.run();
        expect(d.openJobs).toHaveBeenCalledTimes(1);
    });
    it("opens the Servers popover from Servers, a row with no chord, and touches no other panel", () => {
        const d = deps();
        const item = buildExtraItems(d).find((i) => i.key === "cmd:servers");
        expect(item).toMatchObject({ title: "Servers", group: "Global" });
        expect(item?.keys).toBeUndefined();
        expect(item?.drill).toBeUndefined();
        item?.run();
        expect(d.openServers).toHaveBeenCalledTimes(1);
        expect(d.openUsage).not.toHaveBeenCalled();
        expect(d.openJobs).not.toHaveBeenCalled();
    });
    it("lists About arcterm under Help with the version in its meta, and it opens What's new", () => {
        const d = deps();
        const item = buildExtraItems(d).find((i) => i.key === "cmd:about");
        expect(item).toMatchObject({ title: "About arcterm", group: "Help", meta: "v1.18.36" });
        expect(item?.keys).toBeUndefined();
        item?.run();
        expect(d.openAbout).toHaveBeenCalledTimes(1);
    });
    it("gives About arcterm no meta while the version is unknown, and the row still opens What's new", () => {
        const d = { ...deps(), version: null };
        const item = buildExtraItems(d).find((i) => i.key === "cmd:about");
        expect(item?.title).toBe("About arcterm");
        expect(item?.meta).toBeUndefined();
        expect(item).not.toHaveProperty("meta");
        item?.run();
        expect(d.openAbout).toHaveBeenCalledTimes(1);
    });
    it("opens the tool picker from Open a tool…", () => {
        const d = deps();
        const item = buildExtraItems(d).find((i) => i.key === "cmd:open-tool");
        expect(item?.title).toBe("Open a tool…");
        item?.run();
        expect(d.openToolPicker).toHaveBeenCalled();
        expect(d.openNewProject).not.toHaveBeenCalled();
    });
});

describe("startDefs", () => {
    it("adds Scan workflow in the home project, with its meta, verb and echo", () => {
        const scan = startDefs("waveterm").find((d) => d.id === "scan");
        expect(scan).toEqual({
            id: "scan",
            title: "Scan workflow",
            meta: "#waveterm",
            verb: "Start",
            echo: "Starts a scan and opens its agent",
        });
    });
    it("has no Scan workflow without a home project", () => {
        expect(startDefs(null).map((d) => d.id)).toEqual(START_DEFS.map((d) => d.id));
        expect(startDefs(null).map((d) => d.id)).not.toContain("scan");
        expect(startDefs("").map((d) => d.id)).not.toContain("scan");
    });
    it("lists the scan row after the fixed rows", () => {
        expect(startDefs("waveterm").map((d) => d.id)).toEqual([...START_DEFS.map((d) => d.id), "scan"]);
    });
    it("gives the scan row no binding, so START_BINDINGS skips it and every binding is a string", () => {
        expect(startDefs("waveterm").find((d) => d.id === "scan")?.binding).toBeUndefined();
        expect(START_BINDINGS.has(undefined as unknown as string)).toBe(false);
        expect([...START_BINDINGS].sort()).toEqual(START_DEFS.map((d) => d.binding as string).sort());
    });
    it("leaves the fixed rows with no verb, so the palette says Open", () => {
        expect(START_DEFS.every((d) => d.verb == null)).toBe(true);
    });
});

describe("commandGroups", () => {
    const row = (group: string) => ({ group });

    it("puts the current surface's own group first, labelled as this surface", () => {
        const groups = commandGroups([row("Global"), row("Diff"), row("Help"), row("Navigation")], "files");
        expect(groups.map((g) => g.label)).toEqual(["Diff · this surface", "Global", "Navigation", "Help"]);
    });
    it("keeps a group outside the fixed order rather than dropping it", () => {
        const groups = commandGroups([row("Global"), row("Radar")], "usage");
        expect(groups.map((g) => g.label)).toEqual(["Global", "Radar"]);
    });
    it("lists groups outside the fixed order alphabetically", () => {
        const groups = commandGroups([row("Zeta"), row("Global"), row("Alpha"), row("Mid")], "usage");
        expect(groups.map((g) => g.label)).toEqual(["Global", "Alpha", "Mid", "Zeta"]);
    });
});

describe("the Resume brainstorm picker", () => {
    const b = {
        topic: "teams",
        path: "C:/src/waveterm/.superpowers/brainstorm/teams/brainstorm.json",
        title: "Agent teams",
        question: { n: 3, text: "Which runtime leads?" },
        modifiedMs: 0,
        project: "waveterm",
        projectPath: "C:/src/waveterm",
    };

    describe("buildBrainstormItems", () => {
        it("makes a row per brainstorm in the order given: the title, the age before the project, the open question under it", () => {
            const rows = buildBrainstormItems(
                [b, { ...b, path: "/x", title: "Other", question: null }],
                2 * 86_400_000
            );
            expect(rows).toHaveLength(2);
            expect(rows[0]).toMatchObject({
                key: `brainstorm:${b.path}`,
                title: "Agent teams",
                search: "Agent teams waveterm",
                // the meta column truncates, so the age leads and a long project name is what gets cut
                meta: "2d · #waveterm",
                sub: "Question 3 · Which runtime leads?",
                echo: "Starts an agent in #waveterm on “Agent teams”",
            });
            expect(rows[0].brainstorm).toBe(b);
            expect(rows[1]).toMatchObject({ title: "Other", sub: "No question open" });
        });
        it("reads a minute-old file as just now, and an hour-old one in hours", () => {
            expect(buildBrainstormItems([{ ...b, modifiedMs: 100_000 }], 130_000)[0].meta).toBe("just now · #waveterm");
            expect(buildBrainstormItems([{ ...b, modifiedMs: 0 }], 3 * 3_600_000)[0].meta).toBe("3h · #waveterm");
        });
        it("is empty for nothing open", () => {
            expect(buildBrainstormItems([], 0)).toEqual([]);
        });
    });

    describe("brainstormLaunchOpts", () => {
        it("starts the runtime with its remembered flags on the resume prompt, in the brainstorm's project, with the file attached", () => {
            const opts = brainstormLaunchOpts(b, "claude", { "skip-permissions": true });
            expect(opts).toEqual({
                runtime: "claude",
                startupCommand: "claude --dangerously-skip-permissions",
                task: `Resume the brainstorm in ${b.path} with arc:brainstorm.`,
                brainstormFile: b.path,
                projectPath: "C:/src/waveterm",
                projectName: "waveterm",
            });
        });
        it("starts in the project itself, never a worktree", () => {
            expect(brainstormLaunchOpts(b, "pi", {})).not.toHaveProperty("branch");
        });
        it("starts the bare command when no flag is remembered", () => {
            expect(brainstormLaunchOpts(b, "pi", {}).startupCommand).toBe("pi");
        });
    });
});

describe("buildThemeItems", () => {
    it("lists every theme with four swatches and marks the current one", () => {
        const items = buildThemeItems("carbon");
        expect(items).toHaveLength(THEMES.length);
        expect(items.every((t) => t.swatch.length === 4)).toBe(true);
        expect(items.filter((t) => t.current).map((t) => t.id)).toEqual(["carbon"]);
    });
});
