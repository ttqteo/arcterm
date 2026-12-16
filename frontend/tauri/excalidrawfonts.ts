// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { resolve } from "path";

// Excalidraw has no way to add a font, so the app swaps the files it serves: a path Excalidraw fetches under
// /excalidraw/fonts/ (the key) is answered with another file (the value, absolute). frontend/tauri/vite.config.ts
// serves the map in dev and copies it into the bundle on build. Excalidraw registers each file under one family and
// the same unicode range the original has, so a swapped file draws as that family. Excalidraw measures a line's width in
// the face that loaded, but places its baseline and line height from its own numbers for the family, so a swap's
// ascent and descent must be close to the face it replaces.

// A board's Vietnamese face. Excalifont has no ơ ư đ ạ ế…, so a board with Vietnamese turns its text to Nunito
// (boardmodel.ts withReadableFont), the one face Excalidraw ships with a Vietnamese subset, but Nunito is a plain sans
// beside hand-drawn shapes. So Nunito's files are served as Shantell Sans (OFL, a hand-drawn marker face with
// Vietnamese), subset for subset: Excalidraw registers each file under the same unicode range Google Fonts gives both.
// Its metrics (1020/-320 per 1000) are close to Nunito's (1011/-353) that Excalidraw lays text out with. The picker's
// "Nunito" draws Shantell Sans too; excalidraw.com draws the saved file in Nunito.
const shantellDir = resolve(__dirname, "excalidraw-fonts/ShantellSans");
const NUNITO_FILE = "Nunito/Nunito-Regular-XRXI3I6Li01BKofiOc5wtlZ2di8HDIkhd";
export const NUNITO_FILES: Record<string, string> = {
    latin: `${NUNITO_FILE}TQ3j6zbXWjgeg.woff2`,
    "latin-ext": `${NUNITO_FILE}To3j6zbXWjgevT5.woff2`,
    vietnamese: `${NUNITO_FILE}Ts3j6zbXWjgevT5.woff2`,
    cyrillic: `${NUNITO_FILE}TA3j6zbXWjgevT5.woff2`,
    "cyrillic-ext": `${NUNITO_FILE}Tk3j6zbXWjgevT5.woff2`,
};

// A board's clean face (a drawing with style "clean" draws in Excalidraw's family 9, "Liberation Sans"). Excalidraw's
// Liberation Sans file has no ơ ư ạ ế… (92 of the 134 Vietnamese letters, both cases, are missing, so they would fall
// back to a system face and the line would be laid out against the wrong widths), and it reads as Arial. So the file
// registered for Liberation Sans is Shantell Sans too, the board's one face: a clean drawing differs from a hand-drawn
// one by its straight, rounded shapes, not its letters. Excalidraw registers Liberation as one file with no unicode
// range, so this is its own file: google/fonts ofl/shantellsans, instanced at wght 400 with INFM, BNCE and SPAC at 0
// (fontTools varLib.instancer), then fontsource's latin, latin-ext and vietnamese ranges cut into one woff2 with
// fontTools subset, all layout features kept. Excalidraw measures a line's width in the loaded face, so the wider
// letters lay out right; only the baseline and line height come from its numbers for family 9 (ascent 0.905, descent
// 0.212 of the em, line height 1.15): centred in a 1.15 line, they put the baseline 0.004 em from where Shantell's own
// (1.02, 0.32) would.
// The picker's "Liberation Sans" draws Shantell Sans too; excalidraw.com draws the saved file in Liberation Sans.
export const LIBERATION_FILE = "Liberation/LiberationSans-Regular.woff2";
export const CLEAN_FACE_FILE = resolve(shantellDir, "shantell-sans-400-normal.woff2");

// served path -> the file served in its place
export const EXCALIDRAW_FONT_OVERRIDES: Record<string, string> = {
    ...Object.fromEntries(
        Object.entries(NUNITO_FILES).map(([subset, served]) => [
            served,
            resolve(shantellDir, `shantell-sans-${subset}-400-normal.woff2`),
        ])
    ),
    [LIBERATION_FILE]: CLEAN_FACE_FILE,
};
