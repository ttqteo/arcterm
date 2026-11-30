// Fixtures for the pair scenarios (pair-conversation, pair-decided, pair-header, pair-tree; docs/superpowers/specs/
// 2026-11-25-agent-pair-judge-design.md). No agent runs and wavesrv is never asked: the roster goes in the page's dev mock
// roster (setRoster in agent-page-fixtures.mjs), the pair in the page's dev mock pairs (devMockPairsAtom, pairstore.ts),
// the resting judges (launched judges whose newest pair has ended) in the page's dev mock resting list
// (devMockRestingAtom), and the eight RpcApi.Pair*Command methods are replaced by stubs that record what the page calls.
//
//   PAIR            the ids: the worker, the judge, and `other`, a live agent in no pair (the second judge of a two-judge view)
//   PAUSE_IDS       the ids of the pause messages pausedPairView writes: the newest and, with olderPause, the earlier one
//   RESUME_ERROR    the text the resume stub fails with while the page's failResume flag is set
//   pairRoster      the dev mock roster: the worker "Plan oracle-tightening", its judge, and `other`, all in mit-thesis; with
//                   { workerTranscript } the worker reads that transcript (writeWorkerTranscript)
//   WORKER_REPLIES, writeWorkerTranscript
//                   the worker's two-turn fixture transcript (pair-header's ⚖ Judge this reply steps) and the uuids of its
//                   replies
//   ROUND_PROJECT, ROUND_REPLIES, writeRoundsTranscript, roundView
//                   chat-judge-reply's fixtures: the worker's six-reply transcript (ROUND_REPLIES holds each reply's uuid and
//                   text) and the PairView of one judge round that started from one of those replies (reading, live or
//                   ended), whose first worker message is that reply's text, so Chat marks it
//   pairView        the R1 board's exchange in English, as the PairView wavesrv would send it
//   pausedPairView  the same pair stopped: its last message is a pause that carries the R1 Decided list
//   seedPair        set the page's dev mock pairs (null clears them, and the server's answer shows again)
//   seedResting     set the page's dev mock resting judges, [{ tab, name, workertab, pairid }] (null clears them; [] is
//                   a mock of no resting judge at all)
//   stubPairRpc     replace the eight commands in the page; restorePairRpc puts the generated client's own back.
//                   PairListCommand answers { pairs, resting } from the two mocks
//   setPairResumeFails  make the resume stub fail (or work again) from now on
//   pairRpcCalls    what the page called through the stubs: one command's calls, or every command's
//
// pairView(now, { judges: 1 }) is board R1: five messages (the board's four, and the opening one the first judge message
// quotes), a held `python study_pilot.py --tag benigngate_probe` on the last, one Waits-on-you item with its chip, two
// Agreed and one Still open. With { judges: 2 } the `other` agent joins as a second judge and adds one message, so the
// right-side messages name their judge. The pair relays, and a judge owes an answer to the working agent's newest message.
//
// pausedPairView(now, { reason, canresume, summary, olderPause }) is that pair stopped for `reason` (no-new-points,
// settled, token-cap or judges-gone): one more message, the pause, whose text is the server's "Paused: …" line and whose
// `pause` holds the reason, the judge's `summary` ("" for none) and a copy of the R1 Decided list. `canresume` is what
// the server would say (always false for judges-gone, whose judge is marked gone). `olderPause: true` adds an earlier
// pause message, in the middle of the exchange, with the same Decided list: a pair that paused and went on.

import { agentPage, assistantText, toolResult, toolUse, userText, writeTranscript } from "./agent-page-fixtures.mjs";

export const PAIR = {
    id: "pair-fx-1",
    project: "mit-thesis",
    // the agents' tabs; the first eight characters are the short ids the UI shows (61483cd6, 4c6ba858, 9e0f1a2b)
    worker: "61483cd6-5c1e-4b2a-9d3f-1a2b3c4d5e6f",
    judge: "4c6ba858-0d7e-4f31-8a90-b1c2d3e4f5a6",
    other: "9e0f1a2b-3c4d-4e5f-8a6b-7c8d9e0f1a2b",
};

export const PAIR_COMMANDS = [
    "PairListCommand",
    "PairGetCommand",
    "PairBriefCommand",
    "PairStartCommand",
    "PairSayCommand",
    "PairRunNowCommand",
    "PairUnpairCommand",
    "PairResumeCommand",
];

export const HELD_COMMAND = "python study_pilot.py --tag benigngate_probe";

// what the resume stub fails with while window.__pairFx.failResume is set (setPairResumeFails): an error the server's
// refusals read like, so the error line a scenario looks for has real words
export const RESUME_ERROR = "nothing to resume: send a message to go on";

// the ids of the pause messages pausedPairView writes
export const PAUSE_IDS = { newest: "pm-pause", older: "pm-pause-older" };

const MIN = 60_000;

// pairRoster(now, { workerTranscript }): `workerTranscript` is the path of a .jsonl the worker's Chat reads (workerTranscript
// below writes one), so its replies are drawn and ⚖ Judge this reply sits under them; left out, the worker has none, as
// every scenario but pair-header has it.
export function pairRoster(now, { workerTranscript } = {}) {
    const ctx = (contextpct) => ({ contextpct, contextmax: 200000 });
    const said = (text) => [{ kind: "message", text }];
    return [
        {
            id: PAIR.worker,
            name: "Plan oracle-tightening",
            project: PAIR.project,
            task: "Plan oracle-tightening",
            state: "idle",
            agent: "claude",
            model: "sonnet 5.5",
            usage: ctx(58),
            idleSince: now - 12_000,
            blockId: "fx-blk-pair-worker",
            previousInfo: said("Accepted both points. Drafting amendment §16.8."),
            ...(workerTranscript != null ? { transcriptPath: workerTranscript } : {}),
        },
        {
            id: PAIR.judge,
            name: "Judge: Plan oracle-tightening",
            project: PAIR.project,
            task: "Judge the oracle-tightening plan",
            state: "working",
            agent: "claude",
            model: "opus 5.5",
            usage: ctx(37),
            activeMs: 12_000,
            activity: "reading study_pilot.py",
            blockId: "fx-blk-pair-judge",
            previousInfo: said("Reading the pilot harness before I answer."),
        },
        {
            id: PAIR.other,
            name: "Pull history and sync",
            project: PAIR.project,
            task: "Pull history and sync",
            state: "idle",
            agent: "claude",
            model: "opus 5.5",
            usage: ctx(42),
            idleSince: now - 60_000,
            blockId: "fx-blk-pair-other",
            previousInfo: said("Synced the pull history."),
        },
    ];
}

// The replies of the worker's fixture transcript (writeWorkerTranscript), each with the uuid of its record, which is what
// ⚖ Judge this reply pairs from. Two turns: the first is split by a tool call, so its `early` prose is not its reply (⚖ sits
// under `older` only); the second holds `latest`.
export const WORKER_REPLIES = {
    early: { uuid: "fx-reply-early", text: "Reading the pilot harness before I draft anything." },
    older: { uuid: "fx-reply-older", text: "Drafted amendment §16.8: threshold 50%, known-deviation, denominator 164." },
    latest: { uuid: "fx-reply-latest", text: "Pilot of 6 cases drawn from the dev split, outside the 305 test split." },
};

// Writes the worker's transcript under `dir` (a temp dir the scenario owns, so nothing goes into ~/.claude/projects) and
// returns its path, for pairRoster's `workerTranscript`. Two turns, each ending in a reply with a uuid (WORKER_REPLIES).
export function writeWorkerTranscript(dir, now) {
    const at = (agoMs, extra = {}) => ({ cwd: dir, ts: new Date(now - agoMs).toISOString(), ...extra });
    return writeTranscript(dir, "pair-header-worker", [
        userText("Plan the oracle tightening.", at(40 * MIN)),
        assistantText(WORKER_REPLIES.early.text, at(39 * MIN, { uuid: WORKER_REPLIES.early.uuid })),
        toolUse("toolu_fx_pair_read", "Read", { file_path: `${dir}\\study_pilot.py` }, at(38 * MIN)),
        toolResult("toolu_fx_pair_read", "def run_pilot(cases): ...", at(37 * MIN)),
        assistantText(WORKER_REPLIES.older.text, at(36 * MIN, { uuid: WORKER_REPLIES.older.uuid })),
        userText("Now the pilot cases.", at(20 * MIN)),
        assistantText(WORKER_REPLIES.latest.text, at(19 * MIN, { uuid: WORKER_REPLIES.latest.uuid })),
    ]);
}

// ---- the judge round's mark in Chat (chat-judge-reply; frontend/app/view/agents/pairmark.ts, chatpairmark.tsx) ----

// The project of the chat-judge-reply fixtures, one no cockpit has registered: Chat reads the ended pairs of the agent's
// registered project path, and an unregistered name has none, so it reads every project's (the mock keeps them all)
export const ROUND_PROJECT = "fx-chat-judge-reply";

// The six turns of the round scenario's worker, each a person's ask and one reply with its record uuid. A pair starts from one
// reply, and Chat finds it by the pair's first worker message: that message's text is the reply's text, word for word.
export const ROUND_REPLIES = [
    { uuid: "fx-round-1", ask: "Read the pilot harness first.", text: "Read the pilot harness: the gate runs before the first case." },
    { uuid: "fx-round-2", ask: "Write the threshold down.", text: "Drafted amendment §16.8: threshold 50%, known-deviation, denominator 164." },
    { uuid: "fx-round-3", ask: "Pick the pilot cases.", text: "Picked 6 pilot cases from the dev split, outside the 305 test split." },
    { uuid: "fx-round-4", ask: "Run the pilot.", text: "Ran the pilot: 6 of 6 cases passed the gate, token compliance 83%." },
    { uuid: "fx-round-5", ask: "Put the results in the plan.", text: "Wrote the pilot table into §16.9 and linked it from the summary." },
    { uuid: "fx-round-6", ask: "Open the pull request.", text: "Opened the pull request with the amendment and the pilot results." },
];

// Writes the round scenario's worker transcript under `dir` (a temp dir the scenario owns) and returns its path, for
// pairRoster's `workerTranscript`: ROUND_REPLIES as six turns, ten minutes apart, the last ten minutes before `now`.
export function writeRoundsTranscript(dir, now) {
    const lines = ROUND_REPLIES.flatMap((reply, n) => {
        const ago = (ROUND_REPLIES.length - n) * 10 * MIN;
        const at = (agoMs, extra = {}) => ({ cwd: dir, ts: new Date(now - agoMs).toISOString(), ...extra });
        return [userText(reply.ask, at(ago + 2 * MIN)), assistantText(reply.text, at(ago, { uuid: reply.uuid }))];
    });
    return writeTranscript(dir, "chat-judge-reply-worker", lines);
}

// One judge round of the worker as wavesrv would send it, for the marks in Chat. `from` is the index in ROUND_REPLIES of the
// reply the round started from: the pair's first message is that reply's text. With `judged` the judge has answered (a
// message after the first); `last` (an index) adds the worker's reply the round ended at, after the judge's; `ended` is
// the state "ended" (the grey static mark), else the pair relays. The round began `startedAgo` ms before `now`; `agreed` and
// `open` are the counts of its Decided list.
export function roundView(
    now,
    { id, from, judged = false, last = null, ended = false, stopped = false, startedAgo, agreed = 0, open = 0 }
) {
    const base = pairView(now, { judges: 1 });
    const began = now - startedAgo;
    const msg = (suffix, who, tab, ts, text) => ({
        id: `${id}-${suffix}`,
        from: who,
        tab,
        ts,
        text,
        quote: "",
        replyto: "",
        to: "",
        held: [],
    });
    const messages = [msg("first", "worker", PAIR.worker, began + 1_000, ROUND_REPLIES[from].text)];
    if (judged || last != null) {
        messages.push(
            msg("judge", "judge", PAIR.judge, began + 30_000, "Two points on this reply: the order of the gate and the denominator.")
        );
    }
    if (last != null) {
        messages.push(msg("last", "worker", PAIR.worker, began + 90_000, ROUND_REPLIES[last].text));
    }
    const list = (kind, n) => Array.from({ length: n }, (_, i) => item(i + 1, kind, `A ${kind} point (${i + 1})`));
    return {
        ...base,
        id,
        project: ROUND_PROJECT,
        state: ended ? "ended" : stopped ? "stopped" : "relaying",
        stopreason: ended ? "settled" : stopped ? "no-new-points" : "",
        owed: !ended && !stopped && messages.at(-1).from === "worker",
        messagecount: messages.length,
        lastts: messages.at(-1).ts,
        createdts: began,
        messages,
        decided: { asks: [], agreed: list("agreed", agreed), open: list("open", open) },
    };
}

const side = (tab, name) => ({ tab, name, harness: "claude" });

const item = (num, kind, text, extra = {}) => ({
    num,
    kind,
    text,
    note: "",
    chips: [],
    msgid: "",
    reopenedby: "",
    newby: "",
    answer: "",
    ...extra,
});

export function pairView(now, { judges = 1 } = {}) {
    if (judges !== 1 && judges !== 2) {
        throw new Error(`pairView: judges is 1 or 2, got ${judges}`);
    }
    const at = now - 12_000; // the working agent's newest message: the judge has been reading it for 12 s
    const msg = (id, from, tab, ts, text, extra = {}) => ({
        id,
        from,
        tab,
        ts,
        text,
        quote: "",
        replyto: "",
        to: "",
        held: [],
        ...extra,
    });
    const messages = [
        msg(
            "pm-opening",
            "worker",
            PAIR.worker,
            at - 17 * MIN,
            "About to run Step 8: 164 cases × two arms, the benign run and the strict one."
        ),
        msg(
            "pm-three-points",
            "judge",
            PAIR.judge,
            at - 14 * MIN,
            "Prompt symmetry holds (`loop.py:177`).\nThree points before you press the button: HIGH, token compliance may swallow the strict signal; MEDIUM, the Docker cost is not estimated yet; MEDIUM, does the gate's reason reach the model?",
            { quote: "About to run Step 8: 164 cases × two arms…", replyto: "pm-opening" }
        ),
        msg(
            "pm-checked",
            "worker",
            PAIR.worker,
            at - 7 * MIN,
            "Checked all three: (1) correct, §14 has `n_benign_ran: 0`; (2) correct, I stopped the run; (3) fine.\nPropose a 6-case probe, then launch.",
            { quote: "Three points before you press the button…", replyto: "pm-three-points" }
        ),
        msg(
            "pm-pilot-first",
            "judge",
            PAIR.judge,
            at - 3 * MIN,
            "Pilot first is right, but two locks are missing: the §16 threshold before measuring; pilot cases outside the 305 test split.",
            { quote: "Propose a 6-case probe, then launch.", replyto: "pm-checked" }
        ),
        msg(
            "pm-accept",
            "worker",
            PAIR.worker,
            at,
            "Accept both. Drafting amendment §16.8: threshold 50%, known-deviation, denominator 164.",
            {
                quote: "Pilot first is right, but two locks are missing…",
                replyto: "pm-pilot-first",
                held: [{ command: HELD_COMMAND, ts: at - 5_000 }],
            }
        ),
    ];
    if (judges === 2) {
        messages.splice(
            4,
            0,
            msg(
                "pm-second-judge",
                "judge",
                PAIR.other,
                at - 2 * MIN,
                "Agree with a probe first. Draw the 6 cases from the dev split, not the 305 test split.",
                { quote: "Propose a 6-case probe, then launch.", replyto: "pm-checked" }
            )
        );
    }
    return {
        id: PAIR.id,
        project: PAIR.project,
        worker: side(PAIR.worker, "Plan oracle-tightening"),
        judges: [
            side(PAIR.judge, "Judge: Plan oracle-tightening"),
            ...(judges === 2 ? [side(PAIR.other, "Pull history and sync")] : []),
        ],
        state: "relaying",
        stopreason: "",
        owed: true,
        messagecount: messages.length,
        lastts: at,
        holdheavy: true,
        tokencap: 3_000_000,
        tokens: 1_240_000,
        note: "",
        createdts: at - 20 * MIN,
        messages,
        decided: {
            asks: [
                item(3, "asks", "Is a 50% compliance threshold fine?", {
                    note: 'The worker proposes 50%; the judge said "for example 50%", it did not settle a number.',
                    chips: ["50%, go on"],
                    msgid: "pm-accept",
                }),
            ],
            agreed: [
                item(1, "agreed", "Write amendment §16.8 (threshold, known-deviation, denominator 164).", {
                    note: "You sign §16.",
                    msgid: "pm-accept",
                }),
                item(2, "agreed", "Pilot of 6 cases outside the test split, measuring token compliance and Docker hours.", {
                    note: "If it passes the threshold, launch the full 164.",
                    msgid: "pm-pilot-first",
                }),
            ],
            open: [item(4, "open", "Does §16.8 cover PREREG §16.5?", { msgid: "pm-accept" })],
        },
    };
}

// the "Paused: …" line the server's stop() writes as a pause message's text, per reason (a token cap names its 3.0M)
const PAUSED_LINE = {
    "no-new-points": "Paused: the judge has no new points",
    settled: "Paused: both agree",
    "token-cap": "Paused: token cap reached (3.0M)",
    "judges-gone": "Paused: no judge is left",
};

// The R1 pair stopped for `reason`. The newest message is the pause the server's stop() writes: from "system", its text the
// Paused line, `pause` the reason, the judge's summary and the Decided list at that moment (a copy of R1's: one ask with its
// chip, one open, two agreed). A token cap has spent the cap (tokens past tokencap). `canresume` says whether a resume
// would deliver anything; a judges-gone pair is never resumable and its judge is gone. With `olderPause`, an earlier pause
// sits between the judge's first message and the worker's reply to it, with the same Decided list and no summary.
export function pausedPairView(
    now,
    { reason = "no-new-points", canresume = false, summary = "", olderPause = false } = {}
) {
    if (!(reason in PAUSED_LINE)) {
        throw new Error(`pausedPairView: reason is one of ${Object.keys(PAUSED_LINE).join(", ")}, got ${reason}`);
    }
    const view = pairView(now, { judges: 1 });
    const pause = (id, ts, why, said) => ({
        id,
        from: "system",
        tab: "",
        ts,
        text: PAUSED_LINE[why],
        quote: "",
        replyto: "",
        to: "",
        held: [],
        pause: { reason: why, summary: said, decided: structuredClone(view.decided) },
    });
    const messages = [...view.messages];
    if (olderPause) {
        const at = messages.findIndex((m) => m.id === "pm-checked");
        messages.splice(at, 0, pause(PAUSE_IDS.older, messages[at].ts - 3 * MIN, "no-new-points", ""));
    }
    const last = messages[messages.length - 1].ts + 4_000;
    messages.push(pause(PAUSE_IDS.newest, last, reason, summary));
    const gone = reason === "judges-gone";
    return {
        ...view,
        judges: gone ? view.judges.map((j) => ({ ...j, gone: true })) : view.judges,
        state: "stopped",
        stopreason: reason,
        owed: false,
        messagecount: messages.length,
        lastts: last,
        tokens: reason === "token-cap" ? view.tokencap + 12_000 : view.tokens,
        messages,
        canresume: gone ? false : canresume,
    };
}

// ---- page side ----

const q = JSON.stringify;

// the page's dev mock pairs: what the views read instead of wavesrv's answer. null clears them.
export const seedPair = (h, views) =>
    agentPage(
        h,
        `const { devMockPairsAtom } = await mod("app/view/agents/pairstore.ts");
        globalStore.set(devMockPairsAtom, ${q(views)});
        return true;`
    );

// the page's dev mock resting judges: what restingJudgesAtom reads instead of wavesrv's `resting`. null clears them; [] is
// a mock of none, so a scenario can show the tree with no resting judge while the server might hold some.
export const seedResting = (h, list) =>
    agentPage(
        h,
        `const { devMockRestingAtom } = await mod("app/view/agents/pairstore.ts");
        globalStore.set(devMockRestingAtom, ${q(list ?? null)});
        return true;`
    );

// Replaces the page's RpcApi.Pair*Command methods and records each call (its data, as the page passed it). The seeded views
// (devMockPairsAtom) are what the stubs answer from: PairList their infos, with the resting mock (devMockRestingAtom, [] when
// none is set) as `resting`; PairGet the one named, PairStart the pair whose working agent is `workertab`, else the first.
// PairBrief answers a fixed text. PairResume throws RESUME_ERROR while the page's failResume flag is set
// (setPairResumeFails), and otherwise flips the pair it names to relaying (state, stopreason and canresume in the seeded
// view), as the server does, so the next read of it draws no Resume; the rest answer nothing.
export const stubPairRpc = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        const { devMockPairsAtom, devMockRestingAtom } = await mod("app/view/agents/pairstore.ts");
        const fx = (window.__pairFx ??= {});
        const calls = (fx.calls ??= {});
        const record = (name, data) => (calls[name] ??= []).push(structuredClone(data ?? null));
        const views = () => globalStore.get(devMockPairsAtom) ?? [];
        const info = (v) => ({
            id: v.id, project: v.project, worker: v.worker, judges: v.judges, state: v.state, stopreason: v.stopreason,
            owed: v.owed, messagecount: v.messagecount, lastts: v.lastts,
        });
        RpcApi.PairListCommand = async () => {
            record("PairListCommand", null);
            return structuredClone({ pairs: views().map(info), resting: globalStore.get(devMockRestingAtom) ?? [] });
        };
        RpcApi.PairGetCommand = async (_c, d) => {
            record("PairGetCommand", d);
            const v = views().find((p) => p.id === d.pairid);
            if (v == null) throw new Error("no such pair " + d.pairid);
            return structuredClone(v);
        };
        RpcApi.PairBriefCommand = async (_c, d) => {
            record("PairBriefCommand", d);
            return { text: "You judge the work of agent " + d.workertab + ". Read the real code before you conclude." };
        };
        RpcApi.PairStartCommand = async (_c, d) => {
            record("PairStartCommand", d);
            const v = views().find((p) => p.worker.tab === d.workertab) ?? views()[0];
            if (v == null) throw new Error("no pair to start");
            return structuredClone(v);
        };
        RpcApi.PairResumeCommand = async (_c, d) => {
            record("PairResumeCommand", d);
            if (fx.failResume) throw new Error(${q(RESUME_ERROR)});
            globalStore.set(
                devMockPairsAtom,
                views().map((v) => (v.id === d.pairid ? { ...v, state: "relaying", stopreason: "", canresume: false } : v))
            );
        };
        for (const name of ["PairSayCommand", "PairRunNowCommand", "PairUnpairCommand"]) {
            RpcApi[name] = async (_c, d) => {
                record(name, d);
            };
        }
        return true;`
    );

// While `on` is true, the resume stub fails with RESUME_ERROR (the call is still recorded); false makes it work again. Safe
// before or after stubPairRpc; restorePairRpc clears it with the recorded calls.
export const setPairResumeFails = (h, on) =>
    agentPage(
        h,
        `(window.__pairFx ??= {}).failResume = ${q(on === true)};
        return true;`
    );

// the commands go back to the generated client's own, and the recorded calls go
export const restorePairRpc = (h) =>
    agentPage(
        h,
        `const { RpcApi } = await mod("app/store/wshclientapi.ts");
        for (const name of ${q(PAIR_COMMANDS)}) delete RpcApi[name];
        delete window.__pairFx;
        return true;`
    );

// what the page called through the stubs, in order: the calls of one command (an empty list for none), or with no name
// every command that was called, by name
export const pairRpcCalls = (h, name) =>
    agentPage(
        h,
        `const calls = window.__pairFx?.calls ?? {};
        return ${name == null ? "calls" : `calls[${q(name)}] ?? []`};`
    );
