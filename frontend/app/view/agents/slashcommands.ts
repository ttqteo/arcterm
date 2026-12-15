// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The `/` menu of the chat box (slashmenu.tsx): where a `/` being typed sits, which commands it lists, how it groups
// them, and the text once one is picked. Pure. The list is the one Claude Code's own typeahead shows, which the arc mod
// publishes per agent (`$.command.list()` → pkg/claudecmds/live.go) and `fromLive` reads. With no such list (an agent
// started before the mod published, a sleeping one) the fallback is `BUILTIN_COMMANDS` plus the skills and plugin
// commands wavesrv reads off disk (`ListClaudeCommandsCommand`, pkg/claudecmds). The built-ins' names and descriptions
// are copied from the 2.1.319 binary's command definitions (~/.local/share/claude/versions/2.1.319, no longer on the
// machine): `/cost` is that version's alias of `/usage`, so it carries `/usage`'s text; `/agents` is gone (hidden,
// "(removed)"); `/doctor` is a prompt there, not a menu; `/review` is no built-in. `BUILTIN_NAMES` below is the wider set
// of names that count as built-ins (a sent command is a skill when it is not one), from the 2.1.334 binary.

export interface SlashCommand {
    /** without the slash; a plugin's is namespaced (`superpowers:brainstorming`) */
    name: string;
    description?: string;
    /** the command opens a menu in Claude Code's own screen: sent bare, the chat box flips to Terminal to answer it */
    tui?: boolean;
    /** `builtin`, `user`, `plugin` and `mcp` come from the live list; `skill` and `command` from the disk fallback */
    source: "builtin" | "user" | "plugin" | "mcp" | "skill" | "command";
    /** the plugin a `plugin` command belongs to, as the live list names it */
    plugin?: string;
}

/** The bare built-ins that draw a menu on Claude Code's own screen. The live list does not say which do, so this stays
 *  a hand list. */
const TUI_NAMES: ReadonlySet<string> = new Set([
    "config",
    "effort",
    "export",
    "help",
    "hooks",
    "login",
    "mcp",
    "memory",
    "model",
    "permissions",
    "plugin",
    "resume",
    "rewind",
    "status",
]);

/** The built-ins whose screen is a panel only Claude Code's own TUI draws (a `local-jsx` command that waits to be closed):
 *  the menus above and the read-only ones (/usage, /stats…). The transcript gets nothing of the panel, only, once it
 *  closes, a "… dismissed" line or what was picked in it. A hand list, like TUI_NAMES. */
const PANEL_NAMES: ReadonlySet<string> = new Set([
    ...TUI_NAMES,
    "agents",
    "context",
    "cost",
    "diff",
    "privacy-settings",
    "skills",
    "stats",
    "tasks",
    "theme",
    "usage",
]);

/** Pure: whether the built-in `name` (no slash) shows a panel in Claude Code's own TUI, which Chat cannot draw. */
export function opensPanel(name: string): boolean {
    return PANEL_NAMES.has(name);
}

const b = (name: string, description: string): SlashCommand => ({
    name,
    description,
    ...(TUI_NAMES.has(name) ? { tui: true } : {}),
    source: "builtin",
});

/** `/btw`: arcterm answers it itself, as a side chat in the rail's Ask tab (agentsubmit.ts useAgentSend asks it with
 *  sidechatstore.ts askSideChat; Chat keeps a one-line link where it was typed, chatbtwlink.ts), so the menu always offers
 *  it, though the live list Claude Code's typeahead gives the mod leaves it out. It takes its question after it: a pick
 *  inserts it. */
export const BTW_COMMAND: SlashCommand = b(
    "btw",
    "Ask a quick side question without interrupting the main conversation"
);

export const BUILTIN_COMMANDS: SlashCommand[] = [
    b("add-dir", "Add a new working directory"),
    BTW_COMMAND,
    b("clear", "Start a new session with empty context; previous session stays on disk (resumable with /resume)"),
    b("compact", "Free up context by summarizing the conversation so far"),
    b("config", "Open settings"),
    b("context", "Show current context usage"),
    b("cost", "Show session cost, plan usage, and activity stats"),
    b(
        "doctor",
        "Health-check your setup and fix issues: installation, unused extensions, duplicated or bloated memory files, slow hooks, updates, permissions"
    ),
    b("export", "Export the current conversation to a file or clipboard"),
    b("help", "Show help and available commands"),
    b("hooks", "View hook configurations for tool events"),
    b("init", "Initialize a new CLAUDE.md file with codebase documentation"),
    b("login", "Sign in with your Anthropic account"),
    b("logout", "Sign out from your Anthropic account"),
    b("mcp", "Manage MCP servers"),
    b("memory", "Edit CLAUDE.md files and memory settings"),
    b("model", "Set the AI model for Claude Code"),
    b("permissions", "Manage allow and deny tool permission rules"),
    b("plugin", "Manage Claude Code plugins"),
    b("resume", "Resume a previous conversation"),
    b("rewind", "Restore the code and/or conversation to a previous point"),
    b("status", "Show Claude Code status including version, model, account, API connectivity, and tool statuses"),
    b("usage", "Show session cost, plan usage, and activity stats"),
];

/** The built-ins that neither BUILTIN_COMMANDS nor PANEL_NAMES carries, so the `/` menu never lists them but a sent one is
 *  still a built-in. Copied from the 2.1.334 binary's command definitions (~/.local/share/claude/versions/2.1.334): the
 *  names of its `local`, `local-jsx` and `prompt` commands, less the hidden ones no one types (`heapdump`, `design-consent`,
 *  `pro-trial-expired`, `workflow-launch-exec`). `/review`, `/security-review` and `/pr-comments` are not here: the
 *  binary defines none of them, so they read as skills. `vim` is not in 2.1.334 either (Claude Code now has it as the
 *  `editorMode` setting), but the spec lists it and an older transcript may still hold it. Canonical names only: an alias
 *  (`/quit`, `/settings`) is not carried. */
const EXTRA_BUILTIN_NAMES: readonly string[] = [
    "access",
    "advisor",
    "artifacts",
    "auto-mode-setup",
    "autocompact",
    "autofix-pr",
    "background",
    "branch",
    "brief",
    "bug",
    "cd",
    "cloud-plugins",
    "color",
    "copy",
    "daemon",
    "design-login",
    "design-revoke",
    "desktop",
    "exit",
    "extra-usage",
    "fast",
    "feedback",
    "focus",
    "fork",
    "goal",
    "ide",
    "import",
    "insights",
    "install",
    "install-github-app",
    "install-slack-app",
    "keybindings",
    "list-agents",
    "mobile",
    "output-style",
    "passes",
    "pause-memory",
    "plan",
    "powerup",
    "project",
    "rate-limit-options",
    "recap",
    "release-notes",
    "reload-plugins",
    "reload-skills",
    "remote-control",
    "remote-env",
    "rename",
    "restart",
    "scroll-speed",
    "session",
    "setup-bedrock",
    "setup-vertex",
    "skill-doctor",
    "statusline",
    "stop",
    "subtask",
    "team-onboarding",
    "teleport",
    "terminal-setup",
    "tui",
    "ultraplan",
    "ultrareview",
    "upgrade",
    "usage-credits",
    "use-case",
    "version",
    "vim",
    "voice",
    "web-setup",
    "wellbeing",
    "workflows",
];

/** The names Claude Code itself defines as slash commands (no slash): the menu's built-ins, the panel commands and
 *  EXTRA_BUILTIN_NAMES. Source: the 2.1.334 binary (see EXTRA_BUILTIN_NAMES). It is wider than BUILTIN_COMMANDS, which is
 *  what the `/` menu offers with no live list, and it stays a name set so that it holds for an old transcript and a
 *  removed skill, with no RPC and no live list. `/review` is not in it: it is a skill. */
export const BUILTIN_NAMES: ReadonlySet<string> = new Set([
    ...BUILTIN_COMMANDS.map((c) => c.name),
    ...PANEL_NAMES,
    ...EXTRA_BUILTIN_NAMES,
]);

/** Pure: whether the sent command `name` (a leading `/` allowed) is drawn as a skill: reported `isSkill` (pi does), or a
 *  name that is no Claude Code built-in. A skill, a plugin's command and the person's own command are alike, purple; a
 *  built-in stays the accent colour. The box's pill reads this too, except that the live list calling a name `builtin`
 *  wins there (chatcomposer.tsx). */
export function commandIsSkill(name: string, isSkill?: boolean): boolean {
    if (isSkill === true) {
        return true;
    }
    return !BUILTIN_NAMES.has(name.startsWith("/") ? name.slice(1) : name);
}

/** Pure: what the `/` menu's list says about whether a name is drawn as a skill, for the box's pill. `false` for a name the
 *  list holds as a `builtin` (Claude Code's own typeahead calls it one, so it stays the accent colour even when
 *  BUILTIN_NAMES lacks it); `undefined`, no say, for any other, which `commandIsSkill` then decides. */
export function liveSkillVerdict(commands: readonly SlashCommand[]): (name: string) => boolean | undefined {
    const builtin = new Set(commands.filter((c) => c.source === "builtin").map((c) => c.name));
    return (name) => (builtin.has(name) ? false : undefined);
}

const LIVE_SOURCES: ReadonlySet<string> = new Set(["builtin", "user", "plugin", "mcp"]);

/** Pure: the commands of the live list (`CommandInfo[]` from the mod's `$.command.list()`, in the typeahead's order) as
 *  menu entries. A source the list does not know reads as `user`; `tui` is set only for a built-in in `TUI_NAMES`. */
export function fromLive(
    list: { name: string; description?: string; source: string; plugin?: string }[]
): SlashCommand[] {
    return list.map((c) => {
        const source = LIVE_SOURCES.has(c.source) ? (c.source as SlashCommand["source"]) : "user";
        return {
            name: c.name,
            ...(c.description != null ? { description: c.description } : {}),
            ...(source === "builtin" && TUI_NAMES.has(c.name) ? { tui: true } : {}),
            source,
            ...(c.plugin != null ? { plugin: c.plugin } : {}),
        };
    });
}

/** Pure: `commands` with `/btw` first when they lack it: the live list leaves it out, and arcterm answers it itself. */
export function withBtw(commands: SlashCommand[]): SlashCommand[] {
    return commands.some((c) => c.name === BTW_COMMAND.name) ? commands : [BTW_COMMAND, ...commands];
}

export type SlashGroup = "In Chat" | "Built-in" | "Skills" | "Plugins" | "MCP";

const GROUP_ORDER: SlashGroup[] = ["In Chat", "Built-in", "Skills", "Plugins", "MCP"];

/** Pure: the menu group a command sits in. A built-in that `inChat` names (the ones Chat draws a card for itself,
 *  chatlocal.ts) is In Chat, first in the menu. The disk fallback's `skill` and `command` entries have no plugin field: a
 *  name with a `:` is a plugin's (`superpowers:brainstorming`), one without is the person's own. */
export function groupOf(c: SlashCommand, inChat?: (name: string) => boolean): SlashGroup {
    if (c.source === "builtin" && inChat?.(c.name) === true) {
        return "In Chat";
    }
    switch (c.source) {
        case "builtin":
            return "Built-in";
        case "plugin":
            return "Plugins";
        case "mcp":
            return "MCP";
        case "user":
            return "Skills";
        default:
            return c.name.includes(":") ? "Plugins" : "Skills";
    }
}

/** Pure: `items` split into the menu's groups, in the order In Chat, Built-in, Skills, Plugins, MCP, each in the input's
 *  order, the empty ones dropped. A group's count is its `items.length`. `inChat` as groupOf's. */
export function slashGroups(
    items: SlashCommand[],
    inChat?: (name: string) => boolean
): { title: SlashGroup; items: SlashCommand[] }[] {
    const by = new Map<SlashGroup, SlashCommand[]>();
    for (const c of items) {
        const g = groupOf(c, inChat);
        const list = by.get(g);
        if (list == null) {
            by.set(g, [c]);
        } else {
            list.push(c);
        }
    }
    return GROUP_ORDER.filter((g) => by.has(g)).map((g) => ({ title: g, items: by.get(g)! }));
}

/** Pure: what picking `c` in the menu does. A click or Enter on a command Chat answers itself (`inChat`, chatlocal.ts) runs
 *  it at once, as it takes no argument; any other pick, and Tab on any command, puts `/<name> ` in the box to go on
 *  typing. */
export function pickAction(
    c: SlashCommand,
    how: "pick" | "complete",
    inChat?: (name: string) => boolean
): "run" | "insert" {
    return how === "pick" && groupOf(c, inChat) === "In Chat" ? "run" : "insert";
}

// `/` as the box's first character, then the command's name up to the caret; a `/` anywhere else ("and/or", "src/app",
// a path after a slash command) is text
const SLASH_QUERY = /^\/([^\s/]*)$/u;

/** Pure: the command word being typed after the box's leading `/`, up to the caret ("" for a bare `/`), or null when
 *  the caret is not in one. */
export function slashQueryAt(text: string, caret: number): string | null {
    const found = SLASH_QUERY.exec(text.slice(0, caret));
    return found == null ? null : found[1];
}

/** Pure: the commands to list for `query`, case-insensitively: name-prefix matches first, then names that hold it, each
 *  in the list's order, at most `limit` (every match when none is passed). */
export function slashMatches(query: string, all: SlashCommand[], limit = Infinity): SlashCommand[] {
    const q = query.toLowerCase();
    const prefix: SlashCommand[] = [];
    const inside: SlashCommand[] = [];
    for (const c of all) {
        const name = c.name.toLowerCase();
        if (name.startsWith(q)) {
            prefix.push(c);
        } else if (name.includes(q)) {
            inside.push(c);
        }
    }
    return [...prefix, ...inside].slice(0, limit);
}

/** Pure: `text` with the leading `/word` replaced by `/<name>` and a space (the one that already follows, if any), and
 *  the caret after that space. The rest of the word the caret sits in goes too. */
export function insertSlash(text: string, caret: number, name: string): { text: string; caret: number } {
    const rest = text.slice(caret).replace(/^[^\s]*/u, "");
    const command = `/${name}`;
    return {
        text: command + (rest.startsWith(" ") ? "" : " ") + rest,
        caret: command.length + 1,
    };
}

/** Pure: whether sending `text` makes Claude Code draw a menu or a panel on its own screen, which Chat cannot show:
 *  exactly one `/command` (no argument) that the list marks `tui`, or a built-in panel (PANEL_NAMES). The panels Chat
 *  answers itself (chatlocal.ts) never reach the send. */
export function opensTui(text: string, all: SlashCommand[]): boolean {
    const found = /^\/([^\s]+)$/u.exec(text.trim());
    if (found == null) {
        return false;
    }
    return opensPanel(found[1]) || all.some((c) => c.name === found[1] && c.tui === true);
}

/** Pure: the built-ins, then the fetched skills and commands that no built-in already names. A source the list does
 *  not know reads as a command. */
export function mergeCommands(
    builtin: SlashCommand[],
    fetched: { name: string; description?: string; source: string }[]
): SlashCommand[] {
    const names = new Set(builtin.map((c) => c.name));
    const out = [...builtin];
    for (const f of fetched) {
        if (names.has(f.name)) {
            continue;
        }
        names.add(f.name);
        out.push({ name: f.name, description: f.description, source: f.source === "skill" ? "skill" : "command" });
    }
    return out;
}
