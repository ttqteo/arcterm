// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import {
    accelKeyItem,
    closeContextMenu,
    closeSubmenu,
    firstActionable,
    focusedItem,
    hasLeadingColumn,
    initialPath,
    type MenuPath,
    moveHighlight,
    openSubmenu,
    submenuTop,
    visibleItems,
    type ContextMenuState,
} from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { autoUpdate, flip, FloatingPortal, offset, shift, useDismiss, useFloating, useInteractions } from "@floating-ui/react";
import { Check, ChevronRight } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { KeyCap } from "./keycap";
import { PopoverReveal } from "./popoverreveal";

// A panel draws on the `frost` class (tailwindsetup.css; DESIGN.md "Overlays"). Frost samples what is behind the panel up to
// the nearest backdrop root, and an element with a backdrop-filter is one: a submenu drawn inside its parent's panel would
// blur only that panel. So every submenu is drawn beside the root panel instead, in the floating element that holds them all
// (MenuHost), and each level frosts what is behind it.
// The width is capped: a row's label is one line, cut with an ellipsis, so a long one (a run's goal) no longer stretches
// the panel across the window and pushes its sublabel off the edge.
const PANEL = "max-w-[min(520px,calc(100vw-16px))] rounded-[8px] border border-edge-strong frost p-1 shadow-popover-md";
// the floor width: a compact menu (ContextMenuState.compact) is as narrow as its rows need, down to 160px
const PANEL_MIN = "min-w-[200px]";
const PANEL_MIN_COMPACT = "min-w-[160px]";

// the menu's floating element (data-context-menu): where a submenu is drawn, as the root panel's sibling
const MenuHost = createContext<HTMLElement | null>(null);
// the menu is compact (ContextMenuState.compact): its rows, submenus' too, stand shorter
const Compact = createContext(false);
const ITEM = "relative flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 text-[12.5px] text-secondary";
const ITEM_HEIGHT = "py-1.5";
const ITEM_HEIGHT_COMPACT = "py-1";
const ITEM_ACTIVE = "bg-accent/12 text-primary";
const ITEM_DANGER = "text-error";
const ITEM_DANGER_ACTIVE = "bg-error/10 text-error";
const ITEM_DISABLED = "cursor-default opacity-50";
const LEAD = "flex w-[16px] shrink-0 items-center justify-center";

function runClick(item: ContextMenuItem) {
    if (item.enabled === false) {
        return;
    }
    item.click?.();
    closeContextMenu();
}

// The leading column: icon for normal rows; a check for a ticked checkbox; a dot for radio-on.
// Rendered only when the menu reserves the column (hasLeadingColumn).
function Leading({ item, highlighted, danger }: { item: ContextMenuItem; highlighted: boolean; danger: boolean }) {
    let content: React.ReactNode = null;
    if (item.type === "checkbox") {
        content = item.checked ? <Check size={13} className="text-accent" /> : null;
    } else if (item.type === "radio") {
        content = item.checked ? <span className="h-[6px] w-[6px] rounded-full bg-accent" /> : null;
    } else if (item.icon != null) {
        content = item.icon;
    }
    const color = danger ? "text-error" : highlighted ? "text-accent-soft" : "text-muted";
    return <span className={cn(LEAD, "[&_svg]:h-[15px] [&_svg]:w-[15px]", color)}>{content}</span>;
}

// where `el` sits inside `ancestor`'s padding box, summed up its offsetParent chain; null when the chain never reaches it
function offsetWithin(el: HTMLElement, ancestor: HTMLElement): { top: number; left: number } | null {
    let top = 0;
    let left = 0;
    let at: HTMLElement | null = el;
    while (at != null && at !== ancestor) {
        top += at.offsetTop + (at === el ? 0 : at.clientTop);
        left += at.offsetLeft + (at === el ? 0 : at.clientLeft);
        at = at.offsetParent as HTMLElement | null;
    }
    return at === ancestor ? { top, left } : null;
}

// One menu level. `basePath` is the path prefix that reaches this level's parent
// (empty at root). `active` is the whole highlight path. A row is highlighted when
// active[level] === its index; its submenu is open when the active path goes deeper.
function MenuLevel({
    items,
    basePath,
    active,
    setActive,
}: {
    items: ContextMenuItem[];
    basePath: MenuPath;
    active: MenuPath;
    setActive: (p: MenuPath) => void;
}) {
    const level = basePath.length;
    const vis = visibleItems(items);
    const hasLead = hasLeadingColumn(items);
    return (
        <>
            {vis.map((item, i) => {
                if (item.type === "separator") {
                    return <div key={i} className="mx-2 my-1.5 h-px bg-edge-mid" />;
                }
                if (item.type === "header") {
                    return (
                        <div
                            key={i}
                            className="px-2.5 pb-1 pt-2 text-[10px] font-bold uppercase tracking-[0.06em] text-muted"
                        >
                            {item.label}
                        </div>
                    );
                }
                const rowPath = [...basePath, i];
                const onPath = active[level] === i;
                const submenuOpen = onPath && item.submenu != null && active.length > level + 1;
                return (
                    <MenuRow
                        key={i}
                        item={item}
                        rowPath={rowPath}
                        highlighted={onPath}
                        submenuOpen={submenuOpen}
                        disabled={item.enabled === false}
                        danger={item.danger === true}
                        hasLead={hasLead}
                        active={active}
                        setActive={setActive}
                    />
                );
            })}
        </>
    );
}

function MenuRow({
    item,
    rowPath,
    highlighted,
    submenuOpen,
    disabled,
    danger,
    hasLead,
    active,
    setActive,
}: {
    item: ContextMenuItem;
    rowPath: MenuPath;
    highlighted: boolean;
    submenuOpen: boolean;
    disabled: boolean;
    danger: boolean;
    hasLead: boolean;
    active: MenuPath;
    setActive: (p: MenuPath) => void;
}) {
    const ref = useRef<HTMLDivElement>(null);
    const [flipLeft, setFlipLeft] = useState(false);
    const hasSub = item.submenu != null;
    const host = useContext(MenuHost);
    const compact = useContext(Compact);
    const subRef = useRef<HTMLDivElement>(null);
    // where the open submenu stands in the host: `top` 5px above the row (the panel's border and padding, so its first row
    // lines up with this one) and `edge` 4px off the row's near side, measured when it opens
    const [at, setAt] = useState<{ top: number; edge: number } | null>(null);
    useLayoutEffect(() => {
        const row = ref.current;
        if (!submenuOpen || row == null || host == null) {
            setAt(null);
            return;
        }
        // from the layout offsets, which no transform moves: opened while the root panel's PopoverReveal still scales it in,
        // a client rect is the scaled box, and the submenu stood a few px off until it was reopened
        const off = offsetWithin(row, host);
        if (off != null) {
            const edge = flipLeft ? host.offsetWidth - off.left + 4 : off.left + row.offsetWidth + 4;
            setAt({ top: off.top - 5, edge });
            return;
        }
        const r = row.getBoundingClientRect();
        const h = host.getBoundingClientRect();
        setAt({ top: r.top - h.top - 5, edge: flipLeft ? h.right - r.left + 4 : r.right - h.left + 4 });
    }, [submenuOpen, flipLeft, host]);
    // once it is drawn and its height is known, a submenu that would run past the window's bottom is lifted into it, before
    // the paint: a row near the menu's end (an agent's More) opens over the window's edge otherwise
    useLayoutEffect(() => {
        const sub = subRef.current;
        if (at == null || sub == null || host == null) {
            return;
        }
        const top = submenuTop(at.top, sub.offsetHeight, host.getBoundingClientRect().top, window.innerHeight);
        if (top !== at.top) {
            setAt({ ...at, top });
        }
    }, [at, host]);

    const onEnter = () => {
        if (disabled) {
            return;
        }
        if (hasSub) {
            const r = ref.current?.getBoundingClientRect();
            if (r) {
                setFlipLeft(r.right + 200 > window.innerWidth);
            }
            // hovering a submenu row opens it (parity with prior behavior); index into the
            // VISIBLE children via firstActionable so the path stays aligned with MenuLevel
            const first = firstActionable(item.submenu!);
            setActive(first < 0 ? rowPath : [...rowPath, first]);
        } else {
            setActive(rowPath);
        }
    };

    const activeCls = danger ? ITEM_DANGER_ACTIVE : ITEM_ACTIVE;
    return (
        <div
            {...item.attrs}
            ref={ref}
            data-menu-item={item.label}
            // a toggle row says whether it is on, for a screen reader and a scenario alike
            {...(item.type === "checkbox" || item.type === "radio"
                ? {
                      role: item.type === "checkbox" ? "menuitemcheckbox" : "menuitemradio",
                      "aria-checked": !!item.checked,
                  }
                : {})}
            aria-disabled={disabled || undefined}
            title={item.title}
            className={cn(
                ITEM,
                compact ? ITEM_HEIGHT_COMPACT : ITEM_HEIGHT,
                danger && !highlighted && ITEM_DANGER,
                highlighted && activeCls,
                disabled && ITEM_DISABLED
            )}
            onMouseEnter={onEnter}
            onClick={() => (hasSub ? undefined : runClick(item))}
        >
            {hasLead ? <Leading item={item} highlighted={highlighted} danger={danger} /> : null}
            {item.note ? (
                <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{item.label}</span>
                    <span className="truncate text-[11px] leading-[1.3] text-muted">{item.note}</span>
                </span>
            ) : (
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
            )}
            {hasSub ? (
                <ChevronRight size={13} className="ml-auto text-muted" />
            ) : item.accel ? (
                <KeyCap chord={item.accel} variant="inline" className="ml-auto" />
            ) : item.sublabel ? (
                <span className="ml-auto shrink-0 text-[11.5px] text-muted">{item.sublabel}</span>
            ) : null}
            {submenuOpen && at != null && host != null
                ? createPortal(
                      <div
                          ref={subRef}
                          data-context-submenu=""
                          style={{ top: at.top, ...(flipLeft ? { right: at.edge } : { left: at.edge }) }}
                          className={cn(PANEL, compact ? PANEL_MIN_COMPACT : PANEL_MIN, "absolute z-[1000]")}
                      >
                          <MenuLevel items={item.submenu!} basePath={rowPath} active={active} setActive={setActive} />
                      </div>,
                      host
                  )
                : null}
        </div>
    );
}

// the corner nearest the click, so the panel grows out of the pointer whichever way flip() turned it
function revealOrigin(placement: string): string {
    const v = placement.startsWith("top") ? "bottom" : "top";
    const h = placement.endsWith("-end") ? "right" : "left";
    return `${v} ${h}`;
}

export function ContextMenu({ state }: { state: ContextMenuState }) {
    const { items, x, y, compact = false } = state;
    const [active, setActive] = useState<MenuPath>(() => initialPath(items));
    const { refs, floatingStyles, context, placement } = useFloating({
        open: true,
        onOpenChange: (o) => {
            if (!o) {
                closeContextMenu();
            }
        },
        placement: "bottom-start",
        middleware: [offset({ mainAxis: 4 }), flip(), shift({ padding: 8 })],
        whileElementsMounted: autoUpdate,
    });
    useEffect(() => {
        refs.setPositionReference({
            getBoundingClientRect: () => ({ width: 0, height: 0, x, y, top: y, left: x, right: x, bottom: y }),
        });
    }, [x, y, refs]);
    const dismiss = useDismiss(context);
    const { getFloatingProps } = useInteractions([dismiss]);

    // grab focus so the menu receives keydown immediately. On attach rather than in a mount effect:
    // FloatingPortal mounts its children a render later, so the effect found no panel and the arrows
    // never reached the menu.
    const focused = useRef(false);
    // the floating element as state too, so a row can draw its submenu into it (MenuHost). The callback is stable: a new one
    // each render would be called with null and then the node again, and set the state twice per render.
    const [host, setHost] = useState<HTMLElement | null>(null);
    const attachFloating = useCallback(
        (node: HTMLElement | null) => {
            refs.setFloating(node);
            setHost(node);
            if (node != null && !focused.current) {
                focused.current = true;
                // WebKit collapses the page's selection into an element it focuses, so a right-click on selected text
                // would lose its highlight (and Chat's ↩ button) the moment the menu opens: put the range back. Not
                // one in a text box, which owns its own selection and would take the focus back
                const sel = window.getSelection();
                const active = document.activeElement;
                const kept =
                    sel != null &&
                    sel.rangeCount > 0 &&
                    !sel.isCollapsed &&
                    active?.closest("input,textarea,[contenteditable='true'],[contenteditable='']") == null
                        ? sel.getRangeAt(0).cloneRange()
                        : null;
                node.focus({ preventScroll: true });
                if (kept != null && sel.isCollapsed) {
                    sel.removeAllRanges();
                    sel.addRange(kept);
                }
            }
        },
        [refs]
    );

    const descendOrActivate = () => {
        const item = focusedItem(items, active);
        if (item == null) {
            return;
        }
        if (item.submenu != null) {
            const opened = openSubmenu(items, active);
            if (opened) {
                setActive(opened);
            }
        } else {
            runClick(item);
        }
    };

    const onKeyDown = (e: React.KeyboardEvent) => {
        switch (e.key) {
            case "ArrowDown":
                e.preventDefault();
                setActive(moveHighlight(items, active, 1));
                break;
            case "ArrowUp":
                e.preventDefault();
                setActive(moveHighlight(items, active, -1));
                break;
            case "ArrowRight":
            case "Enter":
                e.preventDefault();
                descendOrActivate();
                break;
            case "ArrowLeft": {
                e.preventDefault();
                const closed = closeSubmenu(active);
                if (closed) {
                    setActive(closed);
                } else {
                    closeContextMenu();
                }
                break;
            }
            case "Escape":
                e.preventDefault();
                closeContextMenu();
                break;
            default: {
                // a row's one-key accel (Chat's Reply `q`) runs it from the open menu
                const hit = e.ctrlKey || e.metaKey || e.altKey ? undefined : accelKeyItem(items, e.key);
                if (hit != null) {
                    e.preventDefault();
                    runClick(hit);
                }
            }
        }
    };

    return (
        <FloatingPortal>
            <div
                ref={attachFloating}
                data-context-menu=""
                tabIndex={-1}
                style={floatingStyles}
                className="z-[1000] outline-none"
                // through getFloatingProps, which merges handlers: a plain onKeyDown before its spread was
                // replaced by useDismiss's own, and the arrows and Enter did nothing
                {...getFloatingProps({ onKeyDown })}
            >
                <MenuHost.Provider value={host}>
                    <Compact.Provider value={compact}>
                        {/* the reveal sits inside: floating-ui positions the outer element with a transform of its own. It is the
                            root panel, so it carries the frost itself: its own fade is not an ancestor of the blur. */}
                        <PopoverReveal
                            open
                            origin={revealOrigin(placement)}
                            className={cn(PANEL, compact ? PANEL_MIN_COMPACT : PANEL_MIN)}
                        >
                            <MenuLevel items={items} basePath={[]} active={active} setActive={setActive} />
                        </PopoverReveal>
                    </Compact.Provider>
                </MenuHost.Provider>
            </div>
        </FloatingPortal>
    );
}
