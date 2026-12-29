import { describe, expect, it } from "vitest";
import {
    apiOf,
    DOWN_RETRY_MS,
    downText,
    dueToAsk,
    hashOf,
    machineTitles,
    mergeLists,
    tagList,
} from "./static/machinesmodel.js";
import { routeOf } from "./static/managemodel.js";
import { needYouTitle, rowTabs } from "./static/model.js";

describe("where a machine is", () => {
    it("asks this one at /api and another behind its name", () => {
        expect(apiOf("")).toBe("/api");
        expect(apiOf(undefined)).toBe("/api");
        expect(apiOf("my pc")).toBe("/api/m/my%20pc");
    });

    it("gives each page a hash that routeOf reads back", () => {
        expect(hashOf("", "agent", "t1")).toBe("#agent/t1");
        expect(routeOf(hashOf("", "agent", "t1"))).toEqual({ kind: "agent", tab: "t1" });
        expect(routeOf(hashOf("my pc", "agent", "a/b"))).toEqual({ kind: "agent", tab: "a/b", machine: "my pc" });
        expect(routeOf(hashOf("pc", "session", "s1"))).toEqual({ kind: "session", id: "s1", machine: "pc" });
        expect(routeOf(hashOf("pc", "history"))).toEqual({ kind: "history", machine: "pc" });
    });
});

describe("machineTitles", () => {
    const titles = (self, ...others) => [...machineTitles({ self, others })];

    it("calls a machine by its system", () => {
        expect(titles({ name: "mbp", os: "darwin" }, { name: "pc", os: "windows" })).toEqual([
            ["", "Mac"],
            ["pc", "Windows"],
        ]);
    });

    it("adds the names when two run the same, and has the name alone while the system is not known", () => {
        expect(titles({ name: "a", os: "windows" }, { name: "b", os: "windows" }, { name: "c" })).toEqual([
            ["", "Windows (a)"],
            ["b", "Windows (b)"],
            ["c", "c"],
        ]);
        expect(titles({}, { name: "c" })[0]).toEqual(["", "This computer"]);
    });
});

const LIST = {
    questions: [{ oref: "block:1" }],
    orphans: [],
    shown: [{ key: "s" }],
    agents: [{ tab: "t1", state: "permission" }],
    projects: [
        {
            project: "arcterm",
            rows: [{ agent: { tab: "t1" }, question: { oref: "block:1" } }],
            asleep: [{ agent: { tab: "t2" } }],
        },
    ],
    runs: [],
};

describe("lists of two machines", () => {
    it("names the machine on every agent and question", () => {
        const got = tagList(LIST, "pc");
        expect(got.agents[0]).toEqual({ tab: "t1", state: "permission", machine: "pc" });
        expect(got.questions[0].machine).toBe("pc");
        expect(got.projects[0].rows[0].agent.machine).toBe("pc");
        expect(got.projects[0].rows[0].question.machine).toBe("pc");
        expect(got.projects[0].asleep[0]).toEqual({ agent: { tab: "t2", machine: "pc" } });
        expect(LIST.agents[0].machine).toBeUndefined();
    });

    it("counts what needs you on both, and one that is not there as nothing", () => {
        const both = mergeLists([LIST, null, tagList({ ...LIST, agents: [{ tab: "t9", state: "input" }] }, "pc")]);
        expect(needYouTitle(both)).toBe("6 need you");
        expect([...rowTabs(both)]).toEqual(["t1", "t2"]);
        expect(needYouTitle(mergeLists([null, undefined]))).toBe("Nothing waits on you");
    });
});

describe("a machine that does not answer", () => {
    it("is asleep or closed, unless there is a reason to say", () => {
        const asleep = "Not reachable. It may be asleep, or arcterm is closed there.";
        expect(downText(null, null)).toBe(asleep);
        expect(downText(502, { error: "unreachable", reason: "pc could not be reached" })).toBe(asleep);
        expect(downText(502, { error: "failed", reason: "it runs an older arcterm: update it there" })).toBe(
            "Not reachable: it runs an older arcterm: update it there."
        );
    });

    it("is asked again after a while, or at once when pressed, and not while it is being asked", () => {
        const down = { loading: false, down: "x", askedAt: 1000 };
        expect(dueToAsk(down, 1000 + DOWN_RETRY_MS - 1)).toBe(false);
        expect(dueToAsk(down, 1000 + DOWN_RETRY_MS)).toBe(true);
        expect(dueToAsk(down, 1001, true)).toBe(true);
        expect(dueToAsk({ loading: true, down: "", askedAt: 0 }, 1e9)).toBe(false);
        expect(dueToAsk({ loading: false, down: "", askedAt: 1000 }, 1001)).toBe(true);
    });
});
