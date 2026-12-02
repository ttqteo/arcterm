import { describe, expect, it } from "vitest";
import type { MemlintSnooze, Memory } from "./memlint-core";
import {
    lintContext,
    lintMemory,
    liveSnoozes,
    memlintFixPrompt,
    memlintNotice,
    parseMemlintNotice,
    parseMemory,
    referencedPaths,
    referencedTasks,
    shouldReport,
    shouldShowCard,
    snoozedBy,
    snoozesOf,
    taskNames,
    unsnoozed,
} from "./memlint-core";

function mem(file: string, name: string | undefined, body: string): Memory {
    return { file, name, body };
}

function lint(memories: Memory[], index: string, extra: { missing?: string[]; tasks?: string[] | null } = {}) {
    return lintMemory({
        index,
        memories,
        missingPaths: new Set(extra.missing ?? []),
        tasks: extra.tasks === undefined ? null : extra.tasks && new Set(extra.tasks),
    });
}

describe("parseMemory", () => {
    it("reads name and the body below the frontmatter", () => {
        const text = '---\nname: "a-b"\nmetadata:\n  type: feedback\n  modified: 2026-10-01T09:00:00Z\n---\nthe rule\n';
        expect(parseMemory({ name: "f.md", text })).toEqual({ file: "f.md", name: "a-b", body: "the rule\n" });
    });
});

describe("references", () => {
    it("takes backticked relative paths with an extension, never placeholders or globs", () => {
        const body = "see `frontend/app/a.ts`, `docs/x.md`, `.waveterm/worktrees/<id>`, `~/.claude/s.json`, `a.ts`, `pkg/*.go`";
        expect(referencedPaths(body)).toEqual(["frontend/app/a.ts", "docs/x.md"]);
    });

    it("takes task names, with or without the ! prefix, never a glob", () => {
        expect(referencedTasks("run `task dev`, `! task install`, `task build:*`, `task check:ts`")).toEqual([
            "dev",
            "install",
            "check:ts",
        ]);
    });

    it("reads task names and both alias forms from a Taskfile", () => {
        const taskfile = [
            "tasks:",
            "    tauri:dev:",
            "        aliases:",
            "            - dev",
            "        cmds: []",
            "    check:ts:",
            "        aliases: [tc, typecheck]",
        ].join("\n");
        expect([...taskNames(taskfile)].sort()).toEqual(["check:ts", "dev", "tauri:dev", "tc", "typecheck"]);
    });
});

describe("lintMemory", () => {
    const index = "- [A](a.md) — x\n- [B](b.md) — y\n";

    it("is silent for a clean dir", () => {
        const memories = [mem("a.md", "a", "see [[b]] and `task dev`"), mem("b.md", "b", "rule")];
        expect(lint(memories, index, { tasks: ["dev"] })).toEqual([]);
    });

    it("finds index lines and files that disagree", () => {
        expect(lint([mem("a.md", "a", ""), mem("c.md", "c", "")], index)).toEqual([
            "MEMORY.md points at missing b.md",
            "c.md is not listed in MEMORY.md",
        ]);
    });

    it("finds broken links, missing names, gone paths and lost tasks", () => {
        const memories = [mem("a.md", undefined, "[[nobody]] `docs/gone.md` `task nope`"), mem("b.md", "b", "")];
        expect(lint(memories, index, { missing: ["docs/gone.md"], tasks: ["dev"] })).toEqual([
            "a.md has no name: in its frontmatter",
            "a.md links [[nobody]], which no memory is named",
            "a.md names docs/gone.md, which is not in the repo",
            "a.md names `task nope`, which Taskfile.yml no longer has",
        ]);
    });

    it("skips the task check where the working directory has no Taskfile", () => {
        expect(lint([mem("a.md", "a", "`task nope`"), mem("b.md", "b", "")], index)).toEqual([]);
    });

    it("never flags a memory for its age: that is Setup's memory review", () => {
        // a memory carries no age here at all, so a rule that stays true for months reads as clean
        expect(lint([mem("a.md", "a", "an old rule"), mem("b.md", "b", "")], index)).toEqual([]);
    });
});

describe("shouldReport", () => {
    it("stays quiet up to three issues and reports from four", () => {
        expect(shouldReport([])).toBe(false);
        expect(shouldReport(["p1"])).toBe(false);
        expect(shouldReport(["p1", "p2", "p3"])).toBe(false);
        expect(shouldReport(["p1", "p2", "p3", "p4"])).toBe(true);
    });
});

describe("shouldShowCard", () => {
    it("shows the card from one issue: inside arcterm the card is not a first reply to spare", () => {
        expect(shouldShowCard([])).toBe(false);
        expect(shouldShowCard(["p1"])).toBe(true);
        expect(shouldShowCard(["p1", "p2", "p3", "p4"])).toBe(true);
    });
});

describe("lintContext", () => {
    it("lists every problem under one instruction", () => {
        const text = lintContext("/m", ["p1", "p2"]);
        expect(text).toMatch(/found 2 issue\(s\) in your auto-memory dir \/m\./);
        expect(text.endsWith("\n- p1\n- p2")).toBe(true);
    });

    it("keeps its text: the reply-one instruction and the deletion caveat", () => {
        expect(lintContext("/m", ["p1"])).toBe(
            "[arc memory lint] At session start arc's memory lint found 1 issue(s) in your auto-memory dir /m. " +
                "In your first reply, mention them to the user briefly, once, and offer to fix them; deleting a " +
                "memory is the user's call unless it is a clear duplicate.\n\n- p1"
        );
    });
});

describe("memlintNotice", () => {
    it("is a header with the dir, then one line per problem", () => {
        expect(memlintNotice("/m", ["p1", "p2"])).toBe("[arc memory lint] /m\n- p1\n- p2");
    });

    it("round-trips through parseMemlintNotice, for a dir with spaces and backslashes and problems with backticks", () => {
        const dir = "C:\\Users\\a b\\.claude\\projects\\D--my proj\\memory";
        const problems = [
            "MEMORY.md points at missing f.md",
            "a.md names `task nope`, which Taskfile.yml no longer has",
            "b.md links [[x]], which no memory is named",
        ];
        expect(parseMemlintNotice(memlintNotice(dir, problems))).toEqual({ dir, problems });
    });

    it("round-trips a single problem", () => {
        expect(parseMemlintNotice(memlintNotice("/m", ["p1"]))).toEqual({ dir: "/m", problems: ["p1"] });
    });
});

describe("parseMemlintNotice", () => {
    it("rejects text that is not a notice", () => {
        expect(parseMemlintNotice("")).toBeNull();
        expect(parseMemlintNotice("hello")).toBeNull();
        expect(parseMemlintNotice("/btw why?\nbecause")).toBeNull();
        expect(parseMemlintNotice("- p1\n- p2")).toBeNull();
    });

    it("rejects a notice with no problems or no dir", () => {
        expect(parseMemlintNotice("[arc memory lint] /m")).toBeNull();
        expect(parseMemlintNotice("[arc memory lint] /m\n")).toBeNull();
        expect(parseMemlintNotice("[arc memory lint] \n- p1")).toBeNull();
        expect(parseMemlintNotice("[arc memory lint]\n- p1")).toBeNull();
    });

    it("rejects a line that is not a problem line", () => {
        expect(parseMemlintNotice("[arc memory lint] /m\n- p1\nstray\n- p2")).toBeNull();
    });

    it("rejects the outside-arcterm row the model reads, which shares the header", () => {
        expect(parseMemlintNotice(lintContext("/m", ["p1", "p2"]))).toBeNull();
    });

    it("reads a notice a trailing newline or CRLF endings do not change", () => {
        const want = { dir: "/m", problems: ["p1", "p2"] };
        expect(parseMemlintNotice("[arc memory lint] /m\n- p1\n- p2\n")).toEqual(want);
        expect(parseMemlintNotice("[arc memory lint] /m\r\n- p1\r\n- p2")).toEqual(want);
    });
});

describe("snooze filter", () => {
    const NOW = 1_000_000;
    const rec = (id: string, problems: string[], until: number | null | undefined): MemlintSnooze => ({
        id,
        problems,
        until,
        at: NOW - 10,
    });

    it("keeps a record that has not expired and drops one that has", () => {
        const live = rec("a", ["p1"], NOW + 1);
        const expired = rec("b", ["p2"], NOW - 1);
        expect(liveSnoozes([live, expired], NOW)).toEqual([live]);
    });

    it("drops a record that expires exactly now", () => {
        expect(liveSnoozes([rec("a", ["p1"], NOW)], NOW)).toEqual([]);
    });

    it("keeps a record whose until is null or absent: Don't remind again", () => {
        const never = rec("a", ["p1"], null);
        const absent = { id: "b", problems: ["p2"], at: 1 };
        expect(liveSnoozes([never, absent], NOW)).toEqual([never, absent]);
    });

    it("drops the problems a live record holds and lets a new one through", () => {
        const records = [rec("a", ["p1", "p2"], NOW + 5)];
        expect(unsnoozed(["p1", "p2", "p3"], records, NOW)).toEqual(["p3"]);
    });

    it("drops nothing a record that expired held", () => {
        expect(unsnoozed(["p1", "p2"], [rec("a", ["p1"], NOW - 1)], NOW)).toEqual(["p1", "p2"]);
    });

    it("drops what a null record holds, for good", () => {
        expect(unsnoozed(["p1", "p2"], [rec("a", ["p1"], null)], NOW)).toEqual(["p2"]);
    });

    it("drops what several live records hold between them", () => {
        const records = [rec("a", ["p1"], null), rec("b", ["p2"], NOW + 5)];
        expect(unsnoozed(["p1", "p2", "p3"], records, NOW)).toEqual(["p3"]);
    });

    it("keeps every problem when nothing is snoozed", () => {
        expect(unsnoozed(["p1", "p2"], [], NOW)).toEqual(["p1", "p2"]);
    });

    it("leaves the card out when every problem is snoozed", () => {
        const left = unsnoozed(["p1", "p2"], [rec("a", ["p1", "p2"], null)], NOW);
        expect(shouldShowCard(left)).toBe(false);
    });
});

describe("snoozedBy", () => {
    const NOW = 1_000_000;
    const rec = (id: string, problems: string[], until: number | null, at = NOW - 10): MemlintSnooze => ({
        id,
        problems,
        until,
        at,
    });

    it("is the live record that holds every problem of the card", () => {
        const holder = rec("a", ["p1", "p2", "p3"], NOW + 5);
        expect(snoozedBy(["p1", "p2"], [holder], NOW)).toBe(holder);
    });

    it("is null when the problems are split across two records: no one record holds them all", () => {
        const records = [rec("a", ["p1"], null), rec("b", ["p2"], NOW + 5)];
        expect(snoozedBy(["p1", "p2"], records, NOW)).toBeNull();
    });

    it("is null when one problem is new", () => {
        expect(snoozedBy(["p1", "p2"], [rec("a", ["p1"], null)], NOW)).toBeNull();
    });

    it("is null when the holding record has expired", () => {
        expect(snoozedBy(["p1"], [rec("a", ["p1"], NOW - 1)], NOW)).toBeNull();
    });

    it("is null for a card with no problems", () => {
        expect(snoozedBy([], [rec("a", ["p1"], null)], NOW)).toBeNull();
    });

    it("is a null-until record too", () => {
        const forever = rec("a", ["p1"], null);
        expect(snoozedBy(["p1"], [forever], NOW)).toBe(forever);
    });

    it("is the newest of two records that hold the card, the one Undo should take back", () => {
        const older = rec("a", ["p1"], null, NOW - 100);
        const newer = rec("b", ["p1"], NOW + 5, NOW - 1);
        expect(snoozedBy(["p1"], [newer, older], NOW)).toBe(newer);
        expect(snoozedBy(["p1"], [older, newer], NOW)).toBe(newer);
    });
});

describe("snoozesOf", () => {
    const file = JSON.stringify({
        "/m": [{ id: "a", problems: ["p1"], until: 5, at: 1 }],
        "/n": [{ id: "b", problems: ["p2"], until: null, at: 2 }],
    });

    it("reads the records of one dir out of the file", () => {
        expect(snoozesOf(file, "/m")).toEqual([{ id: "a", problems: ["p1"], until: 5, at: 1 }]);
        expect(snoozesOf(file, "/n")).toEqual([{ id: "b", problems: ["p2"], until: null, at: 2 }]);
    });

    it("is empty for a dir the file does not have", () => {
        expect(snoozesOf(file, "/other")).toEqual([]);
    });

    it("is empty for a missing, empty or corrupt file, and never throws", () => {
        expect(snoozesOf(null, "/m")).toEqual([]);
        expect(snoozesOf("", "/m")).toEqual([]);
        expect(snoozesOf("   \n", "/m")).toEqual([]);
        expect(snoozesOf("{not json", "/m")).toEqual([]);
        expect(snoozesOf("[1,2]", "/m")).toEqual([]);
        expect(snoozesOf("null", "/m")).toEqual([]);
        expect(snoozesOf('{"/m": "nope"}', "/m")).toEqual([]);
        expect(snoozesOf('{"/m": {"id": "a"}}', "/m")).toEqual([]);
    });

    it("is empty for a dir that is an inherited property name", () => {
        expect(snoozesOf("{}", "constructor")).toEqual([]);
        expect(snoozesOf("{}", "__proto__")).toEqual([]);
    });

    it("skips a malformed record and keeps the sound ones beside it", () => {
        const text = JSON.stringify({
            "/m": [
                { id: "a", problems: ["p1"], until: 5, at: 1 },
                { id: "b", problems: "p2", until: 5, at: 1 },
                { problems: ["p3"], until: 5, at: 1 },
                { id: "d", problems: [1], until: 5, at: 1 },
                { id: "e", problems: ["p5"], until: "soon", at: 1 },
                { id: "f", problems: ["p6"], until: 5 },
                null,
                { id: "g", problems: ["p7"], at: 3 },
            ],
        });
        expect(snoozesOf(text, "/m")).toEqual([
            { id: "a", problems: ["p1"], until: 5, at: 1 },
            { id: "g", problems: ["p7"], at: 3 },
        ]);
    });

    it("returns records the filter then reads: a mod that finds an expired record shows the card", () => {
        const text = JSON.stringify({ "/m": [{ id: "a", problems: ["p1", "p2"], until: 10, at: 1 }] });
        expect(unsnoozed(["p1", "p2"], snoozesOf(text, "/m"), 5)).toEqual([]);
        expect(unsnoozed(["p1", "p2"], snoozesOf(text, "/m"), 10)).toEqual(["p1", "p2"]);
    });
});

describe("memlintFixPrompt", () => {
    const problems = ["MEMORY.md points at missing f.md", "a.md names `task nope`, which Taskfile.yml no longer has"];

    it("holds the dir, every problem and the deletion caveat", () => {
        const text = memlintFixPrompt("/m", problems);
        expect(text).toMatch(/found 2 issue\(s\) in your auto-memory dir \/m\./);
        for (const p of problems) {
            expect(text).toContain(`- ${p}`);
        }
        expect(text).toContain("deleting a memory is the user's call unless it is a clear duplicate");
    });

    it("asks for the fix and lists the problems the way the notice and lintContext do", () => {
        const text = memlintFixPrompt("/m", problems);
        expect(text).toMatch(/fix them/i);
        expect(text.endsWith(`\n\n- ${problems[0]}\n- ${problems[1]}`)).toBe(true);
        expect(lintContext("/m", problems).endsWith(`\n\n- ${problems[0]}\n- ${problems[1]}`)).toBe(true);
    });

    it("is not read as a notice", () => {
        expect(parseMemlintNotice(memlintFixPrompt("/m", problems))).toBeNull();
    });
});
