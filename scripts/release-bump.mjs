// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// How big a release is, read from CHANGELOG.md (release-build.mjs, BUMP=auto): the lines since the last minor release,
// which are the top `## Unreleased` section and the patch releases under it.
//
//   minor  MIN_RELEASE_LINES lines or more of any kind, or MIN_RELEASE_BIG big ones (`<!-- big -->`)
//   patch  fewer, with at least one Unreleased line: each build the person installs gets its own number, so two builds
//          of one day are told apart by version (the person's ask, 2026-12-10)
//   none   no Unreleased lines: nothing a user would notice since the last build
//
// Until 2026-12-16 only the Unreleased lines counted (60, or 5 big). Each patch build empties that section, so the
// count began again at every build: 1.18.0 to 1.18.36 held 270 lines and never reached 1.19. Counting since the last
// minor needs a higher bar: at that pace (about 35 lines a day) 60 lines would be a minor every other day, which the
// person asked to stop on 2026-11-22 (1.0.0 to 1.9.0 in 18 days); 200 is about one a week.
//
// major is never picked: whether a release breaks something for the person (a feature removed, a config format
// changed without migrating it, a `wsh` command or hook contract that old agents rely on) is a judgement, so it is
// passed by hand, BUMP=major.

const RANK = { none: 0, patch: 1, minor: 2, major: 3 };

// The fewest lines since the last minor release that make the next one.
export const MIN_RELEASE_LINES = 200;

// Or the fewest big lines. A release's own cap of 5 big lines (MAX_HIGHLIGHTS in frontend/app/cockpit/whatsnew.ts) is
// per version, patches included, so it needs no minor.
export const MIN_RELEASE_BIG = 10;

// The body of the top `## ` section when it is Unreleased, without its heading; null when the top section is dated
// (a release already took its lines) or the file has no sections.
export function unreleasedSection(changelog) {
    const lines = changelog.replace(/\r\n/g, "\n").split("\n");
    const start = lines.findIndex((l) => l.startsWith("## "));
    if (start < 0 || lines[start].trim() !== "## Unreleased") {
        return null;
    }
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => l.startsWith("## "));
    return (end < 0 ? rest : rest.slice(0, end)).join("\n");
}

// The changelog once a bump took its Unreleased lines: the top `## Unreleased` heading becomes `## <version> — <day>`
// under a new, empty Unreleased. Left open, the same lines made every later build a release of its own (1.14.0 to
// 1.22.0 on 2026-12-01, one per build). Null when the top section is not Unreleased. The file's line endings are kept.
export function closeUnreleased(changelog, version, day) {
    const eol = changelog.includes("\r\n") ? "\r\n" : "\n";
    const lines = changelog.split(eol);
    const start = lines.findIndex((l) => l.startsWith("## "));
    if (start < 0 || lines[start].trim() !== "## Unreleased") {
        return null;
    }
    lines.splice(start, 1, "## Unreleased", "", `## ${version} — ${day}`);
    return lines.join(eol);
}

// The bodies of the patch releases since the last minor: the dated sections under Unreleased, down to the first
// `X.Y.0` or the first of another minor.
export function patchSectionsSinceMinor(changelog) {
    const sections = [];
    let minor = null;
    let current = null;
    for (const line of changelog.replace(/\r\n/g, "\n").split("\n")) {
        if (!line.startsWith("## ")) {
            current?.push(line);
            continue;
        }
        if (line.trim() === "## Unreleased") {
            continue;
        }
        const v = /^## (\d+\.\d+)\.(\d+)\b/.exec(line);
        if (v == null || v[2] === "0" || (minor != null && v[1] !== minor)) {
            break;
        }
        minor = v[1];
        current = [];
        sections.push(current);
    }
    return sections.map((s) => s.join("\n"));
}

function countLines(section) {
    const counts = { added: 0, changed: 0, fixed: 0, other: 0, big: 0 };
    let heading = "other";
    for (const line of section.split("\n")) {
        const h = /^###\s+(\w+)/.exec(line);
        if (h) {
            const name = h[1].toLowerCase();
            heading = name in counts && name !== "big" ? name : "other";
            continue;
        }
        if (/^[-*]\s/.test(line)) {
            counts[heading]++;
        }
        if (line.includes("<!-- big -->")) {
            counts.big++;
        }
    }
    return counts;
}

const total = (counts) => counts.added + counts.changed + counts.fixed + counts.other;

// The bump the changelog calls for: the Unreleased counts and their total, and the same since the last minor release.
export function suggestBump(changelog) {
    const counts = countLines(unreleasedSection(changelog) ?? "");
    const lines = total(counts);
    const sinceMinor = { lines, big: counts.big };
    for (const section of patchSectionsSinceMinor(changelog)) {
        const c = countLines(section);
        sinceMinor.lines += total(c);
        sinceMinor.big += c.big;
    }
    const minor = sinceMinor.lines >= MIN_RELEASE_LINES || sinceMinor.big >= MIN_RELEASE_BIG;
    const bump = lines === 0 ? "none" : minor ? "minor" : "patch";
    return { bump, counts, lines, sinceMinor };
}

// Why a bump passed by hand is too small for the Unreleased lines, or null when it is big enough. A bigger bump than
// suggested is the person's call (major always is) and passes.
export function bumpTooSmall(requested, suggested) {
    if (requested === "none" || RANK[requested] >= RANK[suggested]) {
        return null;
    }
    return `BUMP=${requested}, but CHANGELOG.md's lines since the last minor release call for ${suggested}`;
}

export function describeCounts(counts) {
    const parts = [];
    for (const [key, label] of [
        ["added", "Added"],
        ["changed", "Changed"],
        ["fixed", "Fixed"],
        ["other", "other"],
    ]) {
        if (counts[key] > 0) parts.push(`${counts[key]} ${label}`);
    }
    if (counts.big > 0) parts.push(`${counts.big} big`);
    return parts.length > 0 ? parts.join(", ") : "no lines";
}
