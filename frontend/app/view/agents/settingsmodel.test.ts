// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { RUNTIME_FLAGS } from "./launch";
import {
    changedCount,
    filterSections,
    flagRowId,
    keyPillTitle,
    OPENROUTER_SECRET_NAME,
    resolveSectionId,
    resolveSelection,
    rowKeys,
    rowMatches,
    RUNS_MAX_ACTIVE,
    COMPACT_AT_K,
    sectionRows,
    settingsSections,
    SLEEP_AFTER_MIN,
    stepCompactAt,
    stepSleepAfter,
    stepWithin,
    TOKENGATE_AGENTS,
    TOKENGATE_PCT,
    vaultStatusLine,
    vaultSyncButton,
    vaultSyncFailureNote,
    type SettingSectionDef,
} from "./settingsmodel";

const sections = () => settingsSections("claude");
const rowsOf = (id: string, flagRuntime: Parameters<typeof settingsSections>[0] = "claude") =>
    sectionRows(settingsSections(flagRuntime).find((s) => s.id === id)!);

describe("sleep idle agents rows", () => {
    it("holds the toggle and the minutes, both stored in settings.json", () => {
        const agents = settingsSections("claude").find((s) => s.id === "agents")!;
        const card = agents.cards.find((c) => c.id === "sleep")!;
        expect(card.label).toBe("Sleep idle agents");
        expect(card.rows.map((r) => [r.id, r.key, r.config, r.scope])).toEqual([
            ["agents.sleepidle", "agents:sleepidle", true, "synced"],
            ["agents.sleepaftermin", "agents:sleepaftermin", true, "synced"],
            ["agents.compactidle", "agents:compactidle", true, "synced"],
            ["agents.compactatk", "agents:compactatk", true, "synced"],
        ]);
        expect(card.rows[1].title).toBe("After idle for");
    });

    it("steps the minutes by 5 and keeps them between 5 and 240", () => {
        expect(stepSleepAfter(30, 1)).toBe(35);
        expect(stepSleepAfter(30, -1)).toBe(25);
        expect(stepSleepAfter(SLEEP_AFTER_MIN.min, -1)).toBe(5);
        expect(stepSleepAfter(SLEEP_AFTER_MIN.max, 1)).toBe(240);
        expect(stepSleepAfter(238, 1)).toBe(240);
        expect(stepSleepAfter(7, -1)).toBe(5);
    });

    it("steps the compaction threshold by 25k and keeps it between 25k and 800k", () => {
        expect(stepCompactAt(COMPACT_AT_K.default, 1)).toBe(125);
        expect(stepCompactAt(COMPACT_AT_K.default, -1)).toBe(75);
        expect(stepCompactAt(COMPACT_AT_K.min, -1)).toBe(25);
        expect(stepCompactAt(COMPACT_AT_K.max, 1)).toBe(800);
    });
});

describe("vault sync rows", () => {
    it("treats the vault path as machine-local", () => {
        const row = rowsOf("storage").find((r) => r.id === "memory.vaultpath")!;
        expect(row.scope).toBe("local");
    });

    it("offers a sync remote row that stores no setting", () => {
        const row = rowsOf("storage").find((r) => r.id === "memory.remote")!;
        expect(row.key).toBeUndefined();
        expect(row.config).toBeUndefined();
    });
});

describe("details rail row", () => {
    it("is a local pref on agent.rail.visible whose copy says the rail is on unless turned off", () => {
        const row = rowsOf("general").find((r) => r.id === "general.rail")!;
        expect(row.key).toBe("agent.rail.visible");
        expect(row.scope).toBe("local");
        expect(row.title).toBe("Show details rail by default");
        expect(row.desc).toBe(
            "The per-agent rail on the Agent surface: changed files, artifacts, uploads and terminals. On unless you turn it off. In a narrow window it starts folded, and keeps what you choose there."
        );
    });
});

describe("vaultStatusLine", () => {
    it("says nothing until the status loads", () => {
        expect(vaultStatusLine(null)).toBe("");
    });

    it("explains why sync is off", () => {
        expect(vaultStatusLine({ off: "no-remote" })).toBe("Sync off — no remote");
        expect(vaultStatusLine({ off: "no-git" })).toBe("Sync off — git not found");
    });

    it("reports a running sync, a failure and a success", () => {
        expect(vaultStatusLine({ running: true })).toBe("Syncing…");
        expect(vaultStatusLine({ lasterror: "push rejected" })).toBe("Sync failed: push rejected");
        expect(vaultStatusLine({ lastsuccessts: Date.now() - 5 * 60_000 })).toBe("Last synced 5m ago");
        expect(vaultStatusLine({})).toBe("Not synced yet");
    });

    it("appends conflict and malformed counts only when non-zero", () => {
        const ok = { lastsuccessts: Date.now() };
        expect(vaultStatusLine({ ...ok, conflicts: [], malformedefforts: [] })).toBe("Last synced just now");
        expect(vaultStatusLine({ ...ok, conflicts: ["a", "b"], malformedefforts: ["x"] })).toBe(
            "Last synced just now, 2 conflict copies, 1 malformed effort"
        );
    });
});

describe("vaultSyncButton", () => {
    it("is disabled and reads Syncing… while a sync runs, from a click or from launch/focus", () => {
        const syncing = { enabled: false, label: "Syncing…" };
        expect(vaultSyncButton({ running: true }, false)).toEqual(syncing);
        expect(vaultSyncButton({}, true)).toEqual(syncing);
    });

    it("is disabled but keeps its label when sync is off", () => {
        const off = { enabled: false, label: "Sync now" };
        expect(vaultSyncButton({ off: "no-git" }, false)).toEqual(off);
        expect(vaultSyncButton({ off: "no-remote" }, false)).toEqual(off);
    });

    it("stays enabled after a failed sync so the user can retry", () => {
        expect(vaultSyncButton({ lasterror: "push rejected" }, false)).toEqual({ enabled: true, label: "Sync now" });
    });

    it("is enabled when idle", () => {
        expect(vaultSyncButton({ lastsuccessts: Date.now() }, false)).toEqual({ enabled: true, label: "Sync now" });
    });

    it("is disabled until the status loads", () => {
        expect(vaultSyncButton(null, false)).toEqual({ enabled: false, label: "Sync now" });
    });
});

describe("vaultSyncFailureNote", () => {
    it("leaves a sync's own failure to the status line", () => {
        expect(vaultSyncFailureNote("push rejected", { lasterror: "push rejected" })).toBeNull();
    });

    it("notes a timeout that fired while the sync still runs", () => {
        expect(vaultSyncFailureNote("timeout", { running: true, lasterror: "old error" })).toBe("timeout");
    });

    it("notes a rejection the status does not explain", () => {
        expect(vaultSyncFailureNote("rpc closed", { lastsuccessts: Date.now() })).toBe("rpc closed");
    });

    it("notes a rejection when the status could not be reloaded", () => {
        expect(vaultSyncFailureNote("rpc closed", null)).toBe("rpc closed");
    });
});

describe("settingsSections", () => {
    it("lists the flags of the runtime being edited, and only those", () => {
        const flags = settingsSections("claude")
            .find((s) => s.id === "agents")!
            .cards.find((c) => c.id === "flags")!.rows;
        expect(flags.map((r) => r.id)).toEqual([
            "newagent.remember",
            "newagent.runtime",
            ...RUNTIME_FLAGS.claude.map((f) => flagRowId("claude", f.id)),
        ]);
        const codex = rowsOf("agents", "codex");
        expect(codex.some((r) => r.title === "--verbose")).toBe(false);
    });

    it("renders a runtime with an empty flag catalog as a card with no flag rows", () => {
        const flags = settingsSections("pi")
            .find((s) => s.id === "agents")!
            .cards.find((c) => c.id === "flags")!.rows;
        expect(flags.map((r) => r.id)).toEqual(["newagent.remember", "newagent.runtime"]);
    });

    it("offers the OpenRouter key where the OpenRouter models are set", () => {
        const key = rowsOf("headless").find((r) => r.id === "headless.apikey")!;
        expect(key.key).toBe("keychain");
        expect(key.scope).toBe("local");
        expect(key.config).toBeUndefined();
    });

    it("reads the OpenRouter key from the secret it has always been stored under", () => {
        // renaming it would orphan every stored key; pkg/consult/openrouter.go reads the same name
        expect(OPENROUTER_SECRET_NAME).toBe("jarvis_embedapikey");
    });

    it("has no embeddings section", () => {
        expect(sections().some((s) => s.id === "embeddings")).toBe(false);
        const keys = sections()
            .flatMap(sectionRows)
            .map((r) => r.key ?? "");
        expect(keys.some((k) => k.startsWith("jarvis:embed"))).toBe(false);
    });

    it("leaves read-only build info without a provenance scope", () => {
        const about = rowsOf("about");
        const info = about.filter((r) => r.id !== "about.updatecheck");
        expect(info.every((r) => r.scope === undefined)).toBe(true);
        expect(about.find((r) => r.id === "about.updatecheck")!.scope).toBe("synced");
    });

    it("marks exactly the wconfig-backed rows as config rows", () => {
        const rows = sections().flatMap(sectionRows);
        const config = rows.filter((r) => r.config).flatMap(rowKeys);
        expect(config).toEqual([
            "usage:warmcache",
            "app:tray",
            "app:traymemory",
            "app:traycpu",
            "notify:os",
            "notify:toast",
            "notify:reply",
            "agents:sleepidle",
            "agents:sleepaftermin",
            "agents:compactidle",
            "agents:compactatk",
            "runs:maxactive",
            "runs:wakeorigin",
            "power:keepawake",
            "jobs:mode",
            "dume:enabled",
            "tokengate:enabled",
            "tokengate:sharepct",
            "tokengate:windowpct",
            "tokengate:agents",
            "tokengate:weekpct",
            "tokengate:sessionpct",
            "term:fontfamily",
            "term:fontsize",
            "term:cursor",
            "term:cursorblink",
            "term:scrollback",
            "term:copyonselect",
            "term:rightclickpaste",
            "headless:runtime",
            "headless:openroutercheapmodel",
            "window:minimize",
            "window:autosprout",
            "memory:vaultpath",
            "storage:autoclean",
            "storage:nudgegb",
            "storage:canvasonship",
            "harness:updatecheck",
        ]);
    });

    it("lists the runtime and the OpenRouter rows in Background AI, with no mid model and no Radar card", () => {
        const headless = sections().find((s) => s.id === "headless")!;
        expect(sectionRows(headless).map((r) => r.id)).toEqual([
            "headless.runtime",
            "headless.apikey",
            "headless.cheap",
        ]);
        expect(headless.cards.map((c) => c.id)).toEqual(["runtime", "openrouter"]);
        const prose = [headless.blurb, ...sectionRows(headless).flatMap((r) => [r.title, r.desc])]
            .join(" ")
            .toLowerCase();
        for (const gone of ["mid model", "gatekeeper", "decompose", "radar"]) {
            expect(prose).not.toContain(gone);
        }
    });
});

describe("settings pages", () => {
    it("has ten pages in order, About last and at the foot", () => {
        expect(sections().map((s) => s.id)).toEqual([
            "general", "remote", "appearance", "agents", "runs", "terminal", "headless", "jarvis", "storage", "about",
        ]);
        expect(sections().map((s) => s.name)).toEqual([
            "General", "Remote", "Appearance", "Agents", "Runs & limits", "Terminal", "Background AI", "Jarvis & Office", "Storage & sync", "About",
        ]);
        expect(sections().filter((s) => s.foot).map((s) => s.id)).toEqual(["about"]);
    });

    it("puts each card on its page and each row in the card the spec names", () => {
        const cards = Object.fromEntries(
            sections().flatMap((s) => s.cards.map((c) => [`${s.id}/${c.id}`, c.rows.map((r) => r.id)]))
        );
        expect(Object.keys(cards)).toEqual([
            "general/startup", "general/menubar", "general/notifications",
            "remote/remotemode", "remote/remotesetup",
            "appearance/theme", "appearance/colors", "appearance/fonts", "appearance/navrail", "appearance/agentrows", "appearance/agentheader", "appearance/chat",
            "agents/claudeaccount", "agents/gitaccounts", "agents/sleep", "agents/flags",
            "runs/runs", "runs/whilework", "runs/dume", "runs/tokenburn",
            "terminal/text", "terminal/cursor", "terminal/behavior",
            "headless/runtime", "headless/openrouter",
            "jarvis/form", "jarvis/behaviour", "jarvis/folding", "jarvis/office",
            "storage/vault", "storage/runworktrees", "storage/sessions", "storage/housekeeping", "storage/buildoutput",
            "storage/packagecaches", "storage/canvases", "storage/autoclean",
            "about/versions", "about/agents",
        ]);
        expect(cards["general/startup"]).toEqual(["general.startup", "general.rail", "general.usagewarm"]);
        expect(cards["general/menubar"]).toEqual(["app.tray", "app.traymemory", "app.traycpu"]);
        expect(cards["general/notifications"]).toEqual([
            "notifications.os", "notifications.toast", "notifications.reply", "notifications.telegram",
        ]);
        expect(cards["remote/remotemode"]).toEqual(["remote.mode", "remote.status"]);
        expect(cards["remote/remotesetup"]).toEqual([
            "remote.provider", "remote.tshostname", "remote.tslogin",
            "remote.tunneltoken", "remote.hostname", "remote.port", "remote.team", "remote.aud", "remote.email",
        ]);
        expect(cards["appearance/theme"]).toEqual(["appearance.theme"]);
        expect(cards["appearance/colors"]).toEqual([
            "appearance.accent", "appearance.success", "appearance.warning", "appearance.error",
        ]);
        expect(cards["appearance/fonts"]).toEqual(["fonts.sans", "fonts.mono"]);
        expect(cards["appearance/navrail"]).toEqual(["navrail.labels"]);
        expect(cards["appearance/agentrows"]).toEqual([
            "appearance.treemode", "appearance.rowmodel", "appearance.rowbranch", "appearance.rowram", "appearance.rowtokens", "appearance.rowage",
        ]);
        expect(cards["appearance/agentheader"]).toEqual([
            "appearance.headersplit", "appearance.headerfloat", "appearance.headerfullscreen",
        ]);
        expect(cards["appearance/chat"]).toEqual(["chat.spotlight", "chat.fold", "chat.listen"]);
        expect(cards["agents/claudeaccount"]).toEqual([]);
        expect(cards["agents/gitaccounts"]).toEqual([]);
        expect(cards["agents/sleep"]).toEqual([
            "agents.sleepidle",
            "agents.sleepaftermin",
            "agents.compactidle",
            "agents.compactatk",
        ]);
        expect(cards["agents/flags"].slice(0, 2)).toEqual(["newagent.remember", "newagent.runtime"]);
        expect(cards["runs/runs"]).toEqual(["run.route", "runs.maxactive", "runs.wakeorigin"]);
        expect(cards["runs/whilework"]).toEqual(["runs.keepawake", "runs.heavyjobs"]);
        expect(cards["runs/dume"]).toEqual(["dume.enabled"]);
        expect(cards["runs/tokenburn"]).toEqual([
            "tokengate.enabled", "tokengate.sharepct", "tokengate.windowpct", "tokengate.agents", "tokengate.weekpct", "tokengate.sessionpct",
        ]);
        expect(cards["terminal/text"]).toEqual(["fonts.term", "terminal.fontsize"]);
        expect(cards["terminal/cursor"]).toEqual(["terminal.cursor", "terminal.cursorblink"]);
        expect(cards["terminal/behavior"]).toEqual([
            "terminal.scrollback", "terminal.copyonselect", "terminal.rightclickpaste",
        ]);
        expect(cards["headless/runtime"]).toEqual(["headless.runtime"]);
        expect(cards["headless/openrouter"]).toEqual(["headless.apikey", "headless.cheap"]);
        expect(cards["jarvis/form"]).toEqual([
            "appearance.petform", "appearance.petholosize", "appearance.petcharacter", "appearance.petoutfit",
        ]);
        expect(cards["jarvis/behaviour"]).toEqual(["appearance.petstay", "appearance.petquotes"]);
        expect(cards["jarvis/folding"]).toEqual(["window.minimize", "window.sproutcorner", "window.autosprout"]);
        expect(cards["jarvis/office"]).toEqual([
            "appearance.officeanimation", "appearance.officehours", "appearance.officesoundevents",
            "appearance.officesoundui", "appearance.officesoundmusic", "appearance.officesoundvolume",
        ]);
        expect(cards["storage/vault"]).toEqual(["memory.vaultpath", "memory.remote"]);
        for (const cat of ["runworktrees", "sessions", "housekeeping", "buildoutput", "packagecaches", "canvases"]) {
            expect(cards[`storage/${cat}`]).toEqual([]);
        }
        expect(cards["storage/autoclean"]).toEqual(["storage.autoclean", "storage.nudge", "storage.canvasonship"]);
        expect(cards["about/versions"]).toEqual([
            "about.app",
            "about.commit",
            "about.server",
            "about.buildtime",
            "about.platform",
        ]);
        expect(cards["about/agents"]).toEqual(["about.harnesses", "about.updatecheck"]);
    });

    it("keeps every row exactly once", () => {
        const ids = sections()
            .flatMap(sectionRows)
            .map((r) => r.id);
        expect(new Set(ids).size).toBe(ids.length);
        // today's 60, the nine rows the reorganization added, the two compaction rows, the pet's stay row, Chat's fold
        // , the agent row's RAM, the pet's form and hologram size, and About's build commit, less the two Radar rows
        // that went with Radar, plus DUM-E's toggle, the agent header's three buttons, Remote's eight rows
        // , the Agent list row and the nav rail's Show labels, Startup's Get Usage ready, Chat's Listen,
        // , a Mac's CPU beside the menu bar icon, and Chat's Spotlight
        expect(ids).toHaveLength(96 + RUNTIME_FLAGS.claude.length);
    });

    it("finds moved rows by search", () => {
        expect(filterSections(sections(), "fold").map((s) => s.id)).toContain("jarvis");
        expect(filterSections(sections(), "vault").map((s) => s.id)).toContain("storage");
    });

    it("ships a default for every new config key", () => {
        const shipped = JSON.parse(
            readFileSync(new URL("../../../../pkg/wconfig/defaultconfig/settings.json", import.meta.url), "utf8")
        );
        expect(shipped).toMatchObject({
            "runs:maxactive": 3, "runs:wakeorigin": true, "jobs:mode": "auto", "tokengate:enabled": true,
            "tokengate:sharepct": 10, "tokengate:windowpct": 70, "tokengate:agents": 3, "tokengate:weekpct": 80,
            "tokengate:sessionpct": 25,
        });
    });

    it("leaves the backend-authoritative run route off the config path", () => {
        const route = sections()
            .flatMap(sectionRows)
            .find((r) => r.id === "run.route")!;
        expect(route.scope).toBe("synced");
        expect(route.config).toBeUndefined();
    });
});

describe("stepWithin", () => {
    it("moves by the step and stops at the bounds", () => {
        expect(stepWithin(0, -1, RUNS_MAX_ACTIVE)).toBe(0);
        expect(stepWithin(3, 1, RUNS_MAX_ACTIVE)).toBe(4);
        expect(stepWithin(10, 1, RUNS_MAX_ACTIVE)).toBe(10);
        expect(stepWithin(100, 1, TOKENGATE_PCT)).toBe(100);
        expect(stepWithin(5, -1, TOKENGATE_PCT)).toBe(0);
        expect(stepWithin(0, -1, TOKENGATE_PCT)).toBe(0);
        expect(stepWithin(10, 1, TOKENGATE_AGENTS)).toBe(10);
    });
});

describe("resolveSectionId", () => {
    it("sends a retired id to the page that holds its rows", () => {
        expect(resolveSectionId("fonts")).toBe("appearance");
        expect(resolveSectionId("notifications")).toBe("general");
        expect(resolveSectionId("memory")).toBe("storage");
        expect(resolveSectionId("newagent")).toBe("agents");
        expect(resolveSectionId("run")).toBe("runs");
        expect(resolveSectionId("claudeaccount")).toBe("agents");
    });

    it("passes a current id through", () => {
        expect(resolveSectionId("headless")).toBe("headless");
    });
});

describe("keyPillTitle", () => {
    it("says what is copied and where the value lives", () => {
        expect(keyPillTitle({ id: "a", title: "", desc: "", key: "term:scrollback", scope: "synced" })).toBe(
            "Copy term:scrollback · synced in settings.json"
        );
        expect(keyPillTitle({ id: "b", title: "", desc: "", key: "cockpit.font.sans", scope: "local" })).toBe(
            "Copy cockpit.font.sans · stored on this machine only"
        );
    });

    it("has no pill for a row that stores no setting", () => {
        expect(keyPillTitle({ id: "d", title: "", desc: "" })).toBeNull();
        // build info: a provenance "key" but no scope, like about.app
        expect(
            keyPillTitle({ id: "about.app", title: "App version", desc: "This shell.", key: "tauri.conf.json" })
        ).toBeNull();
    });
});

describe("Agent list row", () => {
    const card = () =>
        sections()
            .find((s) => s.id === "appearance")!
            .cards.find((c) => c.id === "agentrows")!;

    it("is the first row of the Agent sidebar card", () => {
        const row = card().rows[0];
        expect(row.id).toBe("appearance.treemode");
        expect(row.title).toBe("Agent list");
        expect(row.key).toBe("agent.tree.mode");
        expect(row.scope).toBe("local");
    });

    it("is found by searching for no grouping", () => {
        const found = filterSections(sections(), "no grouping").flatMap((s) => sectionRows(s).map((r) => r.id));
        expect(found).toContain("appearance.treemode");
    });

    it("is found by searching for By work or for blocks", () => {
        for (const q of ["by work", "blocks"]) {
            const found = filterSections(sections(), q).flatMap((s) => sectionRows(s).map((r) => r.id));
            expect(found).toContain("appearance.treemode");
        }
    });

    it("names all three modes, By work first, and says By work cuts the list into blocks", () => {
        const desc = card().rows[0].desc;
        const at = (s: string) => desc.indexOf(s);
        expect(at("By work")).toBeGreaterThanOrEqual(0);
        expect(at("By work")).toBeLessThan(at("No grouping"));
        expect(at("No grouping")).toBeLessThan(at("By project"));
        expect(desc).toMatch(/By work cuts the list into blocks/);
        // the old name is gone from the row: the mode with no grouping is called that, nothing else
        expect(desc).not.toMatch(/\bFlat\b/);
    });
});

describe("rowMatches", () => {
    const row = { id: "terminal.fontsize", title: "Font size", desc: "Default font size (px).", key: "term:fontsize" };

    it("matches an empty query", () => {
        expect(rowMatches(row, "   ")).toBe(true);
    });

    it("matches on title, description and config key, case-insensitively", () => {
        expect(rowMatches(row, "FONT")).toBe(true);
        expect(rowMatches(row, "px")).toBe(true);
        expect(rowMatches(row, "term:fontsize")).toBe(true);
    });

    it("does not match unrelated text", () => {
        expect(rowMatches(row, "scrollback")).toBe(false);
    });
});

describe("filterSections", () => {
    it("returns the sections untouched for an empty query", () => {
        const all = sections();
        expect(filterSections(all, "")).toBe(all);
    });

    it("drops non-matching rows, then empty cards, then empty pages", () => {
        const found = filterSections(sections(), "scrollback");
        expect(found.map((s) => s.id)).toEqual(["terminal"]);
        expect(found[0].cards.map((c) => c.id)).toEqual(["behavior"]);
        expect(sectionRows(found[0]).map((r) => r.id)).toEqual(["terminal.scrollback"]);
    });

    it("reaches rows in pages the query does not name", () => {
        const found = filterSections(sections(), "caret");
        expect(sectionRows(found[0]).map((r) => r.id)).toEqual(["terminal.cursor", "terminal.cursorblink"]);
    });

    it("keeps a card whose label matches, rows and all, so a row-less card can be found", () => {
        const found = filterSections(sections(), "claude account");
        expect(found.map((s) => s.id)).toEqual(["agents"]);
        expect(found[0].cards.map((c) => c.id)).toEqual(["claudeaccount"]);
    });

    it("finds the row-less Claude account card by its keywords", () => {
        for (const q of ["subscription", "login", "Switch account"]) {
            const found = filterSections(sections(), q);
            expect(found.flatMap((s) => s.cards.map((c) => c.id))).toContain("claudeaccount");
        }
    });

    it("finds the row-less GitHub accounts card by its label and keywords, and the Claude card stays its own", () => {
        for (const q of ["github", "commit email", "Credential", "push"]) {
            const found = filterSections(sections(), q);
            const ids = found.flatMap((s) => s.cards.map((c) => `${s.id}/${c.id}`));
            expect(ids).toContain("agents/gitaccounts");
            expect(ids).not.toContain("agents/claudeaccount");
        }
        expect(filterSections(sections(), "claude account").flatMap((s) => s.cards.map((c) => c.id))).toEqual([
            "claudeaccount",
        ]);
    });

    it("returns nothing when no row or card matches", () => {
        expect(filterSections(sections(), "zzzz")).toEqual([]);
    });
});

describe("resolveSelection", () => {
    it("keeps the wanted section when it survived the filter", () => {
        expect(resolveSelection(sections(), "terminal")).toBe("terminal");
    });

    it("falls back to the first surviving section", () => {
        expect(resolveSelection(filterSections(sections(), "scrollback"), "about")).toBe("terminal");
    });

    it("returns null when the filter emptied the list", () => {
        expect(resolveSelection([], "terminal")).toBeNull();
    });
});

describe("changedCount", () => {
    const section: SettingSectionDef = {
        id: "terminal",
        name: "Terminal",
        blurb: "",
        cards: [
            { id: "x", label: "X", rows: [{ id: "a", title: "A", desc: "", key: "a" }] },
            { id: "y", label: "Y", rows: [{ id: "b", title: "B", desc: "", key: "b" }] },
        ],
    };

    it("counts this page's changed rows across its cards", () => {
        expect(changedCount(section, new Set(["a", "b", "elsewhere"]))).toBe(2);
        expect(changedCount(section, new Set())).toBe(0);
    });
});
