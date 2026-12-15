import { globalStore } from "@/app/store/jotaiStore";
import { afterEach, describe, expect, it } from "vitest";
import { pairKey, parseStoredComments, type CommentStore } from "./diffcomments";
import { pairRefsFor, type DiffSelection } from "./diffcontent";
import { rangeChoiceAtom, setRangeChoice } from "./diffrangechoice";
import { defaultRangeFor } from "./diffscope";
import {
    commitParent,
    EMPTY_TREE,
    sessionRangeFor,
    viewPairRefs,
    viewReviewSubject,
    viewSource,
    type RailChangesView,
} from "./railchangesview";
import { reviewSubjectFor } from "./reviewmarks";

const CWD = "/repo/wt";

const session = (over: Partial<Extract<RailChangesView, { kind: "session" }>> = {}): RailChangesView => ({
    kind: "session",
    cwd: CWD,
    ref: "aaa111",
    end: "bbb222",
    range: { kind: "edits", agentId: "a1" },
    ...over,
});
const branch: RailChangesView = { kind: "branch", cwd: CWD, mergeBase: "mb0000", base: "main", branch: "feat/x" };
const commit = (over: Partial<Extract<RailChangesView, { kind: "commit" }>> = {}): RailChangesView => ({
    kind: "commit",
    cwd: CWD,
    sha: "c0ffee",
    parent: "p4r3nt",
    ...over,
});

afterEach(() => {
    globalStore.set(rangeChoiceAtom, {});
});

describe("commitParent", () => {
    it("is the first parent, the empty tree for a root commit", () => {
        expect(commitParent({ parents: ["p1", "p2"] })).toBe("p1");
        expect(commitParent({ parents: [] })).toBe(EMPTY_TREE);
        expect(commitParent({})).toBe(EMPTY_TREE);
    });

    it("EMPTY_TREE is git's empty tree", () => {
        expect(EMPTY_TREE).toBe("4b825dc642cb6eb9a060e54bf8d69288fbee4904");
    });
});

describe("viewSource", () => {
    it("reads the session ref..end, the branch merge base to the tree, a commit against its parent", () => {
        expect(viewSource(session())).toEqual({ cwd: CWD, ref: "aaa111", end: "bbb222" });
        expect(viewSource(session({ ref: "", end: "" }))).toEqual({ cwd: CWD, ref: "", end: "" });
        expect(viewSource(branch)).toEqual({ cwd: CWD, ref: "mb0000", end: "" });
        expect(viewSource(commit())).toEqual({ cwd: CWD, ref: "p4r3nt", end: "c0ffee" });
    });

    it("reads a root commit against the empty tree", () => {
        const root = commit({ parent: commitParent({ parents: [] }) });
        expect(viewSource(root)).toEqual({ cwd: CWD, ref: EMPTY_TREE, end: "c0ffee" });
    });
});

describe("sessionRangeFor", () => {
    it("is a Claude agent's edits, and any other runtime's session", () => {
        expect(sessionRangeFor("a1", "claude")).toEqual({ kind: "edits", agentId: "a1" });
        expect(sessionRangeFor("a1", undefined)).toEqual({ kind: "edits", agentId: "a1" });
        expect(sessionRangeFor("a1", "pi")).toEqual({ kind: "session", agentId: "a1" });
    });

    it("ignores the Diff surface's per-agent range choice", () => {
        setRangeChoice("a1", "session");
        expect(sessionRangeFor("a1", "claude")).toEqual({ kind: "edits", agentId: "a1" });
        expect(defaultRangeFor({ kind: "agent", id: "a1", runtime: "claude" }, "session")).toEqual({
            kind: "session",
            agentId: "a1",
        });
    });
});

describe("viewReviewSubject", () => {
    it("is edits:<id> for a Claude agent even with the Diff surface's choice set to session", () => {
        setRangeChoice("a1", "session");
        const v = session({ range: sessionRangeFor("a1", "claude") });
        expect(viewReviewSubject(v)).toBe(`${CWD}|edits:a1`);
    });

    it("is session:<id> for a pi agent", () => {
        const v = session({ range: sessionRangeFor("a1", "pi") });
        expect(viewReviewSubject(v)).toBe(`${CWD}|session:a1`);
    });

    it("shares the Diff surface's subject for the same range, and for a commit", () => {
        const range = sessionRangeFor("a1", "claude");
        expect(viewReviewSubject(session({ range }))).toBe(reviewSubjectFor(CWD, range, null));
        expect(viewReviewSubject(commit())).toBe(reviewSubjectFor(CWD, range, "c0ffee"));
        expect(viewReviewSubject(commit())).toBe(`${CWD}|commit:c0ffee`);
    });

    it("keeps the branch's tree view apart from every range key", () => {
        const subject = viewReviewSubject(branch);
        expect(subject).toBe(`${CWD}|branchtree:main..feat/x`);
        expect(subject).not.toBe(viewReviewSubject(session()));
    });

    it("keeps a commit's ticks apart from the whole range's", () => {
        expect(viewReviewSubject(commit({ sha: "aaa" }))).not.toBe(viewReviewSubject(commit({ sha: "bbb" })));
        expect(viewReviewSubject(commit())).not.toBe(viewReviewSubject(session()));
    });
});

describe("viewPairRefs", () => {
    it("session refs equal pairRefsFor's for the same worktree selection", () => {
        const sel: DiffSelection = { kind: "worktree", anchorRef: "aaa111", end: "bbb222" };
        expect(viewPairRefs(session(), {})).toEqual(pairRefsFor(sel));
        expect(pairKey(viewPairRefs(session(), {}))).toBe(pairKey(pairRefsFor(sel)));
        const tree: DiffSelection = { kind: "worktree", anchorRef: "aaa111", end: "" };
        expect(viewPairRefs(session({ end: "" }), {})).toEqual(pairRefsFor(tree));
        expect(viewPairRefs(session({ end: "" }), {}).modified).toEqual({ kind: "worktree" });
    });

    it("session with no base reads HEAD, as pairRefsFor does", () => {
        const refs = viewPairRefs(session({ ref: "", end: "" }), {});
        expect(refs).toEqual({ original: { kind: "ref", ref: "HEAD" }, modified: { kind: "worktree" } });
    });

    it("a commit is the Diff surface's commit pair, sha^..sha", () => {
        expect(viewPairRefs(commit(), {})).toEqual(pairRefsFor({ kind: "commit", hash: "c0ffee" }));
        expect(viewPairRefs(commit(), {})).toEqual({
            original: { kind: "ref", ref: "c0ffee^" },
            modified: { kind: "ref", ref: "c0ffee" },
        });
    });

    it("a root commit keeps the Diff surface's pair too (its sha^ simply misses)", () => {
        const root = commit({ parent: EMPTY_TREE });
        expect(viewPairRefs(root, {})).toEqual(pairRefsFor({ kind: "commit", hash: "c0ffee" }));
    });

    it("a branch is the merge base against the tree, tagged as the branch's", () => {
        expect(viewPairRefs(branch, {})).toEqual({
            original: { kind: "ref", ref: "mb0000", branchBase: true },
            modified: { kind: "worktree" },
        });
    });

    it("a rename's original side names the old path in every view", () => {
        const change = { from: "src/old.ts" };
        expect(viewPairRefs(session(), change).original).toEqual({ kind: "ref", ref: "aaa111", path: "src/old.ts" });
        expect(viewPairRefs(commit(), change).original).toEqual({ kind: "ref", ref: "c0ffee^", path: "src/old.ts" });
        expect(viewPairRefs(branch, change).original).toEqual({
            kind: "ref",
            ref: "mb0000",
            path: "src/old.ts",
            branchBase: true,
        });
        expect(viewPairRefs(session(), change)).toEqual(
            pairRefsFor({ kind: "worktree", anchorRef: "aaa111", end: "bbb222" }, "src/old.ts")
        );
    });

    it("a branch rename's refs keep their pairKey through a stored round trip", () => {
        const refs = viewPairRefs(branch, { from: "src/old.ts" });
        const stored: CommentStore = {
            "agent:a1": {
                source: { key: "agent:a1", kind: "agent", label: "loom", cwd: CWD, agentId: "a1" },
                at: 1,
                comments: [
                    {
                        id: "c1",
                        path: "src/new.ts",
                        side: "modified",
                        start: 1,
                        end: 1,
                        quote: ["x"],
                        refs,
                        note: "n",
                        at: 1,
                    },
                ],
            },
        };
        const back = parseStoredComments(JSON.stringify(stored))["agent:a1"].comments[0].refs;
        expect(pairKey(back)).toBe(pairKey(refs));
        expect(back.original).toEqual({ kind: "ref", ref: "mb0000", path: "src/old.ts", branchBase: true });
    });

    it("a branch's refs without a rename keep their pairKey through a stored round trip", () => {
        const refs = viewPairRefs(branch, {});
        const stored: CommentStore = {
            "agent:a1": {
                source: { key: "agent:a1", kind: "agent", label: "loom", cwd: CWD, agentId: "a1" },
                at: 1,
                comments: [
                    {
                        id: "c1",
                        path: "a.ts",
                        side: "modified",
                        start: 1,
                        end: 1,
                        quote: ["x"],
                        refs,
                        note: "n",
                        at: 1,
                    },
                ],
            },
        };
        const back = parseStoredComments(JSON.stringify(stored))["agent:a1"].comments[0].refs;
        expect(pairKey(back)).toBe(pairKey(refs));
    });
});
