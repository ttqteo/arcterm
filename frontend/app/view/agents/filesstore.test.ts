import { globalStore } from "@/app/store/jotaiStore";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const gitChanges = vi.fn();
const gitAgentEdits = vi.fn();
const resolveCwd = vi.fn();
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        GitChangesCommand: (...a: any[]) => gitChanges(...a),
        GitAgentEditsCommand: (...a: any[]) => gitAgentEdits(...a),
    },
}));
vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("./agentcwdresolve", () => ({ resolveCwd: (...a: any[]) => resolveCwd(...a) }));
const ensureSessionStart = vi.fn();
vi.mock("./agentsessionstore", () => ({ ensureSessionStart: (...a: any[]) => ensureSessionStart(...a) }));

import { scopeKey, type DiffScope } from "./diffscope";
import {
    agentCwdOf,
    consumeFileLink,
    filesErrorAtom,
    filesRefreshFailedAtom,
    filesSelectedPathAtom,
    filesStateAtom,
    linkedPath,
    loadFilesForScope,
    reloadChanges,
    requestFileLink,
    selectFile,
    startChangesPoll,
} from "./filesstore";
import { lineCountsKnown } from "./filesstore";
import { HISTORY_RPC_TIMEOUT_MS } from "./historyquery";

// the change list is asked with the history's budget, above gitinfo's own, not the RPC's 5 s default
const RPC_OPTS = { timeout: HISTORY_RPC_TIMEOUT_MS };

const runScopeVal = (id: string, cwd = "/repo", base = "abc123"): DiffScope => ({
    repo: { origin: { kind: "run", runId: id, cwd, baseCommit: base }, label: `run ${base}` },
    range: { kind: "run", runId: id, baseCommit: base },
});
const agentScopeVal = (id: string): DiffScope => ({
    repo: { origin: { kind: "agent", id }, label: id },
    range: { kind: "session", agentId: id },
});
const projectScopeVal = (name: string, path = "/repo"): DiffScope => ({
    repo: { origin: { kind: "project", name, path }, label: name },
    range: { kind: "working" },
});

afterEach(() => {
    gitChanges.mockReset();
    gitAgentEdits.mockReset();
    resolveCwd.mockReset();
    ensureSessionStart.mockReset();
    globalStore.set(filesStateAtom, null);
    globalStore.set(filesSelectedPathAtom, null);
});

describe("loadFilesForScope, run range", () => {
    it("threads the base commit as ref into GitChanges and records it as the diff anchor", async () => {
        gitChanges.mockResolvedValue({ isrepo: true, branch: "main", statusz: "M  x.ts\0", numstat: "1\t0\tx.ts\n" });

        await loadFilesForScope(runScopeVal("run-1"));
        // let the fire-and-forget selectFile settle
        await new Promise((r) => setTimeout(r, 0));

        expect(gitChanges).toHaveBeenCalledWith({}, { cwd: "/repo", ref: "abc123" }, RPC_OPTS);
        // the anchor the pane diffs against is this ref, so list and pane cannot disagree
        expect(globalStore.get(filesStateAtom)?.ref).toBe("abc123");
    });
});

describe("loadFilesForScope, upstream counts", () => {
    it("carries the upstream and both counts into the state the sync bar reads", async () => {
        gitChanges.mockResolvedValue({
            isrepo: true,
            branch: "main",
            statusz: "M  x.ts\0",
            numstat: "1\t0\tx.ts\n",
            upstream: "origin/main",
            upstreamahead: 2,
            upstreambehind: 1,
        });

        await loadFilesForScope(projectScopeVal("p"));
        await new Promise((r) => setTimeout(r, 0));

        const s = globalStore.get(filesStateAtom);
        expect([s?.upstream, s?.upstreamAhead, s?.upstreamBehind]).toEqual(["origin/main", 2, 1]);
    });

    it("reads a branch with no upstream as empty and 0/0 (the wire omits the zero values)", async () => {
        gitChanges.mockResolvedValue({ isrepo: true, branch: "main", statusz: "M  x.ts\0", numstat: "1\t0\tx.ts\n" });

        await loadFilesForScope(projectScopeVal("p"));
        await new Promise((r) => setTimeout(r, 0));

        const s = globalStore.get(filesStateAtom);
        expect([s?.upstream, s?.upstreamAhead, s?.upstreamBehind]).toEqual(["", 0, 0]);
    });
});

describe("loadFilesForScope, session range", () => {
    it("resolves the session-start ts, sends it as sessionstartts, and records the echoed base as the anchor", async () => {
        resolveCwd.mockResolvedValue("/wt");
        ensureSessionStart.mockResolvedValue(1719000000);
        // backend resolved the session-start commit and echoed it back as `ref`
        gitChanges.mockResolvedValue({
            isrepo: true,
            branch: "feat",
            statusz: "M  y.ts\0",
            numstat: "2\t0\ty.ts\n",
            ref: "base9",
        });

        await loadFilesForScope(agentScopeVal("a1"), { transcriptPath: "/t.jsonl" });
        await new Promise((r) => setTimeout(r, 0));

        expect(gitChanges).toHaveBeenCalledWith({}, { cwd: "/wt", sessionstartts: 1719000000 }, RPC_OPTS);
        // the pane diffs against the SAME base the list did, not "" — else pill/list/diff disagree
        expect(globalStore.get(filesStateAtom)?.ref).toBe("base9");
    });

    it("falls back to a live diff (no base) when the session start can't be resolved", async () => {
        resolveCwd.mockResolvedValue("/wt");
        ensureSessionStart.mockResolvedValue(null);
        gitChanges.mockResolvedValue({
            isrepo: true,
            branch: "main",
            statusz: "M  y.ts\0",
            numstat: "2\t0\ty.ts\n",
            ref: "",
        });

        await loadFilesForScope(agentScopeVal("a2"), { transcriptPath: "/t.jsonl" });
        await new Promise((r) => setTimeout(r, 0));

        expect(gitChanges).toHaveBeenCalledWith({}, { cwd: "/wt" }, RPC_OPTS);
        expect(globalStore.get(filesStateAtom)?.ref).toBe("");
    });
});

describe("loadFilesForScope, working range on an agent", () => {
    // Newly expressible: an agent's own worktree read with no anchor. Reaching this today would mean
    // selecting a registered project, which means clearing the agent.
    it("sends neither ref nor sessionstartts", async () => {
        resolveCwd.mockResolvedValue("/wt");
        gitChanges.mockResolvedValue({
            isrepo: true,
            branch: "main",
            statusz: "M  y.ts\0",
            numstat: "2\t0\ty.ts\n",
            ref: "",
        });

        await loadFilesForScope({ ...agentScopeVal("a3"), range: { kind: "working" } }, { transcriptPath: "/t.jsonl" });
        await new Promise((r) => setTimeout(r, 0));

        expect(gitChanges).toHaveBeenCalledWith({}, { cwd: "/wt" }, RPC_OPTS);
        expect(ensureSessionStart).not.toHaveBeenCalled();
    });
});

describe("reloadChanges", () => {
    it("does not move the selection back to the first file on a refresh", async () => {
        gitChanges.mockResolvedValueOnce({
            isrepo: true,
            branch: "main",
            statusz: "M  a.ts\0M  b.ts\0",
            numstat: "1\t0\ta.ts\n1\t0\tb.ts\n",
        });

        await loadFilesForScope(projectScopeVal("proj"));
        await new Promise((r) => setTimeout(r, 0));
        expect(globalStore.get(filesSelectedPathAtom)).toBe("a.ts");

        // user navigates away from the auto-selected first file
        selectFile("b.ts");
        expect(globalStore.get(filesSelectedPathAtom)).toBe("b.ts");

        gitChanges.mockResolvedValueOnce({
            isrepo: true,
            branch: "main",
            statusz: "M  a.ts\0M  b.ts\0",
            numstat: "2\t0\ta.ts\n1\t0\tb.ts\n",
        });

        await reloadChanges("/repo");
        await new Promise((r) => setTimeout(r, 0));

        expect(globalStore.get(filesSelectedPathAtom)).toBe("b.ts");
    });

    it("leaves the selection in place when the selected file drops out of the change set", async () => {
        gitChanges.mockResolvedValueOnce({
            isrepo: true,
            branch: "main",
            statusz: "M  a.ts\0M  b.ts\0",
            numstat: "1\t0\ta.ts\n1\t0\tb.ts\n",
        });

        await loadFilesForScope(projectScopeVal("proj"));
        await new Promise((r) => setTimeout(r, 0));
        selectFile("b.ts");

        gitChanges.mockResolvedValueOnce({
            isrepo: true,
            branch: "main",
            statusz: "M  a.ts\0",
            numstat: "1\t0\ta.ts\n",
        });

        await reloadChanges("/repo");
        await new Promise((r) => setTimeout(r, 0));

        expect(globalStore.get(filesSelectedPathAtom)).toBe("b.ts");
    });
});

// a landed run is bounded at its own tip: the list stops there, and a later refresh keeps asking for the same bound
describe("loadFilesForScope, a landed run", () => {
    const landedScope = (): DiffScope => ({
        repo: {
            origin: { kind: "run", runId: "run-9", cwd: "/repo", baseCommit: "abc123", headCommit: "c0ffee1" },
            label: "run abc123",
        },
        range: { kind: "run", runId: "run-9", baseCommit: "abc123", headCommit: "c0ffee1" },
    });

    it("sends the tip as end and records it, and a refresh keeps the bound", async () => {
        gitChanges.mockResolvedValue({ isrepo: true, branch: "main", statusz: "M  x.ts\0", numstat: "1\t0\tx.ts\n" });

        await loadFilesForScope(landedScope());
        await new Promise((r) => setTimeout(r, 0));
        expect(gitChanges).toHaveBeenLastCalledWith({}, { cwd: "/repo", ref: "abc123", end: "c0ffee1" }, RPC_OPTS);
        expect(globalStore.get(filesStateAtom)?.end).toBe("c0ffee1");

        await reloadChanges("/repo");
        expect(gitChanges).toHaveBeenLastCalledWith({}, { cwd: "/repo", ref: "abc123", end: "c0ffee1" }, RPC_OPTS);
    });

    it("sends no end for an unbounded run", async () => {
        gitChanges.mockResolvedValue({ isrepo: true, branch: "main", statusz: "", numstat: "" });
        await loadFilesForScope(runScopeVal("run-1"));
        expect(gitChanges).toHaveBeenLastCalledWith({}, { cwd: "/repo", ref: "abc123" }, RPC_OPTS);
        expect(globalStore.get(filesStateAtom)).not.toHaveProperty("end");
    });
});

// one failed poll tick must not wipe the working-tree row; only a scope's first read takes over the surface
describe("a failed refresh", () => {
    it("keeps the last good read on screen and flags that it is stale", async () => {
        gitChanges.mockResolvedValueOnce({ isrepo: true, branch: "main", statusz: "M  a.ts\0", numstat: "1\t0\ta.ts\n" });
        await loadFilesForScope(projectScopeVal("proj"));
        const good = globalStore.get(filesStateAtom);
        expect(good?.changes?.files).toHaveLength(1);

        gitChanges.mockRejectedValueOnce(new Error("git timed out"));
        await reloadChanges("/repo");

        expect(globalStore.get(filesStateAtom)).toBe(good);
        expect(globalStore.get(filesErrorAtom)).toBe(false);
        expect(globalStore.get(filesRefreshFailedAtom)).toBe(true);

        gitChanges.mockResolvedValueOnce({ isrepo: true, branch: "main", statusz: "M  a.ts\0", numstat: "2\t0\ta.ts\n" });
        await reloadChanges("/repo");
        expect(globalStore.get(filesRefreshFailedAtom)).toBe(false);
    });

    it("takes over the surface when the first read of a scope fails", async () => {
        gitChanges.mockRejectedValueOnce(new Error("not readable"));
        await loadFilesForScope(projectScopeVal("proj"));
        expect(globalStore.get(filesErrorAtom)).toBe(true);
        expect(globalStore.get(filesRefreshFailedAtom)).toBe(false);
        expect(globalStore.get(filesStateAtom)).toMatchObject({ cwd: "/repo", isRepo: false, changes: null });
    });
});

describe("an agent's remembered folder", () => {
    it("is kept once the agent's scope resolves, so an ended agent can still point at its changes", async () => {
        resolveCwd.mockResolvedValue("/work/agent-tree");
        ensureSessionStart.mockResolvedValue(null);
        gitChanges.mockResolvedValue({ isrepo: true, branch: "main", statusz: "", numstat: "" });
        expect(agentCwdOf("ended-1")).toBeUndefined();
        await loadFilesForScope(agentScopeVal("ended-1"), { transcriptPath: "/t.jsonl" });
        expect(agentCwdOf("ended-1")).toBe("/work/agent-tree");
    });
});

/** a document stand-in whose visibility a case sets, firing visibilitychange as a browser would */
function visibilityDoc() {
    const listeners = new Set<() => void>();
    const doc = {
        visibilityState: "visible" as DocumentVisibilityState,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
        set(state: DocumentVisibilityState) {
            doc.visibilityState = state;
            listeners.forEach((fn) => fn());
        },
    };
    return doc;
}

describe("startChangesPoll", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("re-fetches changes for the active cwd on every tick", async () => {
        gitChanges.mockResolvedValue({ isrepo: true, branch: "main", statusz: "", numstat: "" });
        await loadFilesForScope(projectScopeVal("proj"));
        gitChanges.mockClear();

        const stop = startChangesPoll(1_000);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(gitChanges).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(gitChanges).toHaveBeenCalledTimes(2);

        stop();
    });

    it("stops ticking once stopped", async () => {
        gitChanges.mockResolvedValue({ isrepo: true, branch: "main", statusz: "", numstat: "" });
        await loadFilesForScope(projectScopeVal("proj"));
        gitChanges.mockClear();

        const stop = startChangesPoll(1_000);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(gitChanges).toHaveBeenCalledTimes(1);

        stop();
        await vi.advanceTimersByTimeAsync(5_000);
        expect(gitChanges).toHaveBeenCalledTimes(1);
    });

    it("reads no git while the window is hidden, and reads once it shows again", async () => {
        gitChanges.mockResolvedValue({ isrepo: true, branch: "main", statusz: "", numstat: "" });
        await loadFilesForScope(projectScopeVal("proj"));
        gitChanges.mockClear();
        const doc = visibilityDoc();

        const stop = startChangesPoll(10_000, doc as unknown as Document);
        doc.set("hidden");
        // ten minutes minimized: 60 ticks before
        await vi.advanceTimersByTimeAsync(10 * 60_000);
        expect(gitChanges).not.toHaveBeenCalled();

        doc.set("visible");
        await vi.advanceTimersByTimeAsync(0);
        expect(gitChanges).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(10_000);
        expect(gitChanges).toHaveBeenCalledTimes(2);
        stop();
    });

    it("is a harmless no-op tick before anything has loaded", async () => {
        const stop = startChangesPoll(1_000);
        await vi.advanceTimersByTimeAsync(1_000);
        expect(gitChanges).not.toHaveBeenCalled();
        stop();
    });
});

describe("scoped file deep link", () => {
    const AVAILABLE = ["docs/open-issues.md", "pkg/jarvis/evidence.go"];

    it("hands the requested path to the scope that asked for it", () => {
        requestFileLink(scopeKey(runScopeVal("r1")), "pkg/jarvis/evidence.go");
        expect(consumeFileLink(scopeKey(runScopeVal("r1")), AVAILABLE)).toBe("pkg/jarvis/evidence.go");
    });

    // the agent details rail used to have its own mechanism, which wrote an atom no pane renders —
    // clicking the third file there opened the surface on the scope's first file instead
    it("works for an agent scope, not only a run", () => {
        requestFileLink(scopeKey(agentScopeVal("a1")), "pkg/jarvis/evidence.go");
        expect(consumeFileLink(scopeKey(agentScopeVal("a1")), AVAILABLE)).toBe("pkg/jarvis/evidence.go");
    });

    it("is one-shot, so returning to the Diff surface keeps the user's later selection", () => {
        requestFileLink(scopeKey(runScopeVal("r1")), "pkg/jarvis/evidence.go");
        expect(consumeFileLink(scopeKey(runScopeVal("r1")), AVAILABLE)).toBe("pkg/jarvis/evidence.go");
        expect(consumeFileLink(scopeKey(runScopeVal("r1")), AVAILABLE)).toBeUndefined();
    });

    it("does not leak one scope's request into another scope's load", () => {
        requestFileLink(scopeKey(runScopeVal("r1")), "pkg/jarvis/evidence.go");
        expect(consumeFileLink(scopeKey(runScopeVal("r2")), AVAILABLE)).toBeUndefined();
        // still pending for the scope that asked
        expect(consumeFileLink(scopeKey(runScopeVal("r1")), AVAILABLE)).toBe("pkg/jarvis/evidence.go");
    });

    // an agent id and a run id could collide as bare strings; the origin prefix is what keeps them apart
    it("does not confuse an agent with a run or project of the same id", () => {
        const agentX: DiffScope = {
            repo: { origin: { kind: "agent", id: "x" }, label: "x" },
            range: { kind: "working" },
        };
        const runX: DiffScope = {
            repo: { origin: { kind: "run", runId: "x", cwd: "/x", baseCommit: "" }, label: "x" },
            range: { kind: "working" },
        };
        const projectX = projectScopeVal("x", "/x");
        requestFileLink(scopeKey(agentX), "pkg/jarvis/evidence.go");
        expect(consumeFileLink(scopeKey(runX), AVAILABLE)).toBeUndefined();
        expect(consumeFileLink(scopeKey(projectX), AVAILABLE)).toBeUndefined();
        expect(consumeFileLink(scopeKey(agentX), AVAILABLE)).toBe("pkg/jarvis/evidence.go");
    });

    it("survives a load whose change set is not in yet, so the next load can honour it", () => {
        // the Diff surface fires one history read per mount against the state captured in that render,
        // which on a remount is still the outgoing scope's — an empty/foreign set must not eat the link
        requestFileLink(scopeKey(runScopeVal("r1")), "pkg/jarvis/evidence.go");
        expect(consumeFileLink(scopeKey(runScopeVal("r1")), [])).toBeUndefined();
        expect(consumeFileLink(scopeKey(runScopeVal("r1")), ["some/other/file.ts"])).toBeUndefined();
        expect(consumeFileLink(scopeKey(runScopeVal("r1")), AVAILABLE)).toBe("pkg/jarvis/evidence.go");
    });

    it("has nothing pending when no link was followed", () => {
        expect(consumeFileLink(scopeKey(runScopeVal("r-none")), AVAILABLE)).toBeUndefined();
    });

    it("an absent scope claims nothing", () => {
        requestFileLink(scopeKey(agentScopeVal("a1")), "pkg/jarvis/evidence.go");
        expect(consumeFileLink("", AVAILABLE)).toBeUndefined();
    });
    // Chat's card of a turn's files links the absolute path the agent's Edit named
    it("an absolute path claims the listed path it ends in", () => {
        requestFileLink(scopeKey(agentScopeVal("a1")), "D:\\repo\\pkg\\jarvis\\evidence.go");
        expect(consumeFileLink(scopeKey(agentScopeVal("a1")), AVAILABLE)).toBe("pkg/jarvis/evidence.go");
        expect(linkedPath("/repo/docs/open-issues.md", AVAILABLE)).toBe("docs/open-issues.md");
        expect(linkedPath("/repo/xdocs/open-issues.md", AVAILABLE)).toBeUndefined();
        expect(linkedPath("/repo/a/b.ts", ["b.ts", "a/b.ts"])).toBe("a/b.ts");
    });
});

describe("a working tree whose line counts git could not read", () => {
    const listed = { isrepo: true, branch: "main", statusz: " M src/old.py\0", numstat: "" };
    const numstaterror = "git diff --numstat --relative HEAD: exit status 128: fatal: cannot hash src/old.py";

    it("keeps the change list and carries the numstat failure beside it, not as a failed read", async () => {
        gitChanges.mockResolvedValue({ ...listed, numstaterror });
        await loadFilesForScope(projectScopeVal("proj"));

        const state = globalStore.get(filesStateAtom);
        expect(state?.changes?.files.map((f) => f.path)).toEqual(["src/old.py"]);
        expect(state?.numstatError).toBe(numstaterror);
        expect(globalStore.get(filesErrorAtom)).toBe(false);
        expect(globalStore.get(filesRefreshFailedAtom)).toBe(false);

        gitChanges.mockResolvedValue(listed);
        await reloadChanges("/repo");
        expect(globalStore.get(filesStateAtom)?.numstatError).toBeUndefined();
    });

    it("hides the counts only while the working tree is shown and its numstat failed", async () => {
        gitChanges.mockResolvedValue({ ...listed, numstaterror });
        await loadFilesForScope(projectScopeVal("proj"));
        const failed = globalStore.get(filesStateAtom);
        expect(lineCountsKnown(failed, true)).toBe(false);
        // a commit or a comparison is counted by its own read
        expect(lineCountsKnown(failed, false)).toBe(true);
        expect(lineCountsKnown(null, true)).toBe(true);

        gitChanges.mockResolvedValue(listed);
        await reloadChanges("/repo");
        expect(lineCountsKnown(globalStore.get(filesStateAtom), true)).toBe(true);
    });
});

// The agent's own edits: the backend rebuilds two synthetic commits B and H from its transcript, and the list is the
// bounded read between them, the same one a landed run uses.
describe("the Agent's edits range", () => {
    const editsScope: DiffScope = {
        repo: { origin: { kind: "agent", id: "a1" }, label: "a1" },
        range: { kind: "edits", agentId: "a1" },
    };
    const reply = {
        base: "b0b0b0b",
        end: "e0e0e0e",
        files: [
            { path: "new.ts" },
            { path: "src/old.ts", flag: "approximate" },
            { path: "src/raced.ts", flag: "outside" },
        ],
        bashcalls: 1,
    };
    const listed = {
        isrepo: true,
        branch: "feat",
        statusz: "A  new.ts\0M  src/old.ts\0M  src/raced.ts\0",
        numstat: "3\t0\tnew.ts\n1\t1\tsrc/old.ts\n2\t0\tsrc/raced.ts\n",
        head: "h1",
    };

    beforeEach(() => resolveCwd.mockResolvedValue("/wt"));

    it("asks the backend for B and H, then reads the list between them", async () => {
        gitAgentEdits.mockResolvedValue(reply);
        gitChanges.mockResolvedValue(listed);

        await loadFilesForScope(editsScope, { transcriptPath: "/t.jsonl" });
        await new Promise((r) => setTimeout(r, 0));

        expect(gitAgentEdits).toHaveBeenCalledWith(
            {},
            { cwd: "/wt", transcriptpath: "/t.jsonl" },
            { timeout: HISTORY_RPC_TIMEOUT_MS }
        );
        expect(gitChanges).toHaveBeenCalledWith({}, { cwd: "/wt", ref: "b0b0b0b", end: "e0e0e0e" }, RPC_OPTS);
        expect(ensureSessionStart).not.toHaveBeenCalled();
        const st = globalStore.get(filesStateAtom);
        // the pane diffs the same two commits the list did
        expect(st?.ref).toBe("b0b0b0b");
        expect(st?.end).toBe("e0e0e0e");
        expect(st?.changes?.files.map((f) => f.path)).toEqual(["new.ts", "src/old.ts", "src/raced.ts"]);
        // an unflagged file is absent from the flags
        expect(st?.edits).toEqual({
            flags: { "src/old.ts": "approximate", "src/raced.ts": "outside" },
            bashcalls: 1,
            reason: "",
        });
    });

    it("lists no files, but keeps the folder's branch and repository, when there is no base", async () => {
        gitAgentEdits.mockResolvedValue({ base: "", end: "", files: [], bashcalls: 0, reason: "no edits yet" });
        // the plain read the empty base degrades to would return the whole working tree
        gitChanges.mockResolvedValue(listed);

        await loadFilesForScope(editsScope, { transcriptPath: "/t.jsonl" });
        await new Promise((r) => setTimeout(r, 0));

        const st = globalStore.get(filesStateAtom);
        expect(st?.changes?.files).toEqual([]);
        expect(st).toMatchObject({ cwd: "/wt", branch: "feat", isRepo: true, ref: "" });
        expect(st?.end).toBeUndefined();
        expect(st?.edits).toEqual({ flags: {}, bashcalls: 0, reason: "no edits yet" });
        expect(globalStore.get(filesSelectedPathAtom)).toBeNull();
    });

    it("keeps a folder that is not a repository as one", async () => {
        gitAgentEdits.mockResolvedValue({ base: "", end: "", files: [], bashcalls: 0, reason: "not a git repository" });
        gitChanges.mockResolvedValue({ isrepo: false, branch: "" });

        await loadFilesForScope(editsScope, { transcriptPath: "/t.jsonl" });

        expect(globalStore.get(filesStateAtom)).toMatchObject({ isRepo: false, changes: null });
    });

    it("re-asks the backend on a poll tick, so a grown transcript reaches the list", async () => {
        gitAgentEdits.mockResolvedValue(reply);
        gitChanges.mockResolvedValue(listed);
        await loadFilesForScope(editsScope, { transcriptPath: "/t.jsonl" });
        gitAgentEdits.mockClear();
        gitChanges.mockClear();
        gitAgentEdits.mockResolvedValue({ ...reply, base: "b1", end: "e1", bashcalls: 2 });

        await reloadChanges("/wt");

        expect(gitAgentEdits).toHaveBeenCalledWith(
            {},
            { cwd: "/wt", transcriptpath: "/t.jsonl" },
            { timeout: HISTORY_RPC_TIMEOUT_MS }
        );
        expect(gitChanges).toHaveBeenCalledWith({}, { cwd: "/wt", ref: "b1", end: "e1" }, RPC_OPTS);
        expect(globalStore.get(filesStateAtom)?.edits?.bashcalls).toBe(2);
        expect(globalStore.get(filesStateAtom)?.ref).toBe("b1");
    });

    it("keeps the last good read when a poll tick cannot rebuild the edits", async () => {
        gitAgentEdits.mockResolvedValue(reply);
        gitChanges.mockResolvedValue(listed);
        await loadFilesForScope(editsScope, { transcriptPath: "/t.jsonl" });
        const good = globalStore.get(filesStateAtom);

        gitAgentEdits.mockRejectedValue(new Error("EC-TIME"));
        await reloadChanges("/wt");

        expect(globalStore.get(filesStateAtom)).toBe(good);
        expect(globalStore.get(filesRefreshFailedAtom)).toBe(true);
        expect(globalStore.get(filesErrorAtom)).toBe(false);
    });

    it("flags the first load as failed when the backend cannot rebuild the edits", async () => {
        gitAgentEdits.mockRejectedValue(new Error("EC-TIME"));

        await loadFilesForScope(editsScope, { transcriptPath: "/t.jsonl" });

        expect(gitChanges).not.toHaveBeenCalled();
        expect(globalStore.get(filesErrorAtom)).toBe(true);
    });

    it("carries no edits facts, and asks nothing of the backend, on any other range", async () => {
        gitChanges.mockResolvedValue(listed);
        await loadFilesForScope(projectScopeVal("p"));
        expect(globalStore.get(filesStateAtom)?.edits).toBeUndefined();

        // a later poll of a non-edits scope must not re-ask either, whatever scope was loaded before
        await reloadChanges("/repo");
        expect(gitAgentEdits).not.toHaveBeenCalled();
    });
});
