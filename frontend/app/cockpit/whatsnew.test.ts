// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { buildGlobalBindings } from "@/app/store/keybindings/bindings";
import type { SurfaceKey } from "@/app/view/agents/agents";
import { existsSync, statSync } from "fs";
import { atom } from "jotai";
import { resolve } from "path";
import { describe, expect, it } from "vitest";
import changelog from "../../../CHANGELOG.md?raw";
import { postCloseContext } from "./palette-commands";
import {
    compareVersions,
    entryBody,
    entryLead,
    featureList,
    featureMonths,
    featureParts,
    formatReleaseDate,
    inlineSpans,
    MAX_HIGHLIGHTS,
    monthOf,
    noteIcon,
    parseChangelog,
    releaseDateTitle,
    releaseHead,
    releasesToShow,
    SHOTS_REQUIRED_FROM,
    tryIds,
    type Entry,
} from "./whatsnew";

const MD = `# Changelog

Intro text with a - dash.

## Unreleased

### Added

- **Not built yet**: hidden.

## 0.2.0 — 2026-10-13

### Added

- **A tool library**: lists tools
  and installs one. <!-- big --> <!-- try: open-tool -->

- A plain entry with no bold lead.

### Changed

- **First change**.

### Fixed

- <!-- try: go:usage --> **A fix**: and how. <!-- big -->

### Changed

- **Second change**, in a repeated Changed list.

## 0.1.0 — 2026-10-01

### Fixed

- **Old fix**.

## 0.0.1 — 2026-09-01

- A bare note with no kind heading.
`;

describe("parseChangelog", () => {
    const releases = parseChangelog(MD);

    it("keeps the dated releases, newest first, and leaves Unreleased out", () => {
        expect(releases.map((r) => [r.version, r.date])).toEqual([
            ["0.2.0", "2026-10-13"],
            ["0.1.0", "2026-10-01"],
            ["0.0.1", "2026-09-01"],
        ]);
    });

    it("keeps Unreleased first, undated, when asked, for the tests that check its lines before the bump", () => {
        const all = parseChangelog(MD, { unreleased: true });
        expect(all.map((r) => [r.version, r.date])).toEqual([
            ["Unreleased", ""],
            ["0.2.0", "2026-10-13"],
            ["0.1.0", "2026-10-01"],
            ["0.0.1", "2026-09-01"],
        ]);
        expect(all[0].sections[0].entries).toEqual([{ text: "**Not built yet**: hidden." }]);
    });

    it("reads a release's bare list, with no kind heading, as changes", () => {
        expect(releases[2].sections).toEqual([
            { kind: "Changed", entries: [{ text: "A bare note with no kind heading." }] },
        ]);
    });

    it("joins an entry's continuation lines and lifts its try id and big mark out of the text", () => {
        expect(releases[0].sections[0].entries[0]).toEqual({
            text: "**A tool library**: lists tools and installs one.",
            tryId: "open-tool",
            big: true,
        });
        expect(releases[0].sections[2].entries[0]).toEqual({
            text: "**A fix**: and how.",
            tryId: "go:usage",
            big: true,
        });
        expect(releases[0].sections[0].entries[1]).toEqual({ text: "A plain entry with no bold lead." });
    });

    it("merges a repeated section kind and orders Added, Changed, Fixed", () => {
        const r = releases[0];
        expect(r.sections.map((s) => s.kind)).toEqual(["Added", "Changed", "Fixed"]);
        expect(r.sections[1].entries.map((e) => e.text)).toEqual([
            "**First change**.",
            "**Second change**, in a repeated Changed list.",
        ]);
    });

    it("reads the real CHANGELOG.md", () => {
        const real = parseChangelog(changelog);
        expect(real.length).toBeGreaterThan(5);
        for (const r of real) {
            expect(r.sections.length).toBeGreaterThan(0);
        }
    });

    // the cards are the few lines worth opening the app for; past five they are a wall again
    it.each(parseChangelog(changelog, { unreleased: true }).map((r) => [r.version, r] as const))(
        "%s marks at most MAX_HIGHLIGHTS lines big",
        (_v, r) => {
            const big = r.sections.flatMap((s) => s.entries).filter((e) => e.big);
            expect(big.length).toBeLessThanOrEqual(MAX_HIGHLIGHTS);
        }
    );
});

describe("noteIcon", () => {
    it("picks by the headline's words, the narrow ones first", () => {
        expect(noteIcon("**Canvases**: every mockup an agent drew lives on", 0).icon).toBe("palette");
        expect(noteIcon("**Pick the corner Sprout folds into**: right-click", 0).icon).toBe("sprout");
        expect(noteIcon("**What's new**: click the version at the bottom right", 0).icon).toBe("gift");
        expect(noteIcon("**Code browses folders that are not git repositories** (from a fork)", 0).icon).toBe("folder");
        expect(
            noteIcon("**The New agent dialog says which Claude account a Claude Code launch runs on**: x", 0).icon
        ).toBe("user");
        expect(noteIcon("**A library of terminal tools that opens in the right folder**: x", 0).icon).toBe("terminal");
        expect(noteIcon("**Mark files reviewed in the Diff surface's log**: x", 0).icon).toBe("diff");
        expect(noteIcon("**Close several agents at once from the Consumers panel**: x", 0).icon).toBe("close");
    });

    it("reads the first words of a note with no bold lead", () => {
        expect(noteIcon("An agent idle for 30 minutes goes to sleep: its RAM is freed", 0).icon).toBe("moon");
        expect(noteIcon("An **Outline** button lists a document's headings", 0).icon).toBe("outline");
    });

    it("gives an unknown note sparkles, tinted by its place", () => {
        expect(noteIcon("**Faster startup**: x", 0)).toEqual({ icon: "sparkles", tone: 1 });
        expect(noteIcon("**Faster startup**: x", 7)).toEqual({ icon: "sparkles", tone: 2 });
        expect(noteIcon("**Faster startup**: x", 0, "Fixed")).toEqual({ icon: "bug", tone: 3 });
    });

    it("takes run as a noun only", () => {
        expect(noteIcon("**A blocked run offers Resume lead**: x", 0).icon).toBe("rocket");
        expect(noteIcon("**Long names no longer run into the CPU column**: x", 0).icon).toBe("gauge");
    });
});

describe("shots", () => {
    it("lifts a highlight's picture out of its text", () => {
        const [r] = parseChangelog(
            "## 1.0.0 — 2026-01-01\n\n### Added\n\n- **Canvases**: a gallery. <!-- try: go:canvases --> <!-- big -->\n  <!-- shot: canvases.webp -->\n"
        );
        expect(r.sections[0].entries[0]).toEqual({
            text: "**Canvases**: a gallery.",
            tryId: "go:canvases",
            big: true,
            shot: "canvases.webp",
        });
    });

    it("reads `shot: none` as a big line with nothing to picture", () => {
        const [r] = parseChangelog(
            "## 1.9.0 — 2026-11-20\n\n### Added\n\n- `wsh x`: does a thing. <!-- big --> <!-- shot: none -->\n"
        );
        expect(r.sections[0].entries[0]).toEqual({ text: "`wsh x`: does a thing.", big: true, noShot: true });
    });

    // a card with no picture reads as one more line: from SHOTS_REQUIRED_FROM on (and in Unreleased), a big line names
    // its picture (scripts/whatsnew-shot.mjs makes one) or says `shot: none`
    const bigs: [string, Entry | null][] = parseChangelog(changelog, { unreleased: true })
        .filter((r) => r.version === "Unreleased" || compareVersions(r.version, SHOTS_REQUIRED_FROM) >= 0)
        .flatMap((r) =>
            r.sections.flatMap((s) =>
                s.entries.filter((e) => e.big).map((e): [string, Entry] => [`${r.version}: ${e.text.slice(0, 50)}`, e])
            )
        );
    it.each(bigs.length > 0 ? bigs : [["(none)", null]])("%s has a picture or says shot: none", (_name, entry) => {
        if (entry == null) {
            return;
        }
        expect(
            entry.shot != null || entry.noShot === true,
            "end the line with <!-- shot: <file> --> (node scripts/whatsnew-shot.mjs <topic>) or <!-- shot: none -->"
        ).toBe(true);
    });

    // a picture shows only on a card, ships inside the app, and every release adds a few: keep each one there and small
    const shots = parseChangelog(changelog, { unreleased: true }).flatMap((r) =>
        r.sections.flatMap((s) => s.entries.filter((e) => e.shot != null))
    );
    it.each(shots.length > 0 ? shots.map((e) => [e.shot!, e] as const) : [["(none)", null] as const])(
        "%s is a big note's picture in public/whatsnew, under 120 KB",
        (file, entry) => {
            if (entry == null) {
                return;
            }
            const path = resolve(__dirname, "../../../public/whatsnew", file);
            expect(entry.big, `${file} is on a note that is not big, so no card shows it`).toBe(true);
            expect(existsSync(path), `no public/whatsnew/${file}`).toBe(true);
            expect(statSync(path).size).toBeLessThanOrEqual(120 * 1024);
        }
    );
});

describe("entryBody", () => {
    it("is the note after its bold lead, its joining punctuation dropped", () => {
        expect(entryBody("**Open a tool**: in the focused agent's folder.")).toBe("in the focused agent's folder.");
        expect(entryBody("**Resource Manager** (from a fork): the footer")).toBe("(from a fork): the footer");
    });

    it("is the whole note with no lead, and empty when the lead is all of it", () => {
        expect(entryBody("A plain entry.")).toBe("A plain entry.");
        expect(entryBody("**A fix**.")).toBe("");
    });
});

describe("versions", () => {
    it("orders numerically, not as text", () => {
        expect(compareVersions("0.15.10", "0.15.9")).toBeGreaterThan(0);
        expect(compareVersions("v0.15.9", "0.15.9")).toBe(0);
        expect(compareVersions("0.16.0", "0.15.11")).toBeGreaterThan(0);
    });
});

describe("releasesToShow", () => {
    const rel = (version: string) => ({ version, date: "2026-10-01", sections: [] });
    const all = ["0.5.0", "0.4.0", "0.3.0", "0.2.0", "0.1.0"].map(rel);

    it("lists the latest few, and nothing newer than the running build", () => {
        expect(releasesToShow(all, "0.4.0", 2).map((r) => r.version)).toEqual(["0.4.0", "0.3.0"]);
        expect(releasesToShow(all, "0.5.0", 3).map((r) => r.version)).toEqual(["0.5.0", "0.4.0", "0.3.0"]);
    });

    it("lists from the newest when the running version is unknown", () => {
        expect(releasesToShow(all, "unknown", 2).map((r) => r.version)).toEqual(["0.5.0", "0.4.0"]);
    });
});

describe("inlineSpans", () => {
    it("splits bold and code out of the text", () => {
        expect(inlineSpans("**Open a tool** (`Ctrl+Shift+T`) here")).toEqual([
            { kind: "bold", text: "Open a tool" },
            { kind: "text", text: " (" },
            { kind: "code", text: "Ctrl+Shift+T" },
            { kind: "text", text: ") here" },
        ]);
        expect(inlineSpans("an *n/m reviewed* bar")).toEqual([
            { kind: "text", text: "an " },
            { kind: "em", text: "n/m reviewed" },
            { kind: "text", text: " bar" },
        ]);
        // a lone star is not emphasis
        expect(inlineSpans("5 * 3 and `a*b`")).toEqual([
            { kind: "text", text: "5 * 3 and " },
            { kind: "code", text: "a*b" },
        ]);
        expect(inlineSpans("plain")).toEqual([{ kind: "text", text: "plain" }]);
    });
});

describe("entryLead", () => {
    it("is the bold lead of an entry that says more", () => {
        expect(entryLead("**Open a tool**: in the focused agent's folder.")).toBe("Open a tool");
        expect(entryLead("**Agent rows are calmer.** Background commands no longer mark a row.")).toBe(
            "Agent rows are calmer."
        );
    });

    it("is null with no lead, or nothing past it", () => {
        expect(entryLead("A plain entry with no bold lead.")).toBeNull();
        expect(entryLead("**A fix**.")).toBeNull();
        expect(entryLead("Ends with **bold**: not a lead.")).toBeNull();
    });
});

describe("formatReleaseDate", () => {
    it("reads the date as a calendar day", () => {
        expect(formatReleaseDate("2026-10-13")).toBe("Oct 13");
        expect(formatReleaseDate("soon")).toBe("soon");
    });
});

// A try id names a global binding (always registered, whatever surface is up) that can run from any surface the
// sheet opens over. Renaming a binding breaks its button; this says which line to fix.
describe("CHANGELOG.md try ids", () => {
    const bindings = buildGlobalBindings({ surfaceAtom: atom<SurfaceKey>("cockpit") } as any);
    // Unreleased included: a new line's id is checked in its own commit, not first at the bump
    const ids = [...new Set(tryIds(parseChangelog(changelog, { unreleased: true })))];

    it.each(ids.length > 0 ? ids : ["(none)"])("%s is a global binding that runs from the Cockpit", (id) => {
        if (id === "(none)") {
            return;
        }
        const b = bindings.find((x) => x.id === id);
        expect(b, `no global binding "${id}"`).toBeDefined();
        expect(b!.when == null || b!.when(postCloseContext("cockpit"))).toBe(true);
    });
});

describe("the Features and Releases views", () => {
    const md = `## 1.18.1 — 2026-12-10

### Added

- **Daily report**: at 17:30 a card sums up the day. <!-- big --> <!-- shot: none -->
- A small thing.

### Fixed

- A fix.

## 1.17.0 — 2026-11-28

### Added

- English study mode. It corrects your messages. <!-- big --> <!-- shot: none -->
`;
    const releases = parseChangelog(md);

    it("lists every big entry, newest release first, up to the running build", () => {
        const all = featureList(releases, "1.18.1");
        expect(all.map((f) => [f.title, f.version])).toEqual([
            ["Daily report", "1.18.1"],
            ["English study mode.", "1.17.0"],
        ]);
        expect(all[0].body).toBe("at 17:30 a card sums up the day.");
        expect(all[1].body).toBe("It corrects your messages.");
        expect(featureList(releases, "1.17.0").map((f) => f.version)).toEqual(["1.17.0"]);
    });

    it("titles a feature by its bold lead, else by its first sentence", () => {
        expect(featureParts("**Lead**: the rest.")).toEqual({ title: "Lead", body: "the rest." });
        expect(featureParts("One sentence only")).toEqual({ title: "One sentence only", body: "" });
    });

    it("groups features by month", () => {
        expect(monthOf("2026-12-10")).toBe("December 2026");
        const months = featureMonths(featureList(releases, "1.18.1"));
        expect(months.map((m) => [m.month, m.features.length])).toEqual([
            ["December 2026", 1],
            ["November 2026", 1],
        ]);
    });

    it("titles a release by its date in full", () => {
        expect(releaseDateTitle("2026-12-10")).toBe("December 10, 2026");
    });

    it("shows a release's first notes and counts the rest", () => {
        const r = releases[0];
        expect(releaseHead(r, 2)).toEqual({
            sections: [{ kind: "Added", entries: r.sections[0].entries }],
            more: 1,
        });
        expect(releaseHead(r, 8).more).toBe(0);
        expect(releaseHead(r, 8).sections.map((s) => s.kind)).toEqual(["Added", "Fixed"]);
    });
});
