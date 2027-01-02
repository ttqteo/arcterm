// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The Christmas theme's lights in the app bar: a swag of wire in each gap between the bar's boxes (the chips, New, the
// fold button; the empty middle is one long swag from the left group to the first of them), hooked to their top corners,
// with bulbs only along the swags (canvas
// xmas-lights-wrap, option B2; the geometry is christmasswag.ts). They first hung below the bar, over the top of every
// surface's header, then ran as one long string along the bar's bottom edge behind its controls; hung in the gaps,
// no bulb sits on a box, so none makes a button look disabled. Rendered first in the bar and unpositioned in z, so the
// boxes paint over the wire's ends: it tucks behind their corners.
// One ResizeObserver on the bar and its groups re-measures the boxes when one of them changes size or a chip comes or
// goes; at rest it measures nothing and renders nothing. Lit and still, the bulbs carry no PULSES class, so they cost
// no frames.
// While the agent's header is in the bar (barheader.ts), its two parts are boxes of their own: the first swag hangs from
// the right of [data-header-title] to the left of [data-header-side], so no bulb ever sits over the header's words, and the
// header's parts are observed too, since they change size with the agent and with the window.
// While an agent needs you (the Cockpit badge's own count) every bulb turns `asking` and blinks through PulseDriver's
// `pulse-blink`, every other one half a period behind, so the string chases; under reduced motion PulseDriver writes
// nothing, so they stay lit in `asking`. Absolutely placed in the bar: the bar's height and layout never change.
// LightString is a straight string, which a dialog (ModalShell christmasLights) and the Christmas effects row in
// Settings → Appearance hang from their top edge, lit and still.

import { PULSES } from "@/app/element/pulse";
import { cn } from "@/util/util";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import type { AgentsViewModel } from "./agents";
import { headerLightsAnchors, type BarBox } from "./barheader";
import { swagShape, swagsFor, type Post, type Swag } from "./christmasswag";
import { useCockpitWaitingCount } from "./navrail";

// the spike's spacing: a bulb every 30px, a 6x9 bulb under a 3px socket, the wire dipping 4px between its anchors
const BULB_GAP = 30;
const BULB_COLOURS = ["bg-xmas-bulb", "bg-accent", "bg-success", "bg-xmas-snow"] as const;
const BLINK_LAG_MS = String(PULSES["pulse-blink"].periodMs / 2);

function bulbCount(): number {
    return Math.ceil(window.innerWidth / BULB_GAP);
}

// the bar's first swag starts this far right of the project switcher; on a Mac its last ends this far from the right
const START_GAP = 12;
const END_GAP = 4;

// header: the agent's header is in the bar (the app bar knows: barheaderstore.ts)
export function ChristmasLights({ model, header = false }: { model: AgentsViewModel; header?: boolean }) {
    const asking = useCockpitWaitingCount(model) > 0;
    const ref = useRef<HTMLDivElement>(null);
    const swags = useBarSwags(ref, header);
    const shapes = swags.map(swagShape);
    let n = 0;
    // no z-index: the bar renders this first and its groups are positioned, so they paint over it in tree order
    return (
        <div
            ref={ref}
            data-christmas-lights=""
            data-spot="bar"
            data-asking={asking ? "" : undefined}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
        >
            <svg width="100%" height="100%" className="absolute inset-0 overflow-visible text-xmas-pine">
                {shapes.map((s, i) => (
                    <path key={i} d={s.path} stroke="currentColor" strokeWidth="1.2" fill="none" />
                ))}
                {shapes.flatMap((s, i) =>
                    s.sockets.map((p, k) => (
                        <rect key={`${i}-${k}`} x={p.x - 1.5} y={p.y - 0.5} width="3" height="3" fill="currentColor" />
                    ))
                )}
            </svg>
            {shapes.flatMap((s) =>
                s.sockets.map((p) => {
                    const i = n++;
                    return (
                        <span
                            key={i}
                            data-bulb
                            data-pulse-lag={asking && i % 2 === 1 ? BLINK_LAG_MS : undefined}
                            style={{ left: p.x - 3, top: p.y + 2 }}
                            className={cn(
                                "absolute h-[9px] w-[6px] rounded-full",
                                asking ? "bg-asking pulse-blink" : BULB_COLOURS[i % BULB_COLOURS.length]
                            )}
                        />
                    );
                })
            )}
        </div>
    );
}

// The swags across the bar this row sits in. The boxes are every child of the right group (data-xmas-posts) but the
// window controls; the first swag starts after the left group (data-xmas-start) and hangs across the bar's empty middle
// to the first box, and the last ends at the bar's right edge unless window controls sit there. With the agent's header
// in the bar (`header`) the first swag starts at the right of its title part and hangs to its side part, which is then the
// first box, and the project box's gap to the title has no lights. A box moves only when
// one of these groups or the bar changes size, so observing them catches every move; the swags are set again only when
// they change.
function useBarSwags(ref: RefObject<HTMLDivElement | null>, header: boolean): Swag[] {
    const [swags, setSwags] = useState<Swag[]>([]);
    useEffect(() => {
        const row = ref.current;
        const bar = row?.parentElement;
        if (row == null || bar == null) {
            return;
        }
        let last = "";
        const ro = new ResizeObserver(() => measure());
        // the header's parts, which come and go with the agent: found again at every measure
        const watchHeader = (): { title: Element | null; side: Element | null } => {
            const title = header ? bar.querySelector("[data-header-title]") : null;
            const side = header ? bar.querySelector("[data-header-side]") : null;
            if (title != null) {
                ro.observe(title);
            }
            if (side != null) {
                ro.observe(side);
            }
            return { title, side };
        };
        const boxOf = (el: Element | null, o: DOMRect): BarBox | null => {
            if (el == null) {
                return null;
            }
            const r = el.getBoundingClientRect();
            return { left: r.left - o.left, right: r.right - o.left, top: r.top - o.top };
        };
        function measure() {
            const o = row!.getBoundingClientRect();
            const posts: Post[] = [...bar!.querySelectorAll("[data-xmas-posts] > :not([data-window-controls])")].map(
                (el) => {
                    const r = el.getBoundingClientRect();
                    return { left: r.left - o.left, right: r.right - o.left, top: r.top - o.top };
                }
            );
            const { title, side } = watchHeader();
            const anchors = headerLightsAnchors(boxOf(title, o), boxOf(side, o));
            const startEl = bar!.querySelector("[data-xmas-start]");
            const start =
                anchors != null
                    ? anchors.start + START_GAP
                    : startEl == null
                      ? null
                      : startEl.getBoundingClientRect().right - o.left + START_GAP;
            const end = bar!.querySelector("[data-window-controls]") == null ? o.width - END_GAP : null;
            const next = swagsFor(start, anchors != null ? [anchors.post, ...posts] : posts, end);
            const key = JSON.stringify(next);
            if (key !== last) {
                last = key;
                setSwags(next);
            }
        }
        ro.observe(bar);
        bar.querySelectorAll("[data-xmas-start], [data-xmas-posts]").forEach((el) => {
            ro.observe(el);
            if (el.parentElement != null && el.parentElement !== bar) {
                ro.observe(el.parentElement);
            }
        });
        // the header's parts are drawn into the slot after this runs, and replaced as the agent changes
        const slot = header ? bar.querySelector("[data-bar-header-slot]") : null;
        const mo = slot == null ? null : new MutationObserver(measure);
        if (slot != null) {
            ro.observe(slot);
            mo?.observe(slot, { childList: true, subtree: true });
        }
        measure();
        return () => {
            ro.disconnect();
            mo?.disconnect();
        };
    }, [ref, header]);
    return swags;
}

/** The string of bulbs, absolutely placed across its positioned parent; `className` sets where (bottom-0, top-0).
 *  `place` names it for the CDP scenarios: data-christmas-lights in the app bar, data-decor-lights elsewhere. */
export function LightString({
    place,
    asking = false,
    className,
}: {
    place: "bar" | "dialog" | "settings";
    asking?: boolean;
    className?: string;
}) {
    const [count, setCount] = useState(bulbCount);
    // the app bar's string and the dialog's can be on screen together: each its own pattern id
    const wireId = `christmas-wire-${useId().replace(/:/g, "")}`;
    useEffect(() => {
        const onResize = () => setCount(bulbCount());
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);
    return (
        <div
            data-christmas-lights={place === "bar" ? "" : undefined}
            data-decor-lights={place === "bar" ? undefined : place}
            data-asking={asking ? "" : undefined}
            aria-hidden="true"
            className={cn("pointer-events-none absolute inset-x-0 h-4 overflow-hidden", className)}
        >
            <svg width="100%" height="16" className="absolute inset-0 text-xmas-pine">
                <defs>
                    <pattern id={wireId} width={BULB_GAP} height="16" patternUnits="userSpaceOnUse">
                        <path
                            d={`M0 1 Q${BULB_GAP / 2} 9 ${BULB_GAP} 1`}
                            stroke="currentColor"
                            strokeWidth="1.2"
                            fill="none"
                        />
                        <rect x={BULB_GAP / 2 - 1.5} y="4" width="3" height="3" fill="currentColor" />
                    </pattern>
                </defs>
                <rect width="100%" height="16" fill={`url(#${wireId})`} />
            </svg>
            {Array.from({ length: count }, (_, i) => (
                <span
                    key={i}
                    data-bulb
                    data-pulse-lag={asking && i % 2 === 1 ? BLINK_LAG_MS : undefined}
                    style={{ left: i * BULB_GAP + BULB_GAP / 2 - 3 }}
                    className={cn(
                        "absolute top-[6.5px] h-[9px] w-[6px] rounded-full",
                        asking ? "bg-asking pulse-blink" : BULB_COLOURS[i % BULB_COLOURS.length]
                    )}
                />
            ))}
        </div>
    );
}
