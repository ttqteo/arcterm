// Toast stack for transient cockpit notifications. Thin render over toastsAtom; colors come
// from @theme tokens only.
import { MOTION, springReveal } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { RuntimeMark } from "@/app/view/agents/runtimemark";
import { toastStackBottom } from "@/app/view/jarvis/hologrammodel";
import { hologramCornerPxAtom } from "@/app/view/jarvis/petstore";
import { cn } from "@/util/util";
import { useAtomValue } from "jotai";
import {
    Bell,
    Check,
    CircleCheck,
    GitPullRequestArrow,
    Layers,
    MessageCircleQuestion,
    X,
    type LucideIcon,
} from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from "motion/react";
import { useLayoutEffect, useRef } from "react";
import {
    dismissToast,
    holdToast,
    releaseToast,
    runToastAction,
    toastsAtom,
    type ToastEyebrow,
    type ToastIcon,
    type ToastNotification,
} from "./notificationstore";
import { slotClips } from "./toastslotclip";

const ICON: Record<ToastIcon, LucideIcon> = {
    ask: MessageCircleQuestion,
    done: CircleCheck,
    decision: GitPullRequestArrow,
    message: Bell,
    summary: Layers,
};

// the tile's fill and the eyebrow's ink: amber for something blocked on you, green for a finished turn, the accent
// for a message
const TONE: Record<ToastEyebrow["tone"], { tile: string; text: string }> = {
    asking: { tile: "bg-askingbg text-asking", text: "text-asking" },
    done: { tile: "bg-success/12 text-success", text: "text-success" },
    info: { tile: "bg-accentbg text-accent", text: "text-accent" },
};

// an agent notification: the kind as an icon tile and a word, the project and harness on the right, then what it says
function AgentToastBody({ t, eyebrow }: { t: ToastNotification; eyebrow: ToastEyebrow }) {
    const Icon = ICON[eyebrow.icon];
    const tone = TONE[eyebrow.tone];
    return (
        <div className="flex gap-3">
            <div className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-md", tone.tile)}>
                <Icon size={16} strokeWidth={1.8} aria-hidden />
            </div>
            <div className="min-w-0 flex-1">
                <div className="mb-0.5 flex items-center gap-2 text-xxs">
                    <span className={cn("font-semibold uppercase tracking-[0.06em]", tone.text)}>{eyebrow.label}</span>
                    {eyebrow.meta || eyebrow.runtime ? (
                        <span className="ml-auto flex min-w-0 items-center gap-1 text-muted">
                            {eyebrow.runtime ? (
                                <RuntimeMark runtime={eyebrow.runtime} className="h-3 w-3 flex-none leading-none" />
                            ) : null}
                            {eyebrow.meta ? <span className="truncate">{eyebrow.meta}</span> : null}
                        </span>
                    ) : null}
                </div>
                <div className="line-clamp-2 break-words text-sm font-medium">{t.title}</div>
                {t.message ? (
                    <div className="mt-0.5 line-clamp-2 break-words text-xs text-secondary">{t.message}</div>
                ) : null}
            </div>
        </div>
    );
}

// where a button was pressed, as a viewport point: the pointer's, or the button's centre for a click with no pointer (a
// key press reads 0, 0)
function pressPoint(e: React.MouseEvent<HTMLElement>): { x: number; y: number } {
    if (e.clientX === 0 && e.clientY === 0) {
        const r = e.currentTarget.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    return { x: e.clientX, y: e.clientY };
}

// the toast's body: pressing it opens what the toast is about (onOpen) and closes it. `tight` leaves its foot short for the
// row of two actions that follows
function ToastBody({ t, tight = false }: { t: ToastNotification; tight?: boolean }) {
    return (
        <button
            type="button"
            data-notification-toast
            data-notification-open={t.onOpen ? "" : undefined}
            data-notification-tone={t.eyebrow?.tone}
            onClick={() => {
                t.onOpen?.();
                dismissToast(t.id);
            }}
            className={cn("min-w-0 flex-1 py-3 pl-3 text-left", tight && "pb-1.5", t.onOpen && "cursor-pointer")}
        >
            {t.eyebrow ? (
                <AgentToastBody t={t} eyebrow={t.eyebrow} />
            ) : (
                <>
                    <div className="flex items-center gap-2 text-sm font-medium">
                        {t.check ? (
                            <Check size={13} strokeWidth={2} aria-hidden className="shrink-0 text-success" />
                        ) : null}
                        {/* a long path has no space to wrap at */}
                        <span className="min-w-0 break-words">{t.title}</span>
                    </div>
                    {t.message ? <div className="break-words text-xs text-secondary">{t.message}</div> : null}
                </>
            )}
        </button>
    );
}

// A toast's slot: springReveal's height (0 to auto) and opacity. It clips (`data-notification-clip` on, which the class
// turns into `overflow: hidden`) exactly while it is shorter than what it holds, the card plus its mt-2, and stops
// clipping once it is as tall, so the card's shadow is not cut off after it has opened (springFoldHeight's rule). The
// slot decides this from its own measurement, not from motion's `transitionEnd`: that waits on every animation of the
// call, and an animation that was stopped (a push in the middle of the spring) never ends, which left the slot clipping
// for good. A ResizeObserver on the slot and its card runs after layout and before paint, so the attribute is right in
// the frame the height changes. It renders set, so a slot clips at height 0 before any callback; the reduced-motion
// path mounts open, and the first callback clears it. React never rewrites the attribute (its prop never changes).
function ToastSlot({
    motionProps,
    children,
}: {
    motionProps: ReturnType<typeof usePartMotion>;
    children: React.ReactNode;
}): React.JSX.Element {
    const slotRef = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const slot = slotRef.current;
        const card = slot?.querySelector<HTMLElement>("[data-notification-item]");
        if (slot == null || card == null) {
            return;
        }
        const sync = () => {
            const content = card.getBoundingClientRect().height + (parseFloat(getComputedStyle(card).marginTop) || 0);
            if (slotClips(slot.getBoundingClientRect().height, content)) {
                slot.setAttribute("data-notification-clip", "");
            } else {
                slot.removeAttribute("data-notification-clip");
            }
        };
        const observer = new ResizeObserver(sync);
        observer.observe(slot);
        observer.observe(card);
        sync();
        return () => observer.disconnect();
    }, []);
    return (
        <motion.div
            ref={slotRef}
            data-notification-slot
            data-notification-clip=""
            className="overflow-visible data-[notification-clip]:overflow-hidden"
            {...motionProps}
        >
            {children}
        </motion.div>
    );
}

export function NotificationToasts(): React.JSX.Element {
    const toasts = useAtomValue(toastsAtom);
    // the hologram stays in its corner, so the stack stands above it while it draws there and back in the corner after
    const bottom = toastStackBottom(useAtomValue(hologramCornerPxAtom));
    const reduce = useReducedMotion();
    const slotMotion = usePartMotion(springReveal);
    // the stack stays mounted while empty so the last toast can play its exit. Each toast sits in a slot that opens and
    // closes on springReveal while staying in flow, so the older toasts are moved by a real box growing or shrinking,
    // frame by frame, and no two toasts are ever drawn in the same place. The two things that drew one over another are
    // not here: a `layout` slide (an older toast drawn at its old place while a new one fades in at its final one) and
    // `popLayout` (a leaving toast pinned by its top in a box anchored at the bottom, which drops it onto its neighbour)
    return (
        // above the pet (z-60), its bubble (z-61), its open peek (z-64/65) and ModalShell's dialogs (z-70): an error
        // raised while a dialog is open shows instead of hiding behind its scrim. Below the popovers (z-80). A click on a
        // toast never closes the dialog, which closes only on a press on the scrim itself. data-pet-avoid sends the pet
        // off the stretch of ledge beneath the stack
        <MotionConfig reducedMotion="user">
            <motion.div
                data-pet-avoid
                role="status"
                aria-live="polite"
                initial={false}
                animate={{ bottom }}
                transition={reduce ? { duration: 0 } : MOTION.spring}
                className="pointer-events-none fixed right-4 z-[72] flex w-80 flex-col"
            >
                <AnimatePresence>
                    {toasts.map((t) => (
                        // the toast's place in the stack; the 8px between toasts is the card's mt-2, inside the slot, so
                        // it opens and closes with the slot instead of showing beside a slot that is still 0 high
                        <ToastSlot key={t.id} motionProps={slotMotion}>
                            <div
                                // the toast's root: it holds the body (data-notification-toast), its actions and the close
                                // button, which are siblings of the body, so a CDP scenario finds the toast by this and reads
                                // the text from the body and the buttons from here
                                data-notification-item
                                // reading a toast keeps it: the clock stops while the pointer is on it
                                onPointerEnter={() => holdToast(t.id)}
                                onPointerLeave={() => releaseToast(t.id)}
                                className={cn(
                                    "pointer-events-auto mt-2 flex rounded-lg border frost text-primary shadow-popover-md",
                                    t.level === "error"
                                        ? "border-error/40"
                                        : t.level === "warn" || t.eyebrow?.tone === "asking"
                                          ? "border-warning/40"
                                          : "border-border",
                                    t.onOpen && "hover:border-accent-700"
                                )}
                            >
                                {/* a toast with two actions draws them in a row under the message, in a column with the
                                body; with one, the button stays at the body's right */}
                                {t.action != null && t.alt != null ? (
                                    <div className="flex min-w-0 flex-1 flex-col">
                                        <ToastBody t={t} tight />
                                        <div className="flex gap-1 pb-2 pl-1.5 pr-2">
                                            <button
                                                type="button"
                                                data-notification-action
                                                onClick={(e) => runToastAction(t.id, "action", pressPoint(e))}
                                                className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium text-accent-soft hover:bg-surface-hover hover:text-primary"
                                            >
                                                {t.action.label}
                                            </button>
                                            <button
                                                type="button"
                                                data-notification-action-alt
                                                onClick={(e) => runToastAction(t.id, "alt", pressPoint(e))}
                                                className="shrink-0 cursor-pointer rounded px-1.5 py-0.5 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary"
                                            >
                                                {t.alt.label}
                                            </button>
                                        </div>
                                    </div>
                                ) : (
                                    <>
                                        <ToastBody t={t} />
                                        {t.action ? (
                                            <button
                                                type="button"
                                                data-notification-action
                                                onClick={(e) => runToastAction(t.id, "action", pressPoint(e))}
                                                className="my-1.5 mr-0.5 shrink-0 cursor-pointer self-center rounded px-2 py-1 text-xs font-medium text-secondary hover:bg-surface-hover hover:text-primary"
                                            >
                                                {t.action.label}
                                            </button>
                                        ) : null}
                                    </>
                                )}
                                {/* a sibling, not inside the body: closing must not open what the toast is about */}
                                <button
                                    type="button"
                                    data-notification-close
                                    aria-label="Dismiss notification"
                                    title="Dismiss"
                                    onClick={() => dismissToast(t.id)}
                                    className="m-1.5 flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center self-start rounded text-muted hover:bg-surface-hover hover:text-primary"
                                >
                                    <X size={14} strokeWidth={1.8} aria-hidden />
                                </button>
                            </div>
                        </ToastSlot>
                    ))}
                </AnimatePresence>
            </motion.div>
        </MotionConfig>
    );
}
