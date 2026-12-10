// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// The release notes, opened from the footer's version, in two views (canvas whatsnew-highlights). Features lists every
// big entry of every release, newest first by month, so the things worth trying are easy to follow; Releases shows the
// last releases in Claude Desktop's shape, the date as the title, the version as a chip, New / Improved / Fixed, the
// first notes of a long release and the rest under one fold. An entry that names a binding gets a Try button. A feature
// shows its picture, never an icon: a column of icons read as clutter, and an icon tells nothing a picture would.

import { Segmented } from "@/app/element/segmented";
import { ModalShell } from "@/app/modals/modalshell";
import { displayKeys } from "@/app/store/keybindings/matcher";
import { bindingsAtom } from "@/app/store/keybindings/store";
import type { AgentsViewModel } from "@/app/view/agents/agents";
import { useChristmasDecor } from "@/app/view/agents/christmasstore";
import { petCharacter } from "@/app/view/jarvis/petcharacter";
import { spriteFor } from "@/app/view/jarvis/petsprite";
import { petCharacterAtom } from "@/app/view/jarvis/petstore";
import { SproutSvg } from "@/app/view/jarvis/sproutsvg";
import { formatChordString } from "@/util/keysym";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import { ArrowRight, Bug, ChevronRight, PartyPopper, RefreshCw, Sparkles, type LucideIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { formatBuildTime, versionInfoAtom } from "./versioninfo";
import {
    entryLead,
    FEATURE_MONTHS,
    featureList,
    featureMonths,
    formatReleaseDate,
    inlineSpans,
    releaseDateTitle,
    releaseHead,
    releasesToShow,
    SECTION_TITLE,
    shotUrl,
    type Entry,
    type Feature,
    type Release,
    type SectionKind,
} from "./whatsnew";
import { closeWhatsNew, loadReleases, runTry, tryBinding, whatsNewOpenAtom } from "./whatsnewstore";

const SECTION_ICON: Record<SectionKind, { Icon: LucideIcon; tint: string }> = {
    Added: { Icon: Sparkles, tint: "text-graphlane-2" },
    Changed: { Icon: RefreshCw, tint: "text-graphlane-1" },
    Fixed: { Icon: Bug, tint: "text-graphlane-3" },
};

type View = "features" | "releases";

export function WhatsNewSheet({ model }: { model: AgentsViewModel }) {
    const open = useAtomValue(whatsNewOpenAtom);
    const version = useAtomValue(versionInfoAtom);
    const current = version.app;
    const [releases, setReleases] = useState<Release[] | null>(null);
    const [view, setView] = useState<View>("features");

    useEffect(() => {
        if (open && releases == null) {
            loadReleases().then(setReleases, () => setReleases([]));
        }
    }, [open, releases]);

    const shown = releases == null ? null : releasesToShow(releases, current);
    const features = useMemo(() => (releases == null ? null : featureList(releases, current)), [releases, current]);
    return (
        <ModalShell
            open={open}
            onClose={closeWhatsNew}
            className="flex w-[min(720px,93vw)] max-h-[80vh] flex-col"
            topClass="pt-[10vh]"
        >
            {open ? (
                <>
                    <div className="flex shrink-0 items-center gap-2.5 border-b border-border px-5 py-2">
                        <HeaderPet />
                        <span className="text-[14px] font-semibold text-primary">What's new</span>
                        <Segmented<View>
                            role="tablist"
                            ariaLabel="What's new view"
                            value={view}
                            onChange={setView}
                            options={[
                                { key: "features", label: "Features" },
                                { key: "releases", label: "Releases" },
                            ]}
                        />
                        <span className="text-[12.5px] tabular-nums text-muted">arcterm {current}</span>
                        {version.buildTime > 0 ? (
                            <span data-whats-new-built className="text-[12px] tabular-nums text-muted">
                                · built {formatBuildTime(version.buildTime)}
                            </span>
                        ) : null}
                        <span className="ml-auto shrink-0 rounded-[5px] border border-edge-mid px-[7px] py-0.5 font-mono text-[10.5px] text-muted">
                            esc
                        </span>
                    </div>
                    <div data-whats-new className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
                        {shown == null || features == null ? (
                            <div className="py-6 text-[13px] text-muted">Loading the notes…</div>
                        ) : view === "features" ? (
                            <FeaturesView features={features} model={model} />
                        ) : shown.length === 0 ? (
                            <div className="py-6 text-[13px] text-muted">No notes for this build.</div>
                        ) : (
                            shown.map((r, i) => (
                                <ReleaseNotes key={r.version} release={r} latest={i === 0} model={model} />
                            ))
                        )}
                    </div>
                </>
            ) : null}
        </ModalShell>
    );
}

// Features: the big entries of every release, newest first, under their month; the newest FEATURE_MONTHS months first,
// the rest behind "Show older features".
function FeaturesView({ features, model }: { features: Feature[]; model: AgentsViewModel }) {
    const [all, setAll] = useState(false);
    const months = featureMonths(features);
    const shownMonths = all ? months : months.slice(0, FEATURE_MONTHS);
    if (months.length === 0) {
        return <div className="py-6 text-[13px] text-muted">No features in this build's notes.</div>;
    }
    return (
        <div data-whats-new-features className="flex flex-col pt-2">
            <div className="py-2 text-[12px] text-muted">
                The features worth trying, newest first: {features.length} in all.
            </div>
            {shownMonths.map((m) => (
                <section key={m.month} data-whats-new-month={m.month} className="flex flex-col">
                    <div className="pt-3 pb-1.5 text-[12px] font-semibold text-secondary">{m.month}</div>
                    <ul className="m-0 grid list-none grid-cols-1 gap-x-2 gap-y-3 p-0 sm:grid-cols-2">
                        {m.features.map((f, i) => (
                            <FeatureCard key={`${f.version}-${i}`} feature={f} model={model} />
                        ))}
                    </ul>
                </section>
            ))}
            {!all && months.length > shownMonths.length ? (
                <button
                    type="button"
                    data-whats-new-older
                    onClick={() => setAll(true)}
                    className="mt-3 cursor-pointer self-start rounded-[4px] border-0 bg-transparent p-0 text-[12px] text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                >
                    Show older features
                </button>
            ) : null}
        </div>
    );
}

// One feature: its picture, its title, when it came, a few lines of what it does, and Try it. A feature with no picture
// is its text alone, given the lines the picture would have taken.
function FeatureCard({ feature, model }: { feature: Feature; model: AgentsViewModel }) {
    const { entry } = feature;
    const tryIt = useTryBinding(entry, model);
    const pictured = entry.shot != null;
    return (
        <li data-whats-new-feature className="flex flex-col gap-2 rounded-[10px] p-2 hover:bg-surface-hover">
            {pictured ? (
                <img
                    data-whats-new-shot={entry.shot}
                    src={shotUrl(entry.shot!)}
                    alt=""
                    loading="lazy"
                    className="aspect-[2/1] w-full rounded-[7px] border border-edge-mid bg-surface-code object-cover object-top"
                />
            ) : null}
            <div className="flex min-w-0 flex-col gap-1 px-0.5">
                <span className="line-clamp-2 text-[13.5px] leading-[1.4] font-semibold text-primary">
                    <NoteText text={feature.title} />
                </span>
                <span className="text-[11.5px] tabular-nums text-muted">
                    {formatReleaseDate(feature.date)} · {feature.version}
                </span>
                {feature.body !== "" ? (
                    <div
                        className={cn(
                            "text-[12.5px] leading-[1.5] text-secondary",
                            pictured ? "line-clamp-3" : "line-clamp-6"
                        )}
                    >
                        <NoteText text={feature.body} />
                    </div>
                ) : null}
                {tryIt != null ? (
                    <div className="mt-1">
                        <TryButton tryId={entry.tryId!} {...tryIt} />
                    </div>
                ) : null}
            </div>
        </li>
    );
}

// Releases: a release titled by its date, its version a chip, then New / Improved / Fixed with its first notes; a long
// release folds the rest under "N more notes".
function ReleaseNotes({ release, latest, model }: { release: Release; latest: boolean; model: AgentsViewModel }) {
    const [open, setOpen] = useState(false);
    const head = releaseHead(release);
    const sections = open ? release.sections : head.sections;
    return (
        <section
            data-release={release.version}
            className="flex flex-col gap-2 border-b border-border pt-4 pb-3 last:border-b-0"
        >
            <div className="flex items-center gap-2">
                {latest ? <PartyPopper size={14} aria-hidden className="shrink-0 text-graphlane-3" /> : null}
                <span className="text-[14px] font-semibold text-primary">{releaseDateTitle(release.date)}</span>
                <span className="ml-auto rounded-[6px] bg-surface-selected px-2 py-0.5 font-mono text-[11.5px] tabular-nums text-secondary">
                    {release.version}
                </span>
            </div>
            {sections.map((s) => (
                <div key={s.kind}>
                    <SectionLabel kind={s.kind} />
                    <EntryList entries={s.entries} model={model} />
                </div>
            ))}
            {head.more > 0 ? (
                <button
                    type="button"
                    data-whats-new-more
                    aria-expanded={open}
                    onClick={() => setOpen((v) => !v)}
                    className="flex cursor-pointer items-center gap-1 self-start border-0 bg-transparent p-0 text-[12px] text-muted hover:text-primary"
                >
                    <ChevronRight size={13} className={cn("transition-transform", open && "rotate-90")} aria-hidden />
                    {open ? "Fewer notes" : `${head.more} more ${head.more === 1 ? "note" : "notes"}`}
                </button>
            ) : null}
        </section>
    );
}

// The pet the person picked, telling the news, in the sheet's corner.
// no outfit (not even the Settings shirt), except the Santa hat while the Christmas decor shows
function HeaderPet() {
    const character = petCharacter(useAtomValue(petCharacterAtom));
    const christmas = useChristmasDecor();
    const sprite = useMemo(
        () => spriteFor("speak", [], christmas ? "santa-hat" : null, character),
        [character, christmas]
    );
    return <SproutSvg sprite={sprite} cellPx={2} />;
}

function SectionLabel({ kind }: { kind: SectionKind }) {
    const { Icon, tint } = SECTION_ICON[kind];
    return (
        <div className="mb-0.5 flex items-center gap-1.5 text-[12px] font-semibold text-secondary">
            <Icon size={12} aria-hidden className={tint} />
            {SECTION_TITLE[kind]}
        </div>
    );
}

function EntryList({ entries, model }: { entries: Entry[]; model: AgentsViewModel }) {
    return (
        <ul className="flex flex-col">
            {entries.map((e, i) => (
                <EntryRow key={i} entry={e} model={model} />
            ))}
        </ul>
    );
}

// Headlines first: an entry shows its bold lead alone (one without a lead, its first two lines), and a
// click opens the whole note. An entry with nothing more to show (no lead, and it fits its two lines) takes no click.
function EntryRow({ entry, model }: { entry: Entry; model: AgentsViewModel }) {
    const [open, setOpen] = useState(false);
    const textRef = useRef<HTMLSpanElement>(null);
    const lead = entryLead(entry.text);
    const clamped = useClamped(textRef, lead == null && !open);
    const tryIt = useTryBinding(entry, model);
    const expandable = lead != null || clamped;
    return (
        <li className="flex items-start gap-3">
            <button
                type="button"
                aria-expanded={expandable ? open : undefined}
                disabled={!expandable}
                onClick={() => setOpen((v) => !v)}
                className={cn(
                    "group flex min-w-0 flex-1 items-start gap-2 rounded-[6px] py-1 text-left",
                    expandable && "cursor-pointer"
                )}
            >
                <span aria-hidden className="mt-[9px] size-[4px] shrink-0 rounded-full bg-ink-faint" />
                <span
                    ref={textRef}
                    className={cn(
                        "min-w-0 flex-1 text-[13px] leading-[1.55] text-secondary",
                        !open && lead == null && "line-clamp-2"
                    )}
                >
                    {entry.big ? (
                        <span
                            data-whats-new-feature-tag
                            className="mr-1.5 inline-block rounded-[4px] bg-accentbg px-1.5 align-[1px] text-[11px] text-accent"
                        >
                            Feature
                        </span>
                    ) : null}
                    {!open && lead != null ? (
                        <strong className="font-semibold text-primary group-hover:underline">{lead}</strong>
                    ) : (
                        <NoteText text={entry.text} />
                    )}
                </span>
            </button>
            {tryIt != null ? (
                <div className="mt-[3px] shrink-0">
                    <TryButton tryId={entry.tryId!} {...tryIt} />
                </div>
            ) : null}
        </li>
    );
}

// Whether the line-clamped text in `ref` is cut. Measured only while `active` (the clamp on): opened, the text shows in
// full, so the closed measure stands.
function useClamped(ref: RefObject<HTMLElement | null>, active: boolean): boolean {
    const [clamped, setClamped] = useState(false);
    useLayoutEffect(() => {
        const el = ref.current;
        if (el == null || !active) {
            return;
        }
        const measure = () => setClamped(el.scrollHeight > el.clientHeight + 1);
        measure();
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [ref, active]);
    return clamped;
}

function useTryBinding(entry: Entry, model: AgentsViewModel) {
    const bindings = useAtomValue(bindingsAtom);
    const surface = useAtomValue(model.surfaceAtom);
    const binding = entry.tryId ? tryBinding(bindings, entry.tryId, surface) : null;
    return binding == null ? null : { binding, surface };
}

function TryButton({ tryId, binding, surface }: { tryId: string } & NonNullable<ReturnType<typeof useTryBinding>>) {
    return (
        <button
            type="button"
            data-whats-new-try={tryId}
            title={binding.keys ? `${binding.label} (${formatChordString(displayKeys(binding.keys))})` : binding.label}
            onClick={() => runTry(tryId, surface)}
            className="flex h-[24px] cursor-pointer items-center gap-1 rounded-[6px] border border-edge-mid bg-surface-raised px-2 text-[12px] font-medium text-secondary hover:border-edge-strong hover:bg-surface-hover hover:text-primary"
        >
            Try it
            <ArrowRight size={12} aria-hidden />
        </button>
    );
}

function NoteText({ text }: { text: string }) {
    return (
        <>
            {inlineSpans(text).map((s, i) =>
                s.kind === "bold" ? (
                    <strong key={i} className="font-semibold text-primary">
                        {s.text}
                    </strong>
                ) : s.kind === "em" ? (
                    <em key={i}>{s.text}</em>
                ) : s.kind === "code" ? (
                    // the modal sits on surface-raised, so the chip takes the darker surface to read as one
                    <code key={i} className="rounded-[4px] bg-surface px-[3px] font-mono text-[11.5px] text-primary">
                        {s.text}
                    </code>
                ) : (
                    <span key={i}>{s.text}</span>
                )
            )}
        </>
    );
}
