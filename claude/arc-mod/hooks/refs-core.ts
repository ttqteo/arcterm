// a prompt that names an arcterm id ("đọc agent 5065bd8c rồi…", "council:0c28170c", a pick of the chat box's @ picker)
// gets one line of context telling claude to read it with `wsh read`, which finds what the id is; a board
// (`board:3f2a1b9c`, the picker's pick of one) gets its own line telling claude to draw on it with `wsh board draw`. kept free of the
// engine so vitest can run it; register.ts holds the prompt.submit hook. A prompt that starts with @<id> of a live
// agent's tab is not this: it goes to that agent (mention-core.ts); with any other id it stays and is read here.
// An agent on the person's other machine (`desktop-nnrea7h:c45fdaf9`, the picker's pick of one) gets a line telling
// claude to read it with `wsh agents read <machine>:<tab>`, which `wsh read` does not know.

// an id the prompt names: its kind when the prompt says it (agent, run, council, session, effort, board), else null, which
// `wsh read` looks up in every kind
export type Ref = { kind: string | null; id: string };

const KINDS = ["agent", "run", "council", "session", "effort", "board"] as const;

// how many ids one line names at most: a prompt that pastes a log full of hashes is not asking to read them all
export const MAX_REFS = 5;

// kind:id, as the cockpit's addresses and the @ picker write it (tab: is agent:)
const ADDRESS = /(?<![\w/.-])(agent|tab|run|council|session|effort|board):([0-9a-f][0-9a-f-]{3,}[0-9a-f])(?![\w/.-])/gi;
// a hex id of 8 characters or more after a word that says what it is, "run/agent" included: "đọc agent 5065bd8c",
// "council 0c28170c368b5ab0", "phiên 4b199176". A bare hash alone is left out: it is as likely a commit
const CUED =
    /(?<![\p{L}\p{N}_])(agent|tab|run|council|session|effort|board|phiên|chat|hội đồng|initiative)((?:\s*\/\s*[\p{L}]+)*)\s+([0-9a-f]{8}[0-9a-f-]*)(?![\w/.-])/giu;
// "@5186f93c44bfd00f", as the person writes a council's or a run's id they ask about: an @mention that went to no live
// agent (mention-core.ts notAnAgent) stays here, and an @ in the middle of a prompt never sends
const AT = /(?<![\w/.@-])@([0-9a-f]{8}[0-9a-f-]*)(?![\w/.-])/gi;
// <machine>:<tab>, an agent on another machine as `wsh agents list` prints it and the @ picker writes it: a tailnet
// machine name (a letter first), a colon and a hex tab id of 8 or more; a period that ends the sentence may follow
const PEER = /(?<![\w/.:@-])([a-z][a-z0-9-]*[a-z0-9]):([0-9a-f]{8}[0-9a-f-]*)(?![\w/:-]|\.\S)/gi;
// words before a colon and a hash that are not a machine: the kinds above, and the prefixes a digest or a url carries
const NOT_MACHINE = new Set([
    "agent",
    "tab",
    "run",
    "council",
    "session",
    "effort",
    "board",
    "sha",
    "sha1",
    "sha256",
    "sha512",
    "md5",
    "commit",
    "git",
    "http",
    "https",
    "ssh",
    "file",
    "id",
    "uuid",
    "hash",
    "rev",
    "ref",
    "blob",
    "tree",
]);
// a whole uuid stands alone: no commit looks like one
const UUID = /(?<![\w/.-])([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?![\w/.-])/gi;

// a cue word that names one kind; "chat" may be a live agent or a past conversation, so it names none
const CUE_KIND: Record<string, string> = {
    tab: "agent",
    phiên: "session",
    "hội đồng": "council",
    initiative: "effort",
};

function kindOf(word: string): string | null {
    const w = word.toLowerCase();
    if ((KINDS as readonly string[]).includes(w)) {
        return w;
    }
    return CUE_KIND[w] ?? null;
}

// the ids text names, in the order they first appear, each once (by id), at most MAX_REFS
export function promptRefs(text: string): Ref[] {
    const found: { at: number; ref: Ref }[] = [];
    for (const m of text.matchAll(ADDRESS)) {
        found.push({ at: m.index ?? 0, ref: { kind: kindOf(m[1] ?? ""), id: (m[2] ?? "").toLowerCase() } });
    }
    for (const m of text.matchAll(CUED)) {
        // "run/agent 5065bd8c" names two kinds: wsh read finds which
        const kind = (m[2] ?? "").trim() === "" ? kindOf(m[1] ?? "") : null;
        found.push({ at: m.index ?? 0, ref: { kind, id: (m[3] ?? "").toLowerCase() } });
    }
    for (const m of text.matchAll(AT)) {
        found.push({ at: m.index ?? 0, ref: { kind: null, id: (m[1] ?? "").toLowerCase() } });
    }
    for (const m of text.matchAll(PEER)) {
        const machine = (m[1] ?? "").toLowerCase();
        if (!NOT_MACHINE.has(machine)) {
            found.push({ at: m.index ?? 0, ref: { kind: "peer", id: `${machine}:${(m[2] ?? "").toLowerCase()}` } });
        }
    }
    for (const m of text.matchAll(UUID)) {
        found.push({ at: m.index ?? 0, ref: { kind: null, id: (m[1] ?? "").toLowerCase() } });
    }
    found.sort((a, b) => a.at - b.at);
    const out: Ref[] = [];
    for (const { ref } of found) {
        const had = out.find((r) => r.id === ref.id);
        if (had == null) {
            out.push(ref);
        } else if (had.kind == null && ref.kind != null) {
            had.kind = ref.kind;
        }
    }
    return out.slice(0, MAX_REFS);
}

const refText = (r: Ref) => (r.kind == null ? r.id : `${r.kind}:${r.id}`);

// the line for the boards a prompt names: `wsh read` does not know a board; `wsh board draw --board board:<id>` finds it
// by its id and has its drawer draw or answer on it
function boardsLine(boards: Ref[]): string {
    const list = boards.map((r) => "`" + refText(r) + "`").join(", ");
    const one = boards.length === 1;
    return (
        `arc: this prompt names ${one ? "an arcterm board" : "arcterm boards"}: ${list}. What the person asks about ` +
        `${one ? "it" : "each"} (draw, change, add, explain on it) goes to that board: run ` +
        '`wsh board draw --board board:<id> --ask "<the request in your words, with what it needs from this conversation>"`' +
        ", and that board's drawer draws or answers on it. Pass the id as written, never a name of your own: a name no " +
        "board has makes a new board."
    );
}

// the context for a prompt that names ids, or null when it names none
export function refsContext(text: string): string | null {
    const found = promptRefs(text);
    const boards = found.filter((r) => r.kind === "board");
    const peers = found.filter((r) => r.kind === "peer");
    const refs = found.filter((r) => r.kind !== "board" && r.kind !== "peer");
    const lines: string[] = [];
    if (refs.length > 0) {
        lines.push(readLine(refs));
    }
    if (peers.length > 0) {
        lines.push(peersLine(peers));
    }
    if (boards.length > 0) {
        lines.push(boardsLine(boards));
    }
    return lines.length === 0 ? null : lines.join("\n");
}

// the line for the agents on another machine a prompt names: `wsh read` knows this machine only
function peersLine(peers: Ref[]): string {
    const list = peers.map((r) => "`" + r.id + "`").join(", ");
    const one = peers.length === 1;
    return (
        `arc: this prompt names ${one ? "an agent" : "agents"} on the person's other machine (<machine>:<tab>): ${list}. ` +
        `Read ${one ? "it" : "each"} with \`wsh agents read <machine>:<tab>\` before acting on it: it prints that agent's ` +
        "state and last answer over the tailnet. Reading sends nothing to it; message it (`wsh agents send " +
        '<machine>:<tab> "..."`) only when the person asks you to. An address wsh agents read does not know is ' +
        "something else: carry on without it."
    );
}

function readLine(refs: Ref[]): string {
    const list = refs.map((r) => "`" + refText(r) + "`").join(", ");
    return (
        `arc: this prompt names arcterm ${refs.length === 1 ? "an id" : "ids"}: ${list}. Read ${refs.length === 1 ? "it" : "each"} with ` +
        "`wsh read <id>` before acting on it: it finds what the id is (a live agent, a run, a council, a past conversation, an " +
        "initiative) and prints its last turns, report or status. Reading sends nothing to that agent or council; message it " +
        "only when the person asks you to. An id wsh read does not know (a commit, say) is something else: carry on without it."
    );
}

// the boards a prompt names, by id, whose shapes ride with it (boardShapesContext): two at most, so a prompt naming many
// boards stays small
export const MAX_SHAPE_BOARDS = 2;

export function promptBoardIds(text: string): string[] {
    return promptRefs(text)
        .filter((r) => r.kind === "board")
        .map((r) => r.id)
        .slice(0, MAX_SHAPE_BOARDS);
}

// the line that carries a board's shapes (`wsh board shapes board:<id>`, "<id> <text>" per line) and asks claude to
// link the ones its reply names: Chat draws [words](#shape-<id>) as a link that shows the shape on the board beside it.
// null when the list is empty
export function boardShapesContext(boardId: string, list: string): string | null {
    const shapes = list.trim();
    if (shapes === "") {
        return null;
    }
    return (
        `arc: the shapes of board:${boardId}, one per line as "<id> <text>" ("[drawing]" marks a drawing's title). When ` +
        "your reply names one of them (quotes its text, a date or step on it, a box you discuss), link those words: " +
        "`[the words](#shape-<id>)`, several shapes as `#shape-<id>,<id>`. The person clicks it to see the shape on the " +
        "board. Link only ids from this list, never one you made up; link a shape where you name it, not every mention. " +
        "A drawing you draw after this is not in the list: link it by the id `wsh board draw` prints.\n" +
        shapes
    );
}
