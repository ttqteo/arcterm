// session start -> a lint of the project's Claude auto-memory dir. kept free of the engine so vitest can run
// it; register.ts reads the files and does the reporting.
//
// it catches what goes stale mechanically: MEMORY.md lines pointing at missing files, memory files MEMORY.md
// does not list, [[links]] no memory is named, backticked repo paths that are gone, and `task X` commands the
// Taskfile lost. it never flags a memory for its age: a rule that stays true is never touched, so an age check
// came back at every session start, forever. old memories are Setup's memory review (pkg/memhygiene/review.go),
// which has Still true. a rule that moved into AGENTS.md and left its memory behind is a judgment call this
// cannot make.
//
// where the lint goes: outside arcterm it is a row the model reads (lintContext, over QUIET_MAX issues). inside
// arcterm it is a notice the model never reads (memlintNotice) that Chat draws as a card, from one issue, minus what
// the person snoozed (unsnoozed). the frontend imports this file for the notice, the snooze match and the Fix prompt.

// outside arcterm, a lint with this many issues or fewer stays quiet: one or two stale notes are not worth a
// session's first reply
export const QUIET_MAX = 3;

export function shouldReport(problems: string[]): boolean {
    return problems.length > QUIET_MAX;
}

export type MemoryFile = { name: string; text: string };

export type Memory = { file: string; name?: string; body: string };

export function parseMemory(f: MemoryFile): Memory {
    const name = f.text.match(/^name:\s*(.+)$/m)?.[1]?.trim().replace(/^["']|["']$/g, "");
    const body = f.text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
    return { file: f.name, name, body };
}

// relative repo paths with an extension, backticked: `frontend/app/foo.ts`. placeholders and globs are skipped
export function referencedPaths(body: string): string[] {
    const paths = [...body.matchAll(/`([^`\s]+)`/g)].map((m) => m[1]!);
    return paths.filter((p) => /^[\w.-]+(\/[\w.-]+)+\.[a-z]{1,5}$/i.test(p));
}

// `task dev`, `! task install`; a glob like `task build:*` is skipped
export function referencedTasks(body: string): string[] {
    return [...body.matchAll(/`!?\s*task ([\w:-]+)(?![\w:*-])/g)].map((m) => m[1]!);
}

// the Taskfile's task names and their aliases (`aliases: [a, b]` or a `- a` list under `aliases:`)
export function taskNames(taskfile: string): Set<string> {
    const names = new Set<string>();
    let isInAliases = false;
    for (const line of taskfile.split(/\r?\n/)) {
        const def = line.match(/^ {4}([\w:-]+):\s*$/);
        if (def) {
            names.add(def[1]!);
        }
        const inline = line.match(/^\s+aliases:\s*\[(.*)\]/);
        if (inline) {
            inline[1]!.split(",").forEach((a) => names.add(a.trim()));
        }
        if (/^\s+aliases:\s*$/.test(line)) {
            isInAliases = true;
        } else if (isInAliases && /^\s+-\s*[\w:-]+\s*$/.test(line)) {
            names.add(line.trim().slice(1).trim());
        } else {
            isInAliases = false;
        }
    }
    return names;
}

export type LintInput = {
    index: string;
    memories: Memory[];
    // the referenced paths that are not in the working directory
    missingPaths: Set<string>;
    // the Taskfile's names, null when the working directory has none
    tasks: Set<string> | null;
};

export function lintMemory(input: LintInput): string[] {
    const problems: string[] = [];
    const files = new Set(input.memories.map((m) => m.file));
    const indexed = new Set([...input.index.matchAll(/\]\(([^)]+\.md)\)/g)].map((m) => m[1]!));
    for (const f of indexed) {
        if (!files.has(f)) {
            problems.push(`MEMORY.md points at missing ${f}`);
        }
    }
    for (const f of files) {
        if (!indexed.has(f)) {
            problems.push(`${f} is not listed in MEMORY.md`);
        }
    }
    const names = new Set(input.memories.map((m) => m.name).filter(Boolean));
    for (const m of input.memories) {
        if (!m.name) {
            problems.push(`${m.file} has no name: in its frontmatter`);
        }
        for (const [, link] of m.body.matchAll(/\[\[([^\]]+)\]\]/g)) {
            if (!names.has(link)) {
                problems.push(`${m.file} links [[${link}]], which no memory is named`);
            }
        }
        for (const p of referencedPaths(m.body)) {
            if (input.missingPaths.has(p)) {
                problems.push(`${m.file} names ${p}, which is not in the repo`);
            }
        }
        if (input.tasks) {
            for (const t of referencedTasks(m.body)) {
                if (!input.tasks.has(t)) {
                    problems.push(`${m.file} names \`task ${t}\`, which Taskfile.yml no longer has`);
                }
            }
        }
    }
    return [...new Set(problems)];
}

// the one list format the notice, the row the model reads and the Fix prompt all use: a `- ` line per problem. a
// problem is the single-line string lintMemory returns, so a line per problem reads back exactly
function problemList(problems: string[]): string {
    return problems.map((p) => `- ${p}`).join("\n");
}

// what Claude is told about deleting, in the row it reads and in the prompt Fix sends: one wording for both
const DELETE_CAVEAT = "deleting a memory is the user's call unless it is a clear duplicate";

// the row the model reads before the first prompt: the list, and what to do with it. only outside arcterm: inside it
// the lint is a notice the model never reads (memlintNotice) and Claude hears of it when the person presses Fix
export function lintContext(dir: string, problems: string[]): string {
    return (
        `[arc memory lint] At session start arc's memory lint found ${problems.length} issue(s) in your ` +
        `auto-memory dir ${dir}. In your first reply, mention them to the user briefly, once, and offer to fix ` +
        `them; ${DELETE_CAVEAT}.\n\n${problemList(problems)}`
    );
}

// inside arcterm the card shows from one issue: a card is not a first reply to spare, and the person snoozes it
export function shouldShowCard(problems: string[]): boolean {
    return problems.length >= 1;
}

// the prompt the card's Fix types into the session's agent, as the person's own message
export function memlintFixPrompt(dir: string, problems: string[]): string {
    return (
        `Memory lint found ${problems.length} issue(s) in your auto-memory dir ${dir}. Please fix them; ` +
        `${DELETE_CAVEAT}.\n\n${problemList(problems)}`
    );
}

// the notice's first line: the dir, verbatim, after this. the outside-arcterm row (lintContext) opens with the same
// words, so parseMemlintNotice also needs every later line to be a problem line, which that row's blank line is not
const NOTICE_HEAD = "[arc memory lint] ";
const BULLET = "- ";

/**
 * The notice a session start writes inside arcterm, a system row the model never reads (as /btw's): `[arc memory
 * lint] <dir>` on the first line, then a `- <problem>` line per problem. Chat draws it as the memory lint card.
 */
export function memlintNotice(dir: string, problems: string[]): string {
    return `${NOTICE_HEAD}${dir}\n${problemList(problems)}`;
}

/** The dir and problems a notice's text holds, or null for any other text (a notice with no problem too). */
export function parseMemlintNotice(text: string): { dir: string; problems: string[] } | null {
    if (!text.startsWith(NOTICE_HEAD)) {
        return null;
    }
    const lines = text.trimEnd().split(/\r?\n/);
    const dir = lines[0]!.slice(NOTICE_HEAD.length);
    const rest = lines.slice(1);
    if (dir === "" || rest.length === 0 || !rest.every((l) => l.startsWith(BULLET))) {
        return null;
    }
    return { dir, problems: rest.map((l) => l.slice(BULLET.length)) };
}

/**
 * A snooze the card's button wrote: the problems on the card at that moment, and when it lapses. `until` is unix ms;
 * null or absent is Don't remind again. The file `~/.arc/memlint-snooze.json` holds a list of these per memory dir.
 */
export type MemlintSnooze = { id: string; problems: string[]; until?: number | null; at: number };

/** The records that have not lapsed: a record whose `until` is now or past is gone. */
export function liveSnoozes(records: MemlintSnooze[], now: number): MemlintSnooze[] {
    return records.filter((r) => r.until == null || r.until > now);
}

/** The problems no live record holds. A new problem passes through, so the card shows only what is new. */
export function unsnoozed(problems: string[], records: MemlintSnooze[], now: number): string[] {
    const held = new Set(liveSnoozes(records, now).flatMap((r) => r.problems));
    return problems.filter((p) => !held.has(p));
}

/**
 * The live record that holds every problem of a card, or null: the record the card collapses to and the one Undo
 * removes. Problems split across two records do not count. Of two that both hold the card, the newest wins, so Undo
 * takes back the press that was last.
 */
export function snoozedBy(problems: string[], records: MemlintSnooze[], now: number): MemlintSnooze | null {
    if (problems.length === 0) {
        return null;
    }
    let found: MemlintSnooze | null = null;
    for (const r of liveSnoozes(records, now)) {
        const holdsAll = problems.every((p) => r.problems.includes(p));
        if (holdsAll && (found == null || r.at >= found.at)) {
            found = r;
        }
    }
    return found;
}

function isSnooze(v: unknown): v is MemlintSnooze {
    if (typeof v !== "object" || v == null) {
        return false;
    }
    const r = v as Record<string, unknown>;
    return (
        typeof r.id === "string" &&
        Array.isArray(r.problems) &&
        r.problems.every((p) => typeof p === "string") &&
        typeof r.at === "number" &&
        (r.until === undefined || r.until === null || typeof r.until === "number")
    );
}

/**
 * One memory dir's records out of the snooze file's text. A missing, empty or corrupt file reads as none, and so does
 * a record that does not have the shape: this runs at session start and must never throw. Lapsed records are kept;
 * liveSnoozes, unsnoozed and snoozedBy drop them.
 */
export function snoozesOf(fileText: string | null, dir: string): MemlintSnooze[] {
    if (fileText == null || fileText.trim() === "") {
        return [];
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(fileText);
    } catch {
        return [];
    }
    if (typeof parsed !== "object" || parsed == null || Array.isArray(parsed)) {
        return [];
    }
    // own keys only: a dir named like an inherited property must not read the prototype
    if (!Object.prototype.hasOwnProperty.call(parsed, dir)) {
        return [];
    }
    const records = (parsed as Record<string, unknown>)[dir];
    return Array.isArray(records) ? records.filter(isSnooze) : [];
}
