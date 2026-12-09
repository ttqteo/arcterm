import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
    buildMemoryFixture,
    buildMemoryLintFixture,
    indexStats,
    MEMORY_ASK_ERROR,
    MEMORY_FIX_CONFLICT_ERROR,
    MEMORY_JUDGED_BY,
    MEMORY_LINT_NOTE,
    MEMORY_PROJECTS,
    memoryBackupDir,
    memoryChangeId,
    memoryFileName,
    memoryStatePath,
    settleMemoryStates,
    sha256File,
    writeMemoryBackups,
    writeMemoryStates,
} from "./memory-fixtures.mjs";

const roots = [];
function tempRoot(prefix = "memory-fixtures-test-") {
    const r = mkdtempSync(join(tmpdir(), prefix));
    roots.push(r);
    return r;
}
afterEach(() => {
    for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

// one fixture for the file: every case only reads it, and each build runs several git inits, ~0.6 s idle but past
// vitest's 5 s case timeout under a final stage's load (run 32878721, 2026-11-02); the hook gets the 120 s instead
let fxRoot;
let fx;
let lintRoot;
let lfx;
beforeAll(() => {
    fxRoot = mkdtempSync(join(tmpdir(), "memory-fixtures-test-"));
    fx = buildMemoryFixture(fxRoot);
    lintRoot = mkdtempSync(join(tmpdir(), "memory-lint-fixtures-test-"));
    lfx = buildMemoryLintFixture(lintRoot);
}, 120_000);
afterAll(() => {
    for (const r of [fxRoot, lintRoot]) if (r) rmSync(r, { recursive: true, force: true });
});

const under = (root, path) => {
    const rel = relative(root, path);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

// every absolute path a state names: the project, its folders, and each change's files and op targets
function statePaths(state) {
    const out = [state.path, state.folder, state.ownfolder].filter(Boolean);
    for (const c of state.changes) {
        out.push(...c.files.map((f) => f.path), ...c.doclines.map((d) => d.doc));
        if (c.conflictfile) out.push(c.conflictfile);
        const op = c.op;
        out.push(
            ...[op.folder, op.indexfolder, op.tofolder, op.docpath, op.settingspath, op.settingsvalue].filter(Boolean)
        );
    }
    return out;
}

describe("memoryFileName mirrors pkg/memhygiene FileName", () => {
    it("matches the Go test's fixed example", () => {
        expect(memoryFileName("SIEM/a b:c")).toBe("SIEM_a_b_c-5e870e11.json");
    });

    it("keeps names that differ only in unsafe characters apart", () => {
        const names = ["a/b", "a:b", "a b", "a*b"].map(memoryFileName);
        expect(new Set(names).size).toBe(4);
        for (const n of names) expect(n).not.toMatch(/[\\/:*?"<>| ]/);
    });

    it("cuts the stem to 60 characters before the hash", () => {
        expect(memoryFileName("x".repeat(80))).toMatch(/^x{60}-[0-9a-f]{8}\.json$/);
    });
});

describe("buildMemoryFixture", () => {
    it("writes only under its temp root and names no path outside it", () => {
        const root = fxRoot;
        expect(fx.written.length).toBeGreaterThan(0);
        for (const p of fx.written) expect(under(root, p), p).toBe(true);
        for (const { path } of fx.projects) expect(under(root, path), path).toBe(true);
        for (const state of Object.values(fx.states)) {
            for (const p of statePaths(state)) expect(under(root, p), `${state.project}: ${p}`).toBe(true);
        }
        expect(JSON.stringify(fx.states)).not.toContain(join(homedir(), ".claude"));
    });

    it("hashes every file a change names as it is on disk, and ids the change the way the backend does", () => {
        const changes = Object.values(fx.states).flatMap((s) => s.changes);
        expect(changes.length).toBe(22);
        for (const c of changes) {
            // an applied delete's files were rewritten by the apply; the batch test below checks those
            if (c.status === "applied" && c.kind === "delete") {
                expect(c.id).toBe(memoryChangeId(c.kind, c.files));
                continue;
            }
            for (const f of c.files) {
                // a conflict's file was edited after the check, so it no longer matches its hash
                if (c.status === "conflict") {
                    expect(f.sha256, f.path).not.toBe(sha256File(f.path));
                } else {
                    expect(f.sha256, f.path).toBe(sha256File(f.path));
                }
                // "" = must not exist yet
                expect(existsSync(f.path), f.path).toBe(f.sha256 !== "");
            }
            expect(c.id).toBe(memoryChangeId(c.kind, c.files));
        }
        // a changed hash is a different change
        const [first] = changes;
        expect(memoryChangeId(first.kind, [{ ...first.files[0], sha256: "0".repeat(64) }])).not.toBe(first.id);
    });

    it("measures each index the way the backend does", () => {
        const own = fx.states[MEMORY_PROJECTS.own];
        expect(own.index).toEqual(indexStats(fx.paths.ownIndex));
        expect(own.index).toEqual({ exists: true, lines: 13, bytes: readFileSync(fx.paths.ownIndex).length });
        expect(fx.states[MEMORY_PROJECTS.splitA].ownindex).toEqual({ exists: false, lines: 0, bytes: 0 });
    });

    it("gives the own project five changes, then the card view's, and split-a the split's three groups", () => {
        expect(fx.states[MEMORY_PROJECTS.own].changes.map((c) => c.kind)).toEqual([
            "trim",
            "delete",
            "merge",
            "move-to-doc",
            "add-to-index",
            "review",
            "review",
            "move-to-doc",
            "review",
            "review",
            "review",
            "trim",
        ]);
        expect(fx.states[MEMORY_PROJECTS.splitA].changes.map((c) => `${c.group}:${c.kind}`)).toEqual([
            "shared:move-here",
            "shared:move-here",
            "shared:copy-here",
            "own:delete",
            "switch:settings",
        ]);
        expect(fx.states[MEMORY_PROJECTS.fresh]).toBeUndefined();
        expect(fx.states[MEMORY_PROJECTS.checking].checking).toBe(true);
    });

    it("seeds the card view: a judged-by fallback, an answered Review, an agent proposal, asks and a conflict", () => {
        const own = fx.states[MEMORY_PROJECTS.own];
        const { first, proposed, asking, askError, waiting } = fx.reviews;
        expect(own.judgedby).toBe(MEMORY_JUDGED_BY);

        // the first Review carries its text, the reason section and an ask's answer
        expect(first.body).not.toBe("");
        expect(readFileSync(fx.paths.firstReview, "utf8")).toContain(first.body);
        expect(first.verdict).not.toBe("");
        expect(first.doclines).toHaveLength(2);
        const doc = readFileSync(fx.paths.doc, "utf8").split("\n");
        for (const d of first.doclines) {
            expect(d.doc).toBe(fx.paths.doc);
            expect(d.text).toBe(doc[d.line - 1].trim());
        }
        expect(first.askreason).not.toBe("");
        expect(first.askedby).toBe("claude");
        expect(first.askedat).toBeGreaterThan(own.checkedat);

        // the proposal and its Review name each other; the Review is out of the pending list
        const { proposal } = fx;
        expect(proposal).toMatchObject({ kind: "move-to-doc", source: "agent", status: "open", fromreview: proposed.id });
        expect(proposed).toMatchObject({ status: "superseded", supersededby: proposal.id });
        expect(proposal.diffs.map((d) => d.path)).toEqual(["AGENTS.md", "MEMORY.md", "feedback_commit-pathspec.md"]);
        expect(proposal.files.map((f) => f.path)).toEqual([proposed.files[0].path]);
        expect(proposal.op.docpath).toBe(fx.paths.doc);

        // one ask running (recent, on claude), one waiting behind it, one that failed
        expect(own.asking).toMatchObject({ changeid: asking.id, runtime: "claude" });
        expect(Date.now() - own.asking.startedat).toBeLessThan(30 * 60 * 1000);
        expect(own.askwaiting).toEqual([waiting.id]);
        expect(askError.askerror).toBe(MEMORY_ASK_ERROR);
        expect(waiting.askerror).toBe("");

        // a trim found changed on disk names its file
        expect(fx.conflict).toMatchObject({ kind: "trim", status: "conflict", conflictfile: fx.paths.conflict });

        // every Review's memory is in the index, so a Delete removes its line
        const index = readFileSync(fx.paths.ownIndex, "utf8");
        for (const r of Object.values(fx.reviews)) expect(index).toContain(`](${r.op.memories[0]})`);
    });

    it("gives the done project one change, decided after its check", () => {
        const done = fx.states[MEMORY_PROJECTS.done];
        expect(done.changes).toEqual([fx.doneReview]);
        expect(fx.doneReview.status).toBe("applied");
        expect(fx.doneReview.decidedat).toBeGreaterThanOrEqual(done.checkedat);
        expect(done.index).toEqual(indexStats(fx.paths.doneIndex));
    });

    it("leaves every change with the wire's fields, and every project with its ask fields", () => {
        for (const s of Object.values(fx.states)) {
            expect(s.askwaiting, s.project).toBeInstanceOf(Array);
            expect(typeof s.judgedby, s.project).toBe("string");
            for (const c of s.changes) {
                expect(c.doclines, c.id).toBeInstanceOf(Array);
                for (const k of ["body", "verdict", "source", "fromreview", "supersededby", "askreason", "askedby", "askerror"]) {
                    expect(typeof c[k], `${c.id} ${k}`).toBe("string");
                }
                for (const k of ["proposedat", "askedat"]) expect(typeof c[k], `${c.id} ${k}`).toBe("number");
            }
        }
    });

    it("gives the auto project a batch of two applied deletes whose backups undo to the files as checked", () => {
        const auto = fx.states[MEMORY_PROJECTS.auto];
        expect(auto.batches).toEqual([fx.auto.batch]);
        expect(fx.auto.batch.at).toBeGreaterThanOrEqual(auto.checkedat);
        expect(fx.auto.batch.changeids).toEqual(auto.changes.map((c) => c.id));
        expect(fx.auto.batch.indexbefore.lines - fx.auto.batch.indexafter.lines).toBe(2);
        expect(auto.index).toEqual(fx.auto.batch.indexafter);
        for (const c of auto.changes) {
            expect(c.status).toBe("applied");
            expect(c.decidedat).toBeGreaterThanOrEqual(auto.checkedat);
            const backup = fx.auto.backups.find((b) => b.applyId === c.applyid);
            // a deleted memory is gone, and its manifest's post hashes are the disk's after the last apply
            expect(existsSync(backup.manifest.files[0].path)).toBe(false);
            expect(backup.manifest.files[0].pre).toBe(c.files[0].sha256);
        }
        const last = fx.auto.backups.at(-1).manifest.files[1];
        expect(sha256File(last.path)).toBe(last.post);
        // each backup's index is the one the next apply started from
        expect(fx.auto.backups[0].manifest.files[1].post).toBe(fx.auto.backups[1].manifest.files[1].pre);
        expect(Object.values(fx.auto.restored).some((t) => t.includes("Old port"))).toBe(true);
    });

    it("has a trim whose passage occurs once in a crlf file", () => {
        const text = readFileSync(fx.paths.trim, "utf8");
        expect(text).toContain("\r\n");
        expect(text.split(fx.trim.old).length).toBe(2);
    });
});

describe("buildMemoryLintFixture", () => {
    const lint = () => lfx.states[MEMORY_PROJECTS.lint];
    const text = (path) => readFileSync(path, "utf8");

    it("writes only under its temp root and names no path outside it", () => {
        expect(lfx.written.length).toBeGreaterThan(0);
        for (const p of lfx.written) expect(under(lintRoot, p), p).toBe(true);
        for (const { path } of lfx.projects) expect(under(lintRoot, path), path).toBe(true);
        for (const state of Object.values(lfx.states)) {
            for (const p of statePaths(state)) expect(under(lintRoot, p), `${state.project}: ${p}`).toBe(true);
        }
        expect(JSON.stringify(lfx.states)).not.toContain(join(homedir(), ".claude"));
        expect(lfx.projects.map((p) => p.name)).toEqual([
            MEMORY_PROJECTS.lint,
            MEMORY_PROJECTS.lintGone,
            MEMORY_PROJECTS.fixed,
        ]);
        expect(Object.keys(lfx.states)).toEqual(lfx.projects.map((p) => p.name));
    });

    it("keeps its states apart from the main fixture's, which setup-memory's counts depend on", () => {
        for (const name of Object.keys(lfx.states)) expect(fx.states[name], name).toBeUndefined();
        expect(fx.projects.map((p) => p.name)).not.toContain(MEMORY_PROJECTS.lint);
    });

    it("gives lint three open Reviews a lint rule raised, each with the rule on its one warning", () => {
        const reviews = lint().changes;
        expect(reviews).toHaveLength(3);
        for (const c of reviews) {
            expect(c).toMatchObject({ kind: "review", status: "open", lint: true, note: MEMORY_LINT_NOTE });
            expect(c.evidence).toHaveLength(1);
            expect(c.evidence[0].tone).toBe("warn");
            // hashed as on disk, and the id the backend derives from them
            for (const f of c.files) expect(f.sha256, f.path).toBe(sha256File(f.path));
            expect(c.id).toBe(memoryChangeId(c.kind, c.files));
            expect(text(c.files[0].path)).toContain(c.body);
        }
        expect(reviews.map((c) => c.evidence[0].rule)).toEqual(["no-name", "unindexed", "task-gone"]);
    });

    it("makes each warning true of its memory", () => {
        const [noName, unindexed, taskGone] = lint().changes;
        expect(text(noName.files[0].path)).not.toMatch(/^name:/m);
        const index = text(lfx.lint.index);
        expect(index).toContain("](no-name.md)");
        expect(index).not.toContain("](unindexed.md)");
        expect(unindexed.evidence[0].code).toBe("unindexed.md");
        expect(taskGone.evidence[0].code).toBe("task build:old");
        expect(text(taskGone.files[0].path)).toContain("`task build:old`");
        // the repo's Taskfile no longer has that task
        expect(text(join(lfx.projects[0].path, "Taskfile.yml"))).not.toContain("build:old");
        expect(lint().index).toEqual(indexStats(lfx.lint.index));
    });

    it("gives lintGone an open lint Review and a repo that exists until the scenario deletes it", () => {
        const gone = lfx.states[MEMORY_PROJECTS.lintGone];
        expect(gone.changes).toEqual([lfx.gone.review]);
        expect(lfx.gone.review).toMatchObject({ kind: "review", status: "open", lint: true });
        expect(existsSync(lfx.gone.repo)).toBe(true);
        expect(lfx.projects.find((p) => p.name === MEMORY_PROJECTS.lintGone).path).toBe(lfx.gone.repo);
        // the memory folder is outside the repo, so deleting the repo leaves the Review's file where it is
        expect(under(lfx.gone.repo, gone.folder)).toBe(false);
        expect(existsSync(lfx.gone.review.files[0].path)).toBe(true);
    });

    it("leaves every state at rest: no fix running, no error, and no lint Review in the fixed project", () => {
        for (const s of Object.values(lfx.states)) {
            expect(s.fixing, s.project).toBeUndefined();
            expect(s.lasterror, s.project).toBe("");
            expect(s.checking, s.project).toBe(false);
        }
        expect(lfx.states[MEMORY_PROJECTS.fixed].changes.some((c) => c.lint)).toBe(false);
        expect(MEMORY_FIX_CONFLICT_ERROR).toMatch(/^Fix all wrote nothing: .+ changed while the model ran; press Fix all again$/);
    });

    it("gives fixed a Fix all batch of three files beside a routine batch, both applied after the check", () => {
        const fixed = lfx.states[MEMORY_PROJECTS.fixed];
        const { fix, routine, fixBatch, routineBatch } = lfx.fixed;
        expect(fixed.changes).toEqual([routine, fix]);
        expect(fixed.batches).toEqual([fixBatch, routineBatch]);
        expect(fixBatch).toMatchObject({ kind: "fix", changeids: [fix.id] });
        expect(routineBatch.kind).toBeUndefined();
        expect(routineBatch.changeids).toEqual([routine.id]);
        for (const c of [fix, routine]) {
            expect(c.status).toBe("applied");
            expect(c.decidedat).toBeGreaterThanOrEqual(fixed.checkedat);
            expect(c.id).toBe(memoryChangeId(c.kind, c.files));
        }
        expect(fixBatch.at).toBeGreaterThanOrEqual(fixed.checkedat);
        expect(routineBatch.at).toBeGreaterThanOrEqual(fixed.checkedat);
        // the fix is one change that names every file it wrote or removed, MEMORY.md included
        expect(fix).toMatchObject({ kind: "fix", title: "Fix all" });
        expect(fix.files).toHaveLength(3);
        expect(fix.files.map((f) => f.path)).toEqual([lfx.fixed.paths.name, lfx.fixed.paths.dup, lfx.fixed.paths.index]);
        expect(fix.op.writes.map((w) => [w.name, w.remove === true])).toEqual([
            ["fixed-noname.md", false],
            ["fixed-dup.md", true],
            ["MEMORY.md", false],
        ]);
        expect(fix.diffs.map((d) => d.path)).toEqual(["fixed-noname.md", "fixed-dup.md", "MEMORY.md"]);
        // MEMORY.md moved 6 → 5 lines, and the project's index is the one the fix left
        expect(fixBatch.indexbefore.lines).toBe(6);
        expect(fixBatch.indexafter.lines).toBe(5);
        expect(fixed.index).toEqual(indexStats(lfx.fixed.paths.index));
        expect(routineBatch.indexbefore).toEqual(routineBatch.indexafter);
    });

    it("leaves the disk as the fix left it, and each backup undoes to the files as the check read them", () => {
        const { paths, backups, restored, fix, routine } = lfx.fixed;
        expect(text(paths.name)).toMatch(/^name: fixed-noname$/m);
        expect(existsSync(paths.dup)).toBe(false);
        expect(text(paths.port)).not.toContain("Checked on");
        for (const [c, b] of [
            [routine, backups[0]],
            [fix, backups[1]],
        ]) {
            expect(b.applyId).toBe(c.applyid);
            expect(b.manifest.kind).toBe(c.kind);
            expect(b.manifest.files.map((f) => f.path)).toEqual(c.files.map((f) => f.path));
            for (const [i, f] of b.manifest.files.entries()) {
                // pre is the hash the change recorded; post is what the disk holds now ("" for the deleted duplicate)
                expect(f.pre, f.path).toBe(c.files[i].sha256);
                expect(f.post, f.path).toBe(sha256File(f.path));
                expect(f.backup).toBe(`files/${i}`);
            }
        }
        expect(backups[1].manifest.files.map((f) => f.post === "")).toEqual([false, true, false]);
        for (const [path, want] of Object.entries(restored)) {
            const f = backups[1].manifest.files.find((x) => x.path === path);
            expect(f.pre, path).toBe(createHash("sha256").update(want).digest("hex"));
            expect(backups[1].files[f.backup], path).toBe(want);
        }
    });

    it("writes its backups where pkg/memhygiene keeps an apply's", () => {
        const dataDir = tempRoot("memory-fixtures-data-");
        const ids = writeMemoryBackups(dataDir, lfx.fixed.backups);
        expect(ids).toEqual(lfx.fixed.backups.map((b) => b.applyId));
        for (const b of lfx.fixed.backups) {
            const dir = memoryBackupDir(dataDir, b.applyId);
            expect(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))).toEqual(b.manifest);
            for (const f of b.manifest.files) expect(sha256File(join(dir, f.backup)), f.path).toBe(f.pre);
        }
    });
});

describe("writeMemoryStates", () => {
    it("writes each state under <data dir>/memhygiene and nothing else", () => {
        const dataDir = tempRoot("memory-fixtures-data-");
        const paths = writeMemoryStates(dataDir, fx.states);
        expect(readdirSync(dataDir)).toEqual(["memhygiene"]);
        const names = Object.keys(fx.states);
        expect(readdirSync(join(dataDir, "memhygiene")).sort()).toEqual(names.map(memoryFileName).sort());
        expect(paths).toEqual(names.map((n) => memoryStatePath(dataDir, n)));
        expect(JSON.parse(readFileSync(memoryStatePath(dataDir, MEMORY_PROJECTS.own), "utf8"))).toEqual(
            fx.states[MEMORY_PROJECTS.own]
        );
    });
});

describe("writeMemoryBackups", () => {
    it("writes each backup's manifest and files under backups/<applyid> and returns the ids", () => {
        const dataDir = tempRoot("memory-fixtures-data-");
        const ids = writeMemoryBackups(dataDir, fx.auto.backups);
        expect(ids).toEqual(fx.auto.backups.map((b) => b.applyId));
        for (const b of fx.auto.backups) {
            const dir = memoryBackupDir(dataDir, b.applyId);
            expect(JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"))).toEqual(b.manifest);
            for (const f of b.manifest.files) {
                expect(sha256File(join(dir, f.backup))).toBe(f.pre);
            }
        }
    });
});

describe("settleMemoryStates", () => {
    it("leaves no change to review and keeps decided ones as they were", () => {
        const settled = settleMemoryStates(fx.states, 1234);
        for (const s of Object.values(settled)) {
            for (const c of s.changes) expect(["applied", "kept"]).toContain(c.status);
        }
        const failed = settled[MEMORY_PROJECTS.failed].changes[0];
        expect(failed).toEqual(fx.states[MEMORY_PROJECTS.failed].changes[0]);
        expect(settled[MEMORY_PROJECTS.own].changes[0].decidedat).toBe(1234);
    });
});
