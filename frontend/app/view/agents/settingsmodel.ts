// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Settings surface's shape as data: which pages exist, which cards each page holds, and the
// title/description/config-key of every row. Rendering stays in settingssurface.tsx — this file is
// what lets the left pane count and search rows it does not render, and it is the single source of
// each row's prose so the index and the detail pane cannot disagree.

import { isMacOS } from "@/util/platformutil";
import { formatAgo } from "./agentsviewmodel";
import { HEADER_BUTTON_ROWS } from "./headerbuttons";
import { RUNTIME_FLAGS, type Runtime } from "./launch";
import { NAV_NARROW_WINDOW_PX } from "./navrailwidth";
import { ROW_FIELD_ROWS } from "./rowfields";
import { CARD_COPY, CARD_ORDER } from "./storagemodel";
import { treeModeLabel } from "./treemodes";

// Where a row's value lives. "synced" travels with settings.json; "local" stays on this machine
// (localStorage prefs, and the OS secret store). Read-only build info leaves it off — a provenance
// dot on "App version" would claim something untrue.
export type RowScope = "synced" | "local";

export type SettingRowDef = {
    id: string;
    title: string;
    desc: string;
    // The real config/storage key, shown under the row so a setting can be found in settings.json.
    // Left off by a row that stores no setting (the vault sync remote lives in the vault's git config).
    key?: string;
    scope?: RowScope;
    // Set when `key` is a wconfig settings key. Those rows get their changed mark by diffing the merged
    // value against the shipped default, and revert by deleting the user's override; every other row's
    // value lives somewhere only the surface knows how to reach.
    config?: boolean;
};

// A labelled group of rows on a page. A card may hold no rows: the Claude account card renders a list
// that lives behind its own RPCs, so the index has nothing to search in it but its label and `keywords`.
export type SettingCardDef = {
    id: string;
    label: string;
    rows: SettingRowDef[];
    // more words a search finds the card by, for a card whose rows do not say them (the Claude account card)
    keywords?: string[];
};

export type SettingSectionDef = {
    id: string;
    name: string;
    blurb: string;
    cards: SettingCardDef[];
    // Drawn apart at the index's foot, under a rule (About).
    foot?: boolean;
};

// Ids of the pages that were merged or split since, for a deep link written before: each names the page that
// now holds the card.
const RETIRED_SECTIONS: Record<string, string> = {
    fonts: "appearance",
    notifications: "general",
    memory: "storage",
    newagent: "agents",
    run: "runs",
    claudeaccount: "agents",
};

export function resolveSectionId(id: string): string {
    return RETIRED_SECTIONS[id] ?? id;
}

export function sectionRows(section: SettingSectionDef): SettingRowDef[] {
    return section.cards.flatMap((c) => c.rows);
}

// The secret pkg/consult/openrouter.go reads. Named for the embedding lane that first stored it; the name
// stays because renaming it would orphan every key already stored. Never read back into the UI.
// Underscore, not colon: SetSecret validates against the shell env-var charset and rejects colons.
export const OPENROUTER_SECRET_NAME = "jarvis_embedapikey";

// agents:sleepaftermin, the minutes an agent stays idle before it sleeps: the stepper moves by 5 within [5, 240]
// (4 h), and the shipped default is pkg/wconfig/defaultconfig/settings.json's
export const SLEEP_AFTER_MIN = { step: 5, min: 5, max: 240, default: 30 };

export function stepSleepAfter(current: number, dir: -1 | 1): number {
    return Math.min(SLEEP_AFTER_MIN.max, Math.max(SLEEP_AFTER_MIN.min, current + dir * SLEEP_AFTER_MIN.step));
}

// agents:compactatk, the least context (thousands of tokens) an idle agent is compacted at: the stepper moves by 25
// within [25, 800] (pkg/wshrpc/wshserver's compactAtFloorK is the floor), and the shipped default is
// pkg/wconfig/defaultconfig/settings.json's
export const COMPACT_AT_K = { step: 25, min: 25, max: 800, default: 100 };

export function stepCompactAt(current: number, dir: -1 | 1): number {
    return Math.min(COMPACT_AT_K.max, Math.max(COMPACT_AT_K.min, current + dir * COMPACT_AT_K.step));
}

// A stepper's bounds: it moves by `step` and stays inside [min, max].
export type StepBounds = { step: number; min: number; max: number };

export function stepWithin(current: number, dir: -1 | 1, b: StepBounds): number {
    return Math.min(b.max, Math.max(b.min, current + dir * b.step));
}

// runs:maxactive, the active runs before a queued start waits (0 is no cap), and the tokengate:* checks, each of
// which 0 turns off. The defaults are the ones Go falls back to when the key is unset, shipped in
// pkg/wconfig/defaultconfig/settings.json so an unset row shows no changed dot.
export const RUNS_MAX_ACTIVE = { step: 1, min: 0, max: 10, default: 3 };
export const TOKENGATE_PCT = { step: 5, min: 0, max: 100 };
export const TOKENGATE_AGENTS = { step: 1, min: 0, max: 10 };
export const TOKENGATE_DEFAULTS = { sharepct: 10, windowpct: 70, agents: 3, weekpct: 80, sessionpct: 25 };

const THEME_OVERRIDE_KEY = "cockpit.theme.overrides";
const LAUNCH_FLAGS_KEY = "agent.launch.flags";

// The per-runtime launch flags are a catalog, not a fixed list, so the Launch flags card's rows depend
// on which runtime is being edited. Everything else is static.
export function settingsSections(flagRuntime: Runtime): SettingSectionDef[] {
    return [
        {
            id: "general",
            name: "General",
            blurb: "What opens at launch, arcterm in the menu bar, and when it tells you about an agent.",
            cards: [
                {
                    id: "startup",
                    label: "Startup",
                    rows: [
                        {
                            id: "general.startup",
                            title: "Startup surface",
                            desc: "Which surface opens when the app launches. Last opened reopens the one you left.",
                            key: "cockpit.startup.surface",
                            scope: "local",
                        },
                        {
                            id: "general.rail",
                            title: "Show details rail by default",
                            desc: "The per-agent rail on the Agent surface: changed files, artifacts, uploads and terminals. On unless you turn it off. In a narrow window it starts folded, and keeps what you choose there.",
                            key: "agent.rail.visible",
                            scope: "local",
                        },
                        {
                            id: "general.usagewarm",
                            title: "Get Usage ready at startup",
                            desc: "Reads your last 28 days of sessions 2 minutes after launch, so Usage opens in about a second instead of 15–25 s. It keeps about 90 MB in memory until arcterm quits. Off saves that memory until you open Usage.",
                            key: "usage:warmcache",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "menubar",
                    label: "Menu bar",
                    rows: [
                        {
                            id: "app.tray",
                            title: "Menu bar icon",
                            desc: "arcterm's icon beside the clock: what waits on you, memory, CPU and disk, a click away.",
                            key: "app:tray",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "app.traymemory",
                            title: "Free memory beside the icon",
                            desc: isMacOS()
                                ? "The memory free, as the popover's Memory card reads it, beside arcterm's icon in the menu bar. It follows within 10 seconds."
                                : "The memory free, as the popover's Memory card reads it, in the tray icon's tooltip. It follows within 10 seconds.",
                            key: "app:traymemory",
                            scope: "synced",
                            config: true,
                        },
                        // only a Mac's menu bar has room for words beside the icon
                        ...(isMacOS()
                            ? [
                                  {
                                      id: "app.traycpu",
                                      title: "CPU beside the icon",
                                      desc: "How busy the whole machine is, beside arcterm's icon in the menu bar, as the app bar's CPU reads it. It follows within 5 seconds.",
                                      key: "app:traycpu",
                                      scope: "synced" as const,
                                      config: true,
                                  },
                              ]
                            : []),
                    ],
                },
                {
                    id: "notifications",
                    label: "Notifications",
                    rows: [
                        {
                            id: "notifications.os",
                            title: "OS notifications",
                            desc: "Show a system notification while arcterm is in the background. Clicking it opens the agent.",
                            key: "notify:os",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "notifications.toast",
                            title: "In-app toasts",
                            desc: "Show a toast while arcterm is in front, unless you are already looking at that agent.",
                            key: "notify:toast",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "notifications.reply",
                            title: "When an agent finishes",
                            desc: "Also notify when an agent finishes its turn, not only when it needs you. Run workers never do.",
                            key: "notify:reply",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "notifications.telegram",
                            title: "Telegram",
                            desc: "Send an agent's question to your Telegram and answer it there: tap an option or reply in your own words.",
                        },
                    ],
                },
            ],
        },
        {
            id: "remote",
            name: "Remote",
            blurb: "Your phone as a remote for arcterm, through Tailscale or your own Cloudflare tunnel, while you turn it on: what waits on you, answering agent questions, and driving an agent you hand over.",
            cards: [
                {
                    id: "remotemode",
                    label: "Remote mode",
                    keywords: ["phone", "iphone", "mobile", "pwa", "push", "hand over", "cloudflare"],
                    rows: [
                        {
                            id: "remote.mode",
                            title: "Remote mode",
                            desc: "While on, what waits on you reaches your phone, and you can answer agent questions and drive handed-over agents from it. The phone can turn it off too.",
                            key: "secretstore · arc_remote",
                            scope: "local",
                        },
                        {
                            id: "remote.status",
                            title: "Status",
                            desc: "Setup, the tunnel, the public address, and whether a phone has subscribed.",
                        },
                    ],
                },
                {
                    id: "remotesetup",
                    label: "Connection",
                    keywords: [
                        "cloudflare",
                        "tunnel",
                        "access",
                        "zero trust",
                        "token",
                        "tailscale",
                        "tailnet",
                        "serve",
                    ],
                    rows: [
                        {
                            id: "remote.provider",
                            title: "Connect through",
                            desc: "Tailscale: tailscale serve on this machine's tailnet address, open only to your devices in the tailnet; no domain needed. Cloudflare: your own named tunnel behind Cloudflare Access, on a domain you own.",
                        },
                        {
                            id: "remote.tshostname",
                            title: "Tailnet address",
                            desc: "This machine's name in the tailnet, read from tailscale status. Turn HTTPS on for the tailnet in the Tailscale admin console (DNS) the first time.",
                        },
                        {
                            id: "remote.tslogin",
                            title: "Tailnet login",
                            desc: "The only tailnet login arcterm lets in, read from tailscale status: log the phone's Tailscale app in as the same user.",
                        },
                        {
                            id: "remote.tunneltoken",
                            title: "Tunnel token",
                            desc: "The named tunnel's connector token, from Zero Trust > Networks > Tunnels. Write-only: arcterm never shows it again. Paste a refreshed one to replace it.",
                        },
                        {
                            id: "remote.hostname",
                            title: "Hostname",
                            desc: "The tunnel's public hostname, e.g. arc.example.com. Its service must be http://localhost on the port below.",
                        },
                        {
                            id: "remote.port",
                            title: "Local port",
                            desc: "Where the phone listener binds on this machine.",
                        },
                        {
                            id: "remote.team",
                            title: "Access team",
                            desc: "Your Zero Trust team name: acme for acme.cloudflareaccess.com.",
                        },
                        {
                            id: "remote.aud",
                            title: "Access audience tag",
                            desc: "The AUD tag of the Access application that guards the hostname.",
                        },
                        {
                            id: "remote.email",
                            title: "Owner email",
                            desc: "The only Access identity arcterm lets in, whatever the Access policy allows.",
                        },
                    ],
                },
            ],
        },
        {
            id: "appearance",
            name: "Appearance",
            blurb: "Theme, colors and fonts, what an agent row in the sidebar shows, and whether Chat is in the spotlight and folds long replies.",
            cards: [
                {
                    id: "theme",
                    label: "Theme",
                    rows: [
                        {
                            id: "appearance.theme",
                            title: "Theme",
                            desc: "Base palette for every surface. Tints and gradients recompute from it.",
                            key: "cockpit.theme.preset",
                            scope: "local",
                        },
                    ],
                },
                {
                    id: "colors",
                    label: "Colors",
                    rows: [
                        {
                            id: "appearance.accent",
                            title: "Accent",
                            desc: "Primary actions, active nav, links.",
                            key: THEME_OVERRIDE_KEY,
                            scope: "local",
                        },
                        {
                            id: "appearance.success",
                            title: "Working / accept",
                            desc: "Live agents, accepted diffs.",
                            key: THEME_OVERRIDE_KEY,
                            scope: "local",
                        },
                        {
                            id: "appearance.warning",
                            title: "Asking / attention",
                            desc: "Awaiting your reply.",
                            key: THEME_OVERRIDE_KEY,
                            scope: "local",
                        },
                        {
                            id: "appearance.error",
                            title: "Blocked / reject",
                            desc: "Errors, discarded changes.",
                            key: THEME_OVERRIDE_KEY,
                            scope: "local",
                        },
                    ],
                },
                {
                    id: "fonts",
                    label: "Fonts",
                    rows: [
                        {
                            id: "fonts.sans",
                            title: "Interface font",
                            desc: "App-wide UI text — nav, panels, labels.",
                            key: "cockpit.font.sans",
                            scope: "local",
                        },
                        {
                            id: "fonts.mono",
                            title: "Code font",
                            desc: "Inline code, diffs, and file trees.",
                            key: "cockpit.font.mono",
                            scope: "local",
                        },
                    ],
                },
                {
                    id: "navrail",
                    label: "Nav rail",
                    keywords: ["icons", "compact", "sidebar"],
                    rows: [
                        {
                            id: "navrail.labels",
                            title: "Show labels",
                            desc: `A name under each icon on the left rail, dropped by itself on a window under ${NAV_NARROW_WINDOW_PX}px wide. Off keeps the rail to icons at every width, each still named on hover. A right-click on the rail switches it too.`,
                            key: "navrail.labels",
                            scope: "local",
                        },
                    ],
                },
                {
                    id: "agentrows",
                    label: "Agent sidebar",
                    rows: [
                        {
                            id: "appearance.treemode",
                            title: "Agent list",
                            desc: `${treeModeLabel("work")} cuts the list into blocks, your pinned agents first and then one block per initiative or topic; ${treeModeLabel("flat")} lists every agent in the order you drag them to; ${treeModeLabel("project")} groups them in a folder per project.`,
                            key: "agent.tree.mode",
                            scope: "local" as const,
                        },
                        ...ROW_FIELD_ROWS.map((r) => ({
                            id: r.id,
                            title: r.title,
                            desc: r.desc,
                            key: "agent.row.fields",
                            scope: "local" as const,
                        })),
                    ],
                },
                {
                    id: "agentheader",
                    label: "Agent header",
                    rows: HEADER_BUTTON_ROWS.map((r) => ({
                        id: r.id,
                        title: r.title,
                        desc: r.desc,
                        key: "agent.header.buttons",
                        scope: "local" as const,
                    })),
                },
                {
                    id: "chat",
                    label: "Chat",
                    rows: [
                        {
                            id: "chat.spotlight",
                            title: "Spotlight",
                            desc: "Chat's words turn white and everything around Chat fades until you point at it, as the button in Chat's corner does. An agent asking you never fades.",
                            key: "chat.spotlight",
                            scope: "local",
                        },
                        {
                            id: "chat.fold",
                            title: "Fold long replies",
                            desc: "A reply longer than 10 lines folds to its verdict and highlighted sentences, behind Show more, while Chat's skim highlights are on. Off draws every reply in full.",
                            key: "chat.fold",
                            scope: "local",
                        },
                        {
                            id: "chat.listen",
                            title: "Listen under replies",
                            desc: "In English study mode, a Listen button under each reply reads it aloud. Off hides it.",
                            key: "chat.listen",
                            scope: "local",
                        },
                    ],
                },
            ],
        },
        {
            id: "agents",
            name: "Agents",
            blurb: "The Claude account agents run on, the git account they commit with, sleep and launch flags.",
            cards: [
                // The account list lives behind its own RPCs, not in settings, so the card has no rows for the
                // index to count or search; ClaudeAccountSection renders it whole, and a search finds it by its
                // label and keywords.
                {
                    id: "claudeaccount",
                    label: "Claude account",
                    rows: [],
                    keywords: ["subscription", "login", "sign in", "switch account", "setup-token", "oauth"],
                },
                // Like the Claude account card: the list lives behind the gitaccount RPCs, so no rows.
                {
                    id: "gitaccounts",
                    label: "GitHub accounts",
                    rows: [],
                    keywords: ["github", "git", "push", "commit email", "token", "credential", "identity"],
                },
                {
                    id: "sleep",
                    label: "Sleep idle agents",
                    rows: [
                        {
                            id: "agents.sleepidle",
                            title: "Sleep idle agents",
                            desc: "End an idle agent's process to free RAM; Wake or a message resumes it.",
                            key: "agents:sleepidle",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "agents.sleepaftermin",
                            title: "After idle for",
                            desc: "Minutes an agent stays idle before it sleeps.",
                            key: "agents:sleepaftermin",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "agents.compactidle",
                            title: "Compact before the cache goes cold",
                            desc: "Compact a Claude agent just before it sleeps, so the turn that wakes it reads a summary instead of the whole conversation. One that stays awake is compacted before its prompt cache runs out: by arcterm when Claude Code's own compaction is off, otherwise by Claude Code itself, from the same threshold, for agents started after a change.",
                            key: "agents:compactidle",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "agents.compactatk",
                            title: "When context is over",
                            desc: "A smaller context is left whole: waking it costs little.",
                            key: "agents:compactatk",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "flags",
                    label: "Launch flags",
                    rows: [
                        {
                            id: "newagent.remember",
                            title: "Remember flags",
                            desc: "Reuse the enabled flags for every new agent instead of clearing after launch.",
                            key: "agent.launch.remember",
                            scope: "local",
                        },
                        {
                            id: "newagent.runtime",
                            title: "Runtime",
                            desc: "Which runtime's flag set you're editing.",
                            key: LAUNCH_FLAGS_KEY,
                            scope: "local",
                        },
                        ...RUNTIME_FLAGS[flagRuntime].map((f) => ({
                            id: flagRowId(flagRuntime, f.id),
                            title: f.flag,
                            desc: f.desc,
                            key: LAUNCH_FLAGS_KEY,
                            scope: "local" as const,
                        })),
                    ],
                },
            ],
        },
        {
            id: "runs",
            name: "Runs & limits",
            blurb: "The route new runs take, how much runs at once, and when a costly spawn asks you first.",
            cards: [
                {
                    id: "runs",
                    label: "Runs",
                    rows: [
                        {
                            id: "run.route",
                            title: "Run route",
                            desc: "Harness and resolved model for new runs.",
                            key: "harness.preference",
                            scope: "synced",
                        },
                        {
                            id: "runs.maxactive",
                            title: "Active runs at once",
                            desc: "A queued run waits while this many are active. 0 is no cap.",
                            key: "runs:maxactive",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "runs.wakeorigin",
                            title: "Tell the session that started a run",
                            desc: "Message it when the run lands, so it can pick up the result.",
                            key: "runs:wakeorigin",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "whilework",
                    label: "While work runs",
                    rows: [
                        {
                            id: "runs.keepawake",
                            title: "Keep the Mac awake",
                            desc: "While an agent works, a run is going or a heavy job runs, the Mac does not sleep when idle. The display still turns off; on battery it lets go under 20%.",
                            key: "power:keepawake",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "runs.heavyjobs",
                            title: "Heavy jobs",
                            desc: "Builds, the typecheck and whole test suites wait their turn. Auto starts one when its RAM fits; a number caps how many run at once; Off never waits. The Jobs popover sets the same thing.",
                            // jobs:mode only: picking Auto leaves jobs:slots behind, and keying it too would keep the changed dot on
                            key: "jobs:mode",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "dume",
                    label: "DUM-E",
                    rows: [
                        {
                            id: "dume.enabled",
                            title: "Spend the leftover 5h window on chores",
                            desc: "In the last hour before the 5-hour window resets, with 30% or more left and the week under pace, sonnet works the initiative chunks you gave owner dum-e, one at a time, each on its own branch. Nothing lands until you merge it.",
                            key: "dume:enabled",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "tokenburn",
                    label: "Token burn",
                    rows: [
                        {
                            id: "tokengate.enabled",
                            title: "Ask before a costly spawn",
                            desc: "An Agent, Task or Workflow call that trips a check below waits on a Token burn card for your yes.",
                            key: "tokengate:enabled",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "tokengate.sharepct",
                            title: "A spawn's share of the 5-hour window",
                            desc: "Ask when one spawn would take this much of it.",
                            key: "tokengate:sharepct",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "tokengate.windowpct",
                            title: "5-hour window used",
                            desc: "Ask once this much of the window is gone.",
                            key: "tokengate:windowpct",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "tokengate.agents",
                            title: "Agents started together",
                            desc: "Ask when one call starts this many agents.",
                            key: "tokengate:agents",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "tokengate.weekpct",
                            title: "Week used",
                            desc: "Ask once this much of the weekly window is gone.",
                            key: "tokengate:weekpct",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "tokengate.sessionpct",
                            title: "The asking session's share",
                            desc: "Ask when the session asking has used this much of the 5-hour window.",
                            key: "tokengate:sessionpct",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
            ],
        },
        {
            id: "terminal",
            name: "Terminal",
            blurb: "Defaults for every agent and shell terminal.",
            cards: [
                {
                    id: "text",
                    label: "Text",
                    rows: [
                        {
                            id: "fonts.term",
                            title: "Terminal font",
                            desc: "Monospace face inside agent terminals.",
                            key: "term:fontfamily",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "terminal.fontsize",
                            title: "Font size",
                            desc: "Default font size for agent terminals (px).",
                            key: "term:fontsize",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "cursor",
                    label: "Cursor",
                    rows: [
                        {
                            id: "terminal.cursor",
                            title: "Cursor style",
                            desc: "Shape of the terminal caret.",
                            key: "term:cursor",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "terminal.cursorblink",
                            title: "Cursor blink",
                            desc: "Pulse the caret when the terminal is focused.",
                            key: "term:cursorblink",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "behavior",
                    label: "Behavior",
                    rows: [
                        {
                            id: "terminal.scrollback",
                            title: "Scrollback",
                            desc: "Lines of history kept per terminal.",
                            key: "term:scrollback",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "terminal.copyonselect",
                            title: "Copy on select",
                            desc: "Copy highlighted text to the clipboard automatically. Off, highlighting only marks what you read; copy with Ctrl+C while text is selected (⌘C on a Mac), and with nothing selected Ctrl+C stays the interrupt.",
                            key: "term:copyonselect",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "terminal.rightclickpaste",
                            title: "Right-click to paste",
                            desc: "Right-click copies the selected text, or pastes when nothing is selected; right-click twice to open the terminal menu. Off, right-click opens the menu.",
                            key: "term:rightclickpaste",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
            ],
        },
        {
            id: "headless",
            name: "Background AI",
            blurb: "The runtime behind session classify, continuity, the volunteer judge and pi titles.",
            cards: [
                {
                    id: "runtime",
                    label: "Runtime",
                    rows: [
                        {
                            id: "headless.runtime",
                            title: "Runtime",
                            desc: "Which engine powers background AI features. Empty means OpenRouter, the backend default.",
                            key: "headless:runtime",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "openrouter",
                    label: "OpenRouter",
                    rows: [
                        {
                            id: "headless.apikey",
                            title: "OpenRouter API key",
                            desc: "OS secret store — never in settings, never shown again.",
                            key: "keychain",
                            scope: "local",
                        },
                        {
                            id: "headless.cheap",
                            title: "Cheap model",
                            desc: "The OpenRouter model for session classify, continuity, the volunteer judge and pi titles. Used only when the runtime is OpenRouter.",
                            key: "headless:openroutercheapmodel",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
            ],
        },
        {
            id: "jarvis",
            name: "Jarvis & Office",
            blurb: "Who Jarvis is, how it shows and behaves, when the window folds into it, and how the Office looks and sounds.",
            cards: [
                {
                    // one card: the form first, then only the rows of the form picked (settingspages/jarvis.tsx)
                    id: "form",
                    label: "Form",
                    rows: [
                        {
                            id: "appearance.petform",
                            title: "Shows as",
                            desc: "The hologram, the default, sits bottom-right, blue when calm, amber when something waits on you (WebGL, about 20–40 MB more); in Float it stands on the float bar, and folded the window becomes it. A character is a pixel creature that walks the footer.",
                            key: "jarvis.pet.form",
                            scope: "local",
                        },
                        {
                            id: "appearance.petholosize",
                            title: "Hologram size",
                            desc: "L is 132 px.",
                            key: "jarvis.pet.hologramsize",
                            scope: "local",
                        },
                        {
                            id: "appearance.petcharacter",
                            title: "Character",
                            desc: "Who walks the footer. The marks and the outfit work the same for each.",
                            key: "jarvis.pet.character",
                            scope: "local",
                        },
                        {
                            id: "appearance.petoutfit",
                            title: "Vietnam's colours",
                            desc: "On 30/4, 1/5 and 2/9 it wears the flag shirt even when this is off.",
                            key: "jarvis.pet.outfit",
                            scope: "local",
                        },
                    ],
                },
                {
                    id: "behaviour",
                    label: "Behaviour",
                    rows: [
                        {
                            id: "appearance.petstay",
                            title: "Roams",
                            desc: "Keep Jarvis at its spot for a while, or until you let it roam again.",
                            key: "wave:pet.stay",
                            scope: "local",
                        },
                        {
                            id: "appearance.petquotes",
                            title: "Quotes",
                            desc: "Now and then, when nothing waits on you, a well-known line about programming.",
                            key: "jarvis.pet.quotes",
                            scope: "local",
                        },
                    ],
                },
                {
                    id: "folding",
                    label: "Folding",
                    rows: [
                        {
                            id: "window.minimize",
                            title: "Minimize",
                            desc: "What minimize does, the yellow button and ⌘M on macOS included: fold the window into Sprout, which floats over every app, or send it to the Dock or taskbar. The Sprout button folds either way.",
                            key: "window:minimize",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "window.sproutcorner",
                            title: "Fold to",
                            desc: "The corner of the screen Sprout folds into. Dragging Sprout elsewhere keeps that spot for the next fold until you pick a corner again. Also on the Sprout button's right-click.",
                            key: "arc.float.sproutSpot",
                            scope: "local",
                        },
                        {
                            id: "window.autosprout",
                            title: "Fold when you leave",
                            // foreground.rs decides "covered" differently on each OS, so each reads its own rule
                            desc: isMacOS()
                                ? "Once you switch to another app whose window covers most of arcterm (a big window over it, or a full-screen app) for about 3 seconds, the full window folds into Sprout; a smaller window beside it, one on another screen, a screenshot or the lock screen leave it be. Coming back to arcterm, whichever way, grows it back. Off keeps the cockpit as it is, say on a second screen. Right-click the Sprout button to switch it."
                                : "Once you switch to another app whose window is maximized or full screen on arcterm's screen for about 3 seconds, the full window folds into Sprout; a window that is not maximized, however big, a dialog or popup, one on another screen, a screenshot or the lock screen leave it be. Coming back to arcterm, whichever way, grows it back. Off keeps the cockpit as it is, say on a second screen. Right-click the Sprout button to switch it.",
                            key: "window:autosprout",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
                {
                    id: "office",
                    label: "Office",
                    rows: [
                        {
                            id: "appearance.officeanimation",
                            title: "Office animation",
                            desc: "People in the Cockpit's Office type, walk and wave. Off, everyone holds still and the boss moves at once; the RAM panel's Office line shows what it costs.",
                            key: "cockpit.office.animation",
                            scope: "local",
                        },
                        {
                            id: "appearance.officehours",
                            title: "Work hours",
                            desc: "Outside them, and all weekend, the office dims, idle people go home and desk lamps come on.",
                            key: "cockpit.office.hours",
                            scope: "local",
                        },
                        {
                            id: "appearance.officesoundevents",
                            title: "Office jingles",
                            desc: "A short chiptune when a task finishes, a run lands, something needs you or a task fails, while the Office is in view and arcterm has focus. s in the Office mutes all its sound.",
                            key: "cockpit.office.sound.events",
                            scope: "local",
                        },
                        {
                            id: "appearance.officesoundui",
                            title: "Boss sounds",
                            desc: "Footsteps as the arrows walk the boss, a bump at a wall, a blip when a box, a card or the menu opens.",
                            key: "cockpit.office.sound.ui",
                            scope: "local",
                        },
                        {
                            id: "appearance.officesoundmusic",
                            title: "Office music",
                            desc: "A chiptune loop while the Office is in view, one for work hours and one for after. It stops when arcterm loses focus and starts again on focus.",
                            key: "cockpit.office.sound.music",
                            scope: "local",
                        },
                        {
                            id: "appearance.officesoundvolume",
                            title: "Office volume",
                            desc: "How loud the Office's jingles, sounds and music play.",
                            key: "cockpit.office.sound.volume",
                            scope: "local",
                        },
                    ],
                },
            ],
        },
        {
            id: "storage",
            name: "Storage & sync",
            blurb: "Where your vault lives and syncs to, what arcterm and its agents leave on disk, and cleaning it. Nothing in use is ever removed.",
            cards: [
                {
                    id: "vault",
                    label: "Vault & sync",
                    rows: [
                        {
                            id: "memory.vaultpath",
                            title: "Vault path",
                            desc: "Validated on change — the folder must exist. Empty falls back to the default vault.",
                            key: "memory:vaultpath",
                            scope: "local",
                            config: true,
                        },
                        {
                            id: "memory.remote",
                            title: "Sync remote",
                            desc: "A private git remote that keeps the vault, initiatives and portable settings the same on every machine. Empty turns sync off.",
                        },
                    ],
                },
                // Each category's items live behind the storage RPCs, not in settings, so its card has no rows for
                // the index to count or search, only its label; settingspages/storage.tsx draws them from the report.
                ...CARD_ORDER.map((cat) => ({ id: cat, label: CARD_COPY[cat].title, rows: [] })),
                {
                    id: "autoclean",
                    label: "Auto-clean",
                    rows: [
                        {
                            id: "storage.autoclean",
                            title: "Clean the safe parts daily",
                            desc: "Finished run worktrees with no uncommitted changes, and rolled logs older than 7 days. Sessions, build output, canvases and the cache wait for you.",
                            key: "storage:autoclean",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "storage.nudge",
                            title: "Remind me above",
                            desc: "A toast, at most once a day, when more than this can be cleaned.",
                            key: "storage:nudgegb",
                            scope: "synced",
                            config: true,
                        },
                        {
                            id: "storage.canvasonship",
                            title: "Agents delete a canvas when its feature ships",
                            desc: "Off: agents keep every canvas, and list the shipped ones when you ask them to tidy up.",
                            key: "storage:canvasonship",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
            ],
        },
        {
            id: "about",
            name: "About",
            foot: true,
            blurb: "Versions of the shell, the backend it spawned, and the coding agents on this machine.",
            cards: [
                {
                    id: "versions",
                    label: "Versions",
                    rows: [
                        { id: "about.app", title: "App version", desc: "This shell.", key: "tauri.conf.json" },
                        {
                            id: "about.commit",
                            title: "Commit",
                            desc: "The commit this build was made from; -dirty when it held uncommitted edits.",
                            key: "git",
                        },
                        {
                            id: "about.server",
                            title: "Backend version",
                            desc: "The wavesrv this app spawned.",
                            key: "dist/bin",
                        },
                        {
                            id: "about.buildtime",
                            title: "Backend build time",
                            desc: "When the wavesrv binary was stamped.",
                            key: "dist/bin",
                        },
                        {
                            id: "about.platform",
                            title: "Platform",
                            desc: "Host the shell reported at boot.",
                            key: "runtime",
                        },
                    ],
                },
                {
                    id: "agents",
                    label: "Coding agents",
                    rows: [
                        {
                            id: "about.harnesses",
                            title: "Coding agents",
                            desc: "Installed harnesses, their versions, and the latest release when one is newer.",
                            key: "harness:*",
                        },
                        {
                            id: "about.updatecheck",
                            title: "Check for harness updates",
                            desc: "Asks the npm registry every 6 hours and says once when a newer release is out.",
                            key: "harness:updatecheck",
                            scope: "synced",
                            config: true,
                        },
                    ],
                },
            ],
        },
    ];
}
// Row id for one runtime's launch flag. Runtime-qualified: the same flag id ("skip-permissions") is a
// different row on claude than on codex, and the changed-count has to tell them apart.
export function flagRowId(runtime: Runtime, flagId: string): string {
    return `newagent.flag.${runtime}.${flagId}`;
}

// The settings key a row stores under, or none for a row that stores no setting.
export function rowKeys(row: SettingRowDef): string[] {
    return row.key == null ? [] : [row.key];
}

// The key pill's tooltip: what a click copies, then where the value lives. Null — no pill — for a row that
// stores no setting: no key, or no scope (build info, whose key only names where the value came from).
export function keyPillTitle(row: SettingRowDef): string | null {
    const keys = rowKeys(row);
    if (keys.length === 0 || row.scope == null) {
        return null;
    }
    const where = row.scope === "synced" ? "synced in settings.json" : "stored on this machine only";
    return `Copy ${keys.join(" · ")} · ${where}`;
}

export function rowMatches(row: SettingRowDef, query: string): boolean {
    const q = query.trim().toLowerCase();
    if (q === "") {
        return true;
    }
    return `${row.title} ${row.desc} ${rowKeys(row).join(" ")}`.toLowerCase().includes(q);
}

// The one-line sync state under the Sync remote field. null is "not loaded yet".
export function vaultStatusLine(s: VaultStatusRtnData | null): string {
    if (s == null) {
        return "";
    }
    if (s.off === "no-git") {
        return "Sync off — git not found";
    }
    if (s.off === "no-remote") {
        return "Sync off — no remote";
    }
    let line: string;
    if (s.running) {
        line = "Syncing…";
    } else if (s.lasterror) {
        line = `Sync failed: ${s.lasterror}`;
    } else if (s.lastsuccessts) {
        line = `Last synced ${formatAgo(Date.now() - s.lastsuccessts)}`;
    } else {
        line = "Not synced yet";
    }
    const conflicts = s.conflicts?.length ?? 0;
    if (conflicts > 0) {
        line += `, ${conflicts} conflict ${conflicts === 1 ? "copy" : "copies"}`;
    }
    const malformed = s.malformedefforts?.length ?? 0;
    if (malformed > 0) {
        line += `, ${malformed} malformed ${malformed === 1 ? "effort" : "efforts"}`;
    }
    return line;
}

// the Sync now button. `clicking` is the local in-flight flag, set before the RPC so the row reads
// syncing at once; `status.running` also covers a sync started at launch or on window focus.
export function vaultSyncButton(s: VaultStatusRtnData | null, clicking: boolean): { enabled: boolean; label: string } {
    if (clicking || s?.running) {
        return { enabled: false, label: "Syncing…" };
    }
    return { enabled: s != null && !s.off, label: "Sync now" };
}

// what a rejected Sync now puts in the row's error note. a sync's own failure is already in the reloaded
// status as `lasterror` (shown by the status line), so only an RPC failure gets a note: the status has no
// error, could not be loaded, or still runs (the RPC timeout fired mid-sync).
export function vaultSyncFailureNote(err: string, reloaded: VaultStatusRtnData | null): string | null {
    if (reloaded == null || reloaded.running || !reloaded.lasterror) {
        return err;
    }
    return null;
}

// Cards keep the rows the query matches; a card whose label or keywords match keeps all of its rows, which
// is how the Claude account card (no rows) is found. Empty cards drop, then empty pages. An empty query returns
// the sections unchanged (identity) so callers can skip the filtered path.
export function filterSections(sections: SettingSectionDef[], query: string): SettingSectionDef[] {
    const q = query.trim().toLowerCase();
    if (q === "") {
        return sections;
    }
    return sections
        .map((s) => ({
            ...s,
            cards: s.cards
                .map((c) => (cardMatches(c, q) ? c : { ...c, rows: c.rows.filter((r) => rowMatches(r, q)) }))
                .filter((c) => c.rows.length > 0 || cardMatches(c, q)),
        }))
        .filter((s) => s.cards.length > 0);
}

// whether a card's own words (its label and keywords) hold the lowercased query
function cardMatches(card: SettingCardDef, q: string): boolean {
    return `${card.label} ${(card.keywords ?? []).join(" ")}`.toLowerCase().includes(q);
}

// Which section the detail pane shows. A search that filters the selected section away moves the
// selection to the first surviving one rather than leaving the pane blank.
export function resolveSelection(sections: SettingSectionDef[], wanted: string): string | null {
    if (sections.length === 0) {
        return null;
    }
    return sections.some((s) => s.id === wanted) ? wanted : sections[0].id;
}

export function changedCount(section: SettingSectionDef, changed: ReadonlySet<string>): number {
    return sectionRows(section).filter((r) => changed.has(r.id)).length;
}
