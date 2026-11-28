// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Pure route selection and backend-capability presentation. The backend is the sole source of valid
// routes; a route is a runtime plus an optional model, and no model means the runtime's own default.

export type RouteSource = "task" | "run" | "channel" | "settings";
export type RouteCapability = NonNullable<HarnessInfo["routecapabilities"]>[number];
export type EffectiveRoute = {
    pin: RoutePin;
    source: RouteSource;
    capability?: RouteCapability;
};

export interface RoutePickerSection {
    runtime: string;
    label: string;
    capabilities: RouteCapability[];
}

export function normalizeRoute(runtime: string, model?: string): RoutePin | null {
    if (!runtime) {
        return null;
    }
    return { runtime, ...(model ? { model } : {}) };
}

export function capabilityFor(pin: RoutePin | null | undefined, harnesses: HarnessInfo[]): RouteCapability | undefined {
    if (pin == null) {
        return undefined;
    }
    const caps = harnesses.flatMap((h) => h.routecapabilities ?? []).filter((c) => c.runtime === pin.runtime);
    const model = pin.model ?? "";
    // a model the catalog does not list still launches; the CLI resolves it, so show the runtime's default row
    return caps.find((c) => (c.model ?? "") === model) ?? caps.find((c) => (c.model ?? "") === "");
}

// The runtimes that can lead a run: installed and lead-capable (claude and pi; agy only works tasks).
export function leadRuntimes(harnesses: HarnessInfo[]): string[] {
    return harnesses.filter((h) => h.installed && h.leadcapable).map((h) => h.runtime);
}

// A route that seeds a lead picker from a saved preference or override. A runtime that cannot lead (an
// Antigravity consult preference) would be refused by the server, so it becomes the first lead-capable
// harness's default. No route stays none, and an unloaded catalog leaves the route alone. A lead-capable route
// comes back as the very object passed in.
export function leadRouteSeed(route: RoutePin | null, harnesses: HarnessInfo[]): RoutePin | null {
    if (route == null) {
        return null;
    }
    const allow = leadRuntimes(harnesses);
    if (allow.length === 0 || allow.includes(route.runtime)) {
        // the same object, not a copy: callers key an effect on it, so a fresh one per call would loop
        return route;
    }
    return resolveEffectiveRoute({ settings: route, harnesses, allow })?.pin ?? route;
}

export function resolveEffectiveRoute(input: {
    settings: RoutePin | null;
    channel?: RoutePin | null;
    run?: RoutePin | null;
    task?: RoutePin | null;
    harnesses: HarnessInfo[];
    // limits the runtimes a candidate may name; an empty or missing list limits nothing
    allow?: readonly string[];
}): EffectiveRoute | null {
    const allow = input.allow != null && input.allow.length > 0 ? input.allow : null;
    const candidates: [RouteSource, RoutePin | null | undefined][] = [
        ["task", input.task],
        ["run", input.run],
        ["channel", input.channel],
        ["settings", input.settings],
    ];
    for (const [source, raw] of candidates) {
        if (raw == null) {
            continue;
        }
        const pin = normalizeRoute(raw.runtime, raw.model);
        if (pin != null && (allow == null || allow.includes(pin.runtime))) {
            return { pin, source, capability: capabilityFor(pin, input.harnesses) };
        }
    }
    if (allow != null) {
        const fallback: RoutePin = { runtime: allow[0], model: "" };
        return { pin: fallback, source: "settings", capability: capabilityFor(fallback, input.harnesses) };
    }
    return null;
}

export function normalizeProfileOverrideRoute(override: ProfileOverride): ProfileOverride {
    if (override.route == null) {
        return override;
    }
    const route = normalizeRoute(override.route.runtime, override.route.model);
    return route == null ? { ...override, route: undefined } : { ...override, route };
}

export function routePickerItems(harnesses: HarnessInfo[]): RoutePickerSection[] {
    return harnesses
        .filter((h) => (h.routecapabilities ?? []).length > 0)
        .map((h) => ({ runtime: h.runtime, label: h.label, capabilities: h.routecapabilities ?? [] }));
}

export interface PickerModelRow {
    runtime: string;
    model: string;
    provider: string;
    contexthint: string;
    default: boolean;
    label: string;
    // the provider's refusal of this route (a 401/403 a run met), "" when it has none
    refusedtext?: string;
    refusedts?: number;
}

export interface PickerSection {
    runtime: string;
    label: string;
    rows: PickerModelRow[];
}

// the refusal recorded for exactly this route. There is no fallback to the runtime default, unlike capabilityFor:
// a refusal of the default says nothing about a model the operator typed.
export function refusedRouteFor(
    pin: RoutePin | null | undefined,
    refused: RefusedRouteInfo[]
): RefusedRouteInfo | undefined {
    if (pin == null) {
        return undefined;
    }
    const model = pin.model ?? "";
    return refused.find((r) => r.runtime === pin.runtime && (r.model ?? "") === model);
}

// A runtime whose catalog lists models gets one row per model, and its runtime default no row. One that lists none
// (codex with no model line in ~/.codex/config.toml) gets a single row for its runtime default, with model "", so the
// harness can still be picked: with no row its whole section was left out.
export function buildPickerSections(harnesses: HarnessInfo[], refused: RefusedRouteInfo[] = []): PickerSection[] {
    return harnesses
        .map((h) => {
            const caps = h.routecapabilities ?? [];
            const models = caps.filter((c) => (c.model ?? "") !== "");
            const runtimeDefault = models.length === 0 ? caps.find((c) => (c.model ?? "") === "") : undefined;
            const shown = runtimeDefault ? [runtimeDefault] : models;
            return {
                runtime: h.runtime,
                label: h.label,
                rows: shown.map((c) => {
                    const model = c.model ?? "";
                    const refusal = refusedRouteFor({ runtime: c.runtime, model }, refused);
                    return {
                        runtime: c.runtime,
                        model,
                        provider: c.provider ?? "",
                        contexthint: c.contexthint ?? "",
                        default: model === "" || (c.default ?? false),
                        label: h.label,
                        refusedtext: refusal?.text ?? "",
                        refusedts: refusal?.ts ?? 0,
                    };
                }),
            };
        })
        .filter((s) => s.rows.length > 0);
}

// the name a picker row shows: its model, or "default" for the runtime default row
export function pickerRowName(row: PickerModelRow): string {
    return row.model || "default";
}

export function filterPickerSections(sections: PickerSection[], query: string): PickerSection[] {
    const q = query.trim().toLowerCase();
    if (q === "") {
        return sections;
    }
    return sections
        .map((s) => ({
            ...s,
            rows: s.rows.filter(
                (r) => pickerRowName(r).toLowerCase().includes(q) || r.provider.toLowerCase().includes(q)
            ),
        }))
        .filter((s) => s.rows.length > 0);
}

// Which harness the picker is showing. The catalog is lopsided — one harness can enumerate several
// hundred models while another has three — so a single flat list buries every other harness that many
// rows down a scroller. Scoping by harness is what keeps them reachable without a scroll marathon.
export function scopePickerSections(sections: PickerSection[], runtime: string | null): PickerSection[] {
    if (runtime == null) {
        return sections;
    }
    const scoped = sections.filter((s) => s.runtime === runtime);
    // a scope the query has already emptied is not worth honouring: it would report no matches for a
    // model that does exist, just under a different harness
    return scoped.length > 0 ? scoped : sections;
}

// A picker limited to some runtimes (a run's lead needs one that can orchestrate). No allowlist leaves the
// sections as they are.
export function allowPickerSections(sections: PickerSection[], runtimes?: readonly string[]): PickerSection[] {
    if (runtimes == null) {
        return sections;
    }
    return sections.filter((s) => runtimes.includes(s.runtime));
}

// displayed id on the picker face / graph route line
export function modelFace(pin: RoutePin): string {
    return pin.model || "default";
}

// "refused 403 · Oct 10": the status the provider answered with and the day, so an old mark reads as old. "" for
// a route nothing refused.
export function refusedNote(text?: string, ts?: number): string {
    if (!text) {
        return "";
    }
    const status = text.match(/^\d{3}\b/)?.[0];
    const day = ts ? new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
    return [status ? `refused ${status}` : "refused", day].filter(Boolean).join(" · ");
}

// the line under a model: only the facts it has, so a row with no "CLI default" ends on its last fact
export function pickerRowMeta(row: PickerModelRow): string {
    return [
        row.provider && row.provider !== row.runtime ? `provider ${row.provider}` : "",
        row.contexthint ? `ctx ${row.contexthint}` : "",
        row.default ? "CLI default" : "",
        refusedNote(row.refusedtext, row.refusedts),
    ]
        .filter(Boolean)
        .join(" · ");
}

// the face of a picker with no route chosen: a caller's own label wins; a picker that cannot inherit asks for a
// model rather than promising a route it will not inherit
export function emptyRouteLabel(canInherit: boolean, inheritedLabel?: string): string {
    if (inheritedLabel) return inheritedLabel;
    return canInherit ? "Inherit route" : "Pick a model";
}

export function pickerTitleFor(customTitle?: string): string {
    const t = customTitle?.trim();
    return t ? t : "Run route";
}
