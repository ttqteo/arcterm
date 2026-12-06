import type { AgentVM } from "@/app/view/agents/agentsviewmodel";
import { describe, expect, it } from "vitest";
import {
    bubbleRowKey,
    dedupeUpdates,
    enterHintLabel,
    eventPeekTarget,
    peekActForCommand,
    peekAnswerAct,
    peekConditions,
    peekKeyCommand,
    queueRows,
    rowKindLabel,
    rowPeekTarget,
} from "./petpeekmodel";
import type { PetEvent } from "./petvoice";

const RUN = "run-1";
const CH = "chan-1";

function item(over: Partial<AttentionItem> & Pick<AttentionItem, "kind" | "key">): AttentionItem {
    return {
        source: "a source",
        text: "some text",
        action: "Review",
        phaseidx: 0,
        waitingsince: 1_000,
        channelid: CH,
        runid: RUN,
        ...over,
    } as AttentionItem;
}

// pkg/jarvis/attention.go fills Text per kind: a gate's is the constant "Approve before Jarvis proceeds.",
// while an escalation's and an ask's are the worker's actual question.
const GATE = item({ kind: "gate", key: "gate:" + RUN, source: "Ship autonomy ladder tier gating", text: "Approve before Jarvis proceeds." }); // prettier-ignore
const DAG_GATE = item({ kind: "dag-gate", key: "dag-gate:g1", text: "Approve the gate before the DAG proceeds." }); // prettier-ignore
const ESCALATION = item({ kind: "escalation", key: "esc:m1", source: "gatekeeper", action: "Decide", text: "Phase 3 wants to rewrite peterrandmodel.ts — the tier only covers reads. Allow?" }); // prettier-ignore
const DAG_BLOCKED = item({ kind: "dag-blocked", key: "dag-blocked:g2", text: "3 consecutive failures — decide retry/skip." }); // prettier-ignore
const ASK = item({ kind: "ask", key: "ask:block:b1", source: "phase-2 worker", action: "Answer", text: "Keep the no-transcript fallback for pi workers, or drop it?" }); // prettier-ignore

describe("queueRows — every waiting kind, in wire order", () => {
    it("keeps every waiting kind in wire order", () => {
        expect(queueRows([GATE, ESCALATION]).map((r) => r.kind)).toEqual(["gate", "escalation"]);
    });
});

describe("queueRows — detail earns its line, it is not given one", () => {
    // The row's scarcest resource is horizontal space, and four of the five kinds spend it on a constant
    // string that the verb button already implies. Only a question is worth the width.
    it("drops the detail of kinds whose text is boilerplate", () => {
        const rows = queueRows([GATE, DAG_GATE]);
        expect(rows.map((r) => r.detail)).toEqual([null, null]);
    });

    it("keeps the detail of kinds whose text is the payload", () => {
        const rows = queueRows([ESCALATION, DAG_BLOCKED, ASK]);
        expect(rows[0].detail).toBe("Phase 3 wants to rewrite peterrandmodel.ts — the tier only covers reads. Allow?");
        expect(rows[1].detail).toBe("3 consecutive failures — decide retry/skip.");
        expect(rows[2].detail).toBe("Keep the no-transcript fallback for pi workers, or drop it?");
    });

    // the row's left bar is toned by kind, and the renderer must not have to re-look-up the item to know
    // which — a second lookup is how the bar and the verb get to disagree about what a row is.
    it("carries the kind through, so the row can be toned without a second lookup", () => {
        expect(queueRows([GATE, ESCALATION, ASK]).map((r) => r.kind)).toEqual(["gate", "escalation", "ask"]);
    });

    it("still carries the source of every row, boilerplate or not", () => {
        expect(queueRows([GATE, ASK]).map((r) => r.source)).toEqual([
            "Ship autonomy ladder tier gating",
            "phase-2 worker",
        ]);
    });
});

describe("queueRows — the button says what the item needs, not how to get there", () => {
    // a kind no click settles gets the escort alone, labelled "Open"; "Review" / "Decide" / "Answer" is the same
    // navigation named by its purpose
    it("labels the primary act from the item's own action verb", () => {
        expect(queueRows([DAG_BLOCKED])[0].primary?.label).toBe("Review");
        expect(queueRows([ESCALATION])[0].primary?.label).toBe("Decide");
        expect(queueRows([ASK])[0].primary?.label).toBe("Answer");
    });

    it("keeps the relabelled act pointed at the run it came from", () => {
        const primary = queueRows([ESCALATION])[0].primary;
        if (primary?.verb !== "open") {
            throw new Error(`expected an open escort, got ${primary?.verb}`);
        }
        expect(primary.target).toEqual({ kind: "oref", ref: `run:${RUN}` });
    });

    it("offers no button at all for an item with nothing addressable behind it", () => {
        const orphan = item({ kind: "ask", key: "ask:block:b9", runid: undefined, action: "Answer" });
        const row = queueRows([orphan])[0];
        expect(row.primary).toBeNull();
        expect(row.source).toBe("a source");
    });

    // an ask with no run behind it still has somewhere to answer: the agent's own terminal, found by the
    // ask's block in the roster
    it("answers a run-less ask in the agent that raised it", () => {
        const orphan = item({ kind: "ask", key: "ask:block:b9", runid: undefined, action: "Answer" });
        const agents = [{ id: "tab-9", name: "pi · scratch", blockId: "b9" } as unknown as AgentVM];
        const primary = queueRows([orphan], agents)[0].primary;
        expect(primary).toMatchObject({ label: "Answer", target: { kind: "oref", ref: "agent:tab-9" } });
    });
});

describe("queueRows — the server's ranking is authoritative", () => {
    // BuildAttention already sorts gates, then escalations, then asks, oldest first within a kind.
    // Re-sorting here would make the peek and the nav badge disagree about which waiting matters most.
    it("preserves the order it is given", () => {
        const rows = queueRows([GATE, ESCALATION, ASK]);
        expect(rows.map((r) => r.key)).toEqual([GATE.key, ESCALATION.key, ASK.key]);
    });

    it("gives every waiting row its escort, relabelled by what the item needs", () => {
        const rows = queueRows([DAG_BLOCKED]);
        expect(rows[0].primary?.label).toBe("Review");
    });
});

describe("dedupeUpdates — report each thing once", () => {
    const askEvent: PetEvent = { id: "ask:a1", at: 5, kind: "ask", text: "phase-2 worker is waiting", ref: "block:b1" };
    const sweep: PetEvent = { id: "sweep:1", at: 4, kind: "sweep", text: "Swept the vault while you were out." };

    it("drops a spoken ask that is already a row in the queue", () => {
        expect(dedupeUpdates([askEvent, sweep], [ASK]).map((e) => e.id)).toEqual(["sweep:1"]);
    });

    it("keeps a spoken ask that no queue row covers", () => {
        expect(dedupeUpdates([askEvent, sweep], [GATE]).map((e) => e.id)).toEqual(["ask:a1", "sweep:1"]);
        expect(dedupeUpdates([askEvent], []).map((e) => e.id)).toEqual(["ask:a1"]);
    });

    it("matches on the ask's block oref, not on the event id", () => {
        // the queue keys an ask "ask:<block oref>" while the event ids itself by ask id — only `ref` joins them
        expect(askEvent.id).not.toBe(ASK.key);
        expect(dedupeUpdates([askEvent], [ASK])).toEqual([]);
    });

    it("leaves every other kind of update alone", () => {
        const events: PetEvent[] = [
            sweep,
            { id: "connection:1", at: 3, kind: "connection", text: "This ties to the parser work." },
        ];
        expect(dedupeUpdates(events, [ASK, GATE])).toEqual(events);
    });
});

describe("peekKeyCommand", () => {
    it("maps navigation keys", () => {
        expect(peekKeyCommand("j")).toBe("next");
        expect(peekKeyCommand("ArrowDown")).toBe("next");
        expect(peekKeyCommand("k")).toBe("previous");
        expect(peekKeyCommand("ArrowUp")).toBe("previous");
        expect(peekKeyCommand("Enter")).toBe("open");
        expect(peekKeyCommand(" ")).toBe("peek");
    });

    it("maps panel controls", () => {
        expect(peekKeyCommand("/")).toBe("composer");
        expect(peekKeyCommand("Escape")).toBe("close");
    });

    // a/s were the gate's approve and send back; slice 5c deleted both, so the keys are free again and must
    // not silently keep firing something
    it("ignores unrelated and uppercase keys", () => {
        expect(peekKeyCommand("a")).toBeNull();
        // conditions are static lines now, with nothing to toggle
        expect(peekKeyCommand("c")).toBeNull();
        expect(peekKeyCommand("s")).toBeNull();
        expect(peekKeyCommand("x")).toBeNull();
        expect(peekKeyCommand("A")).toBeNull();
    });
});

describe("peekActForCommand", () => {
    it("opens the focused row through its primary act", () => {
        const row = queueRows([ASK])[0];
        expect(peekActForCommand(row, "open")).toBe(row.primary);
    });

    // open is the only command that resolves to an act: no attention kind carries a verb a key could fire.
    it("returns no act for every other command", () => {
        const row = queueRows([GATE])[0];
        for (const command of ["next", "previous", "composer", "close"] as const) {
            expect(peekActForCommand(row, command)).toBeNull();
        }
    });

    it("returns no act without a focused row", () => {
        expect(peekActForCommand(undefined, "open")).toBeNull();
    });
});

describe("queueRows — an unverified run settles in place", () => {
    const UNVERIFIED = item({ kind: "run-unverified", key: "run-unverified:" + RUN, action: "Accept" });

    it("puts the ack on the button and the escort beside it", () => {
        const row = queueRows([UNVERIFIED])[0];
        expect(row.primary).toMatchObject({ verb: "ack", label: "Accept", channelId: CH, runId: RUN });
        expect(row.links).toMatchObject([{ verb: "open", target: { kind: "oref", ref: `run:${RUN}` } }]);
    });

    it("gives a kind no click settles no second act", () => {
        expect(queueRows([GATE, DAG_BLOCKED, ESCALATION, ASK]).map((r) => r.links)).toEqual([[], [], [], []]);
    });
});

// the peek used to escort these away while the Brief's queue settled them in place (attentionact.ts)
describe("queueRows — a dag gate and a failed task settle in place", () => {
    it("approves a dag task's gate, and escorts beside it", () => {
        const row = queueRows([{ ...DAG_GATE, taskid: "t-3" }])[0];
        expect(row.primary).toMatchObject({ verb: "approve-task", label: "Approve", taskId: "t-3" });
        expect(row.links).toMatchObject([{ verb: "open", target: { kind: "oref", ref: `run:${RUN}` } }]);
    });

    it("retries a failed task, but only escorts a blocked dag that names none", () => {
        const failed = queueRows([{ ...DAG_BLOCKED, taskid: "t-4", retry: true }])[0];
        expect(failed.primary).toMatchObject({ verb: "retry-task", label: "Retry", taskId: "t-4" });
        expect(failed.links).toMatchObject([{ verb: "open" }]);
        expect(queueRows([DAG_BLOCKED])[0].primary).toMatchObject({ verb: "open", label: "Review" });
    });
});

describe("queueRows — a held land lands again or dismisses in place", () => {
    const HELD = item({ kind: "run-land-held", key: "run-land-held:" + RUN, text: "The run's branch was not merged back: the merge conflicts with main" }); // prettier-ignore

    // the item's action is "Review", which names the escort; relabelling the retry with it would hide what it does
    it("keeps Land again on the button, with Dismiss and the escort beside it", () => {
        const row = queueRows([HELD])[0];
        expect(row.primary).toMatchObject({ verb: "land", label: "Land again", channelId: CH, runId: RUN });
        expect(row.links).toMatchObject([
            { verb: "ack", label: "Dismiss", land: true, channelId: CH, runId: RUN },
            { verb: "open", target: { kind: "oref", ref: `run:${RUN}` } },
        ]);
        expect(enterHintLabel(row.primary)).toBe("land again");
        expect(rowPeekTarget(row)).toEqual({ kind: "oref", ref: `run:${RUN}` });
    });

    it("shows the held reason and names the kind in words", () => {
        expect(queueRows([HELD])[0].detail).toBe("The run's branch was not merged back: the merge conflicts with main");
        expect(rowKindLabel("run-land-held")).toBe("Land held");
    });
});

describe("queueRows — a queued start that did not start", () => {
    const BLOCKED = item({
        kind: "run-queue-blocked",
        key: "run-queue-blocked:q-1a2b",
        channelid: "",
        runid: "",
        queueid: "q-1a2b",
        action: "Start",
        source: "Learned additions",
        text: "Did not start: Rail was held: dirty",
    });

    it("starts now on the button, with nothing beside it, and shows the reason", () => {
        const row = queueRows([BLOCKED])[0];
        expect(row.primary).toMatchObject({ verb: "start-queued", label: "Start now", queueId: "q-1a2b" });
        expect(row.links).toEqual([]);
        expect(row.detail).toBe("Did not start: Rail was held: dirty");
        expect(enterHintLabel(row.primary)).toBe("start now");
        expect(rowPeekTarget(row)).toBeNull();
    });

    it("names the kind in words, never the wire kind", () => {
        expect(rowKindLabel("run-queue-blocked")).toBe("Run to start");
    });
});

describe("queueRows — an orphaned worker's answer", () => {
    const ORPHAN = item({
        kind: "worker-orphan",
        key: "worker-orphan:tab-w",
        channelid: "",
        runid: "",
        oref: "tab:tab-w",
        action: "Acknowledge",
        source: "Write the notes",
        text: "Its parent ended: the notes are in docs/notes.md",
    });

    it("acknowledges in place with the answer's line shown, and opens the worker's tab beside it", () => {
        const row = queueRows([ORPHAN])[0];
        expect(row.primary).toMatchObject({ verb: "ack-orphan", label: "Acknowledge", tab: "tab-w" });
        expect(row.links).toMatchObject([{ verb: "open", target: { kind: "oref", ref: "tab:tab-w" } }]);
        expect(row.detail).toBe("Its parent ended: the notes are in docs/notes.md");
        expect(enterHintLabel(row.primary)).toBe("acknowledge");
        expect(rowKindLabel("worker-orphan")).toBe("Worker's parent ended");
    });
});

// a conductor's brakes raise three items (pkg/jarvis/attentioninitiative.go): each names no channel, and its oref is the initiative
describe("queueRows — an initiative's conductor", () => {
    const INIT = (kind: string, over: Partial<AttentionItem> = {}) =>
        item({
            kind,
            key: `${kind}:e1`,
            channelid: "",
            runid: "",
            oref: "effort:e1",
            effortoid: "e1",
            action: "Decide",
            source: "Nav rail",
            text: "4 chunks, twice the 2 planned",
            ...over,
        });

    it("keeps going in place at the check-in, with Stop and Open beside it, and shows the count", () => {
        const row = queueRows([INIT("initiative-checkin")])[0];
        expect(row.primary).toMatchObject({ verb: "conductor", label: "Keep going", action: "keep-going" });
        expect(row.links).toMatchObject([
            { verb: "conductor", label: "Stop", action: "stop" },
            { verb: "open", label: "Open", target: { kind: "oref", ref: "effort:e1" } },
        ]);
        expect(row.detail).toBe("4 chunks, twice the 2 planned");
        expect(enterHintLabel(row.primary)).toBe("keep going");
        expect(rowKindLabel("initiative-checkin")).toBe("Check-in");
        expect(rowPeekTarget(row)).toEqual({ kind: "oref", ref: "effort:e1" });
    });

    it("resumes in place on a paused conductor, which says its word in the kind alone", () => {
        const row = queueRows([INIT("initiative-paused", { text: "Paused", action: "Resume" })])[0];
        expect(row.primary).toMatchObject({ verb: "conductor", label: "Resume", action: "resume" });
        expect(row.links).toMatchObject([{ verb: "open", label: "Open" }]);
        expect(row.detail).toBeNull();
        expect(enterHintLabel(row.primary)).toBe("resume");
        expect(rowKindLabel("initiative-paused")).toBe("Initiative paused");
    });

    it("acknowledges a finished one in place, shows the report's line, and Report opens the initiative", () => {
        const row = queueRows([INIT("initiative-done", { text: "Shipped the nav rail", action: "Acknowledge" })])[0];
        expect(row.primary).toMatchObject({ verb: "conductor", label: "Acknowledge", action: "ack" });
        expect(row.links).toMatchObject([
            { verb: "open", label: "Report", target: { kind: "oref", ref: "effort:e1" } },
        ]);
        expect(row.detail).toBe("Shipped the nav rail");
        expect(enterHintLabel(row.primary)).toBe("acknowledge");
        expect(enterHintLabel(row.links[0])).toBe("open");
        expect(rowKindLabel("initiative-done")).toBe("Initiative done");
    });

    it("merges an initiative that finished on its branch in place, shows its branch line, and Report opens it", () => {
        const row = queueRows([
            INIT("initiative-review", { text: "wave/init-e1 → main · 3 chunks · 4 files changed", action: "Review" }),
        ])[0];
        expect(row.primary).toMatchObject({ verb: "merge", label: "Merge", effortOid: "e1", what: "Nav rail" });
        expect(row.links).toMatchObject([
            { verb: "open", label: "Report", target: { kind: "oref", ref: "effort:e1" } },
        ]);
        expect(row.detail).toBe("wave/init-e1 → main · 3 chunks · 4 files changed");
        expect(enterHintLabel(row.primary)).toBe("merge");
        expect(rowKindLabel("initiative-review")).toBe("Initiative to review");
    });
});

describe("enterHintLabel", () => {
    it("names what Enter does to the focused row", () => {
        expect(enterHintLabel(queueRows([item({ kind: "run-unverified", key: "u" })])[0].primary)).toBe("acknowledge");
        expect(enterHintLabel(queueRows([{ ...DAG_GATE, taskid: "t-3" }])[0].primary)).toBe("approve");
        expect(enterHintLabel(queueRows([{ ...DAG_BLOCKED, taskid: "t-4", retry: true }])[0].primary)).toBe("retry");
        expect(enterHintLabel(queueRows([ESCALATION])[0].primary)).toBe("open");
        expect(enterHintLabel(queueRows([item({ kind: "run-land-held", key: "l" })])[0].primary)).toBe("land again");
        const finalHeld = item({ kind: "run-land-held", key: "f", reason: "the final stage failed" });
        expect(enterHintLabel(queueRows([finalHeld])[0].primary)).toBe("land anyway");
        expect(enterHintLabel(null)).toBe("open");
    });
});

describe("peekConditions — every standing condition, readout marked", () => {
    const HOT = { provider: "claude", window: "5h" as const, pct: 94, resetAt: 1_800_000_000 };

    // documented in petacts.ts: the countdown is the one row with genuinely nothing to do, and it is
    // honest rather than an omission.
    it("marks a depleting window a readout", () => {
        const [tired] = peekConditions({ rateLimit: HOT });
        expect(tired.expr.kind).toBe("tired");
        expect(tired.readout).toBe(true);
    });

    it("stays empty when nothing is degraded", () => {
        expect(peekConditions({})).toEqual([]);
    });
});

describe("rowKindLabel — a row names its kind in a word", () => {
    it("reads every queue kind", () => {
        expect(["dag-gate", "escalation", "dag-blocked", "ask"].map(rowKindLabel)).toEqual([
            "Gate",
            "Escalation",
            "Blocked",
            "Question",
        ]);
    });
});

describe("what the hub peeks", () => {
    it("an update peeks its first source", () => {
        const event = {
            sources: [
                { ref: "task:d1", anchor: "dec-2", title: "the record", sourceType: "dossier" },
                { ref: "run:r1", title: "the run", sourceType: "run" },
            ],
        };
        expect(eventPeekTarget(event)).toEqual({ kind: "oref", ref: "task:d1", anchor: "dec-2" });
    });

    it("an update with no source is not peekable", () => {
        expect(eventPeekTarget({})).toBeNull();
        expect(eventPeekTarget({ sources: [] })).toBeNull();
        expect(eventPeekTarget(undefined)).toBeNull();
    });

    it("a queue row peeks where its escort lands, past an in-place ack", () => {
        const [unverified] = queueRows([item({ kind: "run-unverified", key: "run-unverified:x" })]);
        expect(unverified.primary?.verb).toBe("ack");
        expect(rowPeekTarget(unverified)).toEqual({ kind: "oref", ref: `run:${RUN}` });
        const [gate] = queueRows([item({ kind: "gate", key: "gate:x" })]);
        expect(rowPeekTarget(gate)).toEqual({ kind: "oref", ref: `run:${RUN}` });
    });

    it("a row with nothing behind it is not peekable", () => {
        const [bare] = queueRows([item({ kind: "gate", key: "gate:x", runid: "" })]);
        expect(rowPeekTarget(bare)).toBeNull();
        expect(rowPeekTarget(undefined)).toBeNull();
    });
});

// The most common thing waiting on you is a worker's question. Its options answer it from the peek, through the
// same send as the Cockpit's answer bar and the palette's digits, so the creature resolves it instead of
// escorting you to a terminal to press one key.
describe("queueRows — a question answers in place", () => {
    const oneQ = { questions: [{ question: "Keep it?", options: [{ label: "Keep" }, { label: "Drop" }] }] };
    const asker = (ask: unknown = oneQ) =>
        ({ id: "tab-1", name: "juno", blockId: "b1", state: "asking", ask }) as unknown as AgentVM;
    // what a Jarvis escalation card stores (jarviscards.ts parseCardData)
    const escalationCard = (id: string): ChannelMessage =>
        ({
            id,
            kind: "jarvis-escalation",
            author: "jarvis",
            text: "",
            ts: 1,
            data: JSON.stringify({ question: "Allow?", options: [], askORef: "block:b1", workerORef: "tab:tab-1" }),
        }) as ChannelMessage;

    it("offers each option of a one-question ask, keyed to the agent that asked", () => {
        expect(queueRows([ASK], [asker()])[0].answers).toEqual([
            { id: "ask:block:b1:answer:1", verb: "answer", label: "Keep", agentId: "tab-1", option: 0 },
            { id: "ask:block:b1:answer:2", verb: "answer", label: "Drop", agentId: "tab-1", option: 1 },
        ]);
    });

    it("names the escort Open once the options carry the answer", () => {
        const row = queueRows([ASK], [asker()])[0];
        expect(row.primary).toMatchObject({ verb: "open", label: "Open" });
    });

    it("answers an escalation through the agent its card names", () => {
        const rows = queueRows([ESCALATION], [asker()], { [CH]: [escalationCard("m1")] });
        expect(rows[0].answers.map((a) => a.label)).toEqual(["Keep", "Drop"]);
    });

    it("offers no answer for an escalation whose card is not loaded", () => {
        expect(queueRows([ESCALATION], [asker()])[0].answers).toEqual([]);
    });

    it("offers none when one key cannot answer it: several questions, several picks, or a doc review", () => {
        const multi = { questions: [{ question: "q", multiSelect: true, options: [{ label: "A" }] }] };
        const two = { questions: [oneQ.questions[0], oneQ.questions[0]] };
        const review = {
            questions: [
                {
                    header: "Spec review",
                    question: "/abs/spec.md\n- one",
                    options: [{ label: "Approve" }, { label: "Request changes" }],
                },
            ],
        };
        for (const ask of [multi, two, review]) {
            expect(queueRows([ASK], [asker(ask)])[0].answers).toEqual([]);
        }
    });

    it("offers none when the agent that asked has left the roster, and keeps the verb on the escort", () => {
        const row = queueRows([ASK], [])[0];
        expect(row.answers).toEqual([]);
        expect(row.primary).toMatchObject({ label: "Answer" });
    });

    it("gives every other kind no answers", () => {
        expect(queueRows([DAG_GATE, DAG_BLOCKED], [asker()]).map((r) => r.answers)).toEqual([[], []]);
    });
});

describe("peekAnswerAct", () => {
    const row = queueRows(
        [ASK],
        [
            {
                id: "tab-1",
                blockId: "b1",
                ask: { questions: [{ question: "?", options: [{ label: "Keep" }, { label: "Drop" }] }] },
            } as unknown as AgentVM,
        ]
    )[0];

    it("maps a digit to the focused row's option", () => {
        expect(peekAnswerAct(row, "1")).toMatchObject({ verb: "answer", option: 0 });
        expect(peekAnswerAct(row, "2")).toMatchObject({ verb: "answer", option: 1 });
    });

    it("returns nothing past the last option, for other keys, or without a row", () => {
        expect(peekAnswerAct(row, "3")).toBeNull();
        expect(peekAnswerAct(row, "0")).toBeNull();
        expect(peekAnswerAct(row, "a")).toBeNull();
        expect(peekAnswerAct(undefined, "1")).toBeNull();
    });
});

// A question one key cannot answer (several questions, or several picks) still answers in the peek: its row opens
// the Cockpit's answer form in place, so the creature resolves it instead of escorting you to a terminal.
describe("queueRows — a question one key cannot answer opens a form", () => {
    const pick = (label: string) => ({ question: `${label}?`, options: [{ label: "Keep" }, { label: "Drop" }] });
    const asker = (ask: unknown) =>
        ({ id: "tab-1", name: "juno", blockId: "b1", state: "asking", ask }) as unknown as AgentVM;

    it("names the agent whose ask the form answers, for several questions or several picks", () => {
        const two = { questions: [pick("a"), pick("b")] };
        const many = { questions: [{ ...pick("a"), multiSelect: true }] };
        for (const ask of [two, many]) {
            const row = queueRows([ASK], [asker(ask)])[0];
            expect(row.form).toBe("tab-1");
            expect(row.answers).toEqual([]);
        }
    });

    it("names the escort Open, since the form carries the answer", () => {
        const row = queueRows([ASK], [asker({ questions: [pick("a"), pick("b")] })])[0];
        expect(row.primary).toMatchObject({ verb: "open", label: "Open" });
    });

    it("needs no form where one key answers", () => {
        expect(queueRows([ASK], [asker({ questions: [pick("a")] })])[0].form).toBeNull();
    });

    it("leaves a doc review to its own review, through the escort", () => {
        const review = {
            questions: [
                {
                    header: "Spec review",
                    question: "/abs/spec.md\n- one",
                    options: [{ label: "Approve" }, { label: "Request changes" }],
                },
            ],
        };
        expect(queueRows([ASK], [asker(review)])[0].form).toBeNull();
    });

    it("has no form when the agent that asked is gone, or asked nothing structured", () => {
        expect(queueRows([ASK], [])[0].form).toBeNull();
        expect(queueRows([ASK], [asker({ questions: [] })])[0].form).toBeNull();
    });

    it("gives every other kind no form", () => {
        expect(queueRows([DAG_GATE, DAG_BLOCKED], [asker({ questions: [pick("a"), pick("b")] })]).map((r) => r.form)).toEqual([null, null]); // prettier-ignore
    });
});

describe("bubbleRowKey — the row a spoken update lands the peek on", () => {
    const spoken = (over: Partial<PetEvent>): PetEvent =>
        ({ id: "e1", kind: "ask", text: "Which way?", at: 1, ...over }) as PetEvent;

    it("lands an ask's bubble on the queue row of that ask", () => {
        expect(bubbleRowKey(spoken({ ref: "block:b1" }))).toBe("ask:block:b1");
    });

    it("lands nowhere for an ask with no ref, another kind, or no bubble", () => {
        expect(bubbleRowKey(spoken({}))).toBeUndefined();
        expect(bubbleRowKey(spoken({ kind: "notify", ref: "block:b1" }))).toBeUndefined();
        expect(bubbleRowKey(null)).toBeUndefined();
    });
});

describe("queueRows — a plan to review", () => {
    const PLAN = item({
        kind: "plan-review",
        key: "plan-review:e1",
        source: "Nav rail",
        text: "2 proposed",
        action: "Review",
        channelid: "",
        runid: "",
        oref: "effort:e1",
        effortoid: "e1",
    } as Partial<AttentionItem> & Pick<AttentionItem, "kind" | "key">);
    const onE1 = { id: "t7", name: "loom", task: "", state: "idle", effortId: "e1" } as AgentVM;

    it("is a row with no run: its count is the detail and its button reviews the initiative", () => {
        const [row] = queueRows([PLAN]);
        expect(row.detail).toBe("2 proposed");
        expect(row.primary).toMatchObject({ verb: "open", label: "Review", target: { ref: "effort:e1" } });
        expect(row.links).toEqual([]);
        expect(row.answers).toEqual([]);
        expect(row.form).toBeNull();
    });

    it("reviews on the agent open on the initiative", () => {
        const [row] = queueRows([PLAN], [onE1]);
        expect(row.primary).toMatchObject({ verb: "open", label: "Review", target: { ref: "agent:t7" } });
        expect(rowPeekTarget(row)).toEqual({ kind: "oref", ref: "agent:t7" });
    });

    it("is named Plan to review", () => {
        expect(rowKindLabel("plan-review")).toBe("Plan to review");
    });
});

describe("queueRows — the ideas from your sessions", () => {
    const IDEAS = item({
        kind: "session-ideas",
        key: "session-ideas",
        source: "Session ideas",
        text: "3 ideas from your sessions, waiting 8 days",
        action: "Review",
        channelid: "",
        runid: "",
    } as Partial<AttentionItem> & Pick<AttentionItem, "kind" | "key">);

    it("is a row with no run: its count and wait are the detail, Review opens the region and Next week settles in place", () => {
        const [row] = queueRows([IDEAS]);
        expect(row.detail).toBe("3 ideas from your sessions, waiting 8 days");
        expect(row.primary).toMatchObject({ verb: "open", label: "Review", target: { ref: "sessionideas" } });
        expect(row.links).toEqual([{ id: "session-ideas:snooze", verb: "snooze-ideas", label: "Next week" }]);
        expect(row.answers).toEqual([]);
        expect(row.form).toBeNull();
        expect(rowPeekTarget(row)).toEqual({ kind: "oref", ref: "sessionideas" });
    });

    it("is named Ideas", () => {
        expect(rowKindLabel("session-ideas")).toBe("Ideas");
    });
});
