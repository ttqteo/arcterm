import { describe, expect, it } from "vitest";
import type { Memory } from "./memlint-core";
import {
    lintContext,
    lintMemory,
    parseMemlintNotice,
    parseMemory,
    referencedPaths,
    referencedTasks,
    shouldReport,
    taskNames,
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

describe("parseMemlintNotice", () => {
    // the notice an older mod wrote into a transcript: a header with the dir, then one `- ` line per problem
    it("reads a notice's dir and problems, for a dir with spaces and backslashes and problems with backticks", () => {
        const dir = "C:\\Users\\a b\\.claude\\projects\\D--my proj\\memory";
        const problems = [
            "MEMORY.md points at missing f.md",
            "a.md names `task nope`, which Taskfile.yml no longer has",
            "b.md links [[x]], which no memory is named",
        ];
        const text = `[arc memory lint] ${dir}\n${problems.map((p) => `- ${p}`).join("\n")}`;
        expect(parseMemlintNotice(text)).toEqual({ dir, problems });
    });

    it("reads a single problem", () => {
        expect(parseMemlintNotice("[arc memory lint] /m\n- p1")).toEqual({ dir: "/m", problems: ["p1"] });
    });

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
