import { describe, expect, it } from "vitest";
import { askAfterReconnect } from "./askreconnect";

function ask(over: Partial<AgentAskData>): AgentAskData {
    return { oref: "block:1", askid: "a", ts: 1, questions: [], ...over };
}

// 2026-12-06: an AskUserQuestion raised at 01:08 while the socket was down never reached Chat, which showed no
// question for eight hours
describe("askAfterReconnect", () => {
    it("shows an ask the socket missed", () => {
        const missed = ask({ askid: "b", ts: 5 });
        expect(askAfterReconnect(null, missed)).toBe(missed);
    });
    it("takes down an ask whose clear the socket missed", () => {
        expect(askAfterReconnect(ask({ askid: "a", ts: 1 }), ask({ askid: "a", ts: 4, cleared: true }))).toBeNull();
    });
    it("replaces an ask the server has since replaced", () => {
        const next = ask({ askid: "b", ts: 6 });
        expect(askAfterReconnect(ask({ askid: "a", ts: 1 }), next)).toBe(next);
    });
    it("keeps a live ask newer than what the read found", () => {
        const live = ask({ askid: "c", ts: 9 });
        expect(askAfterReconnect(live, ask({ askid: "b", ts: 6, cleared: true }))).toBe(live);
    });
    it("keeps the atom when the server holds no ask event for the block", () => {
        const current = ask({});
        expect(askAfterReconnect(current, undefined)).toBe(current);
        expect(askAfterReconnect(null, undefined)).toBeNull();
    });
});
