import { describe, expect, it } from "vitest";
import { PANEL_WIDTH_DEFAULT, PANEL_WIDTH_MAX, PANEL_WIDTH_MIN } from "./difflayout";
import { LOG_ROOM_PX, SUBJECT_MIN_PX, logLayout } from "./loglayout";

describe("logLayout", () => {
    it("is laid out for the panel's default width", () => {
        expect(LOG_ROOM_PX).toBe(PANEL_WIDTH_DEFAULT);
    });
    it("at the panel's narrowest, the filter field takes its own line and a row's subject keeps its room", () => {
        expect(logLayout(PANEL_WIDTH_MIN)).toEqual({
            filterWraps: true,
            showsInitials: false,
            subjectMinPx: SUBJECT_MIN_PX,
        });
        expect(logLayout(LOG_ROOM_PX - 1).filterWraps).toBe(true);
    });
    it("changes nothing from the default width up", () => {
        const usual = { filterWraps: false, showsInitials: true, subjectMinPx: null };
        expect(logLayout(LOG_ROOM_PX)).toEqual(usual);
        expect(logLayout(440)).toEqual(usual);
        expect(logLayout(PANEL_WIDTH_MAX)).toEqual(usual);
    });
});
