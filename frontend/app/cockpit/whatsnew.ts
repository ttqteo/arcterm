// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// What's new reads CHANGELOG.md itself, so the notes a user sees are the lines written for them in the same commit as
// the change, never a second copy that drifts. An entry may end with `<!-- try: <binding id> -->`: hidden on GitHub,
// it gives the entry a button that runs that global keybinding (whatsnew.test.ts checks every id still exists). An
// entry marked `<!-- big -->` is one of its release's few highlights, drawn as a card above the folded rest, and a
// highlight's `<!-- shot: <file> -->` names its picture in public/whatsnew/ (the test checks it is there and small);
// `<!-- shot: none -->` says it has nothing to picture. From SHOTS_REQUIRED_FROM on, a big line carries one or the other.

export type SectionKind = "Added" | "Changed" | "Fixed";

export interface Entry {
    text: string; // the entry's markdown, the try comment removed
    tryId?: string;
    big?: boolean;
    shot?: string; // a file in public/whatsnew/
    noShot?: boolean; // `shot: none`: a big line with nothing to picture (a wsh command, a behaviour)
}

export interface Section {
    kind: SectionKind;
    entries: Entry[];
}

export interface Release {
    version: string;
    date: string;
    sections: Section[];
}

const RELEASE_RE = /^## (\d+\.\d+\.\d+)\s+—\s+(\d{4}-\d{2}-\d{2})\s*$/;
const UNRELEASED_RE = /^## Unreleased\s*$/;
const SECTION_RE = /^### (Added|Changed|Fixed)\s*$/;
const TRY_RE = /\s*<!--\s*try:\s*([\w:.-]+)\s*-->\s*/;
const BIG_RE = /\s*<!--\s*big\s*-->\s*/;
const SHOT_RE = /\s*<!--\s*shot:\s*([\w.-]+\.(?:webp|png|jpg))\s*-->\s*/;
const NO_SHOT_RE = /\s*<!--\s*shot:\s*none\s*-->\s*/;
const SECTION_ORDER: SectionKind[] = ["Added", "Changed", "Fixed"];

// the first release whose big lines each carry a picture or `shot: none` (whatsnew.test.ts); Unreleased always does
export const SHOTS_REQUIRED_FROM = "1.8.0";

// a release's cards: past this many they read as a wall again (whatsnew.test.ts holds CHANGELOG.md to it)
export const MAX_HIGHLIGHTS = 5;

// The dated releases, newest first as the file keeps them. Unreleased is left out: it is not in anyone's build yet.
// `unreleased` keeps it, first, as version "Unreleased" with no date: the tests hold its lines to the same rules (try
// ids, big count, pictures) before the bump dates them, not after.
export function parseChangelog(md: string, opts: { unreleased?: boolean } = {}): Release[] {
    const releases: Release[] = [];
    let release: Release | null = null;
    let section: Section | null = null;
    let lines: string[] | null = null;
    const flush = () => {
        if (section != null && lines != null) {
            section.entries.push(toEntry(lines.join(" ")));
        }
        lines = null;
    };
    for (const line of md.split(/\r?\n/)) {
        if (line.startsWith("## ")) {
            flush();
            const m = RELEASE_RE.exec(line);
            release = m
                ? { version: m[1], date: m[2], sections: [] }
                : opts.unreleased && UNRELEASED_RE.test(line)
                  ? { version: "Unreleased", date: "", sections: [] }
                  : null;
            if (release != null) {
                releases.push(release);
            }
            section = null;
            continue;
        }
        if (line.startsWith("### ")) {
            flush();
            const m = SECTION_RE.exec(line);
            // a release sometimes carries a kind twice (two Changed lists); they read as one
            section =
                release == null || m == null
                    ? null
                    : (release.sections.find((s) => s.kind === m[1]) ?? addSection(release, m[1] as SectionKind));
            continue;
        }
        if (section == null && release != null && release.sections.length === 0 && line.startsWith("- ")) {
            // a release with no kind headings (0.15.0) lists its notes bare; they read as changes
            section = addSection(release, "Changed");
        }
        if (section == null) {
            continue;
        }
        if (line.startsWith("- ")) {
            flush();
            lines = [line.slice(2).trim()];
        } else if (lines != null && line.trim() !== "") {
            lines.push(line.trim());
        }
    }
    flush();
    for (const r of releases) {
        r.sections.sort((a, b) => SECTION_ORDER.indexOf(a.kind) - SECTION_ORDER.indexOf(b.kind));
    }
    return releases;
}

function addSection(release: Release, kind: SectionKind): Section {
    const s: Section = { kind, entries: [] };
    release.sections.push(s);
    return s;
}

function toEntry(raw: string): Entry {
    const entry: Entry = { text: raw };
    const m = TRY_RE.exec(entry.text);
    if (m != null) {
        entry.text = entry.text.replace(TRY_RE, " ").trim();
        entry.tryId = m[1];
    }
    if (BIG_RE.test(entry.text)) {
        entry.text = entry.text.replace(BIG_RE, " ").trim();
        entry.big = true;
    }
    const shot = SHOT_RE.exec(entry.text);
    if (shot != null) {
        entry.text = entry.text.replace(SHOT_RE, " ").trim();
        entry.shot = shot[1];
    }
    if (NO_SHOT_RE.test(entry.text)) {
        entry.text = entry.text.replace(NO_SHOT_RE, " ").trim();
        entry.noShot = true;
    }
    return entry;
}

export type NoteIcon =
    | "palette"
    | "gift"
    | "sprout"
    | "jarvis"
    | "theme"
    | "user"
    | "wand"
    | "lightbulb"
    | "target"
    | "diff"
    | "check"
    | "sync"
    | "terminal"
    | "folder"
    | "branch"
    | "moon"
    | "rocket"
    | "layers"
    | "gauge"
    | "keyboard"
    | "at"
    | "question"
    | "close"
    | "bookmark"
    | "image"
    | "outline"
    | "doc"
    | "note"
    | "file"
    | "settings"
    | "sidebar"
    | "window"
    | "new"
    | "search"
    | "bell"
    | "model"
    | "grid"
    | "history"
    | "bot"
    | "bug"
    | "sparkles";

// one of the six graph-lane colors, which every theme keeps, so a note's tint reads the same in each
export type NoteTone = 1 | 2 | 3 | 4 | 5 | 6;

// First match wins, so the narrow words come before the ones nearly every note says (agent, session, file): "Claude
// account" is the account before it is Code, "terminal tools … in the right folder" the tools before the folder.
const ICON_RULES: { re: RegExp; icon: NoteIcon; tone: NoteTone }[] = [
    { re: /\bcanvas|\bmockups?\b/, icon: "palette", tone: 4 },
    { re: /\bwhat's new\b|\brelease notes?\b/, icon: "gift", tone: 5 },
    {
        re: /\bsprout\b|\bpet\b|\bminion\b|\bspider-man\b|\bcharacter\b|\bteleports?\b|\bfold(s|ed|ing)?\b/,
        icon: "sprout",
        tone: 2,
    },
    { re: /\bjarvis\b/, icon: "jarvis", tone: 5 },
    { re: /\btheme\b|\bcolou?rs?\b|\baccent\b|\bappearance\b/, icon: "theme", tone: 4 },
    { re: /\baccounts?\b|\blogin\b/, icon: "user", tone: 2 },
    { re: /\bskills?\b/, icon: "wand", tone: 4 },
    { re: /\bideas?\b/, icon: "lightbulb", tone: 3 },
    { re: /\binitiatives?\b|\befforts?\b|\bchunks?\b/, icon: "target", tone: 3 },
    { re: /\bdiff\b|\bcommit|\breview/, icon: "diff", tone: 1 },
    { re: /\bverify\b|\bfinal (?:check|step|stage)\b|\bchecks?\b/, icon: "check", tone: 2 },
    { re: /\bsync/, icon: "sync", tone: 1 },
    { re: /\btools?\b|\bterminals?\b|\blazygit\b|\bdev server\b/, icon: "terminal", tone: 6 },
    { re: /\bcode\b|\bfolders?\b/, icon: "folder", tone: 6 },
    { re: /\bgit\b|\bbranch|\bworktrees?\b|\bland(s|ed|ing)?\b|\bmerges?\b/, icon: "branch", tone: 1 },
    { re: /\bsleep|\basleep\b|\bidle\b/, icon: "moon", tone: 4 },
    {
        // "run" is also a verb ("runs off its edge"), so only a run named as one counts
        re: /\b(?:a|an|the|new|each|every|queued|held|finished|blocked|unverified|orchestrator)\s+runs?\b|\bruns? (?:that|whose|sheet|list|row)\b|^runs?\b|\borchestrat|\bworkers?\b|\bplans?\b/,
        icon: "rocket",
        tone: 5,
    },
    { re: /\bqueue|\bjobs?\b|\bheavy\b/, icon: "layers", tone: 3 },
    {
        re: /\bresources?\b|\bcpu\b|\bram\b|\bstorage\b|\bdisk\b|\busage\b|\btokens?\b|\bcache\b/,
        icon: "gauge",
        tone: 3,
    },
    { re: /\bctrl\b|\bshortcuts?\b|\bkeys\b|\bswitcher\b|⌘|\balt\+tab\b|\bzoom\b/, icon: "keyboard", tone: 1 },
    { re: /@?\bmention|\bmessages?\b/, icon: "at", tone: 2 },
    { re: /\bquestions?\b|\basks?\b|\bpermission\b|\bprompts?\b/, icon: "question", tone: 3 },
    { re: /\bclose|\bdelete|\btrash\b|\bclean up\b/, icon: "close", tone: 5 },
    { re: /\bbookmark|\bmark for later\b/, icon: "bookmark", tone: 3 },
    { re: /\bimages?\b|\bpaste\b|\bscreenshots?\b/, icon: "image", tone: 6 },
    { re: /\boutline\b|\bheadings?\b/, icon: "outline", tone: 1 },
    { re: /\bmarkdown\b|\bpreview\b|\bhtml\b|\bpdf\b/, icon: "doc", tone: 1 },
    { re: /\bnotes?\b/, icon: "note", tone: 3 },
    { re: /\bfiles?\b|\bpin(s|ned)?\b|\bpaths?\b/, icon: "file", tone: 6 },
    { re: /\bsettings\b|\bsetup\b|\binstructions\b/, icon: "settings", tone: 1 },
    { re: /\bsidebar\b|\brows?\b|\btree\b|\brail\b/, icon: "sidebar", tone: 1 },
    {
        re: /\bfloat\b|\bwindows?\b|\bdock\b|\btaskbar\b|\bmacos\b|\bmac\b|\bfull-screen\b|\bapp bar\b/,
        icon: "window",
        tone: 6,
    },
    { re: /\bnew dialog\b|\bnew agent\b|\blaunch|\bhome\b/, icon: "new", tone: 2 },
    { re: /\bsearch\b|\bpalette\b|\bfinds?\b/, icon: "search", tone: 4 },
    { re: /\bbadge\b|\bcounts?\b|\bunread\b|\bnotif|\bflash|\btoast\b|\bwaiting\b/, icon: "bell", tone: 3 },
    { re: /\bmodels?\b|\bopus\b|\bsonnet\b|\bhaiku\b/, icon: "model", tone: 4 },
    { re: /\bgrid\b|\bsplit\b|\blayout\b/, icon: "grid", tone: 6 },
    { re: /\btranscripts?\b|\bsessions?\b|\bconversations?\b/, icon: "history", tone: 6 },
    { re: /\bagents?\b|\bsubagents?\b|\bcodex\b|\bclaude\b|\bantigravity\b/, icon: "bot", tone: 2 },
];

// The picture a note leads with, picked by the words of its headline (its bold lead, or its first words when it has
// none). A note no rule knows gets a bug when it is a fix, otherwise sparkles tinted by its place, so a run of them
// still differs.
export function noteIcon(text: string, index: number, kind?: SectionKind): { icon: NoteIcon; tone: NoteTone } {
    const head = (entryLead(text) ?? text.slice(0, 100)).replace(/[*`]/g, "").toLowerCase();
    const rule = ICON_RULES.find((r) => r.re.test(head));
    if (rule != null) {
        return { icon: rule.icon, tone: rule.tone };
    }
    return kind === "Fixed" ? { icon: "bug", tone: 3 } : { icon: "sparkles", tone: ((index % 6) + 1) as NoteTone };
}

// Numeric semver order; a missing or non-numeric part counts as 0, so "0.15" sorts with "0.15.0".
export function compareVersions(a: string, b: string): number {
    const pa = a.replace(/^v/i, "").split(".");
    const pb = b.replace(/^v/i, "").split(".");
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const d = (parseInt(pa[i], 10) || 0) - (parseInt(pb[i], 10) || 0);
        if (d !== 0) {
            return d;
        }
    }
    return 0;
}

const VERSION_RE = /^\d+\.\d+\.\d+$/;

// The releases the sheet lists: the latest `count`, none newer than the running build (a dev checkout's changelog runs
// ahead of its version). Headlines are short, so a few releases back still fit a glance.
export function releasesToShow(releases: Release[], current: string, count = 5): Release[] {
    const inBuild = VERSION_RE.test(current)
        ? releases.filter((r) => compareVersions(r.version, current) <= 0)
        : releases;
    return inBuild.slice(0, count);
}

export type Span = { kind: "text" | "bold" | "em" | "code"; text: string };

// The inline markdown the changelog uses: **bold**, *em* and `code`. Anything else stays text.
export function inlineSpans(text: string): Span[] {
    const spans: Span[] = [];
    const re = /\*\*(.+?)\*\*|\*([^*\s][^*]*?)\*|`([^`]+)`/g;
    let last = 0;
    for (let m = re.exec(text); m != null; m = re.exec(text)) {
        if (m.index > last) {
            spans.push({ kind: "text", text: text.slice(last, m.index) });
        }
        spans.push(
            m[1] != null
                ? { kind: "bold", text: m[1] }
                : m[2] != null
                  ? { kind: "em", text: m[2] }
                  : { kind: "code", text: m[3] }
        );
        last = re.lastIndex;
    }
    if (last < text.length) {
        spans.push({ kind: "text", text: text.slice(last) });
    }
    return spans;
}

// An entry's headline, shown alone until the entry is opened: its bold lead. Null when the entry has none, or when
// the lead is the whole entry, so there is nothing more to open.
export function entryLead(text: string): string | null {
    const m = /^\*\*(.+?)\*\*(.*)$/.exec(text);
    if (m == null || m[2].replace(/^[\s.,:;]+/, "") === "") {
        return null;
    }
    return m[1];
}

// A card's text under its title: the entry after its bold lead, the punctuation joining them dropped. The whole entry
// when it has no lead; empty when the lead is all of it.
export function entryBody(text: string): string {
    const m = /^\*\*(.+?)\*\*(.*)$/.exec(text);
    if (m == null) {
        return text;
    }
    return m[2].replace(/^[\s.,:;]+/, "");
}

// "2026-10-13" → "Oct 13", read as a date on the calendar rather than an instant, so no timezone moves it a day
export function formatReleaseDate(date: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (m == null) {
        return date;
    }
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

// every try id in the changelog, for the test that keeps them pointing at live bindings
export function tryIds(releases: Release[]): string[] {
    return releases.flatMap((r) => r.sections.flatMap((s) => s.entries.flatMap((e) => (e.tryId ? [e.tryId] : []))));
}

// where a highlight's picture is served: public/ is the app's root in dev and in the bundle
export function shotUrl(file: string): string {
    return `/whatsnew/${file}`;
}

// ---- the two views (canvas whatsnew-highlights): Features lists every big entry, Releases each release in full ----

/** The section names the Releases view shows, as Claude Desktop's notes read: New, Improved, Fixed. */
export const SECTION_TITLE: Record<SectionKind, string> = { Added: "New", Changed: "Improved", Fixed: "Fixed" };

/** How many notes of a release show before the rest fold under "N more notes". */
export const RELEASE_LINES = 8;

/** How many months of features show before "Show older features". */
export const FEATURE_MONTHS = 2;

/** A big entry as the Features view lists it: its title, the text under it, and the release it came in. */
export interface Feature {
    entry: Entry;
    title: string;
    body: string;
    version: string;
    date: string;
}

/** Pure: a feature's title and the text under it. An entry with a bold lead is titled by the lead; one without by its
 *  first sentence, the rest under it. */
export function featureParts(text: string): { title: string; body: string } {
    const lead = entryLead(text);
    if (lead != null) {
        return { title: lead, body: entryBody(text) };
    }
    const m = /^(.+?[.!?])\s+(\S[\s\S]*)$/.exec(text);
    return m != null ? { title: m[1], body: m[2] } : { title: text, body: "" };
}

/** Pure: every big entry of the releases up to `current`, newest release first and in each release's own order. */
export function featureList(releases: Release[], current: string): Feature[] {
    return releasesToShow(releases, current, Number.POSITIVE_INFINITY).flatMap((r) =>
        r.sections.flatMap((s) =>
            s.entries
                .filter((e) => e.big)
                .map((e) => ({ entry: e, ...featureParts(e.text), version: r.version, date: r.date }))
        )
    );
}

/** Pure: "December 2026" for "2026-12-10"; the date itself when it is no date. */
export function monthOf(date: string): string {
    const m = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
    if (m == null) {
        return date;
    }
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1));
    return d.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Pure: the features in runs of one month each, in the order given. */
export function featureMonths(features: Feature[]): { month: string; features: Feature[] }[] {
    const out: { month: string; features: Feature[] }[] = [];
    for (const f of features) {
        const month = monthOf(f.date);
        const last = out.at(-1);
        if (last != null && last.month === month) {
            last.features.push(f);
        } else {
            out.push({ month, features: [f] });
        }
    }
    return out;
}

/** Pure: "December 10, 2026", a release's title in the Releases view. */
export function releaseDateTitle(date: string): string {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (m == null) {
        return date;
    }
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Pure: a release's first `limit` notes, in its sections' order, and how many more there are. */
export function releaseHead(release: Release, limit = RELEASE_LINES): { sections: Section[]; more: number } {
    let left = limit;
    let total = 0;
    const sections: Section[] = [];
    for (const s of release.sections) {
        total += s.entries.length;
        if (left > 0 && s.entries.length > 0) {
            sections.push({ kind: s.kind, entries: s.entries.slice(0, left) });
            left -= Math.min(left, s.entries.length);
        }
    }
    return { sections, more: total - Math.min(total, limit) };
}
