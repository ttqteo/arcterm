// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    findPathCandidates,
    findSpanningPaths,
    inlinePathOf,
    inlineWebAddress,
    isBareName,
    knownPathMatches,
    linkGesture,
    matchKnownPath,
    matchListedPath,
    nearbyFolders,
    resolvePath,
    transcriptCwds,
} from "./pathlinks";

describe("nearbyFolders", () => {
    it("finds the folder a line above names for a bare file name, as an agent's report puts it", () => {
        const rows = [
            "● I've made v1.4 for the sales team. It's in docs/slide/ as",
            "  Early_Warning_Services_v1.4_271026_Sales.pptx and .pdf, 22 slides. There's no BigLabs logo",
        ];
        expect(nearbyFolders(rows, 1)).toEqual(["docs/slide"]);
    });

    it("takes the folder of a file path, the nearest row first, each once and at most max", () => {
        const rows = ["see a/b and c/d.ts", "here x/y.go and a/b", "then e/f"];
        expect(nearbyFolders(rows, 1)).toEqual(["x", "a/b", "c", "e/f"]);
        expect(nearbyFolders(rows, 1, 2)).toEqual(["x", "a/b"]);
    });

    it("has nothing when no row names a folder", () => {
        expect(nearbyFolders(["just deck.pptx here", ""], 0)).toEqual([]);
    });
});

describe("isBareName", () => {
    it("is a name with no folder, not one from home", () => {
        expect(isBareName("Deck_v1.4.pptx")).toBe(true);
        expect(isBareName("docs/Deck.pptx")).toBe(false);
        expect(isBareName("~")).toBe(false);
    });
});

const paths = (line: string) => findPathCandidates(line).map((c) => [c.path, c.line, c.col]);

describe("findPathCandidates", () => {
    it("reads tsc's file(line,col)", () => {
        expect(paths("src/app.ts(12,5): error TS2304: Cannot find name 'x'.")).toEqual([["src/app.ts", 12, 5]]);
    });

    it("reads go test and go vet's file:line and file:line:col", () => {
        expect(paths("    foo_test.go:12: expected 1, got 2")).toEqual([["foo_test.go", 12, undefined]]);
        expect(paths("pkg/x/y.go:12:5: undefined: z")).toEqual([["pkg/x/y.go", 12, 5]]);
    });

    it("reads vitest's file lines without taking its counts for a line number", () => {
        expect(paths(" ✓ frontend/util/fontutil.test.ts (12 tests) 41ms")).toEqual([
            ["frontend/util/fontutil.test.ts", undefined, undefined],
        ]);
        expect(paths(" ❯ frontend/x.test.ts:12:5")).toEqual([["frontend/x.test.ts", 12, 5]]);
    });

    it("reads eslint's absolute Windows path line", () => {
        expect(paths("D:\\projects\\arcterm\\frontend\\x.tsx")).toEqual([
            ["D:\\projects\\arcterm\\frontend\\x.tsx", undefined, undefined],
        ]);
        expect(paths("  12:5  error  'x' is defined but never used")).toEqual([]);
    });

    it("reads Claude Code's tool lines and git status", () => {
        expect(paths("● Update(frontend/util/fontutil.ts)")).toEqual([
            ["frontend/util/fontutil.ts", undefined, undefined],
        ]);
        expect(paths(" M frontend/tailwindsetup.css")).toEqual([["frontend/tailwindsetup.css", undefined, undefined]]);
    });

    it("takes a bare file name with an extension, and a suffix right after it", () => {
        expect(paths("echo a.txt:2")).toEqual([["a.txt", 2, undefined]]);
        expect(paths("see package.json.")).toEqual([["package.json", undefined, undefined]]);
    });

    it("leaves out URLs, flags, numbers, versions and abbreviations", () => {
        expect(paths("open http://localhost:5174/src/main.ts now")).toEqual([]);
        expect(paths("--config=x 1.32s v3.2.4 e.g. i.e. 0.4s 2026/10/06 localhost:5174")).toEqual([]);
    });

    it("takes a path through a dot folder, from home or relative, but not a bare dot name", () => {
        expect(paths("open ~/.claude/usage-data/report.html")).toEqual([
            ["~/.claude/usage-data/report.html", undefined, undefined],
        ]);
        expect(paths("see .claude/settings.json and ../.env/x")).toEqual([
            [".claude/settings.json", undefined, undefined],
            ["../.env/x", undefined, undefined],
        ]);
        expect(paths("edit .gitignore and .ts files")).toEqual([]);
    });

    it("gives the text the link covers, with its offsets", () => {
        const [c] = findPathCandidates("at src/a.ts:3:1 here");
        expect(c).toMatchObject({ text: "src/a.ts:3:1", start: 3, end: 15 });
    });
});

describe("findSpanningPaths", () => {
    const row = (text: string, wrapped = false) => ({ text, wrapped });

    it("joins a path an agent TUI broke at the edge and indented, as Claude Code prints a long one", () => {
        const rows = [
            row("  It's saved at C:\\Users\\u\\Temp\\claude\\a84f5"),
            row("  551-9e49\\scratchpad\\report.md."),
        ];
        const [s, ...rest] = findSpanningPaths(rows, rows[0].text.length);
        expect(rest).toEqual([]);
        expect(s).toMatchObject({
            path: "C:\\Users\\u\\Temp\\claude\\a84f5551-9e49\\scratchpad\\report.md",
            start: { row: 0, col: 16 },
            end: { row: 1, col: 31 },
        });
    });

    it("joins a row xterm wrapped from its first cell", () => {
        const rows = [row("see src/view/age"), row("nts/a.ts:12 now", true)];
        expect(findSpanningPaths(rows, 16)).toMatchObject([
            { path: "src/view/agents/a.ts", line: 12, start: { row: 0, col: 4 }, end: { row: 1, col: 11 } },
        ]);
    });

    it("leaves a path that sits within one row to findPathCandidates", () => {
        const rows = [row("edited src/a.ts and src/b.ts plus"), row("  more words here")];
        expect(findSpanningPaths(rows, rows[0].text.length)).toEqual([]);
    });

    it("does not join a row that stops short of the edge, or one that ends on punctuation", () => {
        expect(findSpanningPaths([row("at src/vie"), row("  w/a.ts")], 40)).toEqual([]);
        expect(findSpanningPaths([row("ends here:"), row("src/a.ts")], 10)).toEqual([]);
        expect(findSpanningPaths([row("one sentence,"), row("  src/x/a.ts")], 13)).toEqual([]);
    });
});

describe("resolvePath", () => {
    it("joins a relative path to the cwd and folds . and ..", () => {
        expect(resolvePath("D:/repo", "./src/../src/a.ts")).toBe("D:/repo/src/a.ts");
        expect(resolvePath("D:\\repo\\sub", "..\\a.ts")).toBe("D:/repo/a.ts");
        expect(resolvePath("/home/u/repo", "a.ts")).toBe("/home/u/repo/a.ts");
    });

    it("keeps an absolute path, whatever the cwd", () => {
        expect(resolvePath(null, "C:\\x\\y.go")).toBe("C:/x/y.go");
        expect(resolvePath("~", "/etc/hosts")).toBe("/etc/hosts");
    });

    it("cannot resolve a relative path without an absolute cwd, nor a ~ path without the home folder", () => {
        expect(resolvePath("~", "a.ts")).toBeNull();
        expect(resolvePath(null, "a.ts")).toBeNull();
        expect(resolvePath("D:/repo", "~/a.ts")).toBeNull();
    });

    it("reads ~ as the home folder, in the path and in the cwd", () => {
        const home = "C:\\Users\\u";
        expect(resolvePath("D:/repo", "~/.claude/usage-data/report.html", home)).toBe(
            "C:/Users/u/.claude/usage-data/report.html"
        );
        expect(resolvePath("~", "a.ts", home)).toBe("C:/Users/u/a.ts");
        expect(resolvePath("~/proj", "src/a.ts", "/home/u")).toBe("/home/u/proj/src/a.ts");
        expect(resolvePath(null, "~user/a.ts", home)).toBeNull();
    });

    // `@file:///D:/…/changes.html`, a page's address pasted from a browser, was read as a path under the cwd: File not
    // found for a file that was there (2026-12-29)
    it("reads a file URL as the path it names, whatever the cwd", () => {
        expect(resolvePath("D:\\work\\thesis", "file:///D:/work/thesis/paper/changes.html")).toBe(
            "D:/work/thesis/paper/changes.html"
        );
        expect(resolvePath(null, "file:///D:/my%20notes/a.pdf")).toBe("D:/my notes/a.pdf");
        expect(resolvePath("/repo", "file:///home/u/n.md")).toBe("/home/u/n.md");
        expect(resolvePath("/repo", "file://localhost/home/u/n.md")).toBe("/home/u/n.md");
    });
});

describe("inlinePathOf", () => {
    it("accepts inline code that is one path, with a separator, a suffix or a source extension", () => {
        expect(inlinePathOf("frontend/util/fontutil.ts")?.path).toBe("frontend/util/fontutil.ts");
        expect(inlinePathOf("fontutil.ts:40")).toMatchObject({ path: "fontutil.ts", line: 40 });
        expect(inlinePathOf("package.json")?.path).toBe("package.json");
    });

    it("accepts a line range and opens at its first line", () => {
        expect(inlinePathOf("notebook_harness/active_todos.md:57-77")).toMatchObject({
            path: "notebook_harness/active_todos.md",
            line: 57,
            text: "notebook_harness/active_todos.md:57-77",
        });
        expect(inlinePathOf("paper.html:567–568")).toMatchObject({ path: "paper.html", line: 567 });
        expect(inlinePathOf("a/b.ts:12:5")).toMatchObject({ line: 12, col: 5 });
    });

    it("refuses code that is not only a path, or a name that is not a source file", () => {
        expect(inlinePathOf("console.log")).toBeNull();
        expect(inlinePathOf("npm run dev")).toBeNull();
        expect(inlinePathOf("const x = 1")).toBeNull();
    });

    it("refuses a web address written without its scheme", () => {
        expect(inlinePathOf("example.com/contact")).toBeNull();
        expect(inlinePathOf("github.com/ttqteo/arcterm")).toBeNull();
    });
});

describe("inlineWebAddress", () => {
    it("reads a site's page written without its scheme as its https address", () => {
        expect(inlineWebAddress("example.com/contact")).toBe("https://example.com/contact");
        expect(inlineWebAddress("github.com/ttqteo/arcterm")).toBe("https://github.com/ttqteo/arcterm");
        expect(inlineWebAddress("example.com/")).toBe("https://example.com/");
        expect(inlineWebAddress("example.com:8443/a?q=1&r=a%20b#top")).toBe(
            "https://example.com:8443/a?q=1&r=a%20b#top"
        );
    });

    it("takes a full address as it is, on any host and with any ending", () => {
        for (const url of [
            "https://example.com/contact",
            "https://example.net",
            "http://localhost:5174/x?a=1#top",
            "https://raw.githubusercontent.com/a/b/main/README.md",
            "https://en.wikipedia.org/wiki/Go_(game)",
        ]) {
            expect(inlineWebAddress(url), url).toBe(url);
        }
        expect(inlineWebAddress(" https://example.com/a ")).toBe("https://example.com/a");
    });

    it("refuses a full address with a placeholder, one cut short, and code that holds more than the address", () => {
        for (const text of [
            "https://",
            "https://example.com/{id}",
            "https://${host}/a",
            "https://example.com/...",
            "https://example.com/.../a",
            "https://example.com/a…",
            "https://host:port/a",
            "https://*.example.com",
            "curl https://example.com/a",
            "https://example.com/a -o b",
            "file:///D:/a/b.md",
        ]) {
            expect(inlineWebAddress(text), text).toBeNull();
        }
    });

    it("leaves a file path to the path link", () => {
        for (const path of [
            "frontend/util/fontutil.ts",
            "docs/example.com/page",
            "ttqteo.github.io/index.html",
            "example.com/a.js:12",
            "example.com/a:12",
            "arcterm.app/Contents/MacOS",
            "next.js/packages",
            "./example.com/contact",
            "example.com\\contact",
        ]) {
            expect(inlineWebAddress(path), path).toBeNull();
            expect(inlinePathOf(path)?.text, path).toBe(path);
        }
    });

    it("refuses a bare domain, an address cut short, a placeholder and prose", () => {
        for (const text of ["example.net", "@example.com", "example.com/.../x", "example.com/{id}", "see a.com/b"]) {
            expect(inlineWebAddress(text), text).toBeNull();
        }
    });
});

describe("matchKnownPath", () => {
    const known = [
        "D:/thesis/obsidian/seminar_cycle2/huong_C/plan_C.md",
        "D:/thesis/obsidian/seminar_cycle2/huong_C/idea_C.md",
        "D:/thesis/README.md",
    ];

    it("finds the one known file a path is the tail of", () => {
        expect(matchKnownPath("huong_C/plan_C.md", known)).toBe("D:/thesis/obsidian/seminar_cycle2/huong_C/plan_C.md");
        expect(matchKnownPath("./huong_C\\plan_C.md", known)).toBe(
            "D:/thesis/obsidian/seminar_cycle2/huong_C/plan_C.md"
        );
    });

    it("matches whole segments only", () => {
        expect(matchKnownPath("C/plan_C.md", known)).toBeNull();
        expect(matchKnownPath("an_C.md", known)).toBeNull();
    });

    it("gives up when two different files fit", () => {
        const two = [...known, "D:/thesis/archive/huong_C/plan_C.md"];
        expect(matchKnownPath("huong_C/plan_C.md", two)).toBeNull();
        expect(matchKnownPath("huong_C/plan_C.md", [...known, known[0]])).toBe(known[0]);
    });

    it("leaves absolute, parent-relative and home paths alone", () => {
        expect(matchKnownPath("/huong_C/plan_C.md", known)).toBeNull();
        expect(matchKnownPath("../huong_C/plan_C.md", known)).toBeNull();
        expect(matchKnownPath("~/huong_C/plan_C.md", known)).toBeNull();
    });
});

describe("knownPathMatches", () => {
    it("lists every different file a path is the tail of, once each", () => {
        // a session moved from Windows to the Mac names one file by both machines' paths
        const known = [
            "D:\\work\\thesis\\harnesslab\\harnesslab\\agent\\loop.py",
            "/Users/me/thesis/harnesslab/harnesslab/agent/loop.py",
            "/Users/me/thesis/harnesslab/harnesslab/agent/loop.py",
            "/Users/me/thesis/harnesslab/harnesslab/agent/tools.py",
        ];
        expect(knownPathMatches("loop.py", known)).toEqual([
            "D:/work/thesis/harnesslab/harnesslab/agent/loop.py",
            "/Users/me/thesis/harnesslab/harnesslab/agent/loop.py",
        ]);
        expect(knownPathMatches("agent/tools.py", known)).toEqual([
            "/Users/me/thesis/harnesslab/harnesslab/agent/tools.py",
        ]);
        expect(knownPathMatches("ols.py", known)).toEqual([]);
        expect(knownPathMatches("../loop.py", known)).toEqual([]);
    });
});

describe("matchListedPath", () => {
    const files = [
        "apps/portal/content/handbook/parsers/development.md",
        "apps/portal/content/handbook/parsers/README.md",
        "docs/README.md",
    ];

    it("finds the one listed file a path is the tail of, under the folder listed", () => {
        expect(matchListedPath("handbook/parsers/development.md", "D:\\Workspace\\SIEM-parser", files)).toBe(
            "D:/Workspace/SIEM-parser/apps/portal/content/handbook/parsers/development.md"
        );
        expect(matchListedPath("development.md", "D:/Workspace/SIEM-parser", files)).toBe(
            "D:/Workspace/SIEM-parser/apps/portal/content/handbook/parsers/development.md"
        );
    });

    it("gives up when several or none fit", () => {
        expect(matchListedPath("README.md", "D:/w", files)).toBeNull();
        expect(matchListedPath("handbook/other.md", "D:/w", files)).toBeNull();
        expect(matchListedPath("../development.md", "D:/w", files)).toBeNull();
    });
});

// the terminal Code peek's additions (the fork's 294cde415 and a93db601c, fitted to this detector)
describe("findPathCandidates: a path shortened with an ellipsis", () => {
    const names = (line: string) => findPathCandidates(line).map((c) => c.path);

    it("leaves a path Claude Code shortened in the middle unlinked: no file is named that", () => {
        const line = "Read ~\\IdeaProjects\\SIEM\\src\\test\\java\\com\\futuredata\\servic…\\QueryTest.java";
        expect(names(line)).toEqual([]);
        expect(names("Read src/app/…/deep/a.ts")).toEqual([]);
        expect(names("Read …/deep/a.ts")).toEqual([]);
    });

    it("leaves a path cut off at its end unlinked: a TUI cuts a long line there, mid-name", () => {
        // 583 of 586 paths that ran into an ellipsis in stored agent terminals (2026-11-26) were such a cut
        expect(names("⏺ Running sed -n 39,60p docs/superpowers/specs/2026-11-01-c…")).toEqual([]);
        expect(names("spec  /Users/x/Library/Caches/arc-wt…cs/")).toEqual([]);
        expect(names("Editing src/foo.ts…")).toEqual([]);
    });

    it("leaves a path shortened with three dots unlinked, in inline code too", () => {
        expect(names("Read media/.../ZaloDownloads/resource")).toEqual([]);
        expect(names("Read .../deep/a.ts")).toEqual([]);
        expect(names("Read C:\\w\\...\\deep\\a.ts")).toEqual([]);
        expect(names("Running sed -n 1,9p docs/specs/2026-11-01-c...")).toEqual([]);
        expect(inlinePathOf("media/.../ZaloDownloads/resource")).toBeNull();
    });

    it("still links a parent-relative path and a sentence that ends on a path", () => {
        expect(names("Read ../deep/a.ts")).toEqual(["../deep/a.ts"]);
        expect(names("See src/a.ts.")).toEqual(["src/a.ts"]);
    });

    it("keeps a path elsewhere on the line, and an ellipsis set apart from one", () => {
        expect(names("Read src/a.ts … and src/b.ts…")).toEqual(["src/a.ts"]);
        expect(names("… +12 lines (ctrl+o to expand) src/a.ts")).toEqual(["src/a.ts"]);
    });
});

describe("findPathCandidates: well-known extensionless files", () => {
    const names = (line: string) => findPathCandidates(line).map((c) => c.path);

    it("takes a bare Makefile, Dockerfile or LICENSE, and one with a folder as before", () => {
        expect(names("edit Makefile now")).toEqual(["Makefile"]);
        expect(names("edit Dockerfile and LICENSE")).toEqual(["Dockerfile", "LICENSE"]);
        expect(names("see build/docker/Dockerfile and cmd/Makefile")).toEqual([
            "build/docker/Dockerfile",
            "cmd/Makefile",
        ]);
    });

    it("reads a :line suffix on one", () => {
        expect(paths("Makefile:12: missing separator")).toEqual([["Makefile", 12, undefined]]);
    });

    it("leaves the same words in prose alone", () => {
        expect(names("the makefile and the license")).toEqual([]);
        expect(names("and/or TCP/IP")).toEqual(["and/or", "TCP/IP"]);
    });

    it("does not make inline code a path: the transcript's links stay as they were", () => {
        expect(inlinePathOf("Makefile")).toBeNull();
    });
});

describe("linkGesture", () => {
    const none = { ctrlKey: false, metaKey: false, shiftKey: false };

    it("opens on Ctrl+click (Cmd+click on a Mac), as a link always did", () => {
        expect(linkGesture({ ...none, ctrlKey: true }, false)).toBe("open");
        expect(linkGesture({ ...none, metaKey: true }, true)).toBe("open");
    });

    it("peeks on the same click with Shift held", () => {
        expect(linkGesture({ ...none, ctrlKey: true, shiftKey: true }, false)).toBe("peek");
        expect(linkGesture({ ...none, metaKey: true, shiftKey: true }, true)).toBe("peek");
    });

    it("does nothing without the platform's modifier, Shift alone included", () => {
        expect(linkGesture(none, false)).toBeNull();
        expect(linkGesture({ ...none, shiftKey: true }, false)).toBeNull();
        expect(linkGesture({ ...none, metaKey: true }, false)).toBeNull();
        expect(linkGesture({ ...none, ctrlKey: true }, true)).toBeNull();
    });
});

describe("transcriptCwds", () => {
    const line = (cwd: string) => JSON.stringify({ type: "assistant", cwd, message: { content: [] } });

    it("gives the folders the shell worked in, most recent first, once each, without the agent's own", () => {
        const lines = [line("/w/thesis"), line("/w/thesis/notes"), line("/w/thesis"), line("/w/thesis/notes/related")];
        expect(transcriptCwds(lines, "/w/thesis")).toEqual(["/w/thesis/notes/related", "/w/thesis/notes"]);
    });

    it("reads an escaped Windows cwd and folds its separators against the agent's own", () => {
        const lines = [line("D:\\thesis\\notes"), line("D:\\thesis")];
        expect(transcriptCwds(lines, "D:/thesis")).toEqual(["D:\\thesis\\notes"]);
    });

    it("skips lines with no cwd, a relative one, and lines that are not JSON", () => {
        expect(transcriptCwds(["not json", JSON.stringify({ type: "user" }), line("rel/dir")], null)).toEqual([]);
    });

    // a Bash call's line: Claude Code writes the agent's own folder as its cwd, wherever the command cd'd
    const bash = (cwd: string, command: string) =>
        JSON.stringify({
            type: "assistant",
            cwd,
            message: { content: [{ type: "tool_use", name: "Bash", input: { command } }] },
        });

    it("adds the folders a command cd'd into, a Git Bash path read as Windows does", () => {
        const lines = [
            bash("D:\\wt\\arm-e", "cd /d/thesis/results/evolab; ls -la eshuf_test.json"),
            line("D:\\wt\\arm-e"),
        ];
        expect(transcriptCwds(lines, "D:\\wt\\arm-e")).toEqual(["D:/thesis/results/evolab"]);
    });

    it("walks a command's cds in order, relative ones from the folder before, the last first", () => {
        const lines = [bash("/w/thesis", 'cd notes && ls; cd "related work" && cat a.md')];
        expect(transcriptCwds(lines, "/w/thesis")).toEqual(["/w/thesis/notes/related work", "/w/thesis/notes"]);
    });

    it("stops at a cd it cannot place: a variable, ~ or -", () => {
        expect(transcriptCwds([bash("/w", "cd $DIR; cd sub")], "/w")).toEqual([]);
        expect(transcriptCwds([bash("/w", "cd ~/x")], "/w")).toEqual([]);
        expect(transcriptCwds([bash("/w", "cd -")], "/w")).toEqual([]);
    });

    it("reads a Git Bash cwd as Windows does on a Windows agent, and as it is elsewhere", () => {
        expect(transcriptCwds([line("/d/wt/arm-e"), line("/d/thesis")], "D:\\wt\\arm-e")).toEqual(["D:/thesis"]);
        expect(transcriptCwds([line("/d/thesis")], "/home/me")).toEqual(["/d/thesis"]);
    });
});
