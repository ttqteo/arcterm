// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Jarvis's place at the foot of the agent rail, collapsed or open, while a board shows (PetView's inRail): the rail's
// `foot`, one 44px column at its right edge, so Jarvis stays in one spot as the rail opens. While the Agent surface shows
// the rail it counts itself a host (railJarvisHostsAtom), and PetView, seeing a host, draws its button into this slot
// instead of the app bar's. The slot folds open on the spring, as the app bar's does; with Jarvis elsewhere it takes no
// room.

import { springFoldHeight } from "@/app/element/motiontokens";
import { usePartMotion } from "@/app/element/springbatch";
import { globalStore } from "@/app/store/jotaiStore";
import { jarvisInRailAtom, railJarvisHostsAtom, railJarvisSlotAtom } from "@/app/view/jarvis/petstore";
import { useAtomValue } from "jotai";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect } from "react";

export function RailJarvisSlot({ onScreen }: { onScreen: boolean }) {
    useEffect(() => {
        if (!onScreen) {
            return;
        }
        globalStore.set(railJarvisHostsAtom, (n) => n + 1);
        return () => globalStore.set(railJarvisHostsAtom, (n) => Math.max(0, n - 1));
    }, [onScreen]);
    const here = useAtomValue(jarvisInRailAtom) && onScreen;
    const fold = usePartMotion(springFoldHeight);
    const setSlot = useCallback((el: HTMLDivElement | null) => globalStore.set(railJarvisSlotAtom, el), []);
    return (
        <AnimatePresence initial={false}>
            {here ? (
                <motion.div key="jarvis" data-rail-jarvis-fold className="w-[44px] flex-none" {...fold}>
                    <div className="flex justify-center pb-[12px] pt-[8px]">
                        <div ref={setSlot} data-rail-jarvis-slot className="relative h-[28px] w-[28px]" />
                    </div>
                </motion.div>
            ) : null}
        </AnimatePresence>
    );
}
