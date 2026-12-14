import { RpcApi } from "@/app/store/wshclientapi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inGitTree } from "./filetabdiffload";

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
