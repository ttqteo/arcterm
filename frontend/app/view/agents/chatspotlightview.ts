// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Chat spotlight, the DOM half. While the mode shows, the document's root carries `data-spotlight` (Chat's words turn
// white) and `data-spot-dim`, the regions around Chat that are faded now; the rules in tailwindsetup.css do the rest, so
// nothing on screen renders again when the mode or a region changes. A region is lit while it holds the pointer, the
// keyboard focus or an open menu. A menu drawn in a portal is outside its region, which is why this is not `:hover`:
//   - a trigger with aria-haspopup and aria-expanded="true" keeps its own region lit;
//   - a menu or panel the shell draws (ROOT_MENUS) keeps lit the region it was opened from, until it closes.
// A page in the right panel is drawn by the shell too (apppane.tsx), and carries the panel's marks itself.

import { jobQueueOpenAtom } from "@/app/cockpit/jobqueuestore";
import { contextMenuAtom } from "@/app/store/contextmenu";
import { globalStore } from "@/app/store/jotaiStore";
import { useAtomValue, type Atom } from "jotai";
import { useLayoutEffect } from "react";
import type { AgentsViewModel } from "./agents";
import { dimRegions, heldRegions, spotlightApplies } from "./chatspotlight";
import { chatInCentreAtom, chatSpotlightOnAtom } from "./chatspotlightstore";
import { consumersOpenAtom } from "./consumersstore";
import { machineServersOpenAtom } from "./machineserversstore";
import { railIconPickerAtom } from "./railappsstore";

const ROOT_MENUS: readonly Atom<unknown>[] = [
    contextMenuAtom,
    jobQueueOpenAtom,
    consumersOpenAtom,
    machineServersOpenAtom,
    railIconPickerAtom,
];
const OPEN_TRIGGER = '[data-spot-region] [aria-haspopup][aria-expanded="true"]';

function regionOf(el: EventTarget | null | undefined): string | null {
    return el instanceof Element ? (el.closest<HTMLElement>("[data-spot-region]")?.dataset.spotRegion ?? null) : null;
}

/** Shows the mode until the returned function takes it away. */
function showSpotlight(): () => void {
    const root = document.documentElement;
    // the mode can come on with the pointer already at rest in a region
    let pointer = regionOf([...document.querySelectorAll(":hover")].at(-1));
    let held: readonly string[] = [];
    const inUse = () => [pointer, regionOf(document.activeElement)].filter((r) => r != null);
    const write = () => {
        const open = [...document.querySelectorAll(OPEN_TRIGGER)].map(regionOf);
        root.dataset.spotDim = dimRegions([...inUse(), ...held, ...open]);
    };
    const onPointer = (region: string | null) => {
        if (region !== pointer) {
            pointer = region;
            write();
        }
    };
    const onOver = (e: PointerEvent) => onPointer(regionOf(e.target));
    const onLeave = () => onPointer(null);
    const onMenus = () => {
        const open = ROOT_MENUS.some((menu) => !!globalStore.get(menu));
        held = heldRegions({ open, lit: inUse(), held });
        write();
    };
    const expanded = new MutationObserver(write);
    expanded.observe(document.body, { subtree: true, attributeFilter: ["aria-expanded"] });
    document.addEventListener("pointerover", onOver);
    root.addEventListener("pointerleave", onLeave);
    document.addEventListener("focusin", write);
    document.addEventListener("focusout", write);
    // the focus going into a page's iframe is only a blur here
    window.addEventListener("blur", write);
    const unsubs = ROOT_MENUS.map((menu) => globalStore.sub(menu, onMenus));
    root.dataset.spotlight = "";
    onMenus();
    return () => {
        expanded.disconnect();
        document.removeEventListener("pointerover", onOver);
        root.removeEventListener("pointerleave", onLeave);
        document.removeEventListener("focusin", write);
        document.removeEventListener("focusout", write);
        window.removeEventListener("blur", write);
        unsubs.forEach((unsub) => unsub());
        delete root.dataset.spotlight;
        delete root.dataset.spotDim;
    };
}

/** The mode's one mount, in the cockpit's root: it draws nothing. */
export function ChatSpotlight({ model }: { model: AgentsViewModel }): null {
    const applies = spotlightApplies({
        on: useAtomValue(chatSpotlightOnAtom),
        surface: useAtomValue(model.surfaceAtom),
        chat: useAtomValue(chatInCentreAtom),
    });
    useLayoutEffect(() => (applies ? showSpotlight() : undefined), [applies]);
    return null;
}
