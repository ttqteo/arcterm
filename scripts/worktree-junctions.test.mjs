import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("./worktree-junctions.mjs", import.meta.url));

function isLinked(dir) {
    return spawnSync(process.execPath, [script, "is-linked", dir], { encoding: "utf8" });
}

// npm:install runs `is-linked node_modules || npm install`, so exit 0 is what skips the install
describe("is-linked", () => {
    const root = mkdtempSync(join(tmpdir(), "wt-junctions-"));
    const main = join(root, "main-node_modules");
    mkdirSync(main);
    // rm unlinks a junction rather than following it
    afterAll(() => rmSync(root, { recursive: true, force: true }));

    it("exits 0 for a junction to another checkout's node_modules", () => {
        const link = join(root, "linked");
        symlinkSync(main, link, "junction");
        const r = isLinked(link);
        expect(r.status).toBe(0);
        expect(r.stdout).toContain("not installing over it");
    });

    it("exits 1 for a real node_modules, so a checkout's install runs", () => {
        const real = join(root, "real");
        mkdirSync(real);
        expect(isLinked(real).status).toBe(1);
    });

    it("exits 1 when node_modules does not exist yet", () => {
        expect(isLinked(join(root, "missing")).status).toBe(1);
    });
});

describe("cleanup", () => {
    let root, main;
    const git = (...args) => {
        const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: main, encoding: "utf8" });
        if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    };
    const cleanup = (cwd, ...args) => spawnSync(process.execPath, [script, "cleanup", ...args], { cwd, encoding: "utf8" });

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), "wt-cleanup-"));
        main = join(root, "main");
        mkdirSync(join(main, "src-tauri"), { recursive: true });
        git("init", "-q", "-b", "main");
        git("commit", "-q", "--allow-empty", "-m", "first");
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    // the person's own link: src-tauri/target moved to another drive
    it("leaves the main checkout's own link alone when no worktree is named", () => {
        const elsewhere = join(root, "other-drive");
        mkdirSync(elsewhere);
        symlinkSync(elsewhere, join(main, "src-tauri", "target"), "junction");

        const r = cleanup(main);

        expect(existsSync(join(main, "src-tauri", "target"))).toBe(true);
        expect(r.stdout).toContain("this is the main checkout");
    });

    it("removes a worktree with its links and keeps what they point at", () => {
        const target = join(main, "src-tauri", "target");
        mkdirSync(target);
        writeFileSync(join(target, "keep.txt"), "x");
        const tree = join(root, "tree");
        git("worktree", "add", "-q", "-b", "feature", tree);
        mkdirSync(join(tree, "src-tauri"));
        symlinkSync(target, join(tree, "src-tauri", "target"), "junction");

        const r = cleanup(main, tree);

        expect(r.stdout).toContain("branch deleted: feature");
        expect(existsSync(tree)).toBe(false);
        expect(existsSync(join(target, "keep.txt"))).toBe(true);
    });
});
