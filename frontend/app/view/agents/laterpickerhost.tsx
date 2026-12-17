// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The one host of the initiative picker Save for later and Move to… open (laterpickerstore.ts), mounted in the cockpit
// root: a card that saved a design has folded away by the time its toast's Move to… is pressed, and Chat's menu is gone
// once an item is chosen, so neither could hold the picker. Draws nothing until the first ask; after an answer the picker
// stays mounted, closed, while its reveal plays out, and the next ask replaces it. Each ask is a picker of its own (keyed
// by its id), so a point set on one instance never outlives its ask.

import { InitiativePicker } from "@/app/view/jarvis/initiativepicker";
import { useAtomValue } from "jotai";
import { laterPickerAtom, settleLaterPicker } from "./laterpickerstore";

export function LaterPickerHost() {
    const state = useAtomValue(laterPickerAtom);
    if (state == null) {
        return null;
    }
    const { id, ask, open } = state;
    const move = ask.mode === "move";
    return (
        <InitiativePicker
            key={id}
            open={open}
            anchor={null}
            point={ask.at}
            project={ask.project}
            // the chunk cannot move to the initiative it is in, and a new one is not a move
            excluding={ask.excluding}
            newLabel={move ? null : undefined}
            recent
            title={move ? "Move to…" : "Save for later in…"}
            pickVerb={move ? "move" : "save"}
            onPick={(pick) => settleLaterPicker(id, pick)}
            onClose={() => settleLaterPicker(id, null)}
        />
    );
}
