import { describe, expect, it } from "vitest";
import type { ConnectAnswer } from "./session-core";
import {
    claudeJsonPath,
    clearRefusal,
    connectorName,
    liveRefusals,
    mcpServerNames,
    mcpServers,
    newRefusals,
    noteRefusal,
    sessionSkills,
} from "./session-core";

const command = (name: string, plugin?: string) => ({
    name,
    description: `${name} does a thing`,
    source: plugin ? "plugin" : "userSettings",
    ...(plugin && { plugin }),
});

const tool = (name: string, serverName: string) => ({ name, serverName, tokens: 120, isLoaded: true });

describe("sessionSkills", () => {
    const commands = [command("find-skills"), command("code-simplifier", "code-simplifier"), command("brainstorm")];

    it("joins the listed skills and the overridden ones with the command list", () => {
        const listed = [{ name: "brainstorm", source: "userSettings", tokens: 42 }];
        const overrides = { "find-skills": "off", "code-simplifier": "user-invocable-only", "gone-skill": "off" };
        expect(sessionSkills(listed, overrides, commands)).toEqual([
            {
                name: "brainstorm",
                description: "brainstorm does a thing",
                source: "userSettings",
                state: "on",
                tokens: 42,
            },
            { name: "find-skills", description: "find-skills does a thing", source: "userSettings", state: "off" },
            {
                name: "code-simplifier",
                description: "code-simplifier does a thing",
                source: "plugin",
                plugin: "code-simplifier",
                state: "user-invocable-only",
            },
        ]);
    });

    it("lists a skill once when it is both listed and overridden on", () => {
        const listed = [{ name: "brainstorm", source: "userSettings", tokens: 42 }];
        expect(sessionSkills(listed, { brainstorm: "on" }, commands).map((s) => s.name)).toEqual(["brainstorm"]);
    });

    it("names the highest-precedence source that sets each skill, and none when no source does", () => {
        const listed = [{ name: "brainstorm", source: "userSettings", tokens: 42 }];
        const overrides = { "find-skills": "off", "code-simplifier": "off" };
        const sources = {
            user: { brainstorm: "off", "find-skills": "off", "code-simplifier": "off" },
            project: { "find-skills": "on" },
            local: { brainstorm: "on", "find-skills": "off" },
            policy: { "code-simplifier": "off" },
        };
        const scopes = sessionSkills(listed, overrides, commands, sources).map((s) => [s.name, s.scope]);
        expect(scopes).toEqual([
            ["brainstorm", "local"],
            ["find-skills", "local"],
            ["code-simplifier", "policy"],
        ]);
        expect(sessionSkills(listed, {}, commands, {})[0]).not.toHaveProperty("scope");
    });

    // the engine refuses a publish whose stdin names a settings file, which a built-in skill's description does
    it("blanks a description that names a settings file", () => {
        const fewer = { ...command("fewer-permission-prompts"), description: "adds rules to .claude/settings.json" };
        const listed = [{ name: "fewer-permission-prompts", source: "bundled", tokens: 9 }];
        expect(sessionSkills(listed, {}, [fewer])[0]?.description).toBe("");
    });
});

describe("mcpServerNames", () => {
    const claudeJson = {
        mcpServers: { "siem-portal": { command: "x" } },
        projects: {
            "C:/Users/kael02/IdeaProjects/waveterm": {
                mcpServers: {},
                disabledMcpServers: ["plugin:cloudflare:cloudflare", "siem-portal"],
            },
            "C:/Users/kael02/IdeaProjects/other": { mcpServers: { "other-only": {} }, disabledMcpServers: ["nope"] },
        },
    };
    const tools = [
        tool("mcp__claude_ai_Claude_Docs__search", "claude_ai_Claude_Docs"),
        tool("mcp__claude_ai_Claude_Docs__fetch", "claude_ai_Claude_Docs"),
    ];

    it("takes each name once from the tools and this project's config", () => {
        expect(mcpServerNames(tools, claudeJson, null, "C:\\Users\\kael02\\IdeaProjects\\waveterm")).toEqual([
            "claude_ai_Claude_Docs",
            "siem-portal",
            "plugin:cloudflare:cloudflare",
        ]);
    });

    it("matches the project key whatever the cwd's case", () => {
        expect(mcpServerNames([], claudeJson, null, "c:\\users\\kael02\\ideaprojects\\waveterm")).toContain(
            "plugin:cloudflare:cloudflare"
        );
    });

    it("adds the project's .mcp.json servers", () => {
        expect(mcpServerNames([], null, { mcpServers: { local: {} } }, "C:\\repo")).toEqual(["local"]);
    });
});

describe("mcpServers", () => {
    const tools = [tool("mcp__claude_ai_Claude_Docs__search", "claude_ai_Claude_Docs")];

    it("folds a server's spellings into the name connect answered", () => {
        const answers = new Map([
            ["claude_ai_Claude_Docs", { isConnected: true as const, server: "claude.ai Claude Docs" }],
            ["claude.ai Claude Docs", { isConnected: true as const, server: "claude.ai Claude Docs" }],
        ]);
        expect(mcpServers(["claude_ai_Claude_Docs", "claude.ai Claude Docs"], answers, tools)).toEqual([
            {
                name: "claude.ai Claude Docs",
                connected: true,
                toggleName: "claude.ai Claude Docs",
                tools: [{ name: "mcp__claude_ai_Claude_Docs__search", tokens: 120, loaded: true }],
            },
        ]);
    });

    // connect refuses the tool spelling and /mcp ignores it, so the row toggles under the name /mcp lists
    it("toggles a connector under the /mcp name its tool spelling maps to", () => {
        const answers = new Map<string, ConnectAnswer>([
            ["claude_ai_Claude_Docs", { isConnected: false, reason: "unlisted", message: "not listed" }],
            ["claude.ai Claude Docs", { isConnected: true, server: "claude.ai Claude Docs" }],
        ]);
        expect(mcpServers(["claude_ai_Claude_Docs"], answers, tools)).toEqual([
            {
                name: "claude.ai Claude Docs",
                connected: true,
                toggleName: "claude.ai Claude Docs",
                tools: [{ name: "mcp__claude_ai_Claude_Docs__search", tokens: 120, loaded: true }],
            },
        ]);
    });

    it("folds a disabled connector's config name and its tool spelling into one row", () => {
        const answers = new Map<string, ConnectAnswer>([
            ["claude_ai_Claude_Docs", { isConnected: false, reason: "unlisted", message: "not listed" }],
            ["claude.ai Claude Docs", { isConnected: false, reason: "disabled", message: "turned off" }],
        ]);
        expect(mcpServers(["claude_ai_Claude_Docs", "claude.ai Claude Docs"], answers, tools)).toEqual([
            {
                name: "claude.ai Claude Docs",
                connected: false,
                reason: "disabled",
                message: "turned off",
                toggleName: "claude.ai Claude Docs",
                tools: [{ name: "mcp__claude_ai_Claude_Docs__search", tokens: 120, loaded: true }],
            },
        ]);
    });

    it("has no toggle name for a server connect threw on", () => {
        expect(mcpServers(["siem-portal"], new Map(), [])).toEqual([
            { name: "siem-portal", connected: false, tools: [] },
        ]);
    });

    it("reads a server with tools in the context as connected when connect refuses its tool-name spelling", () => {
        const answers = new Map([
            ["claude_ai_Claude_Docs", { isConnected: false as const, reason: "unlisted", message: "not listed" }],
        ]);
        expect(mcpServers(["claude_ai_Claude_Docs"], answers, tools)).toEqual([
            {
                name: "claude_ai_Claude_Docs",
                connected: true,
                tools: [{ name: "mcp__claude_ai_Claude_Docs__search", tokens: 120, loaded: true }],
            },
        ]);
    });

    it("keeps a refused server with its reason and no tools", () => {
        const answers = new Map([
            ["siem-portal", { isConnected: false as const, reason: "disabled", message: "siem-portal is disabled" }],
        ]);
        expect(mcpServers(["siem-portal"], answers, [])).toEqual([
            {
                name: "siem-portal",
                connected: false,
                reason: "disabled",
                message: "siem-portal is disabled",
                toggleName: "siem-portal",
                tools: [],
            },
        ]);
    });
});

describe("connectorName", () => {
    it.each([
        ["claude_ai_Claude_Docs", "claude.ai Claude Docs"],
        ["claude_ai_Meetings", "claude.ai Meetings"],
        ["siem-portal", null],
    ])("%s -> %s", (name, config) => {
        expect(connectorName(name)).toBe(config);
    });
});

describe("claudeJsonPath", () => {
    it.each([
        [{ configDir: "D:\\claude\\", userProfile: "C:\\Users\\k" }, "D:\\claude/.claude.json"],
        [{ userProfile: "C:\\Users\\k", home: "/home/k" }, "C:\\Users\\k/.claude.json"],
        [{ home: "/home/k" }, "/home/k/.claude.json"],
        [{}, null],
    ])("%j -> %s", (env, path) => {
        expect(claudeJsonPath(env)).toBe(path);
    });
});

describe("held refusals", () => {
    const HOLD = 15000;

    it("keeps a refusal live until the hold ends", () => {
        const held = newRefusals();
        noteRefusal(held, "siem-portal", "a turn is running", 1000);
        expect(liveRefusals(held, 1000 + HOLD - 1)).toEqual({
            "siem-portal": { reason: "a turn is running", at: 1000 },
        });
        expect(liveRefusals(held, 1000 + HOLD)).toBeUndefined();
    });

    it("clears only the toggled server", () => {
        const held = newRefusals();
        noteRefusal(held, "siem-portal", "a turn is running", 1000);
        noteRefusal(held, "github", "not found", 1000);
        clearRefusal(held, "siem-portal");
        expect(liveRefusals(held, 2000)).toEqual({ github: { reason: "not found", at: 1000 } });
    });

    it("replaces a server's refusal with its newer one", () => {
        const held = newRefusals();
        noteRefusal(held, "siem-portal", "a turn is running", 1000);
        noteRefusal(held, "siem-portal", "not found", 10000);
        expect(liveRefusals(held, 1000 + HOLD)).toEqual({ "siem-portal": { reason: "not found", at: 10000 } });
        expect(liveRefusals(held, 10000 + HOLD)).toBeUndefined();
    });
});
