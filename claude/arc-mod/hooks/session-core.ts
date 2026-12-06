// the joins behind the snapshot the cockpit's Agent rail draws its Skills and MCP switches from: the skills /skills
// lists and the MCP servers /mcp lists, from what the engine answers. kept free of the engine so vitest can run it;
// register.ts gathers the parts.
import type { CommandEntry } from "./commands-core";

// Claude Code's sec-default refuses a $.process.run whose stdin names a Claude settings file ("a Claude Code settings
// file is not for plugins outside policy to write"), so a text naming one would keep the whole snapshot from
// publishing
const SETTINGS_PATH = /\.claude[\\/]+settings/iu;

export type SkillState = "on" | "off" | "user-invocable-only";

// the settings sources $.settings.read names, highest precedence first, as Claude merges them
export const SCOPES = ["policy", "flag", "local", "project", "user"] as const;
export type SkillScope = (typeof SCOPES)[number];

// each source's own skillOverrides
export type SourceOverrides = Partial<Record<SkillScope, Readonly<Record<string, unknown>>>>;

export type SessionSkill = {
    name: string;
    description: string;
    source: string;
    plugin?: string;
    state: SkillState;
    tokens?: number;
    // the highest-precedence source whose skillOverrides names the skill; absent when none does
    scope?: SkillScope;
};

export type SessionMcpServer = {
    name: string;
    connected: boolean;
    reason?: string;
    message?: string;
    // the name /mcp enable|disable takes; absent when the session lists none for this server
    toggleName?: string;
    tools: { name: string; tokens: number; loaded: boolean }[];
};

// the fields of the breakdown's ContextSkill and ContextMcpTool the joins read; the engine's types satisfy them
type ListedSkill = { name: string; source: string; pluginName?: string; tokens: number };
type ContextTool = { name: string; serverName: string; tokens: number; isLoaded: boolean };

export type ConnectAnswer =
    | { isConnected: true; server: string }
    | { isConnected: false; reason: string; message: string };

const isState = (v: unknown): v is SkillState => v === "on" || v === "off" || v === "user-invocable-only";

// the engine refuses a publish whose stdin names a Claude settings file, so such a text goes out blank
const safeText = (text: string) => (SETTINGS_PATH.test(text) ? "" : text);

const scopeOf = (name: string, sources: SourceOverrides): SkillScope | undefined =>
    SCOPES.find((scope) => Object.keys(sources[scope] ?? {}).includes(name));

function skillOf(
    name: string,
    entry: CommandEntry | undefined,
    override: unknown,
    sources: SourceOverrides,
    listed?: ListedSkill
): SessionSkill {
    const plugin = entry?.plugin || listed?.pluginName;
    const scope = scopeOf(name, sources);
    return {
        name,
        description: safeText(entry?.description ?? ""),
        source: entry?.source ?? listed?.source ?? "",
        ...(plugin && { plugin }),
        state: isState(override) ? override : "on",
        ...(listed && { tokens: listed.tokens }),
        ...(scope && { scope }),
    };
}

// the skills the context lists, then those an override keeps out of it. an overridden skill the command list no
// longer has is gone, so it is dropped; a listed one is the context's either way
export function sessionSkills(
    listed: readonly ListedSkill[],
    overrides: Readonly<Record<string, unknown>>,
    commands: readonly CommandEntry[],
    sources: SourceOverrides = {}
): SessionSkill[] {
    const byName = new Map(commands.map((c) => [c.name, c]));
    const skills = listed.map((s) => {
        // a plugin's command is listed by its namespaced name
        const entry = byName.get(s.name) ?? (s.pluginName ? byName.get(`${s.pluginName}:${s.name}`) : undefined);
        return skillOf(s.name, entry, overrides[s.name], sources, s);
    });
    const seen = new Set(listed.map((s) => s.name));
    for (const [name, state] of Object.entries(overrides)) {
        const entry = byName.get(name);
        if (entry && !seen.has(name) && isState(state) && state !== "on") {
            skills.push(skillOf(name, entry, state, sources));
        }
    }
    return skills;
}

const field = (obj: unknown, key: string): unknown =>
    typeof obj === "object" && obj !== null ? (obj as Record<string, unknown>)[key] : undefined;

const keysOf = (obj: unknown): string[] =>
    typeof obj === "object" && obj !== null && !Array.isArray(obj) ? Object.keys(obj) : [];

const stringsOf = (list: unknown): string[] =>
    Array.isArray(list) ? list.filter((v): v is string => typeof v === "string") : [];

// ~/.claude.json writes a project's key with forward slashes; windows paths are case-insensitive
const sameDir = (path: string) => path.replace(/\\/g, "/").toLowerCase();

function projectOf(claudeJson: unknown, cwd: string): unknown {
    const projects = field(claudeJson, "projects");
    const key = keysOf(projects).find((k) => cwd !== "" && sameDir(k) === sameDir(cwd));
    return key === undefined ? undefined : field(projects, key);
}

// every server the session knows of, once each: those with tools in the context, and those only the config names,
// which never connected and so have none
export function mcpServerNames(
    tools: readonly ContextTool[],
    claudeJson: unknown,
    mcpJson: unknown,
    cwd: string
): string[] {
    const project = projectOf(claudeJson, cwd);
    return [
        ...new Set([
            ...tools.map((t) => t.serverName),
            ...keysOf(field(claudeJson, "mcpServers")),
            ...keysOf(field(project, "mcpServers")),
            ...stringsOf(field(project, "disabledMcpServers")),
            ...keysOf(field(mcpJson, "mcpServers")),
        ]),
    ];
}

const UNLISTED = "unlisted";
const CONNECTOR_SPELLING = "claude_ai_";
const CONNECTOR = "claude.ai ";

// the config name a claude.ai connector's tool spelling claude_ai_X stands for, its spaces restored; null for any
// other name. a connector whose name had other punctuation maps to a name /mcp does not list, so it gets no toggle
export function connectorName(name: string): string | null {
    return name.startsWith(CONNECTOR_SPELLING)
        ? CONNECTOR + name.slice(CONNECTOR_SPELLING.length).replace(/_/g, " ")
        : null;
}

const isListed = (answer: ConnectAnswer | undefined): answer is ConnectAnswer =>
    answer !== undefined && (answer.isConnected || answer.reason !== UNLISTED);

// the name /mcp enable|disable takes for a server, and the session's answer under it: connect's own name for a
// connected server, the name itself for one listed but off, and for a connector's tool spelling, which /mcp
// ignores without failing (probed on 2.1.332), its config name. null when the session lists neither
function toggleOf(name: string, answers: ReadonlyMap<string, ConnectAnswer>) {
    for (const asked of [name, connectorName(name)]) {
        const answer = asked === null ? undefined : answers.get(asked);
        if (asked !== null && isListed(answer)) {
            return { toggleName: answer.isConnected ? answer.server : asked, answer };
        }
    }
    return null;
}

// one entry per server, under the name /mcp takes when the session lists one, so a server's tool-name spelling and
// its config name fold together. a name connect threw on has no answer and reads not connected, with no reason
export function mcpServers(
    names: readonly string[],
    answers: ReadonlyMap<string, ConnectAnswer>,
    tools: readonly ContextTool[]
): SessionMcpServer[] {
    // only a connected server's tools ride in the context, and connect refuses the claude.ai tool-name spelling
    // (claude_ai_X) as unlisted although the breakdown names the server so (seen on 2.1.332)
    const withTools = new Set(tools.map((t) => t.serverName));
    const keyOf = new Map<string, string>();
    const servers = new Map<string, SessionMcpServer>();
    for (const name of names) {
        const toggle = toggleOf(name, answers);
        const key = toggle?.toggleName ?? name;
        keyOf.set(name, key);
        if (servers.has(key)) {
            continue;
        }
        // the answer under the name /mcp takes decides, so a server just turned off reads off even while the
        // context still lists its tools
        const answer = toggle?.answer ?? answers.get(name);
        const connected = answer?.isConnected === true || (!toggle && withTools.has(name));
        const state =
            !connected && answer && !answer.isConnected
                ? { reason: answer.reason, message: safeText(answer.message) }
                : {};
        servers.set(key, { name: key, connected, ...state, ...(toggle && { toggleName: key }), tools: [] });
    }
    for (const t of tools) {
        servers
            .get(keyOf.get(t.serverName) ?? t.serverName)
            ?.tools.push({ name: t.name, tokens: t.tokens, loaded: t.isLoaded });
    }
    return [...servers.values()];
}

// where the global config lives: CLAUDE_CONFIG_DIR when set, else the home folder; null with neither
export function claudeJsonPath(env: { configDir?: string; userProfile?: string; home?: string }): string | null {
    const dir = env.configDir || env.userProfile || env.home;
    return dir ? `${dir.replace(/[\\/]+$/, "")}/.claude.json` : null;
}

// matches the rail's SESSION_ANSWER_MS (sessiontoggles.ts): a refusal outlives the measure snapshots the rail asks
// for while it waits
export const REFUSAL_HOLD_MS = 15000;

// each MCP server's last refusal and when it was noted, keyed by the name its toggle was asked under
export type HeldRefusals = Map<string, { reason: string; at: number }>;

export const newRefusals = (): HeldRefusals => new Map();

export function noteRefusal(held: HeldRefusals, server: string, reason: string, at: number): void {
    held.set(server, { reason, at });
}

export function clearRefusal(held: HeldRefusals, server: string): void {
    held.delete(server);
}

// the refusals still within their hold at now, undefined when none so the snapshot omits the field. each keeps when
// it was noted: a snapshot that read the held refusals before a re-toggle arrived can still be stamped after its
// click, so the rail takes only a refusal noted after that click
export function liveRefusals(
    held: HeldRefusals,
    now: number
): Record<string, { reason: string; at: number }> | undefined {
    const live = [...held].filter(([, { at }]) => now - at < REFUSAL_HOLD_MS);
    return live.length > 0 ? Object.fromEntries(live) : undefined;
}
