// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The side chats' tab strip, the top of the Ask tab (railaskpane.tsx): one tab per side chat, named by its first question,
// oldest first, then the New side chat tab while there is one, and a + that opens it. A tab whose chat is being answered
// wears the green dot. The tab shown has an × (a middle click or Delete closes any of them); closing deletes nothing
// (sidechatstore.ts closeSideChat), so the ⌄ menu, there once the tabs do not all fit or one is closed, lists every chat of
// the agent and opens a closed one again.
//
// Tabs shrink to TAB_MIN before the strip scrolls sideways. A tab opens and closes on the spring in its width, and the
// shown one is kept in view. Arrow keys move between tabs without opening them: opening one puts the caret in the box.

import { MOTION } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { ContextMenuModel } from "@/app/store/contextmenu";
import { cn } from "@/util/util";
import { ChevronDown, Plus, X } from "lucide-react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { chatBusy, chatTitle } from "./sidechatmodel";
import { closeNewTab, closeSideChat, openNewTab, openSideChat } from "./sidechatstore";

export const NEW_TITLE = "New side chat";

const TAB_WIDTH = 136;
// in px, written out: motion adds the unit to a width but not to a min-width, and a bare number there is dropped
const TAB_MIN = "96px";

// the width is animated with its floor: a flex item never goes under its min-width, so a fixed one would make it snap
const tabFold: Variants = {
    initial: { opacity: 0, width: 0, minWidth: "0px" },
    animate: {
        opacity: 1,
        width: TAB_WIDTH,
        minWidth: TAB_MIN,
        transition: { ...MOTION.spring, opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid } },
    },
    exit: {
        opacity: 0,
        width: 0,
        minWidth: "0px",
        transition: { ...MOTION.spring, opacity: { duration: MOTION.durMicro, ease: MOTION.easeFluid } },
    },
};

const ICON_BUTTON =
    "flex h-[28px] w-[26px] flex-none cursor-pointer items-center justify-center rounded-[8px] text-muted outline-none hover:bg-surface-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent";

interface Tab {
    key: string;
    title: string;
    busy: boolean;
    on: boolean;
    open: () => void;
    // absent for the New side chat tab when it is all there is: closing it would only draw it again
    close?: () => void;
}

export function RailAskTabs({
    blockId,
    chats,
    tabs: shownChats,
    openId,
    newTab,
}: {
    blockId: string;
    /** every chat of the block, newest first */
    chats: SideChatThread[];
    /** the ones with a tab, newest first */
    tabs: SideChatThread[];
    /** the chat shown; undefined while the New side chat tab is */
    openId: string | undefined;
    /** the New side chat tab is in the strip */
    newTab: boolean;
}) {
    const strip = useRef<HTMLDivElement>(null);
    const [overflows, setOverflows] = useState(false);
    const tabMotion = usePartMotion(tabFold);
    const tabs: Tab[] = [...shownChats].reverse().map((c) => ({
        key: c.id,
        title: chatTitle(c),
        busy: chatBusy(c),
        on: c.id === openId,
        open: () => openSideChat(blockId, c.id),
        close: () => closeSideChat(blockId, c.id),
    }));
    if (newTab) {
        tabs.push({
            key: "new",
            title: NEW_TITLE,
            busy: false,
            on: openId == null,
            open: () => openNewTab(blockId),
            close: shownChats.length > 0 ? () => closeNewTab(blockId) : undefined,
        });
    }
    const shownKey = openId ?? "new";

    // whether the tabs are wider than the strip, read when the strip is resized and when a tab has finished opening or closing
    const measure = useCallback(() => {
        const el = strip.current;
        if (el != null) {
            setOverflows(el.scrollWidth > el.clientWidth + 1);
        }
    }, []);
    const reveal = useCallback(() => {
        strip.current
            ?.querySelector<HTMLElement>('[aria-selected="true"]')
            ?.parentElement?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }, []);
    useLayoutEffect(measure, [measure, tabs.length]);
    useEffect(() => {
        const el = strip.current;
        if (el == null) {
            return;
        }
        const ro = new ResizeObserver(measure);
        ro.observe(el);
        return () => ro.disconnect();
    }, [measure]);
    useLayoutEffect(reveal, [reveal, shownKey, overflows]);

    const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
        const all = Array.from(strip.current?.querySelectorAll<HTMLElement>('[role="tab"]') ?? []);
        const at = all.indexOf(document.activeElement as HTMLElement);
        if (at < 0) {
            return;
        }
        if (e.key === "Delete") {
            e.preventDefault();
            tabs[at]?.close?.();
            return;
        }
        const to =
            e.key === "ArrowRight"
                ? Math.min(at + 1, all.length - 1)
                : e.key === "ArrowLeft"
                  ? Math.max(at - 1, 0)
                  : e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? all.length - 1
                      : -1;
        if (to >= 0) {
            e.preventDefault();
            all[to].focus();
        }
    };

    const openMenu = (e: MouseEvent<HTMLButtonElement>) => {
        const row = (c: SideChatThread): ContextMenuItem => ({
            label: chatTitle(c),
            title: chatTitle(c),
            type: "checkbox",
            checked: c.id === openId,
            click: () => openSideChat(blockId, c.id),
            attrs: { "data-rail-ask-menu-chat": c.id },
        });
        const closed = chats.filter((c) => !shownChats.includes(c));
        const items = [...shownChats].reverse().map(row);
        if (closed.length > 0) {
            if (items.length > 0) {
                items.push({ type: "separator" });
            }
            items.push({ type: "header", label: "Closed" }, ...closed.map(row));
        }
        ContextMenuModel.getInstance().showContextMenu(items, e);
    };

    return (
        <div data-rail-ask-tabs className="flex flex-none items-center gap-[4px] border-b border-edge-faint p-[6px]">
            <div
                ref={strip}
                role="tablist"
                aria-label="Side chats"
                onKeyDown={onKeyDown}
                className="flex min-w-0 flex-initial items-center overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
                <AnimatePresence initial={false} onExitComplete={measure}>
                    {tabs.map((t) => (
                        <motion.div
                            key={t.key}
                            {...tabMotion}
                            onAnimationComplete={() => {
                                measure();
                                if (t.on) {
                                    reveal();
                                }
                            }}
                            data-rail-ask-tab={t.key}
                            onAuxClick={(e) => {
                                if (e.button === 1) {
                                    e.preventDefault();
                                    t.close?.();
                                }
                            }}
                            // no autoscroll cursor on a middle press
                            onMouseDown={(e) => {
                                if (e.button === 1) {
                                    e.preventDefault();
                                }
                            }}
                            className={cn(
                                "flex h-[28px] shrink items-center overflow-hidden rounded-[8px] border transition-colors duration-[140ms] motion-reduce:transition-none",
                                t.on
                                    ? "border-edge-mid bg-surface-raised text-primary"
                                    : "border-transparent text-muted hover:bg-surface-hover hover:text-primary"
                            )}
                        >
                            <button
                                type="button"
                                role="tab"
                                aria-selected={t.on}
                                tabIndex={t.on ? 0 : -1}
                                title={t.title}
                                aria-label={t.busy ? `${t.title}, answering` : t.title}
                                onClick={t.open}
                                className="flex h-full min-w-0 flex-1 cursor-pointer items-center gap-[6px] rounded-[7px] px-[8px] text-left text-[12.5px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                            >
                                {t.busy && (
                                    <span
                                        aria-hidden
                                        data-rail-ask-tab-dot
                                        className="pulse-dot-slow h-[6px] w-[6px] flex-none rounded-full bg-working"
                                    />
                                )}
                                <span className="min-w-0 truncate">{t.title}</span>
                            </button>
                            {t.on && t.close != null && (
                                <button
                                    type="button"
                                    data-rail-ask-tab-close
                                    title="Close tab (the chat is kept)"
                                    aria-label={`Close ${t.title}`}
                                    onClick={t.close}
                                    className="mr-[4px] flex h-[20px] w-[20px] flex-none cursor-pointer items-center justify-center rounded-[6px] text-muted outline-none hover:bg-surface-hover hover:text-primary focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                                >
                                    <X size={13} aria-hidden />
                                </button>
                            )}
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>
            {(overflows || shownChats.length < chats.length) && (
                <button
                    type="button"
                    data-rail-ask-all
                    title="All side chats"
                    aria-label="All side chats"
                    aria-haspopup="menu"
                    onClick={openMenu}
                    className={ICON_BUTTON}
                >
                    <ChevronDown size={15} aria-hidden />
                </button>
            )}
            <button
                type="button"
                data-rail-ask-new
                title={NEW_TITLE}
                aria-label={NEW_TITLE}
                onClick={() => openNewTab(blockId)}
                className={ICON_BUTTON}
            >
                <Plus size={15} aria-hidden />
            </button>
        </div>
    );
}
