// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The creature's own state. Module atoms, never component state: the pet lives in window chrome and is
// the one object in the app that survives a surface switch (every surface but Agent unmounts), which is
// the whole point of mounting it in cockpit-root rather than inside a surface.
//
// Two values are remembered across launches — where it sits, and how much it has already said. The
// seed-from-localStorage-at-module-load pattern is ratelimitstore.ts's, so the pet is already at its
// home on the first frame rather than jumping there after a hydration pass.

import { globalStore } from "@/app/store/jotaiStore";
import { attentionAtom } from "@/app/view/agents/attentionstore";
import { atom, type PrimitiveAtom } from "jotai";
import { atomWithStorage } from "jotai/utils";
import { probeWebGL } from "./glprobe";
import { DEFAULT_HOLOGRAM_SIZE, defaultPetForm, type HologramSize, type PetForm } from "./hologrammodel";
import type { RouteChoice } from "./jarvisroute";
import type { PetActState } from "./petacts";
import { DEFAULT_PET_CHARACTER } from "./petcharacter";
import type { PetCorner } from "./petledge";
import { DEFAULT_PET_OUTFIT, type PetOutfitChoice } from "./petoutfit";
import { pruneSaid } from "./petquota";
import type { PetCharacter } from "./petsprite";
import { isStaying, parsePetStay, PET_ROAM, stayFor, type PetStay, type PetStayChoice } from "./petstay";
import type { PetEvent, PetWatermark } from "./petvoice";

const HOME_KEY = "wave:pet.home";
const STAY_KEY = "wave:pet.stay";
const WATERMARK_KEY = "wave:pet.watermark";

// Best-effort reads; any failure (no localStorage, parse error, a value written by an older shape) falls
// back to the default rather than throwing on the boot path.
function readWatermark(): PetWatermark | null {
    try {
        const raw = globalThis.localStorage?.getItem(WATERMARK_KEY);
        if (!raw) {
            return null;
        }
        const parsed = JSON.parse(raw);
        return typeof parsed?.at === "number" && typeof parsed?.id === "string"
            ? { at: parsed.at, id: parsed.id }
            : null;
    } catch {
        return null;
    }
}

// Home: where on the footer ledge Sprout rests, as a fraction of the ledge's width (0 its left end, 1 its
// right), so a resize keeps it in the same place relative to the ledge (sprout spec §3). A drop sets it.
export const DEFAULT_PET_HOME = 0.9;

// A missing, non-finite or out-of-range value is not clamped but read as the default: it was never a home
// the user chose, so the nearest end of the ledge would be as arbitrary as any other place.
function readHome(): number {
    try {
        const raw = globalThis.localStorage?.getItem(HOME_KEY);
        if (raw == null || raw.trim() === "") {
            return DEFAULT_PET_HOME;
        }
        const home = Number(raw);
        return Number.isFinite(home) && home >= 0 && home <= 1 ? home : DEFAULT_PET_HOME;
    } catch {
        return DEFAULT_PET_HOME;
    }
}

export const petHomeAtom = atom<number>(readHome()) as PrimitiveAtom<number>;

export function setPetHome(fraction: number): void {
    const home = Number.isFinite(fraction) ? Math.min(1, Math.max(0, fraction)) : DEFAULT_PET_HOME;
    globalStore.set(petHomeAtom, home);
    try {
        globalThis.localStorage?.setItem(HOME_KEY, String(home));
    } catch {
        // quota/disabled — the in-memory atom still holds it for this session
    }
}

// Whether the pet stays at that home, and until when (petstay.ts, Settings → Jarvis and the peek's pin). Persisted
// like the home, so a restart keeps it staying, a timed stay included: its end time is absolute. A timed stay that
// ended while the app was closed is read as roam by parsePetStay. One that ends while the app runs stays in this
// atom until clearExpiredPetStay, so a control reads it through shownStayChoice(stay, Date.now()), never raw.
function readStay(): PetStay {
    try {
        return parsePetStay(globalThis.localStorage?.getItem(STAY_KEY) ?? null, Date.now());
    } catch {
        return PET_ROAM;
    }
}

export const petStayAtom = atom<PetStay>(readStay()) as PrimitiveAtom<PetStay>;

function writeStay(stay: PetStay): void {
    globalStore.set(petStayAtom, stay);
    try {
        globalThis.localStorage?.setItem(STAY_KEY, JSON.stringify(stay));
    } catch {
        // quota/disabled — the in-memory atom still holds it for this session
    }
}

export function setPetStay(choice: PetStayChoice): void {
    writeStay(stayFor(choice, Date.now()));
}

// The expiry timer's store half: a timed stay whose end has come goes back to roam. Anything still staying, and
// roam itself, is left as it is, so this can run on every timer tick without waking the atom's readers.
export function clearExpiredPetStay(now: number): void {
    const stay = globalStore.get(petStayAtom);
    if (stay.choice !== "roam" && !isStaying(stay, now)) {
        writeStay(PET_ROAM);
    }
}

// What the pet wears in Vietnam's colours (Settings → Appearance), persisted the way railstore.ts keeps the details
// rail; getOnInit so the first frame already wears what was chosen. Read through petOutfitChoice, which turns a value
// that is not one of the choices into the default, and a flag day dresses it whatever this says (petoutfit.ts).
export const petOutfitChoiceAtom = atomWithStorage<PetOutfitChoice>(
    "jarvis.pet.outfit",
    DEFAULT_PET_OUTFIT,
    undefined,
    {
        getOnInit: true,
    }
) as PrimitiveAtom<PetOutfitChoice>;

// Which creature Jarvis is drawn as (Settings → Appearance), persisted like the outfit. Read through petCharacter,
// which turns a value that is not one of the two into Sprout.
export const petCharacterAtom = atomWithStorage<PetCharacter>(
    "jarvis.pet.character",
    DEFAULT_PET_CHARACTER,
    undefined,
    {
        getOnInit: true,
    }
) as PrimitiveAtom<PetCharacter>;

// How Jarvis shows (Settings → Jarvis → Form): the hologram (hologramview.tsx), the default, fixed in the full window's
// bottom-right corner, at Sprout's home on the float bar in Float and in Sprout's box in the fold; or Sprout. Read
// through petForm, which turns a value that is not one of the two into the hologram. A window whose WebGL draws on the
// CPU starts on Sprout instead (glprobe.ts); the hologram picked in Settings still shows there.
// Float's place for the hologram: a fixed box at the ledge's right end (float-ledge.tsx), which PetView draws the
// hologram into, so it keeps one small size in one spot whatever the ledge holds
export const floatJarvisSlotAtom = atom<HTMLDivElement | null>(null) as PrimitiveAtom<HTMLDivElement | null>;

// How many board canvases (boards/boardcanvas.tsx) are on screen now. While one is, Jarvis leaves the window's corner,
// where it covered the board and its controls, for a button at the foot of the Agent surface's right rail, or, with no
// rail on screen, on the app bar beside Sidecar (PetView's inRail and inAppBar).
export const boardCanvasesShownAtom = atom(0) as PrimitiveAtom<number>;
// How many right rails that can hold Jarvis are on screen now (agentdetailsrail.tsx RailJarvisSlot counts itself while the
// Agent surface shows it)
export const railJarvisHostsAtom = atom(0) as PrimitiveAtom<number>;
// Whether PetView wants the rail's button now: the rail draws its slot only then
export const jarvisInRailAtom = atom(false) as PrimitiveAtom<boolean>;
// The rail's slot, which PetView draws the button into, as it does the app bar's
export const railJarvisSlotAtom = atom<HTMLDivElement | null>(null) as PrimitiveAtom<HTMLDivElement | null>;
// Whether PetView wants that app bar button now: the app bar draws the slot only then, so a hidden Jarvis leaves no gap
export const jarvisInAppBarAtom = atom(false) as PrimitiveAtom<boolean>;
// The app bar's slot, which PetView draws the button into, as Float's hologram is drawn into floatJarvisSlotAtom
export const appBarJarvisSlotAtom = atom<HTMLDivElement | null>(null) as PrimitiveAtom<HTMLDivElement | null>;

export const petFormAtom = atomWithStorage<PetForm>(
    "jarvis.pet.form",
    defaultPetForm(probeWebGL().software),
    undefined,
    {
        getOnInit: true,
    }
) as PrimitiveAtom<PetForm>;

// The hologram's size, S / M / L (hologrammodel.ts), read through hologramSize
export const petHologramSizeAtom = atomWithStorage<HologramSize>(
    "jarvis.pet.hologramsize",
    DEFAULT_HOLOGRAM_SIZE,
    undefined,
    { getOnInit: true }
) as PrimitiveAtom<HologramSize>;

// How many startup loaders (startuploader.tsx) show the hologram on screen now. While one does, PetView draws no corner
// hologram, so arcterm starts with one Jarvis rather than two; the corner one fades in once the roster is read.
export const hologramLoadersShownAtom = atom(0) as PrimitiveAtom<number>;

// The size in px of the hologram PetView draws in the bottom-right corner now, else null (Sprout, Float, the fold, the
// Office's boss, hidden, or a startup loader drawing it instead). The toast stack stands above it (toastStackBottom).
export const hologramCornerPxAtom = atom<number | null>(null) as PrimitiveAtom<number | null>;

// Whether the pet says a quote now and then (petquotes.ts, Settings → Appearance), persisted like the outfit.
export const DEFAULT_PET_QUOTES = true;
export const petQuotesOnAtom = atomWithStorage<boolean>("jarvis.pet.quotes", DEFAULT_PET_QUOTES, undefined, {
    getOnInit: true,
}) as PrimitiveAtom<boolean>;

// Persisted, because "push once per event" has to survive a relaunch: an unpersisted watermark would
// make every launch re-say whatever the last session already said.
export const petWatermarkAtom = atom<PetWatermark | null>(readWatermark()) as PrimitiveAtom<PetWatermark | null>;

export function setPetWatermark(mark: PetWatermark): void {
    globalStore.set(petWatermarkAtom, mark);
    try {
        globalThis.localStorage?.setItem(WATERMARK_KEY, JSON.stringify(mark));
    } catch {
        // as above
    }
}

// The quota marks already spoken (petquota.ts), persisted for the same reason as the watermark: a reload in the
// middle of a cycle would otherwise say "running low" again.
const QUOTA_SAID_KEY = "wave:pet.quota-said";
const QUOTA_SAID_MAX = 50;

function readQuotaSaid(): string[] {
    try {
        const parsed = JSON.parse(globalThis.localStorage?.getItem(QUOTA_SAID_KEY) ?? "[]");
        return Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === "string") : [];
    } catch {
        return [];
    }
}

let quotaSaid: string[] = readQuotaSaid();

export function quotaSaidSet(): ReadonlySet<string> {
    return new Set(quotaSaid);
}

export function markQuotaSaid(keys: string[]): void {
    quotaSaid = pruneSaid([...quotaSaid.filter((k) => !keys.includes(k)), ...keys], QUOTA_SAID_MAX);
    try {
        globalThis.localStorage?.setItem(QUOTA_SAID_KEY, JSON.stringify(quotaSaid));
    } catch {
        // as above
    }
}

// Everything the creature could say, newest or oldest in any order — petvoice.ts orders them. This is
// the seam every Voice source writes into: the launch resume narrative, volunteered utterances, notifies
// and asks. A source with nothing to report pushes nothing, so silence is by construction, not a flag.
export const PET_EVENTS_MAX = 50;
export const petEventsAtom = atom<PetEvent[]>([]) as PrimitiveAtom<PetEvent[]>;

export function pushPetEvent(event: PetEvent): void {
    // by id, because a poller re-reporting the same completion must not queue it twice
    const events = globalStore.get(petEventsAtom).filter((e) => e.id !== event.id);
    globalStore.set(petEventsAtom, [event, ...events].slice(0, PET_EVENTS_MAX));
}

// Retract an event (an ask answered or withdrawn). Dedupe-by-id means the same id cannot be re-queued
// afterwards, so the retract is safe even if the raise and the clear arrive in one tick. It reaches what was
// already said too: an answered ask left there comes back as stale news once its queue row clears.
export function removePetEvent(id: string): void {
    globalStore.set(petEventsAtom, globalStore.get(petEventsAtom).filter((e) => e.id !== id));
    globalStore.set(petSaidAtom, globalStore.get(petSaidAtom).filter((e) => e.id !== id));
    if (globalStore.get(petBubbleAtom)?.id === id) {
        globalStore.set(petBubbleAtom, null);
    }
}

// What the bubble is showing, or null. Session-scoped: a bubble is a moment, not a state to restore.
export const petBubbleAtom = atom<PetEvent | null>(null) as PrimitiveAtom<PetEvent | null>;

// The unread marker. Set when a bubble auto-dismisses without being opened, cleared by the peek — the
// creature keeps the KIND of what happened, never a count of it (design §3).
export const petUnreadAtom = atom(false);

// Everything the creature has said this session, newest first. Auto-dismiss loses nothing because the
// peek reads this back. Bounded: it is a recent-history panel, not a log.
export const PET_SAID_MAX = 20;
export const petSaidAtom = atom<PetEvent[]>([]) as PrimitiveAtom<PetEvent[]>;

export function rememberSaid(event: PetEvent): void {
    const said = globalStore.get(petSaidAtom).filter((e) => e.id !== event.id);
    globalStore.set(petSaidAtom, [event, ...said].slice(0, PET_SAID_MAX));
}

// The peek overlay's open state. Global for the same reason autonomyPanelOpenAtom is: Escape on a deep
// surface is bound to "back to Cockpit" (bindings.ts surface:back-home) and the dispatcher runs on window
// CAPTURE, so floating-ui's own Escape handling can never pre-empt it. Without the guard there, dismissing
// the peek also ejects the user to the Cockpit.
export const petPeekOpenAtom = atom(false);

// The Cockpit office's boss, drawn as the pet (office pet boss spec, "One Jarvis"): while it is set the footer creature
// is not drawn, and the bubble and the peek hang off it. cockpitoffice.tsx sets it on mount and clears it on unmount.
export const petOfficeBossAtom = atom<HTMLElement | null>(null) as PrimitiveAtom<HTMLElement | null>;
// true while the Cockpit office is mounted, apart from petOfficeBossAtom: while Jarvis is hidden (pethide.ts) the office
// draws no boss, and the footer must still not take its place, then or on the frame the boss comes back
export const petOfficeOpenAtom = atom(false);
// which half of the window the boss is in, so the bubble and the peek open the right way
export const petOfficeCornerAtom = atom<PetCorner>("bottom-right") as PrimitiveAtom<PetCorner>;
// true while the boss's entrance plays: the bubble waits for it
export const petOfficeEnteringAtom = atom(false) as PrimitiveAtom<boolean>;

// The decision a volunteered utterance pointed at, for decisionlog.tsx to scroll to and flash. A
// decision has no surface of its own — decisionlog renders it inside its parent record's thread — so
// navigation lands on the record and this names the card. Cleared by the consumer once honoured.
export const pendingDecisionAnchorAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// What each act is doing right now, keyed by PetAct.id. Module-level because the peek unmounts and
// remounts while the creature does not, so an outcome has to outlive the panel that showed it.
//
// Deliberately NOT persisted, unlike the home and the watermark above: "3 archived" restored from a
// previous launch would be a claim about this session that nothing verified.
export const petActStateAtom = atom<Record<string, PetActState>>({}) as PrimitiveAtom<Record<string, PetActState>>;

export function setActState(id: string, state: PetActState): void {
    globalStore.set(petActStateAtom, { ...globalStore.get(petActStateAtom), [id]: state });
}


// No pocket atom here on purpose. The Concierge floor's "it holds" (design §6) needs the carry/drop
// gestures and this store together; an atom with a reader and no writer made the peek's Pocket section
// unreachable, which is worse than absent — it cannot be tested and it reads as shipped. Build both
// halves at once. See docs/deferred.md.

export interface PetErrand {
    prompt: string;
    runtime: string;
    text: string;
    status: "streaming" | "done" | "error";
}

// The last errand and its reply. Module-level so a reply still streaming when you close the peek is there
// when you reopen it; session-scoped and unpersisted because the durable copy is the channel message the
// backend posts, which is where a reply worth keeping belongs.
export const petErrandAtom = atom<PetErrand | null>(null) as PrimitiveAtom<PetErrand | null>;

// The composer's destination when it is No folder: Jarvis picks the project (jarvisroute.ts, jarvisroutestore.ts).
export const NO_FOLDER_DEST = "no-folder";

// Where the peek's composer sends to: NO_FOLDER_DEST, or a project channel's oid. null, the state at every launch, is
// No folder too, so Ask works before any project is registered.
//
// The panel owns this rather than reading the Jarvis surface's activeChannelAtom, which nothing sets at
// boot: primeChannels fetches the channel list without selecting, so the composer was dead on every
// surface until the user visited Jarvis and clicked a channel. A creature reachable from everywhere cannot
// depend on a surface the user may never open. resolveDestination turns this into an actual destination: an oid
// that names no channel any more is read as No folder, which always answers.
//
// Session-scoped: persisting an oid would let a deleted channel outlive its own existence, and No folder is where
// every launch starts.
export const petPeekDestAtom = atom<string | null>(null) as PrimitiveAtom<string | null>;

// The chooser card an Ask at No folder shows when Jarvis is not sure where a job goes (D5): why it is unsure, the
// job to hand over, and a row per choice. Session-scoped like the errand; the card goes when a row is picked, on its ×,
// or when a job is handed over.
export type PetRouteCard = { why: string; task: string; choices: RouteChoice[] };
export const petRouteCardAtom = atom<PetRouteCard | null>(null) as PrimitiveAtom<PetRouteCard | null>;

// cdp drives inputs that are either too expensive to arrange through production (a volunteer judge) or
// must be deterministic (the empty peek). This is compiled out of production builds.
if (import.meta.env.DEV) {
    (globalThis as Record<string, unknown>).__wavePetStore = {
        pushPetEvent,
        resetPeek: () => {
            globalStore.set(petEventsAtom, []);
            globalStore.set(petSaidAtom, []);
            globalStore.set(petBubbleAtom, null);
            globalStore.set(petUnreadAtom, false);
            globalStore.set(petActStateAtom, {});
            globalStore.set(petErrandAtom, null);
            globalStore.set(petRouteCardAtom, null);
        },
        // the peek's PRIMARY state is a populated queue, and attention is server-computed from live runs,
        // gates and pending asks — arranging three real waiting items to photograph the panel would mean
        // starting three runs and parking them. Injecting the polled list is the same trade resetPeek makes.
        // The next poll (10s) overwrites this, which is why a shot must be taken promptly.
        setAttention: (items: AttentionItem[]) => globalStore.set(attentionAtom, items ?? []),
        // plural: setActState (singular, above) is the production one-act setter
        setActStates: (state: Record<string, PetActState>) => globalStore.set(petActStateAtom, state ?? {}),
        // a reply in each status without a live consult behind it
        setErrand: (errand: PetErrand | null) => globalStore.set(petErrandAtom, errand),
    };
}
