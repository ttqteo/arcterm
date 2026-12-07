// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Whose are a frameless board's shapes? The drawer's, from before drawings were frames, only when its drawings stand on
// the board: BoardInfo.drawnts, which wavesrv reads off the talk (boardstore drawnTs: answered turns that changed shapes
// and were not undone). A turn is answered on its ack, after its drawing landed, so an answer landing now is not
// counted. A board the drawer never drew on holds your own shapes, and they stay loose.

import { wrapEarlier, type BoardScene } from "./boardmodel";

/** Pure: the drawer's drawings stand on the board (its row's drawnts). */
export function drawerDrewOn(info: Pick<BoardInfo, "drawnts"> | null | undefined): boolean {
    return (info?.drawnts ?? 0) > 0;
}

/** Pure: the scene with its shapes wrapped in one Earlier drawings frame (wrapEarlier) when the drawer drew on the board;
 *  otherwise the same object. The canvas's load and the file landing both read the board through this. */
export function wrapEarlierIfDrawn(
    scene: BoardScene,
    info: Pick<BoardInfo, "drawnts"> | null | undefined,
    now: number
): BoardScene {
    return drawerDrewOn(info) ? wrapEarlier(scene, now) : scene;
}
