// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Cockpit addresses: the strings a card, citation, palette row, graph node or pet act points at, and the one
// place a string becomes a destination. Go emits the canonical dialect. The legacy strings are read here only
// because persisted conversation turns and effort WorkRefs still carry them. Pure and total: malformed input
// is unsupported, never a throw.

export type OpenTarget =
    | { kind: "channel"; channelId: string; runId?: string }
    | { kind: "run"; runId: string }
    // a run's task graph, with one task selected when named (openref.ts lands it on the owner run's sheet)
    | { kind: "dag"; dagId: string; taskId?: string }
    | { kind: "agent"; tabId: string }
    | { kind: "record"; dossierId: string; anchor?: string }
    // view "activity" is the initiative's Activity sheet even while a plan waits to review (openref.ts selectEffort)
    | { kind: "effort"; effortId: string; view?: "activity" }
    | { kind: "note"; noteId: string }
    | { kind: "canvas"; topic: string; board?: string }
    | { kind: "brainstorm"; topic: string }
    | { kind: "memhygiene"; project: string }
    // a workflow scan's run: its live agent, else the run's own sheet (openref.ts)
    | { kind: "workflowscan"; runId: string }
    // a council, opened on the view it was left on, else its Discussion (openref.ts); `view` "summary" opens its report
    // (Chat's Open report). Only code names a view: an address string never carries one
    | { kind: "council"; councilId: string; view?: "summary" }
    // a judge pair, live, ended or synced from another machine: Agent's centre while it is live, else Library's read-only
    // pair view (openref.ts)
    | { kind: "pair"; pairId: string }
    // a past conversation, by its session id or a unique prefix of one: reopened in a tab of its own, as its
    // Resume does (openref.ts). Not a transcript path: a Windows path holds ":"
    | { kind: "session"; sessionId: string }
    // a board an agent drew, by its project and id: beside its agent's Chat while that agent is in the roster, else in
    // Library → Boards (openref.ts)
    | { kind: "board"; project: string; boardId: string }
    // the Brief's From your sessions region (openref.ts); the one kind with no id, so its ref is the word alone
    | { kind: "sessionideas" }
    // the Clean Slate in force: its report dialog (openref.ts); no id, like the ideas region, since only one is ever in force
    | { kind: "cleanslate" }
    // the Study surface on one of its five tabs (openref.ts); the rail's Review N cards opens Words and its Slow read card
    // opens Read. `tip` is a tip of the Tips tab (an id of studytips.ts) it scrolls to and rings; only Tips takes one.
    // `dailyFirst` opens Words on the day's words first (Today's Learn them); only code sets it and only Words takes it:
    // an address string never carries one
    | { kind: "study"; tab: "overview" | "words" | "read" | "tips" | "test"; tip?: string; dailyFirst?: boolean };

export type Unsupported = { kind: "unsupported"; message: string };

// what a citation knows beyond its address: the source type, and the sub-object to land on within it. A
// reveal from an agent's terminal also knows which agent asked, and where it was standing.
export type AddressHint = { sourceType?: string; anchor?: string; caller?: { blockId: string; cwd: string } };

export const CANNOT_OPEN = "This item can't be opened";
export const CANNOT_LOCATE_RECORD = "This citation can't locate its record";

const MEMHYGIENE_PREFIX = "memhygiene:";
const BOARD_PREFIX = "board:";
// the ref of the kind that names no item: the Brief's region of ideas found in past sessions
export const SESSION_IDEAS_REF = "sessionideas";
// the ref of the Clean Slate in force (pkg/jarvis CleanSlateRef), the address its Needs you row carries
export const CLEAN_SLATE_REF = "cleanslate";

export function parseAddress(address: string, hint?: AddressHint): OpenTarget | Unsupported {
    if (address === SESSION_IDEAS_REF) {
        return { kind: "sessionideas" };
    }
    if (address === CLEAN_SLATE_REF) {
        return { kind: "cleanslate" };
    }
    // a project name may hold ":", so this kind alone splits at the first one
    if (address?.startsWith(MEMHYGIENE_PREFIX)) {
        const project = address.slice(MEMHYGIENE_PREFIX.length);
        return project !== "" ? { kind: "memhygiene", project } : { kind: "unsupported", message: CANNOT_OPEN };
    }
    // board:<project>/<boardId>: a project name may hold ":" or "/", a board id (a slug) neither, so it splits at the last "/"
    if (address?.startsWith(BOARD_PREFIX)) {
        return parseBoard(address.slice(BOARD_PREFIX.length));
    }
    const parts = (address ?? "").split(":");
    if (parts.length !== 2 || parts[0] === "" || parts[1] === "") {
        return { kind: "unsupported", message: CANNOT_OPEN };
    }
    const [kind, id] = parts;
    const anchor = hint?.anchor || undefined;
    switch (kind) {
        case "run":
            return { kind: "run", runId: id };
        case "channel":
            return { kind: "channel", channelId: id };
        case "dag":
            return parseDag(id);
        case "tab":
        case "agent":
            return { kind: "agent", tabId: id };
        case "task":
            return { kind: "record", dossierId: id, anchor };
        // memory: and vault:+memory still arrive from persisted turns and effort WorkRefs
        case "memnote":
        case "memory":
            return { kind: "note", noteId: id };
        case "effort":
            return { kind: "effort", effortId: id };
        case "vault":
            return parseVaultNode(id, hint?.sourceType);
        case "canvas":
            return parseCanvas(id);
        case "brainstorm":
            return isCanvasSegment(id)
                ? { kind: "brainstorm", topic: id }
                : { kind: "unsupported", message: CANNOT_OPEN };
        case "council":
            return { kind: "council", councilId: id };
        case "pair":
            return { kind: "pair", pairId: id };
        case "workflowscan":
            return { kind: "workflowscan", runId: id };
        case "session":
            return { kind: "session", sessionId: id };
        case "study":
            return parseStudy(id);
        default:
            return { kind: "unsupported", message: CANNOT_OPEN };
    }
}

// a tip id is a slug of the catalogue (studytips.ts): lower-case words and digits joined by "-"
const TIP_ID = /^[a-z][a-z0-9-]*$/;

// study:<tab>[#<tipId>]: only Tips has rows to land on, so only it takes a tip
function parseStudy(id: string): OpenTarget | Unsupported {
    const [tab, tip, ...rest] = id.split("#");
    if (rest.length > 0 || (tip != null && (tab !== "tips" || !TIP_ID.test(tip)))) {
        return { kind: "unsupported", message: CANNOT_OPEN };
    }
    if (tab === "overview" || tab === "words" || tab === "read" || tab === "test") {
        return { kind: "study", tab };
    }
    if (tab === "tips") {
        return tip != null ? { kind: "study", tab, tip } : { kind: "study", tab };
    }
    return { kind: "unsupported", message: CANNOT_OPEN };
}

function parseBoard(rest: string): OpenTarget | Unsupported {
    const slash = rest.lastIndexOf("/");
    const project = rest.slice(0, slash);
    const boardId = rest.slice(slash + 1);
    if (slash < 0 || project === "" || boardId === "") {
        return { kind: "unsupported", message: CANNOT_OPEN };
    }
    return { kind: "board", project, boardId };
}

// dag:<oid>[#<taskId>]: the graph, with one task selected when named
function parseDag(id: string): OpenTarget | Unsupported {
    const [dagId, taskId, ...rest] = id.split("#");
    if (dagId === "" || taskId === "" || rest.length > 0) {
        return { kind: "unsupported", message: CANNOT_OPEN };
    }
    return taskId != null ? { kind: "dag", dagId, taskId } : { kind: "dag", dagId };
}

// vault:<id> named a node without its collection. The card's source type recovers the collection — except for
// a decision, whose record the card never recorded.
function parseVaultNode(id: string, sourceType: string | undefined): OpenTarget | Unsupported {
    if (sourceType == null || sourceType === "" || sourceType === "dossier") {
        return { kind: "record", dossierId: id };
    }
    if (sourceType === "memory") {
        return { kind: "note", noteId: id };
    }
    if (sourceType === "decision") {
        return { kind: "unsupported", message: CANNOT_LOCATE_RECORD };
    }
    return { kind: "unsupported", message: CANNOT_OPEN };
}

// a design-local topic and board are single path segments; anything that could walk the tree is refused here
const CANVAS_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const BOARD_EXT = ".dc.html";

// exported for the router, which also lands canvas targets built in code rather than parsed here
export function isCanvasSegment(s: string): boolean {
    return CANVAS_SEGMENT.test(s) && !s.includes("..");
}

function parseCanvas(id: string): OpenTarget | Unsupported {
    const [topic, board, ...rest] = id.split("/");
    if (rest.length > 0 || !isCanvasSegment(topic)) {
        return { kind: "unsupported", message: CANNOT_OPEN };
    }
    if (board == null) {
        return { kind: "canvas", topic };
    }
    if (!isCanvasSegment(board)) {
        return { kind: "unsupported", message: CANNOT_OPEN };
    }
    return { kind: "canvas", topic, board: board.endsWith(BOARD_EXT) ? board : board + BOARD_EXT };
}
