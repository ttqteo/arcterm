import { describe, expect, it } from "vitest";
import { gateVerdict, mergeTarget, parseGate, verifyGateArgs } from "./verifygate-core";

const WIN = "D:/work/proj";
const POSIX = "/home/k/proj";

describe("mergeTarget", () => {
    it("finds a plain merge, in the session's own directory", () => {
        expect(mergeTarget("git merge --no-ff feat/x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("git merge x", "C:\\Users\\k\\proj")).toEqual({ cwd: "C:\\Users\\k\\proj", kind: "merge" });
    });

    it("follows a preceding cd, relative to the session's directory", () => {
        expect(mergeTarget("cd /d/repo && git merge x", WIN)).toEqual({ cwd: "D:/repo", kind: "merge" });
        expect(mergeTarget("cd /d/repo && git merge x", POSIX)).toEqual({ cwd: "/d/repo", kind: "merge" });
        expect(mergeTarget("cd sub && git merge x", WIN)).toEqual({ cwd: "D:/work/proj/sub", kind: "merge" });
        expect(mergeTarget("cd ../main && git merge x", POSIX)).toEqual({ cwd: "/home/k/main", kind: "merge" });
        expect(mergeTarget("cd D:\\other\\repo && git merge x", WIN)).toEqual({ cwd: "D:/other/repo", kind: "merge" });
        expect(mergeTarget('cd "D:\\my repo" && git merge x', WIN)).toEqual({ cwd: "D:/my repo", kind: "merge" });
    });

    it("keeps a cd's move across later cds and for a git -C after it", () => {
        expect(mergeTarget("cd a && cd b && git merge x", POSIX)).toEqual({ cwd: "/home/k/proj/a/b", kind: "merge" });
        expect(mergeTarget("cd a && git -C ../c merge x", POSIX)).toEqual({ cwd: "/home/k/proj/c", kind: "merge" });
    });

    it("follows git -C, which a later -C resolves against the earlier", () => {
        expect(mergeTarget("git -C ../main merge x", WIN)).toEqual({ cwd: "D:/work/main", kind: "merge" });
        expect(mergeTarget("git -C /srv/repo merge x", POSIX)).toEqual({ cwd: "/srv/repo", kind: "merge" });
        expect(mergeTarget("git -C a -C b merge x", POSIX)).toEqual({ cwd: "/home/k/proj/a/b", kind: "merge" });
        expect(mergeTarget('git -C "D:/my repo" merge x', WIN)).toEqual({ cwd: "D:/my repo", kind: "merge" });
    });

    it("skips git's other options before the subcommand", () => {
        expect(mergeTarget("git -c user.name=k merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("git --no-pager merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("git -c core.editor=true -C ../main --no-pager merge x", WIN)).toEqual({
            cwd: "D:/work/main",
            kind: "merge",
        });
    });

    it("finds a merge anywhere in a joined command", () => {
        expect(mergeTarget("git fetch && git merge FETCH_HEAD", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("git checkout main; git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("git fetch || git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("git merge x | tee out.txt", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("git status\ngit merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("(cd sub && git merge x)", WIN)).toEqual({ cwd: "D:/work/proj/sub", kind: "merge" });
    });

    it("reads PowerShell's ; and its location cmdlets", () => {
        expect(mergeTarget("Set-Location D:\\repo; git merge x", WIN)).toEqual({ cwd: "D:/repo", kind: "merge" });
        expect(mergeTarget("Set-Location -Path 'D:\\my repo'; git merge x", WIN)).toEqual({
            cwd: "D:/my repo",
            kind: "merge",
        });
        expect(mergeTarget("cd ..\\main; git merge x", "D:\\work\\proj")).toEqual({
            cwd: "D:/work/main",
            kind: "merge",
        });
        expect(mergeTarget("cd /d D:\\repo && git merge x", WIN)).toEqual({ cwd: "D:/repo", kind: "merge" });
    });

    it("sees a merge behind a variable assignment or sudo", () => {
        expect(mergeTarget("GIT_EDITOR=true git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("sudo git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
    });

    it("leaves a cd it cannot place where it was", () => {
        expect(mergeTarget("cd && git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("cd - && git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("cd ~/repo && git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("cd $REPO && git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
    });

    it("does not count a cd that is one side of a pipe", () => {
        expect(mergeTarget("cd sub | git merge x", POSIX)).toEqual({ cwd: POSIX, kind: "merge" });
    });

    it.each(["--abort", "--continue", "--quit", "--skip"])("is not a merge with %s", (flag) => {
        expect(mergeTarget(`git merge ${flag}`, WIN)).toBeNull();
        expect(mergeTarget(`cd /d/repo && git merge ${flag}`, WIN)).toBeNull();
    });

    it.each([
        "git log --merges",
        "git merge-base main feat/x",
        "git mergetool",
        "git merge-file a b c",
        "git status",
        "git commit -m 'git merge x'",
        'git commit -m "Merge: git merge x"',
        'echo "git merge x"',
        "echo 'git merge'",
        "echo git merge",
        "grep -r merge src",
        "ls",
        "",
    ])("is not a merge: %s", (command) => {
        expect(mergeTarget(command, WIN)).toBeNull();
    });

    it("is not fooled by a heredoc body that says git merge", () => {
        expect(mergeTarget("cat <<'EOF'\ngit merge x\nEOF", WIN)).toBeNull();
    });

    it("finds a pull and the refs it names, after the repository", () => {
        expect(mergeTarget("git pull origin feat/x", WIN)).toEqual({ cwd: WIN, kind: "pull", refs: ["feat/x"] });
        expect(mergeTarget("git pull . feat/x", WIN)).toEqual({ cwd: WIN, kind: "pull", refs: ["feat/x"] });
        expect(mergeTarget("git pull --rebase -s ort origin a b", WIN)).toEqual({
            cwd: WIN,
            kind: "pull",
            refs: ["a", "b"],
        });
        expect(mergeTarget("git pull --no-ff -X theirs origin -- main", WIN)).toEqual({
            cwd: WIN,
            kind: "pull",
            refs: ["main"],
        });
        expect(mergeTarget("cd sub && git -C ../main pull origin feat/x", POSIX)).toEqual({
            cwd: "/home/k/proj/main",
            kind: "pull",
            refs: ["feat/x"],
        });
    });

    it.each(["git pull", "git pull --rebase", "git pull origin", "git pull --ff-only origin", "git pull -j 4 origin"])(
        "is no merge to ask about when a pull names no ref: %s",
        (command) => {
            expect(mergeTarget(command, WIN)).toBeNull();
        }
    );

    it("finds gh pr merge, in the directory the command reached", () => {
        expect(mergeTarget("gh pr merge 12 --squash", WIN)).toEqual({ cwd: WIN, kind: "pr" });
        expect(mergeTarget("cd sub && gh pr merge --auto", POSIX)).toEqual({ cwd: "/home/k/proj/sub", kind: "pr" });
        expect(mergeTarget("C:\\tools\\gh.exe pr merge", WIN)).toEqual({ cwd: WIN, kind: "pr" });
    });

    it.each(["gh pr merge --disable-auto", "gh pr view 12", "gh pr list --search merge", "echo gh pr merge"])(
        "is not a pull request merge: %s",
        (command) => {
            expect(mergeTarget(command, WIN)).toBeNull();
        }
    );

    it("reads the script a shell runs, in the directory reached before it", () => {
        expect(mergeTarget('bash -c "git merge x"', WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("sh -c 'cd sub && git merge x'", POSIX)).toEqual({ cwd: "/home/k/proj/sub", kind: "merge" });
        expect(mergeTarget("cd sub && zsh -lc 'git merge x'", POSIX)).toEqual({
            cwd: "/home/k/proj/sub",
            kind: "merge",
        });
        expect(mergeTarget('/bin/bash -ec "gh pr merge 3"', POSIX)).toEqual({ cwd: POSIX, kind: "pr" });
        expect(mergeTarget('pwsh -NoProfile -Command "git merge x"', WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("powershell.exe -c git merge x", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget('eval "git merge x"', WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget(`bash -c "sh -c 'git pull origin feat/x'"`, WIN)).toEqual({
            cwd: WIN,
            kind: "pull",
            refs: ["feat/x"],
        });
    });

    it("reads command substitutions, in the directory reached before them", () => {
        expect(mergeTarget("echo $(git merge x)", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget('out="$(git merge x)"', WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("echo `git merge x`", WIN)).toEqual({ cwd: WIN, kind: "merge" });
        expect(mergeTarget("cd sub && echo $(cd ../b && git merge x)", POSIX)).toEqual({
            cwd: "/home/k/proj/b",
            kind: "merge",
        });
        expect(mergeTarget("echo $(echo $(gh pr merge))", WIN)).toEqual({ cwd: WIN, kind: "pr" });
    });

    it("keeps a pull's substituted ref as the shell wrote it", () => {
        expect(mergeTarget("git pull origin $(cat branch.txt)", WIN)).toEqual({
            cwd: WIN,
            kind: "pull",
            refs: ["$(cat branch.txt)"],
        });
    });

    it("does not move into a directory a substitution names", () => {
        expect(mergeTarget("cd $(git rev-parse --show-toplevel) && git merge x", POSIX)).toEqual({
            cwd: POSIX,
            kind: "merge",
        });
    });

    it.each([
        "echo '$(git merge x)'",
        "echo '`git merge x`'",
        "bash -c 'echo git merge x'",
        "bash script.sh git merge",
        "eval echo git merge",
        "echo $(git log --merges)",
        "sh -c",
    ])("is not a merge: %s", (command) => {
        expect(mergeTarget(command, WIN)).toBeNull();
    });
});

describe("gateVerdict", () => {
    const asking = { ask: true, reason: "Verify: rail-verify failed steps 7, 8. Merge anyway?" };

    it("is null when there is no gate or the gate does not ask", () => {
        expect(gateVerdict(null, true)).toBeNull();
        expect(gateVerdict(null, false)).toBeNull();
        expect(gateVerdict({ ask: false, reason: "" }, true)).toBeNull();
        expect(gateVerdict({ ask: false, reason: "Verify: passed." }, false)).toBeNull();
    });

    it("asks with the gate's own line where the person can be asked", () => {
        expect(gateVerdict(asking, true)).toEqual({ decision: "ask", reason: asking.reason });
    });

    it("keeps the gate's line and tells the model to ask the person where nobody can be asked", () => {
        const verdict = gateVerdict(asking, false);
        expect(verdict?.decision).toBe("ask");
        expect(verdict?.reason.startsWith(asking.reason)).toBe(true);
        expect(verdict?.reason).toMatch(/ask the person before merging/i);
        expect(verdict?.reason).not.toBe(asking.reason);
    });

    it("still says what it asks when the gate gave no line", () => {
        const verdict = gateVerdict({ ask: true, reason: "  " }, true);
        expect(verdict?.decision).toBe("ask");
        expect(verdict?.reason).toMatch(/Verify/);
    });
});

describe("parseGate", () => {
    it("reads wsh verify gate's JSON", () => {
        expect(parseGate('{"ask":true,"reason":"Verify: x failed. Merge anyway?"}\n')).toEqual({
            ask: true,
            reason: "Verify: x failed. Merge anyway?",
        });
        expect(parseGate('{"ask":false,"reason":""}')).toEqual({ ask: false, reason: "" });
    });

    it("reads a missing reason as an empty one, so an ask is never dropped for it", () => {
        expect(parseGate('{"ask":true}')).toEqual({ ask: true, reason: "" });
        expect(parseGate('{"ask":false}')).toEqual({ ask: false, reason: "" });
    });

    it.each(["", "not json", "null", "[]", '{"ask":"yes","reason":"r"}', '{"reason":"r"}', '{"ask":true,"reason":3}'])(
        "has no gate in %j",
        (text) => {
            expect(parseGate(text)).toBeNull();
        }
    );
});

describe("verifyGateArgs", () => {
    it("names a pull's kind and each of its refs", () => {
        expect(verifyGateArgs({ cwd: "/r", kind: "pull", refs: ["a", "b"] }, "git pull origin a b")).toEqual([
            "verify",
            "gate",
            "--cwd",
            "/r",
            "--command",
            "git pull origin a b",
            "--kind",
            "pull",
            "--ref",
            "a",
            "--ref",
            "b",
        ]);
        expect(verifyGateArgs({ cwd: "/r", kind: "pr" }, "gh pr merge").slice(-2)).toEqual(["--kind", "pr"]);
    });

    it("is the wsh verify gate call with the target and the command", () => {
        expect(verifyGateArgs({ cwd: "D:/repo", kind: "merge" }, "cd /d/repo && git merge x")).toEqual([
            "verify",
            "gate",
            "--cwd",
            "D:/repo",
            "--command",
            "cd /d/repo && git merge x",
        ]);
    });
});
