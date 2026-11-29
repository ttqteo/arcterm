// a `git merge` run while the agent's Verify tile is red or amber goes to the person first: the rail shows the
// scenarios' results, and this is where a merge into the default branch meets them. kept free of the engine so
// vitest can run it; register.ts holds the tool.check hook, which asks `wsh verify gate` and puts its answer here.
// wavesrv decides what a merge is worth an ask (branch, verdict, skips); this file only finds the merge in a shell
// command and the directory it runs in.

// the answer of `wsh verify gate`
export type Gate = { ask: boolean; reason: string };

// a word of a shell command: runs of quoted strings and bare characters, so `-m"x y"` is one word
const WORD = String.raw`(?:'[^']*'|"(?:\\.|[^"\\])*"|[^\s;&|()<>'"])+`;
const TOKENS = new RegExp(String.raw`&&|\|\||[;|\n]|${WORD}`, "g");
const SEPARATORS = new Set(["&&", "||", ";", "|", "\n"]);

// a heredoc's body is text, not commands
const HEREDOC = /<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2(?=\s|$)/g;

// what git merge takes to end or leave a merge rather than make one
const NOT_A_MERGE = new Set(["--abort", "--continue", "--quit", "--skip"]);

// git pull's options that take their value as the next word
const PULL_VALUED = new Set([
    "-s",
    "--strategy",
    "-X",
    "--strategy-option",
    "--depth",
    "--deepen",
    "--shallow-since",
    "--shallow-exclude",
    "-j",
    "--jobs",
    "--upload-pack",
    "-o",
    "--server-option",
    "--negotiation-tip",
    "--refmap",
]);

// shells whose `-c <script>` runs a script of its own, and PowerShell's
const POSIX_SHELL = /(?:^|[\\/])(?:ba|z|da|k)?sh(?:\.exe)?$/i;
const POWERSHELL = /(?:^|[\\/])(?:pwsh|powershell)(?:\.exe)?$/i;

// how deep a script inside a script is still read: past it nobody writes commands by hand
const MAX_DEPTH = 4;

// words in front of a command that leave it the same command
const PREFIXES = new Set(["sudo", "command", "env", "nohup", "time"]);

// bash's and PowerShell's ways to change directory
const CD = new Set(["cd", "chdir", "pushd", "sl", "set-location", "push-location"]);

// git's options that take their value as the next word
const GIT_VALUED = new Set(["-c", "--git-dir", "--work-tree", "--namespace", "--super-prefix", "--config-env"]);

type Segment = { words: string[]; piped: boolean };

// what a merge command does, which wavesrv's gate weighs (pkg/verifyruns gate.go): `git merge` into the checkout's
// branch, `git pull` of the refs it names, `gh pr merge` into the pull request's base
export type MergeKind = "merge" | "pull" | "pr";
export type MergeTargetInfo = { cwd: string; kind: MergeKind; refs?: string[] };

// a command substitution taken out of a command line: `\u0001<n>\u0001` stands in its place, a word character
const MARK = "\u0001";
const MARKS = new RegExp(`${MARK}(\\d+)${MARK}`, "g");

function unquote(word: string): string {
    return word.replace(
        /'([^']*)'|"((?:\\.|[^"\\])*)"/g,
        (_, single: string | undefined, double: string | undefined) => {
            return single ?? double ?? "";
        }
    );
}

// the simple commands of a command line, split at `&&`, `||`, `;`, `|` and newlines, each as its words with the
// quotes taken off. `piped` marks a command whose output goes into the next: a cd there changes nothing after it
function segmentsOf(command: string): Segment[] {
    const segments: Segment[] = [];
    let words: string[] = [];
    for (const token of command.match(TOKENS) ?? []) {
        if (SEPARATORS.has(token)) {
            segments.push({ words, piped: token === "|" });
            words = [];
        } else {
            words.push(unquote(token));
        }
    }
    segments.push({ words, piped: false });
    return segments.filter((segment) => segment.words.length > 0);
}

// the words of a simple command without leading `VAR=value`, `sudo`, `env` and the like
function withoutPrefix(words: string[]): string[] {
    let index = 0;
    while (index < words.length && (/^\w+=/.test(words[index] ?? "") || PREFIXES.has(words[index] ?? ""))) {
        index++;
    }
    return words.slice(index);
}

function isGit(word: string): boolean {
    return /(?:^|[\\/])git(?:\.exe)?$/i.test(word);
}

// a path this file can resolve: not one that waits on a shell to expand a variable, a home or a glob
function isPlaceable(path: string): boolean {
    return path !== "" && path !== "-" && !/^~|[$%`*?]/.test(path);
}

function isAbsolute(path: string): boolean {
    return /^(?:[a-zA-Z]:)?\//.test(path);
}

// the path with `.` and `..` folded away, its root (`/`, `D:/`, `//` for a share) kept
function fold(path: string): string {
    const root = /^(?:[a-zA-Z]:)?\/{1,2}/.exec(path)?.[0] ?? "";
    const parts: string[] = [];
    for (const part of path.slice(root.length).split("/")) {
        if (part === "" || part === ".") {
            continue;
        }
        if (part !== "..") {
            parts.push(part);
        } else if (parts.length > 0 && parts[parts.length - 1] !== "..") {
            parts.pop();
        } else if (root === "") {
            parts.push(part);
        }
    }
    return root + parts.join("/");
}

// where `dir` leads from `base`, with forward slashes. Git Bash writes the D: drive as `/d`, which wsh (a Windows
// program) cannot open, so on a drive-lettered base a one-letter first folder is that drive
function resolveDir(dir: string, base: string): string {
    let path = dir.replace(/\\/g, "/");
    if (/^[a-zA-Z]:[\\/]/.test(base)) {
        path = path.replace(/^\/([a-zA-Z])(?=\/|$)/, (_, drive: string) => `${drive.toUpperCase()}:`);
    }
    return fold(isAbsolute(path) ? path : `${base.replace(/\\/g, "/")}/${path}`);
}

// the directory a cd command's arguments name, null when they name none: `cd` alone, `cd -`
function cdTarget(args: string[]): string | null {
    let index = 0;
    while (index < args.length) {
        const arg = args[index] ?? "";
        const flag = arg.toLowerCase();
        if (flag === "-path" || flag === "-literalpath") {
            return args[index + 1] ?? null;
        }
        if (arg === "-") {
            return null;
        }
        if (arg === "--") {
            index++;
            break;
        }
        // cmd's `cd /d D:\x`; alone, `/d` is Git Bash's D: drive
        if (arg.startsWith("-") || (flag === "/d" && index + 1 < args.length)) {
            index++;
            continue;
        }
        break;
    }
    return args[index] ?? null;
}

// the directory a git command runs in, following `-C`, and the index of its subcommand
function gitSubcommand(words: string[], dir: string): { at: string; index: number } {
    let at = dir;
    let index = 1;
    for (; index < words.length; index++) {
        const word = words[index] ?? "";
        if (word === "-C") {
            index++;
            const to = words[index];
            if (to !== undefined && isPlaceable(to)) {
                at = resolveDir(to, at);
            }
        } else if (GIT_VALUED.has(word)) {
            index++;
        } else if (!word.startsWith("-")) {
            break;
        }
    }
    return { at, index };
}

// the refs a `git pull` names: its words after the repository. none means the branch's upstream
function pulledRefs(args: string[]): string[] {
    const positional: string[] = [];
    for (let index = 0; index < args.length; index++) {
        const word = args[index] ?? "";
        if (word === "--") {
            positional.push(...args.slice(index + 1));
            break;
        }
        if (PULL_VALUED.has(word)) {
            index++;
        } else if (!word.startsWith("-")) {
            positional.push(word);
        }
    }
    return positional.slice(1);
}

// the merge a git command makes, null when it makes none. a pull that names no ref only brings its branch up to date
function gitMerge(words: string[], dir: string): MergeTargetInfo | null {
    const { at, index } = gitSubcommand(words, dir);
    const args = words.slice(index + 1);
    if (words[index] === "merge") {
        return args.some((word) => NOT_A_MERGE.has(word)) ? null : { cwd: at, kind: "merge" };
    }
    if (words[index] === "pull") {
        const refs = pulledRefs(args);
        return refs.length === 0 ? null : { cwd: at, kind: "pull", refs };
    }
    return null;
}

function isGh(word: string): boolean {
    return /(?:^|[\\/])gh(?:\.exe)?$/i.test(word);
}

// `gh pr merge`, unless it only turns auto-merge off
function isPrMerge(words: string[]): boolean {
    return words[1] === "pr" && words[2] === "merge" && !words.includes("--disable-auto");
}

// the script a shell runs of its own: `bash -c '<script>'` (flags may share the word: `-lc`), `pwsh -Command <...>`,
// `eval <...>`. null when the words run no script
function innerScript(words: string[]): string | null {
    const head = words[0] ?? "";
    if (head === "eval") {
        return words.slice(1).join(" ");
    }
    if (POSIX_SHELL.test(head)) {
        const at = words.findIndex((word, index) => index > 0 && /^-[a-zA-Z]*c[a-zA-Z]*$/.test(word));
        return at < 0 ? null : (words[at + 1] ?? null);
    }
    if (POWERSHELL.test(head)) {
        const at = words.findIndex((word, index) => index > 0 && /^[-/](?:c|command)$/i.test(word));
        return at < 0 ? null : words.slice(at + 1).join(" ");
    }
    return null;
}

// the command line with each `$(...)` and backquoted command taken out into `bodies`, a mark left where it was. a
// single-quoted string is text and is left as it is
function withoutSubstitutions(command: string, bodies: string[]): string {
    let out = "";
    let index = 0;
    let quoted: "'" | '"' | null = null;
    const take = (body: string): string => {
        bodies.push(body);
        return `${MARK}${bodies.length - 1}${MARK}`;
    };
    while (index < command.length) {
        const char = command[index] ?? "";
        if (quoted === "'") {
            out += char;
            quoted = char === "'" ? null : quoted;
            index++;
        } else if (char === "\\") {
            out += command.slice(index, index + 2);
            index += 2;
        } else if (char === "$" && command[index + 1] === "(") {
            let depth = 0;
            let end = index + 1;
            for (; end < command.length; end++) {
                const at = command[end];
                if (at === "(") {
                    depth++;
                } else if (at === ")" && --depth === 0) {
                    break;
                }
            }
            out += take(command.slice(index + 2, end));
            index = end + 1;
        } else if (char === "`") {
            const end = command.indexOf("`", index + 1);
            const stop = end < 0 ? command.length : end;
            out += take(command.slice(index + 1, stop));
            index = stop + 1;
        } else {
            if (char === "'" && quoted === null) {
                quoted = "'";
            } else if (char === '"') {
                quoted = quoted === '"' ? null : '"';
            }
            out += char;
            index++;
        }
    }
    return out;
}

function scan(command: string, cwd: string, depth: number): MergeTargetInfo | null {
    if (depth > MAX_DEPTH) {
        return null;
    }
    const bodies: string[] = [];
    let dir = cwd;
    for (const segment of segmentsOf(withoutSubstitutions(command.replace(HEREDOC, ""), bodies))) {
        // a substitution runs before its command, in the same directory
        for (const word of segment.words) {
            for (const [, at] of word.matchAll(MARKS)) {
                const found = scan(bodies[Number(at)] ?? "", dir, depth + 1);
                if (found !== null) {
                    return found;
                }
            }
        }
        // a word that holds a substitution reads as the shell wrote it, so a cd to it stays put (isPlaceable)
        const words = withoutPrefix(
            segment.words.map((word) => word.replace(MARKS, (_, at: string) => `$(${bodies[Number(at)] ?? ""})`))
        );
        const head = words[0];
        if (head === undefined) {
            continue;
        }
        const script = innerScript(words);
        if (script !== null) {
            const found = scan(script, dir, depth + 1);
            if (found !== null) {
                return found;
            }
        } else if (CD.has(head.toLowerCase())) {
            const to = segment.piped ? null : cdTarget(words.slice(1));
            if (to !== null && isPlaceable(to)) {
                dir = resolveDir(to, dir);
            }
        } else if (isGit(head)) {
            const found = gitMerge(words, dir);
            if (found !== null) {
                return found;
            }
        } else if (isGh(head) && isPrMerge(words)) {
            return { cwd: dir, kind: "pr" };
        }
    }
    return null;
}

// the first merge in a shell command, what kind it is and the directory it runs in, following a `cd <dir> &&` before
// it and a `git -C <dir>` (relative to the session's `cwd`); null when the command merges nothing. a merge inside a
// script the command runs (`bash -c '…'`, `pwsh -Command …`, `eval …`) or a command substitution (`$(…)`, backquotes)
// counts too, in the directory the outer command has reached. a directory a shell would have to expand (`cd $REPO`,
// `cd ~/x`) leaves the directory where it was
export function mergeTarget(command: string, cwd: string): MergeTargetInfo | null {
    return scan(command, cwd, 0);
}

// what `wsh verify gate` printed, null when it is not the gate's JSON. a missing reason reads as an empty one
export function parseGate(text: string): Gate | null {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch {
        return null;
    }
    if (typeof value !== "object" || value === null) {
        return null;
    }
    const { ask, reason } = value as { ask?: unknown; reason?: unknown };
    if (typeof ask !== "boolean" || (reason !== undefined && typeof reason !== "string")) {
        return null;
    }
    return { ask, reason: reason ?? "" };
}

// a gate that asks with no line of its own still has to say what the person is asked
const FALLBACK_REASON = "Verify has a red or amber result for this agent. Merge anyway?";

// the tool.check verdict for a merge: null when the gate lets it through, an ask otherwise. where nobody can be
// asked (an engine worker: no `approver`) the engine turns the ask into a deny, so the reason tells the model to
// ask the person before it merges
export function gateVerdict(gate: Gate | null, canAsk: boolean): { decision: "ask"; reason: string } | null {
    if (gate === null || !gate.ask) {
        return null;
    }
    const reason = gate.reason.trim() === "" ? FALLBACK_REASON : gate.reason;
    return {
        decision: "ask",
        reason: canAsk
            ? reason
            : `${reason} This session cannot ask the person, so the merge did not run: ask the person before merging.`,
    };
}

// `wsh verify gate` for the merge's directory and the command as written. a `git merge` sends no --kind, the
// default, so a wsh from before the other kinds still answers it
export function verifyGateArgs(target: MergeTargetInfo, command: string): string[] {
    const args = ["verify", "gate", "--cwd", target.cwd, "--command", command];
    if (target.kind !== "merge") {
        args.push("--kind", target.kind);
    }
    for (const ref of target.refs ?? []) {
        args.push("--ref", ref);
    }
    return args;
}
