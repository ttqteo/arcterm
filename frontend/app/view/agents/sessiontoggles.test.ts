// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    everyProjectAsk,
    isPending,
    mcpSwitchBlock,
    NO_STREAM_REASON,
    NO_TOGGLE_NAME_REASON,
    onCount,
    parseSessionSnapshot,
    partErrors,
    SCOPE_LOCKED_REASON,
    SESSION_ANSWER_MS,
    sessionView,
    settleChanges,
    skillSwitchBlock,
    toggleAnswer,
    type RowChange,
    type SessionMcpServer,
    type SessionSkill,
    type SessionSnapshot,
    type ToggleAnswer,
    type ToggleAsk,
} from "./sessiontoggles";

describe("sessionView", () => {
    const at = 1_000_000;

    it("is unanswered when the request was not taken", () => {
        expect(sessionView(at, false, 0, at)).toBe("unanswered");
        expect(sessionView(at, false, at - 5, at + 10)).toBe("unanswered");
    });

    it("waits on an older snapshot until the answer time runs out, then is unanswered", () => {
        expect(sessionView(at, true, at - 5, at + 10)).toBe("waiting");
        expect(sessionView(at, true, 0, at + 14_999)).toBe("waiting");
        expect(sessionView(at, true, at - 5, at + SESSION_ANSWER_MS)).toBe("unanswered");
    });

    it("is ready with a snapshot stamped at or after the request", () => {
        expect(sessionView(at, true, at, at + 10)).toBe("ready");
        expect(sessionView(at, true, at + 400, at + 20_000)).toBe("ready");
    });
});

describe("parseSessionSnapshot", () => {
    it.each(["", "{", "[]", "null"])("is null for %j", (text) => {
        expect(parseSessionSnapshot(text)).toBeNull();
    });

    it("falls back to empty parts and keeps errors and refusals", () => {
        expect(parseSessionSnapshot("{}")).toEqual({ cwd: "", skills: [], mcp: [] });
        const s = parseSessionSnapshot(
            JSON.stringify({
                cwd: "C:/w",
                skills: "x",
                mcp: [{ name: "fs", connected: true, tools: [] }],
                errors: { mcp: "fs: timed out" },
                mcpRefused: { fs: { reason: "busy", at: 3 } },
            })
        );
        expect(s).toEqual({
            cwd: "C:/w",
            skills: [],
            mcp: [{ name: "fs", connected: true, tools: [] }],
            errors: { mcp: "fs: timed out" },
            mcpRefused: { fs: { reason: "busy", at: 3 } },
        });
    });
});

describe("toggleAnswer", () => {
    const at = 1_000_000;
    const snap = (extra: object) => parseSessionSnapshot(JSON.stringify({ skills: [], mcp: [], ...extra }))!;
    const skills = (state: string) => snap({ skills: [{ name: "skim", description: "", source: "user", state }] });
    const servers = (reason: string | undefined, refused?: Record<string, { reason: string; at: number }>) =>
        snap({
            mcp: [
                { name: "claude_ai_Docs", toggleName: "claude.ai Docs", connected: reason == null, reason, tools: [] },
            ],
            mcpRefused: refused,
        });
    const skillOn: ToggleAsk = { part: "skills", name: "skim", on: true, at };
    const mcpOff: ToggleAsk = { part: "mcp", name: "claude.ai Docs", on: false, at };

    it.each<[string, ToggleAsk, SessionSnapshot | null, number, number, ToggleAnswer]>([
        ["no snapshot yet", skillOn, null, 0, at + 10, { kind: "pending" }],
        [
            "a snapshot from before the toggle, though it shows the asked state",
            skillOn,
            skills("on"),
            at - 1,
            at + 10,
            { kind: "pending" },
        ],
        ["a newer snapshot still at the old state", skillOn, skills("off"), at + 5, at + 10, { kind: "pending" }],
        ["a newer snapshot at the asked state", skillOn, skills("on"), at, at + 10, { kind: "settled" }],
        ["user-invocable-only is not on", skillOn, skills("user-invocable-only"), at + 5, at + 10, { kind: "pending" }],
        ["a newer snapshot without the row", skillOn, snap({}), at + 5, at + 10, { kind: "pending" }],
        ["the answer time run out", skillOn, skills("off"), at + 5, at + SESSION_ANSWER_MS, { kind: "timedout" }],
        [
            "a server matched by its toggle name, now disabled",
            mcpOff,
            servers("disabled"),
            at + 5,
            at + 10,
            { kind: "settled" },
        ],
        ["a server still on", mcpOff, servers(undefined), at + 5, at + 10, { kind: "pending" }],
        ["a server off for another reason reads on", mcpOff, servers("failed"), at + 5, at + 10, { kind: "pending" }],
        [
            "a newer snapshot refusing it",
            mcpOff,
            servers(undefined, { "claude.ai Docs": { reason: "busy", at: at + 2 } }),
            at + 5,
            at + 10,
            { kind: "refused", reason: "busy" },
        ],
        [
            "a refusal from before the toggle",
            mcpOff,
            servers(undefined, { "claude.ai Docs": { reason: "busy", at: at - 2 } }),
            at - 1,
            at + 10,
            { kind: "pending" },
        ],
        [
            "a newer snapshot still carrying the refusal of the previous toggle",
            mcpOff,
            servers(undefined, { "claude.ai Docs": { reason: "busy", at: at - 2 } }),
            at + 5,
            at + 10,
            { kind: "pending" },
        ],
        [
            "a refusal of another server",
            mcpOff,
            servers(undefined, { other: { reason: "busy", at: at + 2 } }),
            at + 5,
            at + 10,
            { kind: "pending" },
        ],
    ])("is the right answer given %s", (_, ask, snapshot, ts, now, answer) => {
        expect(toggleAnswer(ask, ts, snapshot, now)).toEqual(answer);
    });
});

describe("switch blocks", () => {
    const skill = (scope?: string) =>
        ({ name: "s", description: "", source: "user", state: "on", scope }) as SessionSkill;
    const server = (toggleName?: string) => ({ name: "x", connected: true, toggleName, tools: [] }) as SessionMcpServer;

    it.each([
        [false, undefined, NO_STREAM_REASON],
        [false, "policy", NO_STREAM_REASON],
        [true, "policy", SCOPE_LOCKED_REASON.policy],
        [true, "flag", SCOPE_LOCKED_REASON.flag],
        [null, "flag", SCOPE_LOCKED_REASON.flag],
        [true, "local", null],
        [true, "user", null],
        [true, undefined, null],
        [null, undefined, null],
    ])("a skill with the request taken %j and scope %j is blocked by %j", (taken, scope, reason) => {
        expect(skillSwitchBlock(taken as boolean | null, skill(scope))).toBe(reason);
    });

    it.each([
        [false, "x", NO_STREAM_REASON],
        [true, "x", null],
        [null, "x", null],
        [true, undefined, NO_TOGGLE_NAME_REASON],
        [false, undefined, NO_STREAM_REASON],
    ])("a server with the request taken %j and toggle name %j is blocked by %j", (taken, toggleName, reason) => {
        expect(mcpSwitchBlock(taken as boolean | null, server(toggleName))).toBe(reason);
    });
});

describe("everyProjectAsk", () => {
    it.each([
        ["on", undefined, false],
        ["on", "user", false],
        ["off", "local", false],
        ["user-invocable-only", "user", false],
        ["off", "user", true],
    ])("a %s skill set by %j asks on=%j", (state, scope, on) => {
        expect(everyProjectAsk({ name: "s", description: "", source: "user", state, scope } as SessionSkill).on).toBe(
            on
        );
    });
});

describe("settleChanges", () => {
    const at = 1_000_000;
    const snapshot = parseSessionSnapshot(
        JSON.stringify({
            skills: [{ name: "on-now", description: "", source: "user", state: "on" }],
            mcp: [{ name: "x", toggleName: "x", connected: true, tools: [] }],
            mcpRefused: { x: { reason: "busy", at } },
        })
    )!;
    const pending = (part: "skills" | "mcp", name: string, on: boolean, t = at): RowChange => ({
        phase: "pending",
        ask: { part, name, on, at: t },
    });

    it("drops a settled change, keeps a refusal's reason and a timeout, and leaves the rest", () => {
        const failed: RowChange = { phase: "failed", text: "no such dir" };
        const changes = {
            settled: pending("skills", "on-now", true),
            refused: pending("mcp", "x", false),
            late: pending("skills", "never", true, at - SESSION_ANSWER_MS),
            waiting: pending("skills", "never", true),
            failed,
        };
        expect(settleChanges(changes, at + 5, snapshot, at + 10)).toEqual({
            refused: { phase: "failed", text: "busy" },
            late: { phase: "timedout" },
            waiting: changes.waiting,
            failed,
        });
    });

    it("returns the same object when no change is answered", () => {
        const changes = { waiting: pending("skills", "never", true) };
        expect(settleChanges(changes, at + 5, snapshot, at + 10)).toBe(changes);
    });

    it("is pending while any change waits", () => {
        expect(isPending({ a: { phase: "timedout" } })).toBe(false);
        expect(isPending({ a: { phase: "timedout" }, b: pending("skills", "s", true) })).toBe(true);
    });
});

describe("part figures and errors", () => {
    it("counts the rows that are on", () => {
        expect(onCount([], () => true)).toBe("none");
        expect(onCount([1, 2, 3], (n) => n > 1)).toBe("2 of 3 on");
    });

    it("gives each part the errors of the parts it is built from", () => {
        const errors = { mcp: "fs: timed out", "settings.read": "user: denied", usage: "no breakdown" };
        expect(partErrors(errors, "mcp")).toEqual(["no breakdown", "fs: timed out"]);
        expect(partErrors(errors, "skills")).toEqual(["no breakdown", "user: denied"]);
        expect(partErrors(undefined, "mcp")).toEqual([]);
    });
});
