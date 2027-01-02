// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// Settings > Appearance: the palette every surface derives from, its role colors, the interface and code
// faces, whether the nav rail shows its labels, what an agent row in the sidebar shows, which buttons the agent
// header keeps out of More, and whether Chat is in the spotlight, folds a long reply and draws Listen under a study
// reply. The terminal's own face is a Terminal setting; Jarvis and the office are Jarvis & Office.

import { chatListenOnAtom } from "@/app/view/study/studylistenstore";
import { cn } from "@/util/util";
import { useAtom, useAtomValue } from "jotai";
import { Check } from "lucide-react";
import { chatFoldOnAtom } from "../chatskimstore";
import { chatSpotlightOnAtom } from "../chatspotlightstore";
import { CHRISTMAS_THEME } from "../christmas";
import { SantaHatSvg } from "../christmashat";
import { LightString } from "../christmaslights";
import { useChristmasDecor } from "../christmasstore";
import { MONO_FONTS, SANS_FONTS } from "../fonts";
import { fontMonoAtom, fontSansAtom } from "../fontstore";
import { HEADER_BUTTON_ROWS } from "../headerbuttons";
import { headerButtonsAtom } from "../headerbuttonsstore";
import { navRailLabelsAtom } from "../navrailstore";
import { ROW_FIELD_ROWS } from "../rowfields";
import { rowFieldsAtom } from "../rowfieldsstore";
import { Segmented, SettingCard, SettingRow, Toggle } from "../settingsui";
import { chipSwatches, SPIDER_THEME } from "../themedecor";
import { SmallSpider } from "../themedecorview";
import { ACCENT_SWATCHES, activePalette, colorOf, THEMES, type OverrideRole } from "../themes";
import { christmasEffectsOffAtom, christmasSnowOnAtom, themeOverridesAtom, themePresetAtom } from "../themestore";
import { TREE_MODES } from "../treemodes";
import { treeModeAtom } from "../treeviewstore";

export function AppearancePage() {
    return (
        <>
            <SettingCard id="theme" label="Theme" rowId="appearance.theme">
                <ThemeChips />
            </SettingCard>
            <SettingCard id="colors" label="Colors">
                <ColorRows />
            </SettingCard>
            <SettingCard id="fonts" label="Fonts">
                <FontRows />
            </SettingCard>
            <SettingCard id="navrail" label="Nav rail">
                <NavRailLabelsRow />
            </SettingCard>
            <SettingCard id="agentrows" label="Agent sidebar">
                <AgentRowFieldRows />
            </SettingCard>
            <SettingCard id="agentheader" label="Agent header">
                <HeaderButtonRows />
            </SettingCard>
            <SettingCard id="chat" label="Chat">
                <ChatSpotlightRow />
                <ChatFoldRow />
                <ChatListenRow />
            </SettingCard>
        </>
    );
}

// the same choice as the rail's own right-click menu (navrailstore.ts)
function NavRailLabelsRow() {
    const [on, setOn] = useAtom(navRailLabelsAtom);
    return (
        <SettingRow id="navrail.labels">
            <Toggle on={on} onToggle={() => setOn(!on)} label="Show labels" />
        </SettingRow>
    );
}

// the same switch as the button in Chat's corner and its key (chatspotlightstore.ts)
function ChatSpotlightRow() {
    const [on, setOn] = useAtom(chatSpotlightOnAtom);
    return (
        <SettingRow id="chat.spotlight">
            <Toggle on={on} onToggle={() => setOn(!on)} label="Spotlight" />
        </SettingRow>
    );
}

function ChatFoldRow() {
    const [fold, setFold] = useAtom(chatFoldOnAtom);
    return (
        <SettingRow id="chat.fold">
            <Toggle on={fold} onToggle={() => setFold(!fold)} label="Fold long replies" />
        </SettingRow>
    );
}

function ChatListenRow() {
    const [on, setOn] = useAtom(chatListenOnAtom);
    return (
        <SettingRow id="chat.listen">
            <Toggle on={on} onToggle={() => setOn(!on)} label="Listen under replies" />
        </SettingRow>
    );
}

// The theme card has no row of its own to draw: the card label says Theme, and the label line carries the
// changed dot and revert. `data-theme-presets` scopes the terminal-theme scenario's preset clicks.
function ThemeChips() {
    const [preset, setPreset] = useAtom(themePresetAtom);
    const decorOn = useChristmasDecor();
    return (
        <>
            <ThemePresetGrid preset={preset} setPreset={setPreset} />
            {preset === CHRISTMAS_THEME ? <ChristmasEffectsRow /> : null}
            {preset === CHRISTMAS_THEME && decorOn ? <ChristmasSnowRow /> : null}
        </>
    );
}

// The Christmas preset's switch, under the chips only while it is the preset: off keeps the palette and drops every
// decor and motion. A plain control, not a registered SettingRow, so the theme card keeps its one-row pin.
function ChristmasEffectsRow() {
    const [effectsOff, setEffectsOff] = useAtom(christmasEffectsOffAtom);
    const decorOn = useChristmasDecor();
    return (
        <div
            className={cn(
                "relative flex items-center gap-4 overflow-hidden border-t border-edge-mid px-4 pb-3 transition-colors hover:bg-surface-hover",
                // room for the bulbs above the label
                decorOn ? "pt-5" : "pt-3"
            )}
        >
            {/* while the effects are on, the lights hang along the row's top edge, lit and still */}
            {decorOn ? <LightString place="settings" className="top-0" /> : null}
            <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-primary">Christmas effects</div>
                <div className="mt-0.5 text-[12px] leading-[1.45] text-muted">
                    The lights under the app bar, the Office&apos;s trees and gifts, and the Santa hats.
                </div>
            </div>
            <Toggle
                on={!effectsOff}
                onToggle={() => setEffectsOff(!effectsOff)}
                label="Christmas effects"
                data-christmas-effects
            />
        </div>
    );
}

// The snow's own switch, under Christmas effects while they are on: off by default, since the snow is the one effect
// that animates the whole window.
function ChristmasSnowRow() {
    const [snowOn, setSnowOn] = useAtom(christmasSnowOnAtom);
    return (
        <div className="flex items-center gap-4 border-t border-edge-mid px-4 py-3 transition-colors hover:bg-surface-hover">
            <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-primary">Snow</div>
                <div className="mt-0.5 text-[12px] leading-[1.45] text-muted">
                    Snow falling over the whole window, fainter over terminals. Uses a little CPU while it falls.
                </div>
            </div>
            <Toggle on={snowOn} onToggle={() => setSnowOn(!snowOn)} label="Snow" data-christmas-snow-switch />
        </div>
    );
}

function ThemePresetGrid({ preset, setPreset }: { preset: string; setPreset: (id: string) => void }) {
    return (
        <div data-theme-presets role="group" aria-label="Theme" className="grid grid-cols-3 gap-1.5 p-3">
            {THEMES.map((t) => {
                const on = t.id === preset;
                const [bg, surface, accent, last] = chipSwatches(t.id, t.palette);
                return (
                    <button
                        key={t.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setPreset(t.id)}
                        className={cn(
                            "flex h-[38px] min-w-0 cursor-pointer items-center gap-2.5 rounded-sm border px-2.5 text-left text-[12.5px] font-semibold transition-colors",
                            on
                                ? "border-edge-strong bg-surface-selected text-primary"
                                : "border-edge-mid bg-surface text-secondary hover:bg-surface-hover"
                        )}
                    >
                        <span className="grid flex-none grid-cols-2 gap-[2px]">
                            <Swatch color={bg} />
                            <Swatch color={surface} />
                            <Swatch color={accent} />
                            <Swatch color={last} />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{t.name}</span>
                        {t.id === SPIDER_THEME ? <SmallSpider /> : null}
                        {t.id === CHRISTMAS_THEME ? <SantaHatSvg size={15} className="block flex-none" /> : null}
                        {on ? <Check size={13} className="flex-none" aria-hidden /> : null}
                    </button>
                );
            })}
        </div>
    );
}

function ColorRows() {
    const preset = useAtomValue(themePresetAtom);
    const [overrides, setOverrides] = useAtom(themeOverridesAtom);
    const palette = activePalette(preset);
    const setOverride = (role: OverrideRole, hex: string) => setOverrides((prev) => ({ ...prev, [role]: hex }));
    const accent = colorOf(palette, overrides, "accent");
    const statusRoles: OverrideRole[] = ["success", "warning", "error"];
    return (
        <>
            <SettingRow id="appearance.accent">
                <div className="flex items-center gap-[7px]">
                    {ACCENT_SWATCHES.map((hex) => (
                        <button
                            key={hex}
                            type="button"
                            title={hex}
                            onClick={() => setOverride("accent", hex)}
                            className={cn(
                                "h-[18px] w-[18px] cursor-pointer rounded-sm border-2 p-0",
                                hex.toLowerCase() === accent.toLowerCase() ? "border-primary" : "border-transparent"
                            )}
                            style={{ background: hex }}
                        />
                    ))}
                    <label
                        title="Custom hex"
                        className="relative flex h-[18px] w-[18px] flex-none cursor-pointer items-center justify-center overflow-hidden rounded-sm border border-edge-mid"
                    >
                        <span className="pointer-events-none absolute text-[12px] font-bold leading-none text-muted">
                            +
                        </span>
                        <input
                            type="color"
                            value={accent}
                            aria-label="Custom accent color"
                            onChange={(e) => setOverride("accent", e.target.value)}
                            className="h-[30px] w-[30px] cursor-pointer opacity-0"
                        />
                    </label>
                </div>
            </SettingRow>

            {statusRoles.map((role) => {
                const hex = colorOf(palette, overrides, role);
                return (
                    <SettingRow key={role} id={`appearance.${role}`} compact>
                        <div className="flex items-center gap-[9px]">
                            <span className="font-mono text-[11.5px] text-muted">{hex}</span>
                            <label className="block h-[18px] w-[26px] cursor-pointer overflow-hidden rounded-sm border border-edge-mid">
                                <input
                                    type="color"
                                    value={hex}
                                    aria-label={`${role} color`}
                                    onChange={(e) => setOverride(role, e.target.value)}
                                    className="m-[-6px] h-[30px] w-[38px] cursor-pointer"
                                />
                            </label>
                        </div>
                    </SettingRow>
                );
            })}
        </>
    );
}

// One toggle per header button (headerbuttons.ts): on, the button sits in the agent header; off, it is in the ⋯ menu
// instead (Split has its own row there, Fullscreen and Float are under its View)
function HeaderButtonRows() {
    const [buttons, setButton] = useAtom(headerButtonsAtom);
    return (
        <>
            {HEADER_BUTTON_ROWS.map((r) => (
                <SettingRow key={r.id} id={r.id}>
                    <Toggle
                        on={buttons[r.button]}
                        onToggle={() => setButton(r.button, !buttons[r.button])}
                        label={`${r.title} in the header`}
                    />
                </SettingRow>
            ))}
        </>
    );
}

// One toggle per piece of meta an agent row shows (rowfields.ts); off hides it from the row only
function AgentRowFieldRows() {
    const [fields, setField] = useAtom(rowFieldsAtom);
    const [treeMode, setTreeMode] = useAtom(treeModeAtom);
    return (
        <>
            <SettingRow id="appearance.treemode">
                <Segmented options={TREE_MODES} value={treeMode} onChange={setTreeMode} />
            </SettingRow>
            {ROW_FIELD_ROWS.map((r) => (
                <SettingRow key={r.id} id={r.id}>
                    <Toggle on={fields[r.field]} onToggle={() => setField(r.field, !fields[r.field])} label={r.title} />
                </SettingRow>
            ))}
        </>
    );
}

function Swatch({ color }: { color: string }) {
    return <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: color }} />;
}

// Interface (--font-sans) and Code (--font-mono) are cockpit CSS-var overrides. Each option is drawn in
// its own face, so the choice reads as what it will look like.
function FontRows() {
    const [sans, setSans] = useAtom(fontSansAtom);
    const [mono, setMono] = useAtom(fontMonoAtom);
    const sansOpts = SANS_FONTS.map((f) => ({ id: f.id, label: f.label, fontFamily: f.stack }));
    const monoOpts = MONO_FONTS.map((f) => ({ id: f.id, label: f.label, fontFamily: f.stack }));
    return (
        <>
            <SettingRow id="fonts.sans">
                <Segmented options={sansOpts} value={sans} onChange={setSans} />
            </SettingRow>
            <SettingRow id="fonts.mono">
                <Segmented options={monoOpts} value={mono} onChange={setMono} />
            </SettingRow>
        </>
    );
}
