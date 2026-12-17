// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import {
    buildProjectList,
    groupSwitcherProjects,
    knownGroups,
    labelOf,
    projectDisplayName,
    projectLabelMap,
    pushRecentProject,
    RECENT_PROJECTS_CAP,
    recentFirst,
    rowsWithChannel,
    stampRecentProject,
    switcherProjects,
} from "./projectsstore";

const ch = (oid: string, projectpath: string) => ({ oid, projectpath }) as Channel;

describe("buildProjectList", () => {
    it("lists the registered projects that have a path, name-sorted, each with its channel", () => {
        const registry = { zeta: { path: "C:\\src\\zeta" }, alpha: { path: "C:/src/alpha" }, nopath: { path: "" } };
        const channels = [ch("cz", "C:/src/zeta/"), ch("orphan", "C:/src/removed"), ch("pathless", "")];
        expect(buildProjectList(registry as any, channels)).toEqual([
            { name: "alpha", path: "C:/src/alpha", channel: undefined },
            { name: "zeta", path: "C:\\src\\zeta", channel: channels[0] },
        ]);
    });
    it("leaves out channels that belong to no registered project", () => {
        const rows = buildProjectList({} as any, [ch("orphan", "C:/src/removed")]);
        expect(rows).toEqual([]);
    });
    it("is empty before the config or channels load", () => {
        expect(buildProjectList(undefined, null)).toEqual([]);
        expect(buildProjectList({ a: { path: "/a" } } as any, null)).toEqual([
            { name: "a", path: "/a", channel: undefined },
        ]);
    });
});

describe("rowsWithChannel", () => {
    it("keeps only the rows whose channel has loaded", () => {
        const rows = [
            { name: "a", path: "/a", channel: ch("ca", "/a") },
            { name: "b", path: "/b" },
        ];
        expect(rowsWithChannel(rows).map((r) => r.name)).toEqual(["a"]);
    });
});

describe("switcherProjects", () => {
    it("shows every project, with live counts laid over it and zero for projects with no agents", () => {
        const rows = [
            { name: "arc", path: "/arc" },
            { name: "fresh", path: "/fresh" },
        ];
        const live = [
            { name: "arc", askingCount: 1, agentCount: 3 },
            { name: "unregistered-folder", askingCount: 0, agentCount: 2 },
        ];
        expect(switcherProjects(rows, live)).toEqual([
            { name: "arc", label: "arc", group: "", askingCount: 1, agentCount: 3 },
            { name: "fresh", label: "fresh", group: "", askingCount: 0, agentCount: 0 },
        ]);
    });
    it("shows a project's label and group when it has them, keeping its key", () => {
        const rows = [{ name: "SIEM-parser", path: "/p", label: "Parser", group: "SIEM" }];
        expect(switcherProjects(rows, [{ name: "SIEM-parser", askingCount: 0, agentCount: 2 }])).toEqual([
            { name: "SIEM-parser", label: "Parser", group: "SIEM", askingCount: 0, agentCount: 2 },
        ]);
    });
});

describe("buildProjectList display fields", () => {
    it("carries label and group only when set", () => {
        const rows = buildProjectList(
            { a: { path: "/a", label: "Alpha", group: "G" }, b: { path: "/b" } } as any,
            null
        );
        expect(rows[0]).toEqual({ name: "a", path: "/a", channel: undefined, label: "Alpha", group: "G" });
        expect("label" in rows[1]).toBe(false);
        expect("group" in rows[1]).toBe(false);
    });
});

describe("projectLabelMap", () => {
    it("maps each labelled project's key to its label, and leaves the rest out", () => {
        const map = projectLabelMap({
            My_Software_Engineer_Resume: { path: "/r", label: "resume" },
            arcterm: { path: "/a" },
        });
        expect([...map]).toEqual([["My_Software_Engineer_Resume", "resume"]]);
        expect(projectLabelMap(null).size).toBe(0);
    });
});

describe("labelOf", () => {
    const labels = new Map([["My_Software_Engineer_Resume", "resume"]]);
    it("shows a labelled project by its label, any other by its key", () => {
        expect(labelOf(labels, "My_Software_Engineer_Resume")).toBe("resume");
        expect(labelOf(labels, "arcterm")).toBe("arcterm");
    });
    it("keeps an empty name empty, and works before the labels load", () => {
        expect(labelOf(labels, "")).toBe("");
        expect(labelOf(undefined, "arcterm")).toBe("arcterm");
    });
});

describe("projectDisplayName", () => {
    const rows = [
        { name: "a", path: "/a", label: "Alpha" },
        { name: "b", path: "/b" },
    ];
    it("is the label when set, else the key, and the name itself for all or an unknown project", () => {
        expect(projectDisplayName(rows, "a")).toBe("Alpha");
        expect(projectDisplayName(rows, "b")).toBe("b");
        expect(projectDisplayName(rows, "all")).toBe("all");
    });
});

describe("knownGroups", () => {
    it("lists each group once, A–Z with case ignored", () => {
        const rows = [
            { name: "a", path: "/a", group: "vnstock" },
            { name: "b", path: "/b", group: "SIEM" },
            { name: "c", path: "/c", group: "SIEM" },
            { name: "d", path: "/d" },
        ];
        expect(knownGroups(rows)).toEqual(["SIEM", "vnstock"]);
    });
});

describe("groupSwitcherProjects", () => {
    const p = (name: string, group = "", label = name) => ({ name, label, group, askingCount: 0, agentCount: 0 });
    it("files projects under their group, in one A–Z order with the ungrouped ones", () => {
        const sections = groupSwitcherProjects([
            p("arcterm"),
            p("SIEM-website", "SIEM", "website"),
            p("lingua"),
            p("SIEM-parser", "SIEM", "parser"),
            p("vnstock-js", "vnstock"),
        ]);
        expect(sections.map((s) => [s.group, s.projects.map((x) => x.label)])).toEqual([
            ["", ["arcterm"]],
            ["", ["lingua"]],
            ["SIEM", ["parser", "website"]],
            ["vnstock", ["vnstock-js"]],
        ]);
    });
    it("sorts an ungrouped project by its label, not its key", () => {
        const sections = groupSwitcherProjects([p("zz", "", "Alpha"), p("aa", "", "Zulu")]);
        expect(sections.map((s) => s.projects[0].name)).toEqual(["zz", "aa"]);
    });
    it("is empty when there are no projects", () => {
        expect(groupSwitcherProjects([])).toEqual([]);
    });
});

describe("recentFirst", () => {
    const c = (name: string) => ({ name, path: `/${name}`, registered: true });
    const list = [c("a"), c("b"), c("c"), c("d")];
    it("orders used projects by recency, then the never-used ones in their original order", () => {
        expect(recentFirst(list, ["c", "b"]).map((p) => p.name)).toEqual(["c", "b", "a", "d"]);
    });
    it("ignores recent names that are no longer candidates", () => {
        expect(recentFirst(list, ["gone", "d"]).map((p) => p.name)).toEqual(["d", "a", "b", "c"]);
    });
    it("leaves the order alone with no history", () => {
        expect(recentFirst(list, []).map((p) => p.name)).toEqual(["a", "b", "c", "d"]);
        expect(recentFirst(list, undefined).map((p) => p.name)).toEqual(["a", "b", "c", "d"]);
    });
});

describe("pushRecentProject", () => {
    it("puts the launched project at the head without duplicating it", () => {
        expect(pushRecentProject(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
        expect(pushRecentProject([], "a")).toEqual(["a"]);
    });
    it("drops the oldest beyond the cap", () => {
        const full = Array.from({ length: RECENT_PROJECTS_CAP }, (_, i) => `p${i}`);
        const got = pushRecentProject(full, "new");
        expect(got).toHaveLength(RECENT_PROJECTS_CAP);
        expect(got[0]).toBe("new");
        expect(got).not.toContain(`p${RECENT_PROJECTS_CAP - 1}`);
    });
});

describe("stampRecentProject", () => {
    it("records the time of the use, replacing an older one", () => {
        expect(stampRecentProject({ a: 1, b: 2 }, "a", 5)).toEqual({ a: 5, b: 2 });
        expect(stampRecentProject({}, "a", 5)).toEqual({ a: 5 });
    });
    it("keeps only the newest times beyond the cap", () => {
        const full = Object.fromEntries(Array.from({ length: RECENT_PROJECTS_CAP }, (_, i) => [`p${i}`, i + 1]));
        const got = stampRecentProject(full, "new", 1000);
        expect(Object.keys(got)).toHaveLength(RECENT_PROJECTS_CAP);
        expect(got.new).toBe(1000);
        expect(got).not.toHaveProperty("p0");
    });
});
