// Page-side stand-ins for the board commands, shared by the boards scenarios (scenarios-boards-split.mjs, -chat.mjs,
// -library.mjs). Final must never start a real drawer, so the page's RpcApi.Board* methods are replaced here: a board is
// a fixture in the page (its info, its talk, its file with a rev, its answer inbox), the commands read and write that,
// and every call is recorded. A fixture reaches the page's own board:update handlers through feedBoardUpdate, so the
// real applier lands a fed answer (in the open canvas, or in the fixture file through BoardReadCommand and
// BoardSaveCommand) and the real stores reload.
//
//   installBoardStubs / removeBoardStubs   replace / restore the commands (removing deletes the page's fixture state)
//   putBoard      one fixture board: its info, its talk (agent and turns) and its drawing, at rev rev-0
//   putTurns      replace a board's turns (the talk the page reads) and tell the page
//   putAnswer     leave an answer in a board's inbox, as wavesrv does for a drawer's reply
//   putUndo       set the snapshot a board's Undo takes its latest drawn turn back from (the ack stub sets it on its own)
//   failNextAnswer   make the next BoardAnswerSendCommand throw a reason, once
//   feedBoardUpdate  publish a board:update event to the page's handlers
//   boardCalls    the recorded calls of one command, in order
//   boardFile     a board's fixture file as the page holds it: its rev and its parsed elements
//   boardPage     a page-side function body with the app's modules and the fixture state (see below)
//   rectElement   an Excalidraw rectangle element for a fixture drawing
//   iconElements  an icon of pkg/boarddrawer/icons.json as Go sends it for a graph node's `iconElements`
//   addIconSkeletons  an `add` icon entry as Go expands it: holder, strokes and label in one group
//
// The stubs behave as wavesrv does where a scenario needs it: BoardAnswerAckCommand marks the turn answered (or failed,
// with the error) and publishes talk and list updates; BoardAskStopCommand stops the answering turn and
// BoardAskRetryCommand runs a turn again (the status line's Stop and Retry). BoardSaveCommand is rev-guarded. The ack also
// keeps the undo it carries on the talk (`talk.undo`, replacing the one before, as Drawer.Answered does), and the `marks`
// it carries on the turn (`BoardTurn.marks`, the shapes the landing added and changed, as Drawer.Answered keeps them): a
// copy, written as wavesrv writes it (an empty list is left out, so a landing that marked nothing leaves `marks: {}`), and
// none on a turn whose ack carries none (a turn from before). History's press reads them (boardtalkmodel.ts historyRows).
// BoardUndoBeginCommand holds the board and returns the snapshot with the hold's `holdid`, or refuses (a turn waits or
// answers, another undo holds the board, no snapshot); BoardUndoDoneCommand releases the hold it names, then drops the snapshot and stamps the turn
// `undonets`, refusing a turn that is not the snapshot's, or with an `error` keeps the snapshot. The commands the old ask
// box and turn rows called (ask, reroute) are not stubbed: nothing in the page calls them any more.
// BoardAnswerSendCommand, the answer box's send, takes what wavesrv takes: it refuses an answer with no words or no
// question, and otherwise appends the turn wavesrv makes (kind `answer`, the words as its `question`, the question it
// answers as `answerto`, the box in `selectedids`, state `forwarded`, forward `waiting`; no drawer runs) and publishes the
// talk and the list. Every call is recorded, a failed one too; failNextAnswer makes the next one throw its reason and add
// nothing, as a wavesrv that cannot take the answer does.

import { readFileSync } from "node:fs";
import { agentPage } from "./agent-page-fixtures.mjs";

export const BOARD_COMMANDS = [
    "BoardListCommand",
    "BoardReadCommand",
    "BoardSaveCommand",
    "BoardTalkCommand",
    "BoardAskStopCommand",
    "BoardAskRetryCommand",
    "BoardAnswerInboxCommand",
    "BoardAnswerAckCommand",
    "BoardTakeOverCommand",
    "BoardDeleteCommand",
    "BoardRenameCommand",
    "BoardUndoBeginCommand",
    "BoardUndoDoneCommand",
    "BoardAnswerSendCommand",
];

const q = JSON.stringify;

const FX = `
    const fx = (window.__boardsFx ??= { boards: {}, talks: {}, files: {}, inbox: {}, calls: {}, revs: 0 });
    const { RpcApi } = await mod("app/store/wshclientapi.ts");
    const feed = async (data) => (await mod("app/store/wps.ts")).handleWaveEvent({ event: "board:update", data });
    const record = (name, data) => (fx.calls[name] ??= []).push(structuredClone(data));
`;
const page = (h, body) => agentPage(h, `${FX} ${body}`);

// an async function's body run in the page with the app's modules (`mod`, `globalStore`, `agentsModel`) and the fixture
// state: `fx`, `RpcApi`, `feed(boardUpdateData)` and `record(name, data)`
export const boardPage = page;

export const installBoardStubs = (h) =>
    page(
        h,
        `// every resource the page fetches from now on, for a step that reads where the fonts came from: the page's own
        // timing buffer is full of the dev server's modules, and a canvas drawn before that step (the split beside Chat)
        // fetches them first
        if (fx.observer == null) {
            fx.resources = [];
            fx.observer = new PerformanceObserver((list) => fx.resources.push(...list.getEntries().map((e) => e.name)));
            fx.observer.observe({ type: "resource" });
        }
        // a labelled box is one shape and a drawing's frame is not one (the canvas and the wire count the same way)
        const shapeCount = (data) => {
            try {
                return (JSON.parse(data).elements ?? []).filter((e) => !e.isDeleted && e.type !== "frame" && !(e.type === "text" && e.containerId != null)).length;
            } catch {
                return 0;
            }
        };
        const talkOf = (b) => fx.talks[b.id] ?? { project: b.project, boardid: b.id, turns: [] };
        // BoardInfo as wavesrv derives it from the talk and the file
        const infoOf = (b) => {
            const talk = talkOf(b);
            const turns = talk.turns;
            const last = turns.at(-1);
            // boardstore drawnTs: answered turns that changed shapes and were not undone
            const drawn = turns.filter((t) => t.state === "answered" && !t.undonets && (t.added ?? 0) + (t.changed ?? 0) + (t.removed ?? 0) > 0);
            const drawnts = Math.max(0, ...drawn.map((t) => t.answeredts ?? 0));
            const shapes = shapeCount(fx.files[b.id].data);
            return {
                ...b,
                turns: turns.length,
                // the wire omits a count of 0 (omitempty): an empty board's row has no shapes at all
                ...(shapes > 0 ? { shapes } : {}),
                drawnts: drawnts || undefined,
                activets: Math.max(b.createdts, ...turns.map((t) => Math.max(t.ts, t.answeredts ?? 0))),
                state: last?.state === "answering" || last?.state === "waiting" ? "answering" : last?.state === "failed" ? "failed" : undefined,
                agenttabid: talk.agent?.tabid,
                agenttitle: talk.agent?.title,
            };
        };
        const turnById = (boardId, turnId) => fx.talks[boardId]?.turns.find((t) => t.id === turnId);
        const talkChanged = async (boardId, turn) => {
            const b = fx.boards[boardId];
            await feed({ project: b.project, boardid: boardId, what: "talk", turnid: turn?.id, state: turn?.state });
            await feed({ project: b.project, boardid: boardId, what: "list" });
        };
        RpcApi.BoardListCommand = async (_c, d) => {
            const boards = Object.values(fx.boards).filter((b) => !d.project || b.project === d.project).map(infoOf);
            boards.sort((a, b) => b.activets - a.activets);
            return structuredClone({ boards });
        };
        RpcApi.BoardTalkCommand = async (_c, d) => structuredClone(talkOf(fx.boards[d.boardid] ?? { id: d.boardid, project: d.project }));
        RpcApi.BoardReadCommand = async (_c, d) => {
            record("BoardReadCommand", d);
            const file = fx.files[d.boardid];
            if (file == null) throw new Error("no such board " + d.boardid);
            return { info: structuredClone(infoOf(fx.boards[d.boardid])), data: file.data, rev: file.rev };
        };
        RpcApi.BoardSaveCommand = async (_c, d) => {
            record("BoardSaveCommand", d);
            const file = fx.files[d.boardid];
            if (d.baserev !== file.rev) return { conflict: true };
            file.data = d.data;
            file.rev = "rev-" + ++fx.revs;
            return { rev: file.rev };
        };
        RpcApi.BoardAnswerInboxCommand = async (_c, d) => structuredClone(fx.inbox[d.boardid] ?? []);
        RpcApi.BoardAnswerAckCommand = async (_c, d) => {
            record("BoardAnswerAckCommand", d);
            fx.inbox[d.boardid] = (fx.inbox[d.boardid] ?? []).filter((a) => a.id !== d.answerid);
            const turn = turnById(d.boardid, d.turnid);
            if (turn != null) {
                if (d.error) {
                    // a failed landing changed nothing: the snapshot of the turn before stays valid
                    Object.assign(turn, { state: "failed", reason: d.error, answeredts: Date.now() });
                } else {
                    const was = turn.state === "answered";
                    Object.assign(turn, { state: "answered", shapeids: d.shapeids ?? [], added: (d.shapeids ?? []).length, answeredts: Date.now() });
                    // the turn keeps the marks as Go's omitempty writes them: present (maybe an empty object) when the ack carries them
                    if (d.marks != null) {
                        turn.marks = {
                            ...(d.marks.added?.length ? { added: [...d.marks.added] } : {}),
                            ...(d.marks.changed?.length ? { changed: [...d.marks.changed] } : {}),
                        };
                    } else {
                        delete turn.marks;
                    }
                    // the first ack of a turn replaces the snapshot (no undo in it clears it); a repeated ack never does
                    if (!was) {
                        const talk = fx.talks[d.boardid];
                        if (d.undo) talk.undo = { turnid: d.turnid, data: d.undo };
                        else delete talk.undo;
                    }
                }
            }
            await talkChanged(d.boardid, turn);
        };
        // an Undo begins as wavesrv's does: the board is held for the undo and the snapshot comes back; refused (and
        // nothing held) while a turn waits or answers, while another undo holds the board, or when there is no snapshot
        RpcApi.BoardUndoBeginCommand = async (_c, d) => {
            record("BoardUndoBeginCommand", d);
            const talk = fx.talks[d.boardid];
            if (talk == null) throw new Error("no such board " + d.boardid);
            if (talk.turns.some((t) => t.state === "answering" || t.state === "waiting")) throw new Error("a turn is drawing on this board: undo once its drawing has landed");
            if ((fx.held ??= {})[d.boardid]) throw new Error("an undo is taking the board's latest turn back: try again in a moment");
            if (talk.undo == null) throw new Error("this board has no turn to undo");
            fx.holds = (fx.holds ?? 0) + 1;
            const holdid = "hold-" + fx.holds;
            fx.held[d.boardid] = holdid;
            return { ...structuredClone(talk.undo), holdid };
        };
        // the board is handed back whatever the done says, but only from the hold the done names; with an Error the undo
        // changed nothing and the snapshot stays, else the snapshot goes once used and the turn is stamped undone, and a
        // turn that is not the snapshot's is refused
        RpcApi.BoardUndoDoneCommand = async (_c, d) => {
            record("BoardUndoDoneCommand", d);
            if (d.holdid && (fx.held ??= {})[d.boardid] === d.holdid) delete fx.held[d.boardid];
            if (d.error) return;
            const talk = fx.talks[d.boardid];
            if (talk?.undo?.turnid !== d.turnid) throw new Error("only the latest drawn turn can be undone");
            delete talk.undo;
            const turn = turnById(d.boardid, d.turnid);
            if (turn != null) turn.undonets = Date.now();
            await talkChanged(d.boardid, turn);
        };
        RpcApi.BoardAskStopCommand = async (_c, d) => {
            record("BoardAskStopCommand", d);
            const turn = fx.talks[d.boardid]?.turns.find((t) => t.state === "answering");
            if (turn != null) turn.state = "stopped";
            await talkChanged(d.boardid, turn);
        };
        RpcApi.BoardAskRetryCommand = async (_c, d) => {
            record("BoardAskRetryCommand", d);
            const turn = turnById(d.boardid, d.turnid);
            if (turn != null) Object.assign(turn, { state: "answering", startedts: Date.now(), reason: undefined });
            await talkChanged(d.boardid, turn);
        };
        // the board is tied to the picked tab, named as the roster names it
        RpcApi.BoardTakeOverCommand = async (_c, d) => {
            record("BoardTakeOverCommand", d);
            const b = fx.boards[d.boardid];
            if (b == null) throw new Error("no such board " + d.boardid);
            const title = globalStore.get(agentsModel().agentsAtom).find((a) => a.id === d.tabid)?.name ?? d.tabid;
            (fx.talks[d.boardid] ??= talkOf(b)).agent = { tabid: d.tabid, title };
            await talkChanged(d.boardid);
            return structuredClone(infoOf(b));
        };
        // the person's answer from an answer box: recorded first (a refused call too), then refused or turned into the
        // forwarded answer turn, as wavesrv does it (see the header)
        RpcApi.BoardAnswerSendCommand = async (_c, d) => {
            record("BoardAnswerSendCommand", d);
            if (fx.failAnswer != null) {
                const reason = fx.failAnswer;
                fx.failAnswer = null;
                throw new Error(reason);
            }
            const b = fx.boards[d.boardid];
            if (b == null) throw new Error("board " + d.boardid + " not found");
            if (!d.words || !d.question) throw new Error("an answer needs its words and the question it answers");
            const talk = (fx.talks[d.boardid] ??= talkOf(b));
            const turn = {
                id: "t-answer-" + (talk.turns.filter((t) => t.kind === "answer").length + 1),
                ts: Date.now(),
                kind: "answer",
                question: d.words,
                answerto: d.question,
                selectedids: [d.shapeid],
                ...(d.drawingid ? { drawingid: d.drawingid } : {}),
                state: "forwarded",
                forward: { state: "waiting" },
            };
            talk.turns.push(turn);
            await talkChanged(d.boardid, turn);
        };
        // the board leaves the fixture, as the trash takes it, and the lists hear of it
        RpcApi.BoardDeleteCommand = async (_c, d) => {
            record("BoardDeleteCommand", d);
            if (fx.boards[d.boardid] == null) throw new Error("board " + d.boardid + " not found");
            delete fx.boards[d.boardid];
            delete fx.talks[d.boardid];
            await feed({ project: d.project, boardid: d.boardid, what: "list" });
        };
        // the name changes in the fixture's info and its file's arc record, refused as wavesrv does when blank or another
        // board of the project has it, and the lists hear of it
        RpcApi.BoardRenameCommand = async (_c, d) => {
            record("BoardRenameCommand", d);
            const b = fx.boards[d.boardid];
            if (b == null) throw new Error("board " + d.boardid + " not found");
            const name = (d.name ?? "").trim();
            if (name === "") throw new Error("a board needs a name");
            const twin = Object.values(fx.boards).find((o) => o.id !== b.id && o.project === b.project && o.name.trim().toLowerCase() === name.toLowerCase());
            if (twin != null) throw new Error("another board of " + b.project + " is named " + JSON.stringify(twin.name) + " (board:" + twin.id + ")");
            b.name = name;
            const file = fx.files[b.id];
            const parsed = JSON.parse(file.data);
            parsed.arc = { ...parsed.arc, name };
            file.data = JSON.stringify(parsed);
            file.rev = "rev-" + ++fx.revs;
            await feed({ project: b.project, boardid: b.id, what: "list" });
            return structuredClone(infoOf(b));
        };
        return true;`
    );

// the commands go back to the generated client's own, and the fixture state goes
export const removeBoardStubs = (h) =>
    page(
        h,
        `for (const name of ${q(BOARD_COMMANDS)}) delete RpcApi[name];
        fx.observer?.disconnect();
        delete window.__boardsFx;
        return true;`
    );

// An Excalidraw rectangle as a fixture drawing holds it. `label` is not part of an element: the drawer's skeletons carry
// one, a fixture file holds the box and its bound text apart (see boxElements).
export function rectElement(id, x, y, width, height, extra = {}) {
    return {
        id,
        type: "rectangle",
        x,
        y,
        width,
        height,
        strokeColor: "#1e1e1e",
        backgroundColor: "transparent",
        fillStyle: "solid",
        strokeWidth: 2,
        strokeStyle: "solid",
        roundness: null,
        roughness: 1,
        opacity: 100,
        angle: 0,
        seed: 1,
        version: 1,
        versionNonce: 1,
        index: null,
        isDeleted: false,
        groupIds: [],
        frameId: null,
        boundElements: null,
        updated: 1,
        link: null,
        locked: false,
        ...extra,
    };
}

// a labelled box as Excalidraw stores it: the rectangle and its bound text, linked both ways. fontFamily 5 is
// Excalifont, which Excalidraw carries inside its bundle; another (6 Nunito, 8 Comic Shanns) is fetched from the fonts url.
export function boxElements(id, x, y, label, fontFamily = 5) {
    const w = 180;
    const h = 70;
    return [
        rectElement(id, x, y, w, h, { boundElements: [{ type: "text", id: `${id}-label` }] }),
        {
            ...rectElement(`${id}-label`, x + 40, y + 22, w - 80, 25),
            type: "text",
            text: label,
            originalText: label,
            fontSize: 20,
            fontFamily,
            textAlign: "center",
            verticalAlign: "middle",
            containerId: id,
            autoResize: true,
            lineHeight: 1.25,
        },
    ];
}

// a free text, as a part's title (boardparts.ts names a part by its top-most text)
export function textElement(id, x, y, text, fontFamily = 5) {
    return {
        ...rectElement(id, x, y, Math.max(40, text.length * 11), 25),
        type: "text",
        text,
        originalText: text,
        fontSize: 20,
        fontFamily,
        textAlign: "left",
        verticalAlign: "top",
        containerId: null,
        autoResize: true,
        lineHeight: 1.25,
    };
}

// --- icons. Go is the table's only reader in the app (pkg/boarddrawer/icon.go); a fixture has no Go, so these read the
// same file and write what the spec says Go writes: the table's elements scaled to the icon's size, with strokeWidth 2 and
// roughness 1 stamped, strokeColor only when one is given (the board's default stroke otherwise) and the table's fills
// kept. A fixture that gives a backgroundColor is not supported: none needs one.

let iconTable = null;
const iconsOf = () => (iconTable ??= JSON.parse(readFileSync(new URL("../../pkg/boarddrawer/icons.json", import.meta.url), "utf8")));
const round2 = (n) => Math.round(n * 100) / 100;

/** The elements of the table's icon `name`, in the box of `size` (64 is the table's own) at the origin, as Go sends them in
 *  a graph node's `iconElements` (no ids, no groups). A line's x, y is its first point and its points run from there. */
export function iconElements(name, { size = 64, strokeColor } = {}) {
    const icon = iconsOf()[name];
    if (icon == null) throw new Error(`no icon "${name}" in pkg/boarddrawer/icons.json`);
    const k = size / 64;
    return icon.elements.map((el) => {
        const out = { ...el, x: round2(el.x * k), y: round2(el.y * k), width: round2(el.width * k), height: round2(el.height * k) };
        if (el.points) out.points = el.points.map(([px, py]) => [round2(px * k), round2(py * k)]);
        return { ...out, strokeWidth: 2, roughness: 1, ...(strokeColor ? { strokeColor } : {}) };
    });
}

// words to lines of at most `max` characters, a word longer than that on a line of its own
function wrapWords(text, max) {
    const lines = [];
    for (const word of text.split(/\s+/).filter((w) => w !== "")) {
        const last = lines.length - 1;
        if (last >= 0 && [...lines[last]].length + 1 + [...word].length <= max) lines[last] += ` ${word}`;
        else lines.push(word);
    }
    return lines;
}

/** An `add` icon entry as Go expands it (spec "An add icon entry"): the transparent holder that keeps `id` (x, y its
 *  top-left corner, wide enough for the label and tall enough for icon and label, with 8 of padding), the icon's strokes
 *  `<id>-icon-<n>` (n from 0, as Go numbers them), and the label `<id>-label` wrapped at 16 characters, 8 under the icon and centred on it, in one group.
 *  The holder's width is Go's guess of the label's (11 per character at 20px), as the canvas measures it for real; the
 *  label's x is the holder's middle, since Excalidraw anchors a centered text skeleton by its middle. */
export function addIconSkeletons({ id, name, x, y, size = 64, label = name, group = `${id}-1a2b3c4d`, strokeColor }) {
    const lines = wrapWords(label, 16);
    const labelW = Math.max(...lines.map((l) => [...l].length)) * 20 * 0.55;
    const labelH = lines.length * 25;
    const width = round2(Math.max(size, labelW) + 16);
    const height = size + 8 + labelH + 16;
    const [ox, oy] = [x + (width - size) / 2, y + 8];
    const groupIds = [group];
    return [
        { type: "rectangle", id, x, y, width, height, strokeColor: "transparent", backgroundColor: "transparent", customData: { icon: name }, groupIds },
        ...iconElements(name, { size, strokeColor }).map((el, i) => ({ ...el, id: `${id}-icon-${i}`, x: round2(el.x + ox), y: round2(el.y + oy), groupIds })),
        {
            type: "text",
            id: `${id}-label`,
            x: round2(x + width / 2), // the label's middle: a centered text skeleton's x is its anchor, as Excalidraw lays it out
            y: y + 8 + size + 8,
            text: lines.join("\n"),
            fontSize: 20,
            textAlign: "center",
            groupIds,
            ...(strokeColor ? { strokeColor } : {}),
        },
    ];
}

// One fixture board. `agent` is the tab the board is tied to ({ tabid, title }), `turns` its talk, `elements` its drawing.
export const putBoard = (h, { id, name, project, agent, turns = [], elements = [], createdts = Date.now() - 3_600_000 }) =>
    page(
        h,
        `fx.boards[${q(id)}] = { id: ${q(id)}, name: ${q(name)}, project: ${q(project)}, path: "/fixture/" + ${q(id)} + ".excalidraw", createdts: ${createdts} };
        fx.talks[${q(id)}] = { project: ${q(project)}, boardid: ${q(id)}, agent: ${q(agent)}, turns: ${q(turns)} };
        fx.files[${q(id)}] = {
            rev: "rev-0",
            data: JSON.stringify({ arc: { name: ${q(name)}, createdts: ${createdts} }, type: "excalidraw", version: 2, source: "arc",
                elements: ${q(elements)}, appState: {}, files: {} }),
        };
        fx.inbox[${q(id)}] = [];
        delete (fx.held ??= {})[${q(id)}];
        await feed({ project: ${q(project)}, boardid: ${q(id)}, what: "list" });
        return true;`
    );

// replace a board's turns, and tell the page its talk changed
export const putTurns = (h, boardId, turns) =>
    page(
        h,
        `fx.talks[${q(boardId)}].turns = ${q(turns)};
        const b = fx.boards[${q(boardId)}];
        await feed({ project: b.project, boardid: ${q(boardId)}, what: "talk" });
        await feed({ project: b.project, boardid: ${q(boardId)}, what: "list" });
        return true;`
    );

// the snapshot Undo takes the board's latest drawn turn back from: `undo` is a TurnUndo (boardundo.ts), kept as text
export const putUndo = (h, boardId, turnId, undo) =>
    page(
        h,
        `fx.talks[${q(boardId)}].undo = { turnid: ${q(turnId)}, data: JSON.stringify(${q(undo)}) };
        const b = fx.boards[${q(boardId)}];
        await feed({ project: b.project, boardid: ${q(boardId)}, what: "talk" });
        return true;`
    );

export const putAnswer = (h, boardId, answer) =>
    page(
        h,
        `const b = fx.boards[${q(boardId)}];
        (fx.inbox[${q(boardId)}] ??= []).push({ project: b.project, boardid: ${q(boardId)}, ts: Date.now(), ...${q(answer)} });
        return true;`
    );

// the next BoardAnswerSendCommand throws `reason` once and adds no turn (the page shows it under the answer box)
export const failNextAnswer = (h, reason) => page(h, `fx.failAnswer = ${q(reason)}; return true;`);

export const feedBoardUpdate = (h, data) => page(h, `await feed(${q(data)}); return true;`);

export const boardCalls = (h, name) => page(h, `return structuredClone(fx.calls[${q(name)}] ?? []);`);

export const boardFile = (h, boardId) =>
    page(
        h,
        `const file = fx.files[${q(boardId)}];
        return file == null ? null : { rev: file.rev, elements: JSON.parse(file.data).elements };`
    );
