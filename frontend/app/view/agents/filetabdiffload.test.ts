import { RpcApi } from "@/app/store/wshclientapi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_DIFF_BYTES } from "./diffcontentstore";
import { inGitTree, loadDiffBase, shownDiff, type LoadedText } from "./filetabdiffload";

vi.mock("@/app/store/wshrpcutil", () => ({ TabRpcClient: {} }));
vi.mock("@/app/store/wshclientapi", () => ({
    RpcApi: {
        GitFileAtRefCommand: vi.fn(),
    },
}));

beforeEach(() => {
    vi.resetAllMocks();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("inGitTree", () => {
    it("asks once, for the file at HEAD with a one byte cap, and is true in a repository", async () => {
        vi.mocked(RpcApi.GitFileAtRefCommand).mockResolvedValue({ content: "", toolarge: true, isrepo: true });
        expect(await inGitTree("/repo", "src/a.ts")).toBe(true);
        expect(RpcApi.GitFileAtRefCommand).toHaveBeenCalledTimes(1);
        expect(RpcApi.GitFileAtRefCommand).toHaveBeenCalledWith(expect.anything(), {
            cwd: "/repo",
            ref: "HEAD",
            path: "src/a.ts",
            maxbytes: 1,
        });
    });

    it("is true for an untracked file in a repository: the answer says so, not the blob", async () => {
        vi.mocked(RpcApi.GitFileAtRefCommand).mockResolvedValue({ content: "", missing: true, isrepo: true });
        expect(await inGitTree("/repo", "new.ts")).toBe(true);
    });

    it("is false in a folder outside git", async () => {
        vi.mocked(RpcApi.GitFileAtRefCommand).mockResolvedValue({ content: "", isrepo: false });
        expect(await inGitTree("/tmp/loose", "./notes.md")).toBe(false);
    });

    it("is false, and logged, when the call fails", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.mocked(RpcApi.GitFileAtRefCommand).mockRejectedValue(new Error("wavesrv gone"));
        expect(await inGitTree("/repo", "a.ts")).toBe(false);
        expect(warn).toHaveBeenCalledTimes(1);
        expect(String(warn.mock.calls[0].join(" "))).toContain("wavesrv gone");
    });
});

type Read = { cwd: string; ref: string; path: string; maxbytes?: number; lastchange?: boolean };
type Reply = Awaited<ReturnType<typeof RpcApi.GitFileAtRefCommand>>;

// answers a read by its ref (and the last-change read by its own key), so a test says what each ref holds
function repoAnswers(byRef: Record<string, Partial<Reply>>, lastChange?: Partial<Reply>) {
    vi.mocked(RpcApi.GitFileAtRefCommand).mockImplementation(async (_c, data: Read) => {
        const answer = data.lastchange ? (lastChange ?? { content: "" }) : (byRef[data.ref] ?? { content: "" });
        return { content: "", isrepo: true, ...answer } as Reply;
    });
}
const reads = () => vi.mocked(RpcApi.GitFileAtRefCommand).mock.calls.map((c) => c[1] as Read);

describe("loadDiffBase", () => {
    const where = { cwd: "/repo", rel: "src/a.ts" };

    it("reads the file at HEAD for no base, and the text is the committed side", async () => {
        repoAnswers({ HEAD: { content: "old\n" } });
        const r = await loadDiffBase({ ...where, base: "", modified: "new\n" });
        expect(r).toEqual({ kind: "text", text: "old\n" });
        expect(reads()).toEqual([{ cwd: "/repo", ref: "HEAD", path: "src/a.ts", maxbytes: MAX_DIFF_BYTES }]);
    });

    it("reads the base commit when it is named", async () => {
        repoAnswers({ abc1234: { content: "at base\n" } });
        const r = await loadDiffBase({ ...where, base: "abc1234", modified: "now\n" });
        expect(r).toEqual({ kind: "text", text: "at base\n" });
        expect(reads()[0].ref).toBe("abc1234");
    });

    it("reads a range: the base side and the end commit's copy, which stands in for the working copy", async () => {
        repoAnswers({ aaa: { content: "before\n" }, bbb: { content: "after\n" } });
        const r = await loadDiffBase({ ...where, base: "aaa", end: "bbb", modified: "later\n" });
        expect(r).toEqual({ kind: "text", text: "before\n", end: "after\n" });
        expect(
            reads()
                .map((x) => x.ref)
                .sort()
        ).toEqual(["aaa", "bbb"]);
        // a range never reads the newest commit's change, even when its ends match
        expect(reads().some((x) => x.lastchange)).toBe(false);
    });

    it("reads a file the range's end deleted as an empty end: everything in it is gone", async () => {
        repoAnswers({ aaa: { content: "gone\n" }, bbb: { content: "", missing: true } });
        const r = await loadDiffBase({ ...where, base: "aaa", end: "bbb", modified: "" });
        expect(r).toEqual({ kind: "text", text: "gone\n", end: "" });
    });

    it("reads a file missing at the base as an empty base: everything in it is new", async () => {
        repoAnswers({ HEAD: { content: "", missing: true } });
        const r = await loadDiffBase({ ...where, base: "", modified: "brand new\n" });
        expect(r).toEqual({ kind: "text", text: "" });
        // it differs from the working copy: no newest commit to look for
        expect(reads().some((x) => x.lastchange)).toBe(false);
    });

    it("refuses a binary base", async () => {
        repoAnswers({ HEAD: { content: "", binary: true } });
        expect(await loadDiffBase({ ...where, base: "", modified: "x" })).toEqual({
            kind: "none",
            message: "The committed copy is a binary file.",
        });
    });

    it("refuses a base larger than 2 MB", async () => {
        repoAnswers({ HEAD: { content: "", toolarge: true } });
        expect(await loadDiffBase({ ...where, base: "", modified: "x" })).toEqual({
            kind: "none",
            message: "The committed copy is larger than 2 MB.",
        });
    });

    it("refuses an end commit's copy that is binary or too large, and says it is the agent's", async () => {
        repoAnswers({ aaa: { content: "x" }, bbb: { content: "", binary: true } });
        expect(await loadDiffBase({ ...where, base: "aaa", end: "bbb", modified: "x" })).toEqual({
            kind: "none",
            message: "The agent's copy is a binary file.",
        });
        repoAnswers({ aaa: { content: "x" }, bbb: { content: "", toolarge: true } });
        expect(await loadDiffBase({ ...where, base: "aaa", end: "bbb", modified: "x" })).toEqual({
            kind: "none",
            message: "The agent's copy is larger than 2 MB.",
        });
    });

    it("shows the newest commit's change when the file matches HEAD", async () => {
        repoAnswers(
            { HEAD: { content: "v2\n" } },
            { content: "v1\n", commit: "0123456789abcdef", subject: "make it v2" }
        );
        const r = await loadDiffBase({ ...where, base: "", modified: "v2\n" });
        expect(r).toEqual({
            kind: "text",
            text: "v1\n",
            commit: { hash: "0123456789abcdef", subject: "make it v2", head: "v2\n" },
        });
        const last = reads().find((x) => x.lastchange);
        expect(last).toEqual({
            cwd: "/repo",
            ref: "HEAD",
            path: "src/a.ts",
            maxbytes: MAX_DIFF_BYTES,
            lastchange: true,
        });
    });

    it("takes a working copy that differs from HEAD only in line endings as matching it", async () => {
        // core.autocrlf: git keeps the blob in LF and calls the file clean, while a CRLF line on disk makes the texts
        // differ; read as a change, the diff was one Monaco draws as nothing, unfolded and at the top
        repoAnswers({ HEAD: { content: "v2\nend\n" } }, { content: "v1\n", commit: "abc", subject: "make it v2" });
        const r = await loadDiffBase({ ...where, base: "", modified: "v2\r\nend\r\n" });
        expect(r).toMatchObject({ kind: "text", text: "v1\n", commit: { hash: "abc", subject: "make it v2" } });
    });

    it("looks for the newest commit's change for HEAD named as the base, too", async () => {
        repoAnswers({ HEAD: { content: "same\n" } }, { content: "", commit: "abc", subject: "add it" });
        const r = await loadDiffBase({ ...where, base: "HEAD", modified: "same\n" });
        expect(r).toMatchObject({ kind: "text", commit: { hash: "abc", subject: "add it", head: "same\n" } });
    });

    it("keeps the matching file as it is when no commit ever changed it (an untracked empty file)", async () => {
        repoAnswers({ HEAD: { content: "", missing: true } }, { content: "" });
        expect(await loadDiffBase({ ...where, base: "", modified: "" })).toEqual({ kind: "text", text: "" });
    });

    it("keeps the matching file as it is when the newest commit's copy is binary or too large", async () => {
        repoAnswers({ HEAD: { content: "x" } }, { content: "", commit: "abc", binary: true });
        expect(await loadDiffBase({ ...where, base: "", modified: "x" })).toEqual({ kind: "text", text: "x" });
        repoAnswers({ HEAD: { content: "x" } }, { content: "", commit: "abc", toolarge: true });
        expect(await loadDiffBase({ ...where, base: "", modified: "x" })).toEqual({ kind: "text", text: "x" });
    });

    it("does not look for the newest commit against a commit that is not HEAD", async () => {
        repoAnswers({ abc1234: { content: "x" } });
        const r = await loadDiffBase({ ...where, base: "abc1234", modified: "x" });
        expect(r).toEqual({ kind: "text", text: "x" });
        expect(reads().some((x) => x.lastchange)).toBe(false);
    });

    it("answers a failed read as the reason, and a thrown string as it is", async () => {
        vi.mocked(RpcApi.GitFileAtRefCommand).mockRejectedValue(new Error("wavesrv gone"));
        expect(await loadDiffBase({ ...where, base: "", modified: "x" })).toEqual({
            kind: "none",
            message: "wavesrv gone",
        });
        vi.mocked(RpcApi.GitFileAtRefCommand).mockRejectedValue("timeout");
        expect(await loadDiffBase({ ...where, base: "", modified: "x" })).toEqual({
            kind: "none",
            message: "timeout",
        });
    });

    it("answers a failed newest-commit read as the reason too", async () => {
        vi.mocked(RpcApi.GitFileAtRefCommand).mockImplementation(async (_c, data: Read) => {
            if (data.lastchange) {
                throw new Error("log failed");
            }
            return { content: "x", isrepo: true } as Reply;
        });
        expect(await loadDiffBase({ ...where, base: "", modified: "x" })).toEqual({
            kind: "none",
            message: "log failed",
        });
    });
});

describe("shownDiff", () => {
    const text = (t: string, rest: Partial<LoadedText> = {}): LoadedText => ({ kind: "text", text: t, ...rest });

    it("is a diff of the committed copy against the working copy", () => {
        expect(shownDiff(text("old\n"), "new\n", "")).toEqual({ kind: "diff", before: "old\n", after: "new\n" });
    });

    it("is the same when the file matches HEAD and no commit changed it", () => {
        expect(shownDiff(text("x\n"), "x\n", "")).toEqual({ kind: "same" });
        expect(shownDiff(text("x\n"), "x\n", "HEAD")).toEqual({ kind: "same" });
    });

    it("is the same for a new empty file: no HEAD copy, nothing in the working copy, no commit", () => {
        expect(shownDiff(text(""), "", "")).toEqual({ kind: "same" });
    });

    it("is a diff, not the same, against a base that is not HEAD", () => {
        expect(shownDiff(text("x\n"), "x\n", "abc1234")).toEqual({ kind: "diff", before: "x\n", after: "x\n" });
    });

    it("ends at the end commit's copy when the range has one, whatever the working copy holds", () => {
        expect(shownDiff(text("a\n", { end: "b\n" }), "c\n", "aaa")).toEqual({
            kind: "diff",
            before: "a\n",
            after: "b\n",
        });
    });

    it("compares a range's two copies the way it compares any two: the same only against HEAD", () => {
        // as the File tab chose it: "same" is about HEAD, so a range from a commit shows its (folded) diff
        expect(shownDiff(text("a\n", { end: "a\n" }), "z\n", "aaa")).toEqual({
            kind: "diff",
            before: "a\n",
            after: "a\n",
        });
        expect(shownDiff(text("a\n", { end: "a\n" }), "z\n", "")).toEqual({ kind: "same" });
    });

    it("shows the newest commit's change, named, while the working copy still matches HEAD", () => {
        const loaded = text("v1\n", { commit: { hash: "abc123", subject: "make it v2", head: "v2\n" } });
        expect(shownDiff(loaded, "v2\n", "")).toEqual({
            kind: "diff",
            before: "v1\n",
            after: "v2\n",
            commit: { hash: "abc123", subject: "make it v2" },
        });
    });

    it("goes back to the diff against HEAD once the file is edited after that commit, and drops the name", () => {
        const loaded = text("v1\n", { commit: { hash: "abc123", subject: "make it v2", head: "v2\n" } });
        expect(shownDiff(loaded, "v3\n", "")).toEqual({ kind: "diff", before: "v2\n", after: "v3\n" });
    });

    it("keeps the newest commit's change, named, when the working copy differs from HEAD only in line endings", () => {
        const loaded = text("v1\n", { commit: { hash: "abc123", subject: "make it v2", head: "v2\nend\n" } });
        expect(shownDiff(loaded, "v2\nend\r\n", "")).toEqual({
            kind: "diff",
            before: "v1\n",
            after: "v2\nend\r\n",
            commit: { hash: "abc123", subject: "make it v2" },
        });
    });

    it("is the same when the working copy differs from HEAD only in line endings and no commit changed it", () => {
        expect(shownDiff(text("x\ny\n"), "x\r\ny\r\n", "")).toEqual({ kind: "same" });
    });

    it("is never the same while a commit changed the file", () => {
        const loaded = text("v2\n", { commit: { hash: "abc123", subject: "touch it", head: "v2\n" } });
        expect(shownDiff(loaded, "v2\n", "")).toMatchObject({ kind: "diff", commit: { hash: "abc123" } });
    });
});
