import type { AgentsViewModel } from "@/app/view/agents/agents";
import { createStore } from "jotai";
import { describe, expect, it } from "vitest";
import { paletteEffortsAtom } from "../palette-entities";
import { INITIATIVE_KIND } from "./initiative";

const eff = (over: Partial<EffortSummary> = {}): EffortSummary => ({
    oref: "effort:e1",
    title: "the big one",
    status: "active",
    done: 0,
    total: 0,
    updatedts: 0,
    ...over,
});
const action = (id: string) => INITIATIVE_KIND.actions.find((a) => a.id === id)!;
const model = {} as AgentsViewModel;

describe("initiative actions", () => {
    it("work on it applies unless the initiative is archived", () => {
        expect(action("effort:work").applies(eff())).toBe(true);
        expect(action("effort:work").applies(eff({ status: "paused" }))).toBe(true);
        expect(action("effort:work").applies(eff({ status: "archived" }))).toBe(false);
    });
    it("open applies to an archived initiative too", () => {
        expect(action("effort:open").applies(eff({ status: "archived" }))).toBe(true);
    });
    it("run autonomously applies to an initiative with a project that is not done or archived", () => {
        const auto = action("effort:auto");
        expect(auto.label).toBe("Run autonomously");
        expect(auto.group).toBe("steer");
        expect(auto.applies(eff({ project: "arcterm" }))).toBe(true);
        expect(auto.applies(eff({ project: "arcterm", status: "paused" }))).toBe(true);
        expect(auto.applies(eff({ project: "arcterm", status: "done" }))).toBe(false);
        expect(auto.applies(eff({ project: "arcterm", status: "archived" }))).toBe(false);
    });
    it("run autonomously is under Not now for an initiative with no project", () => {
        expect(action("effort:auto").applies(eff())).toBe(false);
        expect(action("effort:auto").applies(eff({ project: "" }))).toBe(false);
    });
    it("run autonomously cannot see a conductor from the palette, so EffortAutoCommand's refusal covers one that is up", () => {
        // the palette's row is an EffortSummary: it names no conductor and holds no roster
        expect("conductor" in eff({ project: "arcterm" })).toBe(false);
        expect(action("effort:auto").applies(eff({ project: "arcterm" }))).toBe(true);
    });
});

describe("initiative entries", () => {
    it("keys each initiative by its oref, as the palette row", () => {
        const store = createStore();
        store.set(paletteEffortsAtom, [eff(), eff({ oref: "effort:e2", title: "" })]);
        const entries = INITIATIVE_KIND.entries(store.get, model);
        expect(entries.map((e) => e.key)).toEqual(["effort:effort:e1", "effort:effort:e2"]);
        expect(entries.map((e) => e.title)).toEqual(["the big one", "(untitled initiative)"]);
    });
    it("lists nothing before the list loads", () => {
        expect(INITIATIVE_KIND.entries(createStore().get, model)).toEqual([]);
    });
});
