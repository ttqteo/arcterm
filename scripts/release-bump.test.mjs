import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
    MIN_RELEASE_BIG,
    MIN_RELEASE_LINES,
    bumpTooSmall,
    closeUnreleased,
    describeCounts,
    suggestBump,
    unreleasedSection,
} from "./release-bump.mjs";

const HEADER = "# Changelog\n\nAdd one line under `### Added` in the top section.\n\n";

describe("unreleasedSection", () => {
    it("returns the top section's body when it is Unreleased", () => {
        const md = `${HEADER}## Unreleased\n\n### Fixed\n\n- a fix\n\n## 1.1.3 — 2026-11-14\n\n### Added\n\n- old\n`;
        expect(unreleasedSection(md)).toBe("\n### Fixed\n\n- a fix\n");
    });

    it("is null when the top section is already dated", () => {
        expect(unreleasedSection(`${HEADER}## 1.1.3 — 2026-11-14\n\n### Added\n\n- x\n`)).toBeNull();
    });

    it("reads CRLF files", () => {
        expect(unreleasedSection("## Unreleased\r\n\r\n- a\r\n")).toBe("\n- a\n");
    });
});

describe("closeUnreleased", () => {
    const md = `${HEADER}## Unreleased\n\n### Fixed\n\n- a fix\n\n## 1.1.3 — 2026-11-14\n\n### Added\n\n- old\n`;

    it("dates the Unreleased lines under a new, empty Unreleased", () => {
        expect(closeUnreleased(md, "1.2.0", "2026-12-01")).toBe(
            `${HEADER}## Unreleased\n\n## 1.2.0 — 2026-12-01\n\n### Fixed\n\n- a fix\n\n## 1.1.3 — 2026-11-14\n\n### Added\n\n- old\n`
        );
    });

    it("leaves the next build nothing to bump for", () => {
        const closed = closeUnreleased(`${HEADER}## Unreleased\n\n### Fixed\n\n${Array.from({ length: MIN_RELEASE_LINES }, (_, i) => `- fix ${i}`).join("\n")}\n`, "1.2.0", "2026-12-01");
        expect(suggestBump(closed).bump).toBe("none");
        expect(unreleasedSection(closed)).toBe("");
    });

    it("is null when the top section is already dated", () => {
        expect(closeUnreleased(`${HEADER}## 1.1.3 — 2026-11-14\n\n- x\n`, "1.2.0", "2026-12-01")).toBeNull();
    });

    it("keeps CRLF line endings", () => {
        expect(closeUnreleased("## Unreleased\r\n\r\n- a\r\n", "1.2.0", "2026-12-01")).toBe(
            "## Unreleased\r\n\r\n## 1.2.0 — 2026-12-01\r\n\r\n- a\r\n"
        );
    });
});

describe("suggestBump", () => {
    const items = (n, prefix) => Array.from({ length: n }, (_, i) => `- ${prefix} ${i}`).join("\n");

    it("is a patch when a few lines add something but none is big", () => {
        const md = `${HEADER}## Unreleased\n\n### Added\n\n- new thing\n\n### Fixed\n\n- a fix\n\n## 1.1.3 — 2026-11-14\n`;
        expect(suggestBump(md)).toEqual({
            bump: "patch",
            counts: { added: 1, changed: 0, fixed: 1, other: 0, big: 0 },
            lines: 2,
            sinceMinor: { lines: 2, big: 0 },
        });
    });

    it("is minor once the lines reach the threshold, whatever their sections", () => {
        const md = `## Unreleased\n\n### Changed\n\n${items(5, "c")}\n\n### Fixed\n\n${items(MIN_RELEASE_LINES - 5, "f")}\n`;
        expect(suggestBump(md)).toMatchObject({ bump: "minor", lines: MIN_RELEASE_LINES });
        const short = `## Unreleased\n\n### Added\n\n${items(MIN_RELEASE_LINES - 1, "a")}\n`;
        expect(suggestBump(short)).toMatchObject({ bump: "patch", lines: MIN_RELEASE_LINES - 1 });
    });

    it("counts the patch releases since the last minor, so small builds add up to one", () => {
        const patches = (n) =>
            `## Unreleased\n\n- f\n\n## 1.18.2 — 2026-12-11\n\n### Fixed\n\n${items(n, "p")}\n\n## 1.18.1 — 2026-12-10\n\n- one\n\n## 1.18.0 — 2026-12-10\n\n${items(90, "minor")}\n`;
        expect(suggestBump(patches(MIN_RELEASE_LINES - 2))).toMatchObject({
            bump: "minor",
            lines: 1,
            sinceMinor: { lines: MIN_RELEASE_LINES },
        });
        expect(suggestBump(patches(MIN_RELEASE_LINES - 3)).bump).toBe("patch");
    });

    it("is minor once the big lines since the last minor reach their own threshold", () => {
        const md = (n) =>
            `## Unreleased\n\n- new <!-- big -->\n\n## 1.18.1 — 2026-12-10\n\n### Added\n\n${items(n, "big <!-- big -->")}\n\n## 1.18.0 — 2026-12-10\n\n- old <!-- big -->\n`;
        expect(suggestBump(md(MIN_RELEASE_BIG - 1))).toMatchObject({ bump: "minor", sinceMinor: { big: MIN_RELEASE_BIG } });
        expect(suggestBump(md(MIN_RELEASE_BIG - 2)).bump).toBe("patch");
    });

    it("builds with no bump when nothing is Unreleased, however many patch lines wait", () => {
        const md = `## Unreleased\n\n## 1.18.1 — 2026-12-10\n\n${items(MIN_RELEASE_LINES, "p")}\n`;
        expect(suggestBump(md).bump).toBe("none");
    });

    it("starts the count again after a minor release", () => {
        const md = `## Unreleased\n\n- f\n\n## 1.19.0 — 2026-12-17\n\n- m\n\n## 1.18.36 — 2026-12-16\n\n${items(MIN_RELEASE_LINES, "p")}\n`;
        expect(suggestBump(md)).toMatchObject({ bump: "patch", sinceMinor: { lines: 1 } });
    });

    it("picks a patch for a few fixes, counting wrapped lines once", () => {
        const md = `## Unreleased\n\n### Changed\n\n- one\n  wrapped onto two\n\n### Fixed\n\n- two\n- three\n\n## 1.0.0 — 2026-11-04\n\n### Added\n\n- old\n`;
        expect(suggestBump(md)).toEqual({
            bump: "patch",
            counts: { added: 0, changed: 1, fixed: 2, other: 0, big: 0 },
            lines: 3,
            sinceMinor: { lines: 3, big: 0 },
        });
    });

    it("stops at another minor's patches when the minor release itself has no section", () => {
        const md = `## Unreleased\n\n- f\n\n## 1.2.1 — 2026-11-15\n\n- p\n\n## 1.1.3 — 2026-11-14\n\n- old <!-- big -->\n${items(30, "o")}\n`;
        expect(suggestBump(md)).toMatchObject({ bump: "patch", lines: 1, sinceMinor: { lines: 2, big: 0 } });
    });

    it("is none with nothing unreleased", () => {
        expect(suggestBump(`${HEADER}## Unreleased\n\n## 1.1.3 — 2026-11-14\n\n- x\n`).bump).toBe("none");
        expect(suggestBump(`${HEADER}## 1.1.3 — 2026-11-14\n\n### Added\n\n- x\n`).bump).toBe("none");
    });

    it("reads the repo's own CHANGELOG.md", () => {
        const md = readFileSync(fileURLToPath(new URL("../CHANGELOG.md", import.meta.url)), "utf8");
        expect(["none", "patch", "minor"]).toContain(suggestBump(md).bump);
    });
});

describe("bumpTooSmall", () => {
    it("refuses a patch for a release that adds something", () => {
        expect(bumpTooSmall("patch", "minor")).toMatch(/call for minor/);
    });

    it("lets an equal or bigger bump through", () => {
        expect(bumpTooSmall("minor", "minor")).toBeNull();
        expect(bumpTooSmall("minor", "patch")).toBeNull();
        expect(bumpTooSmall("major", "minor")).toBeNull();
        expect(bumpTooSmall("patch", "none")).toBeNull();
    });

    it("never stops a build with no bump", () => {
        expect(bumpTooSmall("none", "minor")).toBeNull();
    });
});

describe("describeCounts", () => {
    it("lists the non-zero counts", () => {
        expect(describeCounts({ added: 2, changed: 0, fixed: 1, other: 0, big: 1 })).toBe("2 Added, 1 Fixed, 1 big");
        expect(describeCounts({ added: 0, changed: 0, fixed: 0, other: 0, big: 0 })).toBe("no lines");
    });
});
