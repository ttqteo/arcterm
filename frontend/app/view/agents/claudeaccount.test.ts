// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { AgentVM } from "./agentsviewmodel";
import {
    ACCOUNT_SWITCH_NUDGE,
    accountLaunchMeta,
    accountSwitchNudge,
    addAccountStep,
    CLAUDE_ACCOUNT_META,
    DEFAULT_ACCOUNT_PICK,
    defaultAccountName,
    groupCheckState,
    groupRestartCandidates,
    heldAccountMeta,
    knownClaudeEmails,
    launchAccountChoices,
    launchAccountName,
    pickedLaunchAccount,
    projectLaunchAccount,
    projectsWithOwnAccount,
    quotaLine,
    restartCandidates,
    restartMeta,
    rowQuota,
    toggleGroup,
    type RestartCandidate,
} from "./claudeaccount";
import { resumeArgsForClaude } from "./launch";
import type { Lineage, RunInfo } from "./runlineage";

describe("restartCandidates", () => {
    it("lists resumable claude agents not on the new account; idle pre-checked, working and asking not", () => {
        const base = { agent: "claude", task: "", usage: {} };
        const agents = [
            { ...base, id: "t1", name: "loom", state: "idle", blockId: "b1", transcriptPath: "/p/s1.jsonl" },
            { ...base, id: "t2", name: "kite", state: "working", blockId: "b2", transcriptPath: "/p/s2.jsonl" },
            { ...base, id: "t6", name: "fern", state: "asking", blockId: "b6", transcriptPath: "/p/s6.jsonl" },
            {
                ...base,
                id: "t3",
                name: "on-a1",
                state: "idle",
                blockId: "b3",
                transcriptPath: "/p/s3.jsonl",
                usage: { account: "a1" },
            },
            {
                ...base,
                id: "t4",
                name: "codex",
                agent: "codex",
                state: "idle",
                blockId: "b4",
                transcriptPath: "/p/s4.jsonl",
            },
            { ...base, id: "t5", name: "no-transcript", state: "idle", blockId: "b5" },
            { ...base, id: "t7", name: "no-block", state: "idle", transcriptPath: "/p/s7.jsonl" },
            {
                ...base,
                id: "t8",
                name: "bg",
                kind: "background",
                state: "idle",
                blockId: "b8",
                transcriptPath: "/p/s8.jsonl",
            },
            {
                ...base,
                id: "t9",
                name: "shell",
                kind: "terminal",
                state: "idle",
                blockId: "b9",
                transcriptPath: "/p/s9.jsonl",
            },
        ] as AgentVM[];
        expect(restartCandidates(agents, "a1")).toEqual([
            { tabId: "t1", blockId: "b1", name: "loom", sessionId: "s1", checked: true, state: "idle" },
            { tabId: "t2", blockId: "b2", name: "kite", sessionId: "s2", checked: false, state: "working" },
            { tabId: "t6", blockId: "b6", name: "fern", sessionId: "s6", checked: false, state: "asking" },
        ]);
    });

    // a sleeping agent reads idle, and a restart forced it awake with its agent:sleeping mark still set: the sleep loop then
    // failed every minute with "already asleep" (2026-11-26). Its wake starts it on the active account anyway.
    it("leaves out a sleeping agent", () => {
        const base = { agent: "claude", task: "", state: "idle", usage: {} };
        const agents = [
            { ...base, id: "t1", name: "awake", blockId: "b1", transcriptPath: "/p/s1.jsonl" },
            {
                ...base,
                id: "t2",
                name: "asleep",
                blockId: "b2",
                transcriptPath: "/p/s2.jsonl",
                sleeping: { since: 1000, freedBytes: 0 },
            },
        ] as AgentVM[];
        expect(restartCandidates(agents, "a1").map((c) => c.name)).toEqual(["awake"]);
    });

    it("treats a missing usage.account as Default", () => {
        const a = {
            id: "t1",
            name: "loom",
            task: "",
            agent: "claude",
            state: "idle",
            blockId: "b1",
            transcriptPath: "/p/s1.jsonl",
        } as AgentVM;
        expect(restartCandidates([a], "")).toEqual([]);
        expect(restartCandidates([a], "a1")).toHaveLength(1);
    });

    it("files a run's agents under the run and their lead's project", () => {
        const base = { agent: "claude", task: "", state: "idle", usage: {} };
        const agents = [
            {
                ...base,
                id: "lead",
                name: "lead",
                blockId: "b1",
                transcriptPath: "/h/.claude/projects/D--x-arcterm/s1.jsonl",
            },
            {
                ...base,
                id: "w1",
                name: "w1",
                blockId: "b2",
                transcriptPath: "/h/.claude/projects/D--x-other/s2.jsonl",
            },
            { ...base, id: "solo", name: "solo", blockId: "b3", project: "notes", transcriptPath: "/p/s3.jsonl" },
        ] as AgentVM[];
        const lineage: Lineage = {
            roles: { lead: { kind: "lead", runId: "r1" }, w1: { kind: "worker", leadRunId: "r1", taskId: "t-2" } },
            runs: { r1: { runId: "r1", channelId: "c", title: "Land queue", project: "arcterm" } as RunInfo },
        };
        const out = restartCandidates(agents, "a1", lineage);
        expect(out.map((c) => [c.tabId, c.project, c.run?.title, c.role])).toEqual([
            ["lead", "arcterm", "Land queue", "lead"],
            ["w1", "arcterm", "Land queue", "t-2"],
            ["solo", "notes", undefined, undefined],
        ]);
    });
});

describe("accountSwitchNudge", () => {
    it("nudges an agent cut off mid-turn, by its state or its in-turn mark", () => {
        expect(accountSwitchNudge("working", false)).toBe(ACCOUNT_SWITCH_NUDGE);
        expect(accountSwitchNudge("asking", false)).toBe(ACCOUNT_SWITCH_NUDGE);
        // a turn a usage limit ended reports no Stop, so its mark stays in turn
        expect(accountSwitchNudge("idle", true)).toBe(ACCOUNT_SWITCH_NUDGE);
    });

    it("leaves an agent whose turn was over at its prompt", () => {
        expect(accountSwitchNudge("idle", false)).toBeUndefined();
    });
});

describe("restartMeta", () => {
    it("resumes the session and clears the launch's account pick when no account is given", () => {
        const meta = restartMeta("s1", ["--model", "opus", "--resume", "old"]);
        expect(meta).toEqual({
            "cmd:args": resumeArgsForClaude("s1", ["--model", "opus", "--resume", "old"]),
            [CLAUDE_ACCOUNT_META]: null,
        });
        expect(meta["cmd:args"]).toContain("s1");
        expect(meta["cmd:args"]).not.toContain("old");
        // the key is present, so the write deletes the pick rather than leaving it
        expect(CLAUDE_ACCOUNT_META in meta).toBe(true);
    });

    it("writes the pick as the account it was given", () => {
        expect(restartMeta("s1", [], "a2")[CLAUDE_ACCOUNT_META]).toBe("a2");
    });

    it("writes Default as the login pick, not as an empty value", () => {
        expect(restartMeta("s1", [], "")[CLAUDE_ACCOUNT_META]).toBe(DEFAULT_ACCOUNT_PICK);
        expect(DEFAULT_ACCOUNT_PICK).toBe("login");
    });
});

describe("groupRestartCandidates", () => {
    const c = (tabId: string, extra: Partial<RestartCandidate> = {}): RestartCandidate => ({
        tabId,
        blockId: `b-${tabId}`,
        name: tabId,
        sessionId: `s-${tabId}`,
        checked: true,
        state: "idle",
        ...extra,
    });

    it("folders by project, the no-project one last; plain agents then runs, each run's lead first", () => {
        const run = { id: "r1", title: "Run one" };
        const groups = groupRestartCandidates([
            c("loose"),
            c("w1", { project: "zed", run, role: "t-1" }),
            c("a1", { project: "alpha" }),
            c("lead", { project: "zed", run, role: "lead" }),
            c("z1", { project: "zed" }),
        ]);
        expect(
            groups.map((g) => ({
                project: g.project,
                agents: g.agents.map((x) => x.tabId),
                runs: g.runs.map((r) => [r.title, r.items.map((x) => x.tabId)]),
            }))
        ).toEqual([
            { project: "alpha", agents: ["a1"], runs: [] },
            { project: "zed", agents: ["z1"], runs: [["Run one", ["lead", "w1"]]] },
            { project: "", agents: ["loose"], runs: [] },
        ]);
    });
});

describe("groupCheckState / toggleGroup", () => {
    it("ignores resumed rows; a full group clears, anything else fills", () => {
        const ids = ["a", "b", "c"];
        const done = { c: true };
        expect(groupCheckState(ids, { a: true, b: true, c: false }, done)).toBe("all");
        expect(groupCheckState(ids, { a: true }, done)).toBe("some");
        expect(groupCheckState(ids, {}, done)).toBe("none");
        expect(groupCheckState(["c"], { c: true }, done)).toBe("none");
        expect(toggleGroup(ids, { a: true, c: true }, done)).toEqual({ a: true, b: true, c: true });
        expect(toggleGroup(ids, { a: true, b: true, c: true }, done)).toEqual({ a: false, b: false, c: true });
    });
});

describe("rowQuota", () => {
    const now = 10 * 60 * 60 * 1000;

    it("null when the account was never used", () => {
        expect(rowQuota({}, "claude:a1", now)).toBeNull();
    });

    it("reads a current snapshot", () => {
        const saved = { "claude:a1": { capturedAt: now - 60_000, fivehourpct: 97, weekpct: 40 } };
        expect(rowQuota(saved, "claude:a1", now)).toEqual({ fivehourpct: 97, weekpct: 40, capturedAt: now - 60_000 });
    });

    it("a window past its reset reads 0", () => {
        const saved = {
            "claude:default": {
                capturedAt: now - 60_000,
                fivehourpct: 97,
                fivehourreset: (now - 1000) / 1000,
                weekpct: 40,
            },
        };
        expect(rowQuota(saved, "claude:default", now)).toEqual({
            fivehourpct: 0,
            weekpct: 40,
            capturedAt: now - 60_000,
        });
    });
});

describe("rowQuota by email key", () => {
    const now = 10 * 60 * 60 * 1000;

    it("reads the snapshot saved under an email, with its age", () => {
        const saved = { "claude:mozox@example.com": { capturedAt: now - 3_600_000, fivehourpct: 100, weekpct: 62 } };
        expect(rowQuota(saved, "claude:mozox@example.com", now)).toEqual({
            fivehourpct: 100,
            weekpct: 62,
            capturedAt: now - 3_600_000,
        });
    });

    it("rolls a window over once its reset has passed", () => {
        const saved = {
            "claude:mozox@example.com": {
                capturedAt: now - 3_600_000,
                fivehourpct: 100,
                fivehourreset: (now - 1000) / 1000,
                weekpct: 62,
            },
        };
        expect(rowQuota(saved, "claude:mozox@example.com", now)?.fivehourpct).toBe(0);
    });
});

describe("knownClaudeEmails", () => {
    const snap = { capturedAt: 1, fivehourpct: 1 };

    it("is the login email plus every email a snapshot was saved under, sorted, without duplicates", () => {
        const saved = {
            "claude:zed@x.io": snap,
            "claude:me@x.io": snap,
            "claude:default": snap,
            "claude:a1b2c3d4": snap,
            codex: snap,
            "codex:odd@x.io": snap,
        };
        expect(knownClaudeEmails(saved, { loginEmail: "Me@x.io", accounts: [] })).toEqual(["me@x.io", "zed@x.io"]);
    });

    it("is empty when nothing is known", () => {
        expect(knownClaudeEmails({}, { loginEmail: "", accounts: [] })).toEqual([]);
    });
});

describe("defaultAccountName", () => {
    it("names Default by its /login email, else Claude login", () => {
        expect(defaultAccountName({ loginEmail: "user@example.com", accounts: [] })).toBe("user@example.com");
        expect(defaultAccountName({ loginEmail: "", accounts: [] })).toBe("Claude login");
        expect(defaultAccountName({ loginEmail: "  ", accounts: [] })).toBe("Claude login");
    });
    it("uses the name given to that email, and never lends it to another /login account", () => {
        const named = { loginEmail: "user@example.com", loginNames: { "user@example.com": "Work" }, accounts: [] };
        expect(defaultAccountName(named)).toBe("Work");
        expect(defaultAccountName(named, "User@Example.com")).toBe("Work");
        expect(defaultAccountName(named, "old@example.com")).toBe("old@example.com");
        expect(defaultAccountName({ ...named, loginEmail: "new@example.com" })).toBe("new@example.com");
    });
});

describe("launchAccountName", () => {
    const identity = {
        loginEmail: "user@example.com",
        accounts: [
            { id: "a1", label: "Max 2" },
            { id: "a2", label: "Gone", notoken: true },
        ],
    };
    it("is empty when /login is the only account", () => {
        expect(launchAccountName("", { loginEmail: "user@example.com", accounts: [] })).toBe("");
        expect(launchAccountName("", { loginEmail: "", accounts: [{ id: "a2", label: "Gone", notoken: true }] })).toBe(
            ""
        );
    });
    it("names the active token account by its label, Default by its /login email", () => {
        expect(launchAccountName("a1", identity)).toBe("Max 2");
        expect(launchAccountName("", identity)).toBe("user@example.com");
        expect(launchAccountName("", { ...identity, loginEmail: "" })).toBe("Claude login");
    });
});

describe("launch account pick", () => {
    const identity = {
        loginEmail: "user@example.com",
        accounts: [
            { id: "a1", label: "Max 2" },
            { id: "a2", label: "Gone", notoken: true },
        ],
    };
    const choices = launchAccountChoices(identity);
    it("offers Default then each account still holding its token, nothing while /login is the only one", () => {
        expect(choices).toEqual([
            { pick: DEFAULT_ACCOUNT_PICK, id: "", label: "user@example.com" },
            { pick: "a1", id: "a1", label: "Max 2" },
        ]);
        expect(
            launchAccountChoices({ loginEmail: "", accounts: [{ id: "a2", label: "Gone", notoken: true }] })
        ).toEqual([]);
    });
    it("runs on the pick while it is on offer, else on the project's or the active account", () => {
        expect(pickedLaunchAccount(null, choices, "a1")).toBe("a1");
        expect(pickedLaunchAccount(DEFAULT_ACCOUNT_PICK, choices, "a1")).toBe("");
        expect(pickedLaunchAccount("a1", choices, "")).toBe("a1");
        // a token gone since the pick, or no account to pick at all
        expect(pickedLaunchAccount("a2", choices, "a1")).toBe("a1");
        expect(pickedLaunchAccount("a1", [], "")).toBe("");
    });
    it("writes the pick on the block only when it moves the launch off its usual account", () => {
        expect(accountLaunchMeta("a1", "a1")).toEqual({});
        expect(accountLaunchMeta("", "")).toEqual({});
        expect(accountLaunchMeta("a1", "")).toEqual({ [CLAUDE_ACCOUNT_META]: "a1" });
        expect(accountLaunchMeta("", "a1")).toEqual({ [CLAUDE_ACCOUNT_META]: DEFAULT_ACCOUNT_PICK });
    });
    it("a held agent starts on the pick it was held with, and on its usual account with none", () => {
        expect(heldAccountMeta(DEFAULT_ACCOUNT_PICK)).toEqual({ [CLAUDE_ACCOUNT_META]: DEFAULT_ACCOUNT_PICK });
        expect(heldAccountMeta("a1")).toEqual({ [CLAUDE_ACCOUNT_META]: "a1" });
        expect(heldAccountMeta(undefined)).toEqual({});
        expect(heldAccountMeta("")).toEqual({});
    });
});

describe("projectLaunchAccount / projectsWithOwnAccount", () => {
    const accounts = [{ id: "a1" }, { id: "a2", notoken: true }];
    it("takes the project's own account when it still has its token", () => {
        expect(projectLaunchAccount("", "a1", accounts)).toBe("a1");
        expect(projectLaunchAccount("a2", "a1", accounts)).toBe("a1");
    });
    it("follows the active account when the project names none, a lost one, or one not on this machine", () => {
        expect(projectLaunchAccount("a1", undefined, accounts)).toBe("a1");
        expect(projectLaunchAccount("", "", accounts)).toBe("");
        expect(projectLaunchAccount("a1", "a2", accounts)).toBe("a1");
        expect(projectLaunchAccount("", "gone", accounts)).toBe("");
    });
    it("runs a project tied to the /login account on it, whatever account is active", () => {
        expect(projectLaunchAccount("a1", DEFAULT_ACCOUNT_PICK, accounts)).toBe("");
        expect(projectLaunchAccount("", DEFAULT_ACCOUNT_PICK, accounts)).toBe("");
    });
    it("lists the projects a switch of the active account does not move", () => {
        const projects = {
            work: { path: "/w", claudeaccount: "a1" },
            lost: { path: "/l", claudeaccount: "a2" },
            home: { path: "/h", claudeaccount: DEFAULT_ACCOUNT_PICK },
            plain: { path: "/p" },
        };
        expect([...projectsWithOwnAccount(projects, accounts)]).toEqual(["work", "home"]);
        expect(projectsWithOwnAccount(null, accounts).size).toBe(0);
    });
});

describe("quotaLine", () => {
    const now = 1_000_000;
    it("reads 5h, week and age, and warns at 90% or more in either window", () => {
        expect(quotaLine({ fivehourpct: 54, weekpct: 99, capturedAt: now - 60_000 }, now)).toEqual({
            text: "5h 54% · week 99% · 1m ago",
            warn: true,
        });
        expect(quotaLine({ fivehourpct: 36.4, weekpct: 58, capturedAt: now - 5_000 }, now)).toEqual({
            text: "5h 36% · week 58% · <1m ago",
            warn: false,
        });
    });
    it("says Not used yet without a snapshot, and — for a missing window", () => {
        expect(quotaLine(null, now)).toEqual({ text: "Not used yet", warn: false });
        expect(quotaLine({ fivehourpct: undefined, weekpct: 91, capturedAt: now }, now).text).toBe(
            "5h — · week 91% · <1m ago"
        );
    });
});

describe("addAccountStep", () => {
    const acct = { id: "a1", label: "Account 2" } as ClaudeAccountData;
    it("starts on sign-in, opens paste, and goes back", () => {
        let s = addAccountStep(undefined, { type: "init" });
        expect(s).toEqual({ kind: "signin" });
        s = addAccountStep(s, { type: "paste" });
        expect(s).toEqual({ kind: "paste", busy: false, error: null });
        expect(addAccountStep(s, { type: "back" })).toEqual({ kind: "signin" });
    });
    it("keeps a refused token on the paste screen with its reason, and names an accepted one", () => {
        let s = addAccountStep({ kind: "paste", busy: false, error: null }, { type: "saving" });
        expect(s).toEqual({ kind: "paste", busy: true, error: null });
        s = addAccountStep(s, { type: "refused", message: "token refused (401)" });
        expect(s).toEqual({ kind: "paste", busy: false, error: "token refused (401)" });
        expect(addAccountStep(s, { type: "added", account: acct })).toEqual({ kind: "name", account: acct });
    });
    it("goes from sign-in to name when the printed token is stored, or to error when storing fails", () => {
        expect(addAccountStep({ kind: "signin" }, { type: "added", account: acct })).toEqual({
            kind: "name",
            account: acct,
        });
        expect(addAccountStep({ kind: "signin" }, { type: "failed", message: "boom" })).toEqual({
            kind: "error",
            message: "boom",
        });
    });
});
