// Fixtures for the setup-memory and setup-memory-lint CDP scenarios. Everything lives under one mkdtemp root: the
// git repos the fixture projects are registered on, their Claude Code memory folders, and the instruction doc a
// change moves a memory into. Nothing touches ~/.claude. The state files follow pkg/memhygiene's shape (types.go
// State, wshrpctypes_memhygiene.go) with real sha256s, so the backend lists and applies them exactly like a
// checked project's. buildMemoryFixture is setup-memory's; buildMemoryLintFixture is setup-memory-lint's.
import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export const MEMORY_PROJECTS = {
    own: "verify-mem-own",
    splitA: "verify-mem-split-a",
    splitB: "verify-mem-split-b",
    fresh: "verify-mem-new",
    failed: "verify-mem-failed",
    checking: "verify-mem-checking",
    done: "verify-mem-done",
    auto: "verify-mem-auto",
    // setup-memory-lint's: open lint Reviews, the same on a path that is gone, and a project Fix all already fixed
    lint: "verify-mem-lint",
    lintGone: "verify-mem-lint-gone",
    fixed: "verify-mem-fixed",
};

export const MEMORY_FAILED_ERROR = "judge returned malformed JSON";

// what Fix all leaves in LastError when a memory changed on disk while the model ran (pkg/memhygiene decision 9)
export const MEMORY_FIX_CONFLICT_ERROR =
    "Fix all wrote nothing: no-name.md changed while the model ran; press Fix all again";

// what the pane header names after the claude fallback (pkg/memhygiene JudgedBy), and the runtime an ask ran on
export const MEMORY_JUDGED_BY = "claude (OpenRouter has no key)";
export const MEMORY_ASK_RUNTIME = "claude";
export const MEMORY_ASK_ERROR = "memory hygiene: claude returned no JSON: the reply was empty";

// the shared folder is named for this repo's slug, so the tab names the repo as the memory's owner
export const MEMORY_SHARED_REPO = "monorepo";

const STATE_DIR = "memhygiene";
const INDEX = "MEMORY.md";
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const CHECK_INTERVAL_MS = 7 * DAY_MS;
const FILE_NAME_MAX_STEM = 60;
const FILE_NAME_HASH_HEX = 8;
const NO_DELTA = { lines: 0, bytes: 0 };

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

// mirrors pkg/memhygiene/store.go FileName
export function memoryFileName(project) {
    let stem = "";
    for (const ch of project) {
        stem += /^[A-Za-z0-9._-]$/.test(ch) ? ch : "_";
    }
    stem = stem.slice(0, FILE_NAME_MAX_STEM);
    return `${stem}-${sha256(Buffer.from(project, "utf8")).slice(0, FILE_NAME_HASH_HEX)}.json`;
}

export function memoryStatePath(dataDir, project) {
    return join(dataDir, STATE_DIR, memoryFileName(project));
}

export function memoryBackupDir(dataDir, applyId) {
    return join(dataDir, STATE_DIR, "backups", applyId);
}

// mirrors pkg/memhygiene/textfile.go HashFile: "" for a file that doesn't exist
export function sha256File(path) {
    return existsSync(path) ? sha256(readFileSync(path)) : "";
}

// mirrors pkg/memhygiene/textfile.go ChangeID
export function memoryChangeId(kind, files) {
    const h = createHash("sha256").update(kind);
    for (const f of [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))) {
        h.update(Buffer.from([0]))
            .update(f.path)
            .update(Buffer.from([0]))
            .update(f.sha256);
    }
    return h.digest("hex");
}

// mirrors agentobserve.SlugifyCwd, which names Claude Code's per-project folders
export function slugifyPath(path) {
    return path.replace(/[^A-Za-z0-9]/g, "-");
}

// what pkg/memhygiene measures: every line, and every byte (BOM and CRs included)
export function indexStats(path) {
    if (!existsSync(path)) return { exists: false, lines: 0, bytes: 0 };
    const buf = readFileSync(path);
    const lines = buf.toString("utf8").replace(/^\uFEFF/, "").split(/\r?\n/);
    if (lines.at(-1) === "") lines.pop();
    return { exists: true, lines: lines.length, bytes: buf.length };
}

// pkg/memhygiene/review.go's note on every Review
const REVIEW_NOTE =
    "Is it still true, and still needed? Still true marks it reviewed today and changes nothing else, so it isn't flagged again for 30 days. To delete or trim it, edit the file or ask an agent.";

// a local date as review.go's untouched evidence names it
const ymd = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const lineDelta = (line, sign) => ({ lines: sign, bytes: sign * (Buffer.byteLength(line) + 1) });
const signedBytes = (n) => `${n < 0 ? "−" : "+"}${Math.abs(n).toLocaleString("en-US")} B`;
const diffLines = (sign, text) => text.split("\n").map((t) => ({ sign, text: t }));

function emptyOp() {
    return {
        folder: "",
        memories: [],
        old: "",
        new: "",
        indexremove: [],
        indexadd: "",
        indexfolder: "",
        writename: "",
        writebody: "",
        docpath: "",
        docsection: "",
        docpassage: "",
        tofolder: "",
        settingspath: "",
        settingsvalue: "",
        stripharvester: false,
    };
}

// a change with every field the backend stores; files are hashed as they are on disk now
function change(kind, { paths, op, ...rest }) {
    const files = paths.map(([path, mustNotExist]) => ({ path, sha256: mustNotExist ? "" : sha256File(path) }));
    return {
        id: memoryChangeId(kind, files),
        kind,
        group: "",
        title: "",
        note: "",
        applylabel: "",
        effect: "",
        files,
        evidence: [],
        diffs: [],
        indexdelta: NO_DELTA,
        ownindexdelta: NO_DELTA,
        status: "open",
        conflictfile: "",
        decidedat: 0,
        backupuntil: 0,
        applyid: "",
        body: "",
        verdict: "",
        doclines: [],
        source: "",
        proposedat: 0,
        fromreview: "",
        supersededby: "",
        askreason: "",
        askedat: 0,
        askedby: "",
        askerror: "",
        ...rest,
        op: { ...emptyOp(), ...op },
    };
}

function project(name, path, fields) {
    return {
        project: name,
        path,
        checkedat: 0,
        nextcheckat: 0,
        checking: false,
        lasterror: "",
        memories: 0,
        sessions: 0,
        folder: "",
        sharedwith: [],
        ownfolder: "",
        formershared: "",
        switchedat: 0,
        index: { exists: false, lines: 0, bytes: 0 },
        changes: [],
        batches: [],
        askwaiting: [],
        judgedby: "",
        ...fields,
    };
}

const memoryFile = (name, description, body, eol = "\n") =>
    ["---", `name: ${name}`, `description: ${description}`, "---", "", ...body.split("\n"), ""].join(eol);

function gitInit(dir) {
    execFileSync("git", ["-C", dir, "init", "-q", "--initial-branch=main"], { stdio: "pipe" });
}

// the writers both builders share: every file written is listed, a repo is a real git repo under root, and a
// project's Claude Code memory folder sits under root/claude, never under ~/.claude
function makeIo(root) {
    const written = [];
    const write = (path, text) => {
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, text);
        written.push(path);
        return path;
    };
    const repo = (name) => {
        const dir = join(root, name);
        mkdirSync(dir, { recursive: true });
        gitInit(dir);
        return dir;
    };
    const claudeFolder = (path) => join(root, "claude", "projects", slugifyPath(path), "memory");
    return { written, write, repo, claudeFolder };
}

// buildMemoryFixture writes the repos, memory folders and doc under root and returns the projects to
// register, the state each checked one starts from, and what the scenario's steps compare against.
export function buildMemoryFixture(root, now = Date.now()) {
    const { written, write, repo, claudeFolder } = makeIo(root);
    const checkedAt = now - HOUR_MS;
    const checked = { checkedat: checkedAt, nextcheckat: checkedAt + CHECK_INTERVAL_MS };

    // ---- the own project: a memory folder with ordinary changes ----
    const ownRepo = repo("own-repo");
    const doc = write(
        join(ownRepo, "AGENTS.md"),
        "# Agent notes\n\n## Rules\n\n- Run the focused tests first.\n\n## Build\n\n- `task dev` runs the app.\n"
    );
    const own = claudeFolder(ownRepo);
    const ownIndex = join(own, INDEX);
    const line = {
        build: "- [Build reference](build-reference.md) — scripts/build.mjs is the working reference",
        flaky: "- [Flaky retry test](flaky-retry-test.md) — one run of the retry test failed on 07-12",
        answer: "- [EC-TIME on answer](ec-time-answer.md) — the answer lands though the call times out",
        submit: "- [EC-TIME on submit](ec-time-submit.md) — a submit that times out was never sent",
        check: "- [Check lines on Windows](check-lines-windows.md) — plan Check lines: use go build ./cmd/wsh/...",
        merged: "- [wsh jarvis EC-TIME](ec-time-answer.md) — an answer lands anyway; a submit was never sent",
        harvested: "- [Harvested note](harvested-note.md) — vitest needs --stack-size for tsc here",
        // the card view's memories: Reviews, the one an agent proposal replaced, and a trim found changed on disk
        devLoop: "- [Dev loop](dev-loop.md) — task dev, then the focused tests",
        pathspec: "- [Commit with pathspec](feedback_commit-pathspec.md) — git commit -- <paths>, never git add -A",
        ciCache: "- [CI cache](ci-cache.md) — CI caches go modules by go.sum",
        port: "- [Dev server port](dev-port.md) — the dev server listens on 5174",
        notes: "- [Release notes](release-notes.md) — CHANGELOG.md lines are written for the user",
        junctions: "- [Worktree junctions](worktree-junctions.md) — task worktree:prepare in a new worktree",
    };
    write(
        ownIndex,
        [
            "# Memory index",
            "",
            line.build,
            line.flaky,
            line.answer,
            line.submit,
            line.check,
            line.devLoop,
            line.pathspec,
            line.ciCache,
            line.port,
            line.notes,
            line.junctions,
            "",
        ].join("\n")
    );
    const trimOld = "See `scripts/build.mjs` for the working reference. Verified 2026-07-24 (commit 64bc188f).";
    const trimNew = "See `scripts/build.mjs` for the working reference.";
    // crlf, so the trim is checked against a file whose line endings it must keep
    const trimPath = write(
        join(own, "build-reference.md"),
        memoryFile("Build reference", "scripts/build.mjs is the working reference", trimOld, "\r\n")
    );
    const flakyPath = write(
        join(own, "flaky-retry-test.md"),
        memoryFile(
            "Flaky retry test",
            "one run failed",
            "The retry test failed once on 2026-07-12 and passed on rerun."
        )
    );
    const answerPath = write(
        join(own, "ec-time-answer.md"),
        memoryFile(
            "EC-TIME on answer",
            "the answer lands",
            "`wsh jarvis dag answer` can time out though the answer lands; check `dag asks` first."
        )
    );
    const submitPath = write(
        join(own, "ec-time-submit.md"),
        memoryFile(
            "EC-TIME on submit",
            "never sent",
            "`wsh jarvis dag submit` timing out means it was never sent; check planreview.round."
        )
    );
    const checkPath = write(
        join(own, "check-lines-windows.md"),
        memoryFile(
            "Check lines on Windows",
            "use go build ./cmd/wsh/...",
            "Plan Check lines: use `go build ./cmd/wsh/...`, never `go build -o /dev/null`."
        )
    );
    const harvestedPath = write(
        join(own, "harvested-note.md"),
        [
            "---",
            "name: Harvested note",
            "description: vitest needs --stack-size for tsc here",
            "source: codex",
            "source_hash: 3f2a9c",
            "harvested_at: 2026-08-02",
            "---",
            "",
            "Typecheck with `task check:ts`; plain `npx tsc` overflows the stack.",
            "",
        ].join("\n")
    );
    const mergedBody = memoryFile(
        "wsh jarvis EC-TIME",
        "an answer lands anyway; a submit was never sent",
        "`dag answer` can time out though it lands (check `dag asks`); a timed-out `dag submit` was never sent (check planreview.round)."
    ).replace(/\n$/, "");
    const docPassage = "- **Check lines on Windows:** use `go build ./cmd/wsh/...`, never `go build -o /dev/null`.";

    const ownChanges = {
        trim: change("trim", {
            paths: [[trimPath]],
            title: "Drop a past verification note",
            note: "The index line stays as it is.",
            applylabel: "Apply trim",
            effect: `Body ${signedBytes(trimNew.length - trimOld.length)}`,
            evidence: [
                { tone: "none", text: "Records one past check (2026-07-24, commit 64bc188f), not a rule", code: "" },
                { tone: "ok", text: "The reference still exists: ", code: "scripts/build.mjs" },
            ],
            diffs: [
                {
                    path: "build-reference.md",
                    note: "body",
                    lines: [...diffLines("-", trimOld), ...diffLines("+", trimNew)],
                },
            ],
            op: { folder: own, memories: ["build-reference.md"], old: trimOld, new: trimNew },
        }),
        delete: change("delete", {
            paths: [[flakyPath]],
            title: "A one-time test result, not a rule",
            applylabel: "Delete memory",
            effect: `Index ${signedBytes(-(Buffer.byteLength(line.flaky) + 1))}`,
            indexdelta: lineDelta(line.flaky, -1),
            evidence: [{ tone: "none", text: "Records one failed run on 2026-07-12 that passed on rerun", code: "" }],
            diffs: [
                { path: INDEX, note: "−1 line", lines: diffLines("-", line.flaky) },
                { path: "flaky-retry-test.md", note: "deleted", lines: [] },
            ],
            op: { folder: own, memories: ["flaky-retry-test.md"], indexremove: [line.flaky] },
        }),
        merge: change("merge", {
            paths: [[answerPath], [submitPath]],
            title: "Two entries about EC-TIME from wsh jarvis",
            note: "The bodies are joined into ec-time-answer.md; the other files are deleted.",
            applylabel: "Merge entries",
            effect: `Index ${signedBytes(
                Buffer.byteLength(line.merged) - Buffer.byteLength(line.answer) - Buffer.byteLength(line.submit) - 1
            )}`,
            indexdelta: {
                lines: -1,
                bytes:
                    Buffer.byteLength(line.merged) -
                    Buffer.byteLength(line.answer) -
                    Buffer.byteLength(line.submit) -
                    1,
            },
            evidence: [{ tone: "none", text: "Both are about a 5 s EC-TIME from ", code: "wsh jarvis" }],
            diffs: [
                {
                    path: INDEX,
                    note: "2 lines → 1",
                    lines: [...diffLines("-", `${line.answer}\n${line.submit}`), ...diffLines("+", line.merged)],
                },
            ],
            op: {
                folder: own,
                memories: ["ec-time-answer.md", "ec-time-submit.md"],
                indexremove: [line.answer, line.submit],
                indexadd: line.merged,
                writename: "ec-time-answer.md",
                writebody: mergedBody,
            },
        }),
        moveToDoc: change("move-to-doc", {
            paths: [[doc], [checkPath]],
            title: "A plan-writing rule the repo should own",
            note: "Leaves AGENTS.md changed in your working tree. Commit it with your next change.",
            applylabel: "Move to AGENTS.md",
            effect: `Index ${signedBytes(-(Buffer.byteLength(line.check) + 1))}`,
            indexdelta: lineDelta(line.check, -1),
            evidence: [{ tone: "none", text: "AGENTS.md already documents plan rules under ", code: "## Rules" }],
            diffs: [
                { path: "AGENTS.md", note: "## Rules", lines: diffLines("+", docPassage) },
                { path: INDEX, note: "−1 line", lines: diffLines("-", line.check) },
            ],
            op: {
                folder: own,
                memories: ["check-lines-windows.md"],
                indexremove: [line.check],
                docpath: doc,
                docsection: "## Rules",
                docpassage: docPassage,
            },
        }),
        addToIndex: change("add-to-index", {
            paths: [[harvestedPath]],
            title: "A memory the index doesn't link",
            note: "The old harvester’s fields are dropped from a memory it keeps.",
            applylabel: "Add to index",
            effect: `Index ${signedBytes(Buffer.byteLength(line.harvested) + 1)}`,
            indexdelta: lineDelta(line.harvested, 1),
            evidence: [{ tone: "warn", text: "No index line links ", code: "harvested-note.md" }],
            diffs: [
                { path: INDEX, note: "+1 line", lines: diffLines("+", line.harvested) },
                {
                    path: "harvested-note.md",
                    note: "frontmatter",
                    lines: diffLines("-", "source: codex\nsource_hash: 3f2a9c\nharvested_at: 2026-08-02"),
                },
            ],
            op: { folder: own, memories: ["harvested-note.md"], indexadd: line.harvested, stripharvester: true },
        }),
    };

    // ---- the own project's card view: Reviews as pkg/memhygiene/review.go builds them, seeded with what an
    // ask leaves (a reason, an error, an agent proposal), one ask running and one waiting ----
    const docLines = readFileSync(doc, "utf8").split("\n");
    // a doc line as reason.go quotes it: the doc's path, its 1-based line, the line trimmed
    const docLine = (needle) => {
        const i = docLines.findIndex((l) => l.includes(needle));
        return { doc, line: i + 1, text: docLines[i].trim() };
    };
    const review = (name, title, body, days, fields = {}) => {
        const path = write(join(own, name), memoryFile(title, title, body));
        const since = ymd(now - days * DAY_MS);
        return change("review", {
            paths: [[path]],
            title,
            note: REVIEW_NOTE,
            applylabel: "Still true",
            effect: `untouched ${days} days`,
            evidence: [{ tone: "warn", text: `Untouched for ${days} days, since `, code: since }],
            op: { folder: own, memories: [name] },
            body,
            ...fields,
        });
    };
    const devLoopBody = "Run `task dev` for the app. Run the focused tests first, then the whole suite once.";
    const pathspecBody = "Commit only the files you changed: `git commit -- <paths>`, never `git add -A`.";
    const reviews = {
        first: review("dev-loop.md", "Dev loop: task dev, then the focused tests", devLoopBody, 41, {
            verdict:
                `Read in 3 of 42 sessions. Untouched for 41 days, since ${ymd(now - 41 * DAY_MS)}. ` +
                "AGENTS.md names the same command in 2 places.",
            doclines: [docLine("task dev"), docLine("focused tests")],
            askreason: "still needed: AGENTS.md runs the app the same way but never says to run the focused tests first",
            askedat: checkedAt + 20 * 60 * 1000,
            askedby: MEMORY_ASK_RUNTIME,
        }),
        proposed: review("feedback_commit-pathspec.md", "Commit with pathspec", pathspecBody, 52, {
            verdict: "Read in 9 of 42 sessions. Untouched for 52 days.",
        }),
        asking: review(
            "ci-cache.md",
            "CI caches go modules by go.sum",
            "The CI job caches the go module download dir, keyed by `go.sum`.",
            35
        ),
        askError: review(
            "dev-port.md",
            "The dev server listens on 5174",
            "The Vite dev server listens on `:5174`; a second dev app needs its own port.",
            33,
            { askerror: MEMORY_ASK_ERROR }
        ),
        waiting: review(
            "release-notes.md",
            "Release notes are written for the user",
            "A `CHANGELOG.md` line is written for the user, never copied from the commit subject.",
            31
        ),
    };
    // the agent's proposal for the second Review, as ParseJudge builds a move-to-doc: the doc and the index stay
    // out of its files; its diffs are the doc's section, the index line and the memory file
    const pathspecPath = reviews.proposed.files[0].path;
    const pathspecPassage = "- **Commit with pathspec:** `git commit -- <paths>`, never `git add -A`.";
    const proposal = change("move-to-doc", {
        paths: [[pathspecPath]],
        title: "Every agent in this repo commits, so the rule belongs in AGENTS.md beside the other rules, not in one memory.",
        note: "Leaves AGENTS.md changed in your working tree. Commit it with your next change.",
        applylabel: "Move to AGENTS.md",
        effect: `Index ${signedBytes(-(Buffer.byteLength(line.pathspec) + 1))}`,
        indexdelta: lineDelta(line.pathspec, -1),
        diffs: [
            { path: "AGENTS.md", note: "## Rules", lines: diffLines("+", pathspecPassage) },
            { path: INDEX, note: "−1 line", lines: diffLines("-", line.pathspec) },
            {
                path: "feedback_commit-pathspec.md",
                note: `deleted · ${Buffer.byteLength(readFileSync(pathspecPath)).toLocaleString("en-US")} B`,
                lines: [],
            },
        ],
        op: {
            folder: own,
            memories: ["feedback_commit-pathspec.md"],
            indexremove: [line.pathspec],
            docpath: doc,
            docsection: "## Rules",
            docpassage: pathspecPassage,
        },
        body: pathspecBody,
        verdict: reviews.proposed.verdict,
        source: "agent",
        proposedat: checkedAt + 30 * 60 * 1000,
        fromreview: reviews.proposed.id,
    });
    reviews.proposed.status = "superseded";
    reviews.proposed.supersededby = proposal.id;

    // a trim whose memory was edited after the check: hashed as checked, then changed on disk
    const junctionsOld = "Run `task worktree:prepare` in a new worktree. Checked on 2026-08-03 against main.";
    const junctionsNew = "Run `task worktree:prepare` in a new worktree.";
    const junctionsPath = write(
        join(own, "worktree-junctions.md"),
        memoryFile("Worktree junctions", "task worktree:prepare in a new worktree", junctionsOld)
    );
    const conflict = change("trim", {
        paths: [[junctionsPath]],
        title: "Drop a past check from the worktree note",
        note: "The index line stays as it is.",
        applylabel: "Apply trim",
        effect: `Body ${signedBytes(junctionsNew.length - junctionsOld.length)}`,
        evidence: [{ tone: "none", text: "Records one past check (2026-08-03), not a rule", code: "" }],
        diffs: [
            {
                path: "worktree-junctions.md",
                note: "body",
                lines: [...diffLines("-", junctionsOld), ...diffLines("+", junctionsNew)],
            },
        ],
        op: { folder: own, memories: ["worktree-junctions.md"], old: junctionsOld, new: junctionsNew },
        status: "conflict",
        conflictfile: junctionsPath,
        decidedat: checkedAt + 40 * 60 * 1000,
    });
    writeFileSync(junctionsPath, `${readFileSync(junctionsPath, "utf8")}Also run it after a rebase.\n`);
    const cardChanges = [
        reviews.first,
        reviews.proposed,
        proposal,
        reviews.asking,
        reviews.askError,
        reviews.waiting,
        conflict,
    ];
    // a live ask: well inside the 30-minute timeout (ASK_TIMEOUT_MS) the scenario's steps run in
    const asking = { changeid: reviews.asking.id, startedat: now - 2 * 60 * 1000, runtime: MEMORY_ASK_RUNTIME };

    // ---- a second plain project with nothing left to review: its one change, a Review, marked still true
    // after the check, so the queue lists it under the done card ----
    const doneRepo = repo("done-repo");
    const doneFolder = claudeFolder(doneRepo);
    const doneLine = "- [Lint config](lint-config.md) — eslint runs on paths, never the whole tree";
    const doneIndex = write(join(doneFolder, INDEX), `# Memory index\n\n${doneLine}\n`);
    const doneMemory = write(
        join(doneFolder, "lint-config.md"),
        memoryFile("Lint config", "eslint runs on paths", "Run `npx eslint` on paths: the tree holds worktree copies.")
    );
    const doneReview = change("review", {
        paths: [[doneMemory]],
        title: "Lint config",
        note: REVIEW_NOTE,
        applylabel: "Still true",
        effect: "untouched 30 days",
        evidence: [{ tone: "warn", text: "Untouched for 30 days, since ", code: ymd(now - 30 * DAY_MS) }],
        op: { folder: doneFolder, memories: ["lint-config.md"] },
        body: "Run `npx eslint` on paths: the tree holds worktree copies.",
        status: "applied",
        decidedat: checkedAt + 10 * 60 * 1000,
    });

    // ---- a project where Arc applied two routine deletes after the check, as one batch: the memories and
    // their index lines are gone from disk, and each delete has the backup pkg/memhygiene/apply.go writes
    // (manifest.json and files/<n>), so Undo all restores them for real ----
    const autoRepo = repo("auto-repo");
    const autoFolder = claudeFolder(autoRepo);
    const autoIndex = join(autoFolder, INDEX);
    const aline = {
        keep: "- [Test command](test-command.md) — npx vitest run <file> for one file",
        stale: "- [Old port](old-port.md) — the dev server listened on 5173",
        dup: "- [Test command again](test-command-2.md) — vitest runs one file with npx vitest run",
    };
    const autoIndexText = (lines) => ["# Memory index", "", ...lines, ""].join("\n");
    write(join(autoFolder, "test-command.md"), memoryFile("Test command", "vitest one file", "npx vitest run <file>"));
    const autoMemories = {
        stale: { name: "old-port.md", text: memoryFile("Old port", "dev port", "The dev server listened on 5173.") },
        dup: { name: "test-command-2.md", text: memoryFile("Test command again", "vitest", "npx vitest run <file>") },
    };
    const autoBackups = [];
    const autoChanges = [];
    let indexLines = [aline.keep, aline.stale, aline.dup];
    write(autoIndex, autoIndexText(indexLines));
    const autoIndexBefore = indexStats(autoIndex);
    for (const key of ["stale", "dup"]) {
        const { name, text } = autoMemories[key];
        const memPath = write(join(autoFolder, name), text);
        const indexBefore = autoIndexText(indexLines);
        write(autoIndex, indexBefore);
        const c = change("delete", {
            paths: [[memPath], [autoIndex]],
            title: key === "stale" ? "Old port" : "Test command again",
            applylabel: "Delete memory",
            effect: `Index ${signedBytes(-(Buffer.byteLength(aline[key]) + 1))}`,
            indexdelta: lineDelta(aline[key], -1),
            op: { folder: autoFolder, memories: [name], indexremove: [aline[key]] },
        });
        // apply it: the memory goes, its line leaves the index
        indexLines = indexLines.filter((l) => l !== aline[key]);
        const indexAfter = autoIndexText(indexLines);
        rmSync(memPath);
        writeFileSync(autoIndex, indexAfter);
        const applyId = `fixture-${randomBytes(4).toString("hex")}`;
        autoBackups.push({
            applyId,
            files: { "files/0": text, "files/1": indexBefore },
            manifest: {
                applyid: applyId,
                kind: "delete",
                title: c.title,
                createdat: checkedAt,
                files: [
                    { path: memPath, pre: sha256(text), post: "", backup: "files/0" },
                    { path: autoIndex, pre: sha256(indexBefore), post: sha256(indexAfter), backup: "files/1" },
                ],
            },
        });
        autoChanges.push({
            ...c,
            status: "applied",
            applyid: applyId,
            decidedat: checkedAt,
            backupuntil: checkedAt + 30 * DAY_MS,
        });
    }
    const autoBatch = {
        id: `fixture-batch-${randomBytes(4).toString("hex")}`,
        at: checkedAt,
        changeids: autoChanges.map((c) => c.id),
        skipped: [],
        indexbefore: autoIndexBefore,
        indexafter: indexStats(autoIndex),
    };

    // ---- the split: two subprojects of one repo loading its shared folder ----
    const mono = repo(MEMORY_SHARED_REPO);
    const splitAPath = join(mono, "split-a");
    const splitBPath = join(mono, "split-b");
    write(join(splitAPath, "README.md"), "# split-a\n");
    write(join(splitBPath, "README.md"), "# split-b\n");
    const shared = claudeFolder(mono);
    const sharedIndex = join(shared, INDEX);
    const ownA = claudeFolder(splitAPath);
    const ownB = claudeFolder(splitBPath);
    const sline = {
        build: "- [split-a build](split-a-build.md) — split-a builds with vite, not webpack",
        deploy: "- [split-a deploy](split-a-deploy.md) — split-a deploys from the release branch",
        lint: "- [Shared lint rule](shared-lint.md) — both subprojects lint with the root config",
        api: "- [split-b api](split-b-api.md) — split-b's api client is generated",
    };
    write(sharedIndex, ["# Memory index", "", sline.build, sline.deploy, sline.lint, sline.api, ""].join("\n"));
    const sharedMemory = (name, body) => write(join(shared, name), memoryFile(name.replace(/\.md$/, ""), body, body));
    sharedMemory("split-a-build.md", "split-a builds with vite, not webpack");
    sharedMemory("split-a-deploy.md", "split-a deploys from the release branch");
    sharedMemory("shared-lint.md", "both subprojects lint with the root config");
    sharedMemory("split-b-api.md", "split-b's api client is generated");
    const leftover = write(
        join(ownA, "old-harvest.md"),
        memoryFile("old harvest", "a codex note", "A note the old harvester copied from codex.")
    );
    mkdirSync(ownB, { recursive: true });
    const settingsA = join(splitAPath, ".claude", "settings.local.json");

    const moveOrCopy = (kind, name, indexLine, ownFolder, projectName, others) =>
        change(kind, {
            paths: [[join(shared, name)], [join(ownFolder, name), true]],
            group: "shared",
            title: indexLine.replace(/^- \[([^\]]+)\].*$/, "$1"),
            note:
                kind === "copy-here"
                    ? "Once every project that needs it has a copy, a later check offers to delete it from the shared memory."
                    : "",
            applylabel: kind === "copy-here" ? "Copy here" : "Move here",
            effect: `File ${Buffer.byteLength(readFileSync(join(shared, name))).toLocaleString("en-US")} B`,
            indexdelta: kind === "move-here" ? lineDelta(indexLine, -1) : NO_DELTA,
            ownindexdelta: lineDelta(indexLine, 1),
            evidence: [
                kind === "copy-here"
                    ? { tone: "none", text: `Also applies to ${others.join(", ")}, so the shared copy stays`, code: "" }
                    : { tone: "none", text: `Applies only to ${projectName}`, code: "" },
            ],
            diffs: [
                ...(kind === "move-here"
                    ? [{ path: sharedIndex, note: "−1 line", lines: diffLines("-", indexLine) }]
                    : []),
                { path: join(ownFolder, INDEX), note: "+1 line", lines: diffLines("+", indexLine) },
            ],
            op: {
                folder: shared,
                memories: [name],
                tofolder: ownFolder,
                indexfolder: ownFolder,
                indexadd: indexLine,
                indexremove: kind === "move-here" ? [indexLine] : [],
            },
        });

    const splitChanges = {
        moveBuild: moveOrCopy("move-here", "split-a-build.md", sline.build, ownA, MEMORY_PROJECTS.splitA, []),
        moveDeploy: moveOrCopy("move-here", "split-a-deploy.md", sline.deploy, ownA, MEMORY_PROJECTS.splitA, []),
        copyLint: moveOrCopy("copy-here", "shared-lint.md", sline.lint, ownA, MEMORY_PROJECTS.splitA, [
            MEMORY_PROJECTS.splitB,
        ]),
        ownDelete: change("delete", {
            paths: [[leftover]],
            group: "own",
            title: "A codex note no session needs",
            applylabel: "Delete memory",
            effect: `File ${signedBytes(-Buffer.byteLength(readFileSync(leftover)))}`,
            evidence: [{ tone: "none", text: "Copied by the old harvester from ", code: "codex" }],
            diffs: [
                {
                    path: "old-harvest.md",
                    note: "deleted",
                    lines: diffLines("-", "A note the old harvester copied from codex."),
                },
            ],
            op: { folder: ownA, memories: ["old-harvest.md"] },
        }),
        settings: change("settings", {
            paths: [[settingsA]],
            group: "switch",
            title: `Point Claude Code at ${MEMORY_PROJECTS.splitA}’s memory`,
            note: `Sessions started in ${MEMORY_PROJECTS.splitA} after this load its own memory. Running sessions keep the shared memory until they restart.`,
            applylabel: "Switch memory",
            effect: "1 setting",
            evidence: [{ tone: "none", text: "Every other setting in the file stays as it is", code: "" }],
            diffs: [
                {
                    path: settingsA,
                    note: "+1 key",
                    lines: diffLines("+", `  "autoMemoryDirectory": ${JSON.stringify(ownA)},`),
                },
            ],
            op: { settingspath: settingsA, settingsvalue: ownA },
        }),
    };

    // ---- the state-only projects: never checked, a failed check, a check running ----
    const freshRepo = repo("new-repo");
    const failedRepo = repo("failed-repo");
    const checkingRepo = repo("checking-repo");
    const failedFolder = claudeFolder(failedRepo);
    const failedLine = "- [Old rule](old-rule.md) — a rule from before";
    const failedIndex = write(join(failedFolder, INDEX), `# Memory index\n\n${failedLine}\n`);
    const failedMemory = write(
        join(failedFolder, "old-rule.md"),
        memoryFile("Old rule", "a rule from before", "A rule from before the last check.")
    );
    const failedCheckedAt = now - 2 * DAY_MS;
    const failedKept = change("delete", {
        paths: [[failedMemory]],
        title: "A rule the repo no longer follows",
        applylabel: "Delete memory",
        effect: `Index ${signedBytes(-(Buffer.byteLength(failedLine) + 1))}`,
        indexdelta: lineDelta(failedLine, -1),
        evidence: [{ tone: "none", text: "Read in 0 of 12 sessions", code: "" }],
        op: { folder: failedFolder, memories: ["old-rule.md"], indexremove: [failedLine] },
        status: "kept",
        decidedat: failedCheckedAt + HOUR_MS,
    });

    const states = {
        [MEMORY_PROJECTS.own]: project(MEMORY_PROJECTS.own, ownRepo, {
            ...checked,
            memories: 12,
            sessions: 42,
            folder: own,
            index: indexStats(ownIndex),
            changes: [...Object.values(ownChanges), ...cardChanges],
            asking,
            askwaiting: [reviews.waiting.id],
            judgedby: MEMORY_JUDGED_BY,
        }),
        [MEMORY_PROJECTS.done]: project(MEMORY_PROJECTS.done, doneRepo, {
            ...checked,
            memories: 1,
            sessions: 8,
            folder: doneFolder,
            index: indexStats(doneIndex),
            changes: [doneReview],
        }),
        [MEMORY_PROJECTS.auto]: project(MEMORY_PROJECTS.auto, autoRepo, {
            ...checked,
            memories: 1,
            sessions: 5,
            folder: autoFolder,
            index: indexStats(autoIndex),
            changes: autoChanges,
            batches: [autoBatch],
        }),
        [MEMORY_PROJECTS.splitA]: project(MEMORY_PROJECTS.splitA, splitAPath, {
            ...checked,
            memories: 4,
            sessions: 17,
            folder: shared,
            sharedwith: [MEMORY_PROJECTS.splitB],
            ownfolder: ownA,
            index: indexStats(sharedIndex),
            ownindex: indexStats(join(ownA, INDEX)),
            changes: Object.values(splitChanges),
        }),
        [MEMORY_PROJECTS.splitB]: project(MEMORY_PROJECTS.splitB, splitBPath, {
            ...checked,
            memories: 4,
            sessions: 9,
            folder: shared,
            sharedwith: [MEMORY_PROJECTS.splitA],
            ownfolder: ownB,
            index: indexStats(sharedIndex),
            ownindex: indexStats(join(ownB, INDEX)),
            changes: [moveOrCopy("move-here", "split-b-api.md", sline.api, ownB, MEMORY_PROJECTS.splitB, [])],
        }),
        [MEMORY_PROJECTS.failed]: project(MEMORY_PROJECTS.failed, failedRepo, {
            checkedat: failedCheckedAt,
            nextcheckat: failedCheckedAt + CHECK_INTERVAL_MS,
            lasterror: MEMORY_FAILED_ERROR,
            memories: 1,
            sessions: 12,
            folder: failedFolder,
            index: indexStats(failedIndex),
            changes: [failedKept],
        }),
        [MEMORY_PROJECTS.checking]: project(MEMORY_PROJECTS.checking, checkingRepo, { checking: true }),
    };

    return {
        root,
        written,
        // verify-mem-new is registered with no state file: it lists as never checked
        projects: [
            { name: MEMORY_PROJECTS.own, path: ownRepo },
            { name: MEMORY_PROJECTS.splitA, path: splitAPath },
            { name: MEMORY_PROJECTS.splitB, path: splitBPath },
            { name: MEMORY_PROJECTS.fresh, path: freshRepo },
            { name: MEMORY_PROJECTS.failed, path: failedRepo },
            { name: MEMORY_PROJECTS.checking, path: checkingRepo },
            { name: MEMORY_PROJECTS.done, path: doneRepo },
            { name: MEMORY_PROJECTS.auto, path: autoRepo },
        ],
        states,
        ownChanges,
        splitChanges,
        // the card view's changes on the own project, and the done project's one decided change
        reviews,
        proposal,
        conflict,
        doneReview,
        // the batch Arc applied in the auto project, its changes, their backups, and the files Undo all brings back
        auto: {
            batch: autoBatch,
            changes: autoChanges,
            backups: autoBackups,
            restored: {
                [join(autoFolder, autoMemories.stale.name)]: autoMemories.stale.text,
                [join(autoFolder, autoMemories.dup.name)]: autoMemories.dup.text,
                [autoIndex]: autoIndexText([aline.keep, aline.stale, aline.dup]),
            },
        },
        paths: {
            own,
            ownIndex,
            doc,
            trim: trimPath,
            delete: flakyPath,
            harvested: harvestedPath,
            firstReview: reviews.first.files[0].path,
            conflict: junctionsPath,
            doneIndex,
            shared,
            sharedIndex,
            ownA,
        },
        trim: { old: trimOld, new: trimNew },
    };
}

// the Note pkg/memhygiene gives a Review a lint rule raised: what Still true does with it
export const MEMORY_LINT_NOTE = "Still true hides these findings until the file changes.";

// buildMemoryLintFixture is setup-memory-lint's: three projects, each as the backend leaves one.
//   lint      a checked project with three open lint Reviews (a memory with no name:, one the index does not link,
//             one naming a task its Taskfile.yml no longer has): the Setup badge counts it and Fix all is offered.
//   lintGone  one open lint Review, and a repo the scenario deletes after registering the project (createproject
//             refuses a missing path), so discovery skips it and the backend refuses its Fix all before any model call.
//   fixed     a project Fix all already fixed, beside a routine change Arc applied after the check: one `fix` change
//             of three files (a memory given its name:, a duplicate deleted, MEMORY.md rewritten) in a batch of kind
//             "fix", and a routine trim in a routine batch. Both have the backup pkg/memhygiene/apply.go writes
//             (manifest.json and files/<n>), so Undo restores the files for real.
// The state files hold no Fixing and no LastError; the scenario rewrites them to reach those states.
export function buildMemoryLintFixture(root, now = Date.now()) {
    const { written, write, repo, claudeFolder } = makeIo(root);
    const checkedAt = now - HOUR_MS;
    const checked = { checkedat: checkedAt, nextcheckat: checkedAt + CHECK_INTERVAL_MS };
    const indexText = (lines) => ["# Memory index", "", ...lines, ""].join("\n");
    const unnamed = (description, body) => ["---", `description: ${description}`, "---", "", body, ""].join("\n");

    // a Review a lint rule raised: the memory's text on the card, its one warning as the evidence
    const lintReview = (folder, name, title, text, body, warn) => {
        const path = write(join(folder, name), text);
        return change("review", {
            paths: [[path]],
            title,
            note: MEMORY_LINT_NOTE,
            applylabel: "Still true",
            effect: "1 finding",
            evidence: [warn],
            op: { folder, memories: [name] },
            body,
            lint: true,
        });
    };
    const noName = { tone: "warn", text: "Has no name: in its frontmatter", code: "", rule: "no-name" };

    // ---- lint ----
    const lintRepo = repo("lint-repo");
    write(join(lintRepo, "Taskfile.yml"), 'version: "3"\n\ntasks:\n    build:\n        cmds:\n            - go build ./...\n');
    const lintFolder = claudeFolder(lintRepo);
    const lline = {
        dev: "- [Dev loop](dev-loop.md) — task build, then the focused tests",
        noName: "- [No name](no-name.md) — a memory with no name: in its frontmatter",
        task: "- [Old build task](old-build.md) — builds with task build:old",
    };
    const lintIndex = write(join(lintFolder, INDEX), indexText([lline.dev, lline.noName, lline.task]));
    write(
        join(lintFolder, "dev-loop.md"),
        memoryFile("Dev loop", "task build, then the focused tests", "Run `task build`, then the focused tests.")
    );
    const noNameBody = "Run the focused tests before the whole suite.";
    const unindexedBody = "The dev server listens on `:5174`.";
    const oldBuildBody = "Build with `task build:old`, then run the focused tests.";
    const lintReviews = [
        lintReview(
            lintFolder,
            "no-name.md",
            "A memory with no name",
            unnamed("a memory with no name in its frontmatter", noNameBody),
            noNameBody,
            noName
        ),
        lintReview(
            lintFolder,
            "unindexed.md",
            "A memory the index doesn't link",
            memoryFile("Dev port", "the dev server port", unindexedBody),
            unindexedBody,
            { tone: "warn", text: "No index line links ", code: "unindexed.md", rule: "unindexed" }
        ),
        lintReview(
            lintFolder,
            "old-build.md",
            "A memory naming a task that is gone",
            memoryFile("Old build task", "builds with task build:old", oldBuildBody),
            oldBuildBody,
            { tone: "warn", text: "Names a task Taskfile.yml no longer has: ", code: "task build:old", rule: "task-gone" }
        ),
    ];

    // ---- lintGone ----
    const goneRepo = repo("lint-gone-repo");
    const goneFolder = claudeFolder(goneRepo);
    write(join(goneFolder, INDEX), indexText(["- [Gone note](gone-note.md) — a memory with no name: in its frontmatter"]));
    const goneReview = lintReview(
        goneFolder,
        "gone-note.md",
        "A memory with no name",
        unnamed("a memory with no name in its frontmatter", noNameBody),
        noNameBody,
        noName
    );

    // ---- fixed ----
    const fixedRepo = repo("fixed-repo");
    const fixedFolder = claudeFolder(fixedRepo);
    const fixedIndex = join(fixedFolder, INDEX);
    const fline = {
        test: "- [Test command](test-command.md) — npx vitest run <file> for one file",
        port: "- [Dev port](dev-port.md) — the dev server listens on 5174",
        dup: "- [Test command again](fixed-dup.md) — vitest runs one file",
        dead: "- [Old runner](old-runner.md) — the runner that was removed",
        noname: "- [Fixed no name](fixed-noname.md) — a memory that had no name",
    };
    const indexPre = indexText([fline.test, fline.port, fline.dup, fline.dead]);
    const indexPost = indexText([fline.test, fline.port, fline.noname]);
    write(fixedIndex, indexPre);
    write(join(fixedFolder, "test-command.md"), memoryFile("Test command", "vitest one file", "npx vitest run <file>"));
    const portOld = "The dev server listens on 5174. Checked on 2026-08-03 against main.";
    const portNew = "The dev server listens on 5174.";
    const portPre = memoryFile("Dev port", "the dev server port", portOld);
    const portPost = memoryFile("Dev port", "the dev server port", portNew);
    const portPath = write(join(fixedFolder, "dev-port.md"), portPre);
    const namelessBody = "Lint with `npx eslint` on paths.";
    const namePre = unnamed("a memory that had no name", namelessBody);
    const namePost = ["---", "name: fixed-noname", "description: a memory that had no name", "---", "", namelessBody, ""].join("\n");
    const namePath = write(join(fixedFolder, "fixed-noname.md"), namePre);
    const dupPre = memoryFile("Test command again", "vitest runs one file", "npx vitest run <file>");
    const dupPath = write(join(fixedFolder, "fixed-dup.md"), dupPre);
    const indexBefore = indexStats(fixedIndex);

    // both changes are built while the files are as the check read them, then applied
    const routine = change("trim", {
        paths: [[portPath]],
        title: "Drop a past check from the dev port note",
        note: "The index line stays as it is.",
        applylabel: "Apply trim",
        effect: `Body ${signedBytes(portNew.length - portOld.length)}`,
        evidence: [{ tone: "none", text: "Records one past check (2026-08-03), not a rule", code: "" }],
        diffs: [{ path: "dev-port.md", note: "body", lines: [...diffLines("-", portOld), ...diffLines("+", portNew)] }],
        op: { folder: fixedFolder, memories: ["dev-port.md"], old: portOld, new: portNew },
    });
    const fix = change("fix", {
        paths: [[namePath], [dupPath], [fixedIndex]],
        title: "Fix all",
        effect: "3 files",
        diffs: [
            { path: "fixed-noname.md", note: "frontmatter", lines: diffLines("+", "name: fixed-noname") },
            { path: "fixed-dup.md", note: "deleted", lines: [] },
            {
                path: INDEX,
                note: "6 → 5 lines",
                lines: [
                    ...diffLines("-", `${fline.dup}\n${fline.dead}`),
                    ...diffLines("+", fline.noname),
                ],
            },
        ],
        op: {
            folder: fixedFolder,
            memories: ["fixed-noname.md", "fixed-dup.md"],
            writes: [
                { name: "fixed-noname.md", body: namePost },
                { name: "fixed-dup.md", body: "", remove: true },
                { name: INDEX, body: indexPost },
            ],
        },
    });
    writeFileSync(portPath, portPost);
    writeFileSync(namePath, namePost);
    rmSync(dupPath);
    writeFileSync(fixedIndex, indexPost);
    const indexAfter = indexStats(fixedIndex);

    const fixedAt = checkedAt + 20 * 60 * 1000;
    const routineApplyId = `fixture-${randomBytes(4).toString("hex")}`;
    const fixApplyId = `fixture-${randomBytes(4).toString("hex")}`;
    const manifestFile = (path, preText, backup) => ({
        path,
        pre: sha256(preText),
        // "" for the deleted duplicate: the file is gone
        post: sha256File(path),
        backup,
    });
    const backups = [
        {
            applyId: routineApplyId,
            files: { "files/0": portPre },
            manifest: {
                applyid: routineApplyId,
                kind: "trim",
                title: routine.title,
                createdat: checkedAt,
                files: [manifestFile(portPath, portPre, "files/0")],
            },
        },
        {
            applyId: fixApplyId,
            files: { "files/0": namePre, "files/1": dupPre, "files/2": indexPre },
            manifest: {
                applyid: fixApplyId,
                kind: "fix",
                title: fix.title,
                createdat: fixedAt,
                files: [
                    manifestFile(namePath, namePre, "files/0"),
                    manifestFile(dupPath, dupPre, "files/1"),
                    manifestFile(fixedIndex, indexPre, "files/2"),
                ],
            },
        },
    ];
    const appliedRoutine = {
        ...routine,
        status: "applied",
        applyid: routineApplyId,
        decidedat: checkedAt,
        backupuntil: checkedAt + 30 * DAY_MS,
    };
    const appliedFix = {
        ...fix,
        status: "applied",
        applyid: fixApplyId,
        decidedat: fixedAt,
        backupuntil: fixedAt + 30 * DAY_MS,
    };
    const routineBatch = {
        id: `fixture-batch-${randomBytes(4).toString("hex")}`,
        at: checkedAt,
        changeids: [routine.id],
        skipped: [],
        indexbefore: indexBefore,
        indexafter: indexBefore,
    };
    const fixBatch = {
        id: `fixture-batch-${randomBytes(4).toString("hex")}`,
        kind: "fix",
        at: fixedAt,
        changeids: [fix.id],
        skipped: [],
        indexbefore: indexBefore,
        indexafter: indexAfter,
    };

    const states = {
        [MEMORY_PROJECTS.lint]: project(MEMORY_PROJECTS.lint, lintRepo, {
            ...checked,
            memories: 4,
            sessions: 7,
            folder: lintFolder,
            index: indexStats(lintIndex),
            changes: lintReviews,
        }),
        [MEMORY_PROJECTS.lintGone]: project(MEMORY_PROJECTS.lintGone, goneRepo, {
            ...checked,
            memories: 1,
            sessions: 3,
            folder: goneFolder,
            index: indexStats(join(goneFolder, INDEX)),
            changes: [goneReview],
        }),
        [MEMORY_PROJECTS.fixed]: project(MEMORY_PROJECTS.fixed, fixedRepo, {
            ...checked,
            memories: 3,
            sessions: 6,
            folder: fixedFolder,
            index: indexAfter,
            changes: [appliedRoutine, appliedFix],
            // newest first, as the backend lists them
            batches: [fixBatch, routineBatch],
        }),
    };

    return {
        root,
        written,
        // lintGone's repo is real here, for createproject; the scenario deletes it once the project is registered
        projects: [
            { name: MEMORY_PROJECTS.lint, path: lintRepo },
            { name: MEMORY_PROJECTS.lintGone, path: goneRepo },
            { name: MEMORY_PROJECTS.fixed, path: fixedRepo },
        ],
        states,
        lint: { reviews: lintReviews, index: lintIndex, folder: lintFolder },
        gone: { review: goneReview, repo: goneRepo },
        fixed: {
            routine: appliedRoutine,
            fix: appliedFix,
            routineBatch,
            fixBatch,
            backups,
            // the files Undo of the Fix all brings back, as they were when it read them
            restored: { [namePath]: namePre, [dupPath]: dupPre, [fixedIndex]: indexPre },
            paths: { folder: fixedFolder, name: namePath, dup: dupPath, index: fixedIndex, port: portPath },
        },
    };
}

// writeMemoryStates writes each state to <dataDir>/memhygiene/<FileName>.json and returns the paths.
export function writeMemoryStates(dataDir, states) {
    const out = [];
    for (const [name, state] of Object.entries(states)) {
        const path = memoryStatePath(dataDir, name);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, JSON.stringify(state, null, 2));
        out.push(path);
    }
    return out;
}

// writeMemoryBackups writes each fixture backup where pkg/memhygiene keeps an apply's (backups/<applyid>)
// and returns their apply ids, for the teardown to remove.
export function writeMemoryBackups(dataDir, backups) {
    for (const { applyId, files, manifest } of backups) {
        const dir = memoryBackupDir(dataDir, applyId);
        for (const [rel, text] of Object.entries(files)) {
            mkdirSync(dirname(join(dir, rel)), { recursive: true });
            writeFileSync(join(dir, rel), text);
        }
        writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));
    }
    return backups.map((b) => b.applyId);
}

// settleMemoryStates returns the states with every undecided change kept, so no project has one to review.
export function settleMemoryStates(states, now = Date.now()) {
    const out = {};
    for (const [name, state] of Object.entries(states)) {
        out[name] = {
            ...state,
            changes: state.changes.map((c) =>
                c.status === "applied" || c.status === "kept"
                    ? c
                    : { ...c, status: "kept", conflictfile: "", decidedat: now }
            ),
        };
    }
    return out;
}
