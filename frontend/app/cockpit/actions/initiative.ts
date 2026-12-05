import { isArchivedStatus } from "@/app/view/jarvis/briefpalette";
import { canStartAutonomously } from "@/app/view/jarvis/initiativework";
import { runAutonomously, workOnInitiative } from "@/app/view/jarvis/initiativeworkaction";
import { openAddress } from "@/app/view/jarvis/openref";
import { fireAndForget } from "@/util/util";
import { paletteEffortsAtom } from "../palette-entities";
import type { ThingKindDef } from "./types";

export type InitiativeThing = EffortSummary;

export const INITIATIVE_KIND: ThingKindDef<InitiativeThing> = {
    kind: "effort",
    noun: "Initiative",
    actions: [
        {
            id: "effort:open",
            label: "Open",
            group: "open",
            applies: () => true,
            // an effort's oref is already an address
            run: (e, { model }) => fireAndForget(() => openAddress(model, e.oref)),
        },
        {
            id: "effort:work",
            label: "Work on it / go to its agent",
            group: "steer",
            // an archived initiative is finished
            applies: (e) => !isArchivedStatus(e.status),
            run: (e, { model }) => workOnInitiative(model, e),
        },
        {
            id: "effort:auto",
            label: "Run autonomously",
            group: "steer",
            // an EffortSummary names no conductor and the palette holds no roster: a conductor already up is
            // EffortAutoCommand's refusal, toasted by runAutonomously. The head's button knows and hides.
            applies: (e) => canStartAutonomously(e),
            run: (e, { model }) => runAutonomously(model, e),
        },
    ],
    entries: (get) =>
        (get(paletteEffortsAtom) ?? []).map((e) => ({
            key: `effort:${e.oref}`,
            title: e.title || "(untitled initiative)",
            thing: e,
        })),
};
