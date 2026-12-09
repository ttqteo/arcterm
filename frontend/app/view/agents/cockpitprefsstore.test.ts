// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

import { describe, expect, it } from "vitest";
import type { SurfaceKey } from "./agents";
import {
    bootSurface,
    coerceFontSize,
    coerceScrollback,
    coerceStartupSurface,
    coerceTransparency,
    rememberSurface,
    startupMenuEntries,
    startupSurfaceOptions,
    vaultPathError,
    type StartupSurface,
} from "./cockpitprefsstore";

describe("startupSurfaceOptions", () => {
    it("returns the workflow surfaces without the agent surface", () => {
        const opts = startupSurfaceOptions();
        expect(opts).not.toContain("agent");
        expect(opts).not.toContain("settings");
        expect(opts).toContain("cockpit");
        expect(opts).toContain("usage");
    });
    it("offers the last opened surface first", () => {
        expect(startupSurfaceOptions()[0]).toBe("last");
    });
    it("lists the surfaces in the rail's order, with Study and Library after Usage, not in the chords' order", () => {
        expect(startupSurfaceOptions()).toEqual([
            "last",
            "cockpit",
            "jarvis",
            "usage",
            "study",
            "library",
            "code",
            "files",
        ]);
    });
});

describe("startupMenuEntries", () => {
    it("puts Last opened above a divider, then every offered surface, checking the current one", () => {
        const items = startupMenuEntries("last");
        expect(items[0]).toEqual({ choice: "last", checked: true, hint: "the one you left" });
        expect(items[1]).toEqual({ divider: true });
        expect(items.slice(2).map((i) => ("choice" in i ? i.choice : null))).toEqual(
            startupSurfaceOptions().filter((k) => k !== "last")
        );
        expect(items.filter((i) => "checked" in i && i.checked)).toHaveLength(1);
    });

    it("checks a picked surface instead", () => {
        const items = startupMenuEntries("cockpit");
        expect(items.find((i) => "choice" in i && i.choice === "cockpit")).toMatchObject({ checked: true });
        expect(items[0]).toMatchObject({ checked: false });
    });
});

describe("bootSurface", () => {
    it("reopens the remembered surface when the choice is last", () => {
        expect(bootSurface("last", "agent")).toBe("agent");
    });
    it("boots on the cockpit when the remembered surface is Radar, which no longer exists", () => {
        expect(bootSurface("last", "radar")).toBe("cockpit");
    });
    it("falls back to the cockpit for a remembered value that is not a surface", () => {
        expect(bootSurface("last", "nope")).toBe("cockpit");
        expect(bootSurface("last", undefined)).toBe("cockpit");
        expect(bootSurface("last", "settings")).toBe("cockpit");
    });
    it("sends a remembered retired surface to the Agent surface", () => {
        expect(bootSurface("last", "sessions")).toBe("agent");
    });
    it("reopens Library when it was the last surface open, and opens it when picked", () => {
        expect(bootSurface("last", "library")).toBe("library");
        expect(bootSurface("library", "agent")).toBe("library");
    });
    it("reopens Study when it was the last surface open, and opens it when picked", () => {
        expect(bootSurface("last", "study")).toBe("study");
        expect(bootSurface("study", "agent")).toBe("study");
    });
    it("opens a picked surface whatever was last open", () => {
        expect(bootSurface("usage", "agent")).toBe("usage");
        expect(bootSurface("activity", "radar")).toBe("agent");
    });
});

describe("rememberSurface", () => {
    it("remembers a numbered surface", () => {
        expect(rememberSurface("agent")).toBe("agent");
        expect(rememberSurface("cockpit")).toBe("cockpit");
        expect(rememberSurface("library")).toBe("library");
    });
    it("keeps the stored one for Setup and Settings", () => {
        expect(rememberSurface("setup")).toBeNull();
        expect(rememberSurface("settings")).toBeNull();
    });
});

describe("coerceFontSize", () => {
    it("parses a valid integer", () => {
        expect(coerceFontSize("14")).toBe(14);
    });
    it("clamps below the minimum", () => {
        expect(coerceFontSize("2")).toBe(6);
    });
    it("clamps above the maximum", () => {
        expect(coerceFontSize("999")).toBe(48);
    });
    it("floors a decimal", () => {
        expect(coerceFontSize("13.7")).toBe(13);
    });
    it("rejects non-numeric input", () => {
        expect(coerceFontSize("abc")).toBeNull();
    });
    it("rejects empty input", () => {
        expect(coerceFontSize("")).toBeNull();
    });
});

describe("coerceScrollback", () => {
    it("parses a valid integer", () => expect(coerceScrollback("5000")).toBe(5000));
    it("clamps below zero", () => expect(coerceScrollback("-10")).toBe(0));
    it("clamps above the max", () => expect(coerceScrollback("999999")).toBe(100000));
    it("floors a decimal", () => expect(coerceScrollback("100.9")).toBe(100));
    it("rejects non-numeric", () => expect(coerceScrollback("abc")).toBeNull());
    it("rejects empty", () => expect(coerceScrollback("")).toBeNull());
});

describe("coerceTransparency", () => {
    it("passes a mid value", () => expect(coerceTransparency(0.5)).toBe(0.5));
    it("clamps above 1", () => expect(coerceTransparency(1.5)).toBe(1));
    it("clamps below 0", () => expect(coerceTransparency(-0.2)).toBe(0));
    it("coerces NaN to 0", () => expect(coerceTransparency(Number.NaN)).toBe(0));
});

describe("vaultPathError", () => {
    it("accepts an existing directory", () => expect(vaultPathError({ isdir: true })).toBeNull());
    it("rejects a missing path", () => expect(vaultPathError({ notfound: true })).toBe("Folder not found"));
    it("rejects a file (not a directory)", () => expect(vaultPathError({ isdir: false })).toBe("Not a folder"));
    it("rejects when isdir is absent", () => expect(vaultPathError({})).toBe("Not a folder"));
});

describe("coerceStartupSurface", () => {
    it("sends a stored sessions or activity startup surface to the Agent surface", () => {
        expect(coerceStartupSurface("sessions")).toBe("agent");
        expect(coerceStartupSurface("activity")).toBe("agent");
    });
    it("leaves a current surface alone", () => {
        expect(coerceStartupSurface("files")).toBe("files");
        expect(coerceStartupSurface("cockpit")).toBe("cockpit");
    });
    it("sends a stored Radar startup surface, a surface that no longer exists, to the cockpit", () => {
        expect(coerceStartupSurface("radar" as string as SurfaceKey)).toBe("cockpit");
        expect(bootSurface("radar" as string as StartupSurface, "agent")).toBe("cockpit");
    });
});
