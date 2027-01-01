//! The menu bar / tray icon's pixels and the popover's place (spec 2026-10-15-tray-popover-design.md), pure so they
//! test without a window. The glyph is the "t>" mark's 12x9 cell grid, mirrored from scripts/gen-app-icon.mjs CELLS;
//! drawing it here lets the count badge, the red dot and the dimming compose onto it with no PNG per state. The
//! popover's keep and click rules are here too.

use std::time::Duration;

// [cx, cy, cw, ch] runs of cells: the t (stem, crossbar, hook, base), then the chevron's nine blocks
const CELLS: [(u32, u32, u32, u32); 13] = [
    (1, 1, 1, 6),
    (0, 3, 5, 1),
    (5, 6, 1, 1),
    (2, 7, 3, 1),
    (7, 0, 1, 1),
    (8, 1, 1, 1),
    (9, 2, 1, 1),
    (10, 3, 1, 1),
    (11, 4, 1, 1),
    (10, 5, 1, 1),
    (9, 6, 1, 1),
    (8, 7, 1, 1),
    (7, 8, 1, 1),
];

// the icon is an image, not themed UI: these are the @theme values it mirrors (asking, on-warning, error)
const AMBER: [u8; 3] = [0xff, 0xc1, 0x07];
const ON_AMBER: [u8; 3] = [0x1a, 0x13, 0x01];
const RED: [u8; 3] = [0xff, 0x6b, 0x80];
const WHITE: [u8; 4] = [0xff, 0xff, 0xff, 0xff];
const BLACK: [u8; 4] = [0, 0, 0, 0xff];
const DIM: f32 = 0.45;

// 3x5 digits for the badge, one row per byte, high bit on the left
const DIGITS: [[u8; 5]; 10] = [
    [0b111, 0b101, 0b101, 0b101, 0b111],
    [0b010, 0b110, 0b010, 0b010, 0b111],
    [0b111, 0b001, 0b111, 0b100, 0b111],
    [0b111, 0b001, 0b111, 0b001, 0b111],
    [0b101, 0b101, 0b111, 0b001, 0b001],
    [0b111, 0b100, 0b111, 0b001, 0b111],
    [0b111, 0b100, 0b111, 0b101, 0b111],
    [0b111, 0b001, 0b001, 0b001, 0b001],
    [0b111, 0b101, 0b111, 0b101, 0b111],
    [0b111, 0b101, 0b111, 0b001, 0b111],
];
const PLUS: [u8; 5] = [0b000, 0b010, 0b111, 0b010, 0b000];

pub struct Rgba {
    pub width: u32,
    pub height: u32,
    pub px: Vec<u8>,
}

impl Rgba {
    fn blank(width: u32, height: u32) -> Rgba {
        Rgba { width, height, px: vec![0; (width * height * 4) as usize] }
    }

    fn set(&mut self, x: u32, y: u32, c: [u8; 4]) {
        if x < self.width && y < self.height {
            let i = ((y * self.width + x) * 4) as usize;
            self.px[i..i + 4].copy_from_slice(&c);
        }
    }

    fn blit(&mut self, src: &Rgba, ox: u32, oy: u32) {
        for y in 0..src.height {
            for x in 0..src.width {
                let i = ((y * src.width + x) * 4) as usize;
                if src.px[i + 3] > 0 {
                    self.set(ox + x, oy + y, [src.px[i], src.px[i + 1], src.px[i + 2], src.px[i + 3]]);
                }
            }
        }
    }

    fn disc(&mut self, cx: f32, cy: f32, r: f32, rgb: [u8; 3]) {
        for y in 0..self.height {
            for x in 0..self.width {
                let (dx, dy) = (x as f32 + 0.5 - cx, y as f32 + 0.5 - cy);
                if dx * dx + dy * dy <= r * r {
                    self.set(x, y, [rgb[0], rgb[1], rgb[2], 0xff]);
                }
            }
        }
    }

    fn rect(&mut self, x: u32, y: u32, w: u32, h: u32, rgb: [u8; 3]) {
        for yy in y..y + h {
            for xx in x..x + w {
                self.set(xx, yy, [rgb[0], rgb[1], rgb[2], 0xff]);
            }
        }
    }

    fn fade(&mut self, f: f32) {
        for p in self.px.chunks_mut(4) {
            p[3] = (p[3] as f32 * f).round() as u8;
        }
    }
}

/// The mark, `step` px per cell, in `color` on transparent.
pub fn glyph(step: u32, color: [u8; 4]) -> Rgba {
    let mut g = Rgba::blank(12 * step, 9 * step);
    for &(cx, cy, cw, ch) in CELLS.iter() {
        for y in cy * step..(cy + ch) * step {
            for x in cx * step..(cx + cw) * step {
                g.set(x, y, color);
            }
        }
    }
    g
}

/// macOS: the template image, a 36 px square the menu bar shows 18 pt high, with the mark 3 px a cell: 13.5 pt tall,
/// the size of the icons beside it (4 px a cell filled all 18 pt and stood out). Alone it sits across the middle. Beside
/// the title it sits 1 pt higher, its middle on the middle of the title's digits: measured on a 1x screen (2026-10-18),
/// the digits stand 9-19 pt down the bar and the mark across the middle stood 8-21.5 pt, low beside them. A 9 pt mark
/// on their baseline read as too small.
pub fn mac_icon(dim: bool, titled: bool) -> Rgba {
    let g = glyph(3, BLACK);
    let top = if titled { 2 } else { 4 };
    let mut out = Rgba::blank(36, 36);
    out.blit(&g, 0, top);
    if dim {
        out.fade(DIM);
    }
    out
}

/// The Christmas mark's three tones (canvas xmas-mark, board C4): the t's pine, the star's and the gold lights' gold,
/// the red lights' red. The icon is colour, not a template, so it carries its own tones for each menu bar: the app
/// bar's lit ones on a dark bar, and on a light bar the deep ones (xmas-pine, xmas-crimson and a deep gold), where the
/// lit ones washed out.
pub struct XmasTones {
    pub pine: [u8; 3],
    pub gold: [u8; 3],
    pub red: [u8; 3],
}

pub const XMAS_ON_DARK: XmasTones = XmasTones { pine: [0x4f, 0x9a, 0x6c], gold: [0xd4, 0xa2, 0x6a], red: [0xd0, 0x28, 0x3c] };
pub const XMAS_ON_LIGHT: XmasTones = XmasTones { pine: [0x2f, 0x6b, 0x4a], gold: [0x9c, 0x6b, 0x2b], red: [0xa0, 0x06, 0x1b] };

/// Whether the chevron's block `i` (0 its top end, 4 its tip, 8 its bottom end) is a gold light: the lights go in
/// pairs of red and gold out from the tip, red at both ends and at the tip (christmasmark.tsx LIGHTS).
pub fn xmas_light_is_gold(i: usize) -> bool {
    matches!(i.abs_diff(4), 1 | 2)
}

/// macOS under the Christmas decor: mac_icon's mark, as big and as high, in colour: the t in pine with a star on its
/// stem and two baubles under its crossbar, the chevron a string of red and gold lights. The star is a plus as tall as
/// the air over the stem allows: 7 px alone, 5 beside the title, whose mark sits 2 px higher.
pub fn mac_xmas_icon(dim: bool, titled: bool, dark_bar: bool) -> Rgba {
    let t = if dark_bar { &XMAS_ON_DARK } else { &XMAS_ON_LIGHT };
    let top = if titled { 2 } else { 4 };
    let mut out = Rgba::blank(36, 36);
    for (n, &(cx, cy, cw, ch)) in CELLS.iter().enumerate() {
        // CELLS holds the t's four runs, then the chevron's nine blocks from its top end
        let rgb = if n < 4 {
            t.pine
        } else if xmas_light_is_gold(n - 4) {
            t.gold
        } else {
            t.red
        };
        out.rect(cx * 3, top + cy * 3, cw * 3, ch * 3, rgb);
    }
    let stem = top + 3;
    let arm = (stem - 3) / 2;
    out.rect(3, stem - 3 - arm, 3, 3, t.gold);
    out.rect(4, stem - 3 - 2 * arm, 1, 3 + 2 * arm, t.gold);
    out.rect(3 - arm, stem - 2 - arm, 3 + 2 * arm, 1, t.gold);
    // the baubles hang under the crossbar, either side of the stem
    out.rect(0, top + 12, 3, 3, t.red);
    out.rect(10, top + 12, 3, 3, t.gold);
    if dim {
        out.fade(DIM);
    }
    out
}

/// Windows: the white mark centred in a size x size square, the needs-you badge bottom right with the count, and the
/// red dot top right when memory pressure is critical. `dim` is wavesrv gone: offline drops the count, so the dimmed
/// icon is the glyph alone, faded, with no badge and no red dot.
pub fn win_icon(size: u32, count: u32, alert: bool, dim: bool) -> Rgba {
    let mut out = Rgba::blank(size, size);
    let g = glyph((size / 12).max(1), WHITE);
    out.blit(&g, (size - g.width.min(size)) / 2, (size - g.height.min(size)) / 2);
    if dim {
        out.fade(DIM);
        return out;
    }
    let s = size as f32;
    if alert {
        out.disc(s - s * 0.19, s * 0.19, s * 0.19, RED);
    }
    let text = badge_text(count);
    if !text.is_empty() {
        let r = s * 0.31;
        let (cx, cy) = (s - r, s - r);
        out.disc(cx, cy, r, AMBER);
        let k = (size / 16).max(1);
        let glyphs: Vec<[u8; 5]> = text
            .chars()
            .map(|c| c.to_digit(10).map(|d| DIGITS[d as usize]).unwrap_or(PLUS))
            .collect();
        let tw = glyphs.len() as u32 * 3 * k + (glyphs.len() as u32 - 1) * k;
        let (ox, oy) = ((cx - tw as f32 / 2.0).round() as u32, (cy - 2.5 * k as f32).round() as u32);
        for (n, rows) in glyphs.iter().enumerate() {
            let gx = ox + n as u32 * 4 * k;
            for (ry, bits) in rows.iter().enumerate() {
                for bx in 0..3u32 {
                    if bits & (0b100 >> bx) != 0 {
                        for yy in 0..k {
                            for xx in 0..k {
                                out.set(gx + bx * k + xx, oy + ry as u32 * k + yy, [ON_AMBER[0], ON_AMBER[1], ON_AMBER[2], 0xff]);
                            }
                        }
                    }
                }
            }
        }
    }
    out
}

/// The tray's icon size for a monitor scale: 16 px at 100 %, then 20, 24 and 32.
pub fn win_icon_size(scale: f64) -> u32 {
    let want = (16.0 * scale).round() as u32;
    [16, 20, 24, 32].into_iter().find(|s| want <= *s).unwrap_or(32)
}

pub fn badge_text(count: u32) -> String {
    match count {
        0 => String::new(),
        1..=9 => count.to_string(),
        _ => "9+".to_string(),
    }
}

/// What leads the macOS title at critical memory pressure when no memory figure stands there to turn red
/// (`app:traymemory` off, or no reading): a dot, red through the status item's attributed title (mac_alert_span).
pub const MAC_ALERT: &str = "●";

/// Memory as the popover reads it (trayformat.ts fmtSize): binary units, GB from 0.1 GB up, one decimal under 100 GB
/// and none when it is .0.
pub fn fmt_mem(bytes: u64) -> String {
    const MIB: f64 = 1024.0 * 1024.0;
    const GIB: f64 = 1024.0 * MIB;
    let b = bytes as f64;
    if b < GIB / 10.0 {
        return format!("{} MB", (b / MIB).round());
    }
    let g = b / GIB;
    if g < 100.0 {
        let t = format!("{g:.1}");
        format!("{} GB", t.strip_suffix(".0").unwrap_or(&t))
    } else {
        format!("{} GB", g.round())
    }
}

/// The CPU beside the macOS glyph, a one-digit figure led by a figure space: with the button's equal-width digits
/// (macwindow::even_tray_digits) every figure under 100 is then as wide (28.2 pt at 13 pt, measured 2027-01-02), so the
/// icons at the left do not move each time it changes.
fn fmt_cpu(pct: u8) -> String {
    format!("{pct:\u{2007}>2}%")
}

/// The text beside the macOS glyph: what waits on you, the CPU (`cpu`, None when `app:traycpu` is off or there is no
/// reading), then the memory free (`mem`, the same for `app:traymemory`). At critical memory pressure the memory figure
/// is red (mac_alert_span); with none, a dot leads.
pub fn mac_title(count: u32, alert: bool, offline: bool, cpu: Option<u8>, mem: Option<u64>) -> String {
    if offline {
        return String::new();
    }
    let mut body = Vec::new();
    if count > 0 {
        body.push(count.to_string());
    }
    if let Some(c) = cpu {
        body.push(fmt_cpu(c));
    }
    if let Some(m) = mem {
        body.push(fmt_mem(m));
    }
    let body = body.join(" · ");
    match (alert && mem.is_none(), body.is_empty()) {
        (true, true) => MAC_ALERT.to_string(),
        (true, false) => format!("{MAC_ALERT} {body}"),
        (false, _) => body,
    }
}

/// The part of `mac_title` that is red, as AppKit counts it: a start and a length in UTF-16 units. The memory figure at
/// critical pressure, the leading dot when there is no figure, None otherwise. High pressure colours nothing.
pub fn mac_alert_span(
    count: u32,
    alert: bool,
    offline: bool,
    cpu: Option<u8>,
    mem: Option<u64>,
) -> Option<(usize, usize)> {
    if !alert || offline {
        return None;
    }
    let len = |s: &str| s.encode_utf16().count();
    match mem {
        Some(m) => {
            let figure = len(&fmt_mem(m));
            Some((len(&mac_title(count, alert, offline, cpu, mem)) - figure, figure)) // the figure ends the title
        }
        None => Some((0, len(MAC_ALERT))),
    }
}

pub fn tooltip(count: u32, alert: bool, offline: bool, cpu: Option<u8>, mem: Option<u64>) -> String {
    if offline {
        return "arcterm: its server is not answering".to_string();
    }
    let mut parts = Vec::new();
    if alert {
        parts.push("memory pressure critical".to_string());
    }
    if let Some(c) = cpu {
        parts.push(format!("CPU {c}%"));
    }
    if let Some(m) = mem {
        parts.push(format!("{} free", fmt_mem(m)));
    }
    if count > 0 {
        parts.push(format!("{count} waiting on you"));
    }
    if parts.is_empty() {
        "arcterm".to_string()
    } else {
        format!("arcterm: {}", parts.join(", "))
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct R {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

const GAP: f64 = 8.0;

/// Where the popover's top-left goes, in physical px: centred under the icon when it sits in the top half of the work
/// area (the macOS menu bar, a top taskbar), over it otherwise (a bottom taskbar), beside it on a side taskbar, and
/// always inside the work area by GAP.
pub fn popover_origin(icon: R, size: (f64, f64), work: R) -> (f64, f64) {
    let (w, h) = size;
    let cx = icon.x + icon.w / 2.0;
    let cy = icon.y + icon.h / 2.0;
    let (mut x, mut y) = if icon.x + icon.w <= work.x {
        (work.x + GAP, cy - h / 2.0) // a left taskbar: the work area starts right of it
    } else if icon.x >= work.x + work.w {
        (work.x + work.w - w - GAP, cy - h / 2.0) // a right taskbar
    } else if cy < work.y + work.h / 2.0 {
        (cx - w / 2.0, icon.y + icon.h + GAP)
    } else {
        (cx - w / 2.0, icon.y - h - GAP)
    };
    x = x.min(work.x + work.w - w - GAP).max(work.x + GAP);
    y = y.min(work.y + work.h - h - GAP).max(work.y + GAP);
    (x, y)
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Click {
    Show,
    Hide,
    Ignore,
}

/// What a click on the icon does: it hides a shown popover and shows a hidden one, except the click that blurred the
/// popover shut, which lands `guard` or less after the hide.
pub fn click_action(shown: bool, since_hidden: Option<Duration>, guard: Duration) -> Click {
    if shown {
        Click::Hide
    } else if since_hidden.is_some_and(|d| d < guard) {
        Click::Ignore
    } else {
        Click::Show
    }
}

/// Whether the hidden popover's window is kept for the next open. A fresh webview took 0.5-1.8 s an open on an 8 GB
/// Mac (waveapp.log, 2026-10-17), so it stays, except at critical memory pressure, when its 50-100 MB go back, and
/// with the icon off.
pub fn keeps_popover(alert: bool, visible: bool) -> bool {
    visible && !alert
}

/// The popover window's label: `base` ("tray"), then "tray-2", "tray-3"… after each window Tauri never let go of. The
/// tray capability (capabilities/tray.json) names `base` and `base-*`, so every one of them gets its events.
pub fn popover_label(base: &str, generation: u32) -> String {
    if generation == 0 {
        base.to_string()
    } else {
        format!("{base}-{}", generation + 1)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn alpha(img: &Rgba, x: u32, y: u32) -> u8 {
        img.px[((y * img.width + x) * 4 + 3) as usize]
    }

    fn has_color(img: &Rgba, rgb: [u8; 3]) -> bool {
        img.px.chunks(4).any(|p| p[0] == rgb[0] && p[1] == rgb[1] && p[2] == rgb[2] && p[3] > 0)
    }

    #[test]
    fn glyph_is_the_mark_grid() {
        let g = glyph(1, [255, 255, 255, 255]);
        assert_eq!((g.width, g.height), (12, 9));
        assert_eq!(alpha(&g, 1, 1), 255); // the t's stem
        assert_eq!(alpha(&g, 11, 4), 255); // the chevron's point
        assert_eq!(alpha(&g, 0, 0), 0);
        assert_eq!(alpha(&g, 11, 0), 0);
    }

    #[test]
    fn mac_icon_is_a_36_px_black_template_with_the_mark_at_3_px_a_cell() {
        let m = mac_icon(false, false);
        assert_eq!((m.width, m.height), (36, 36));
        // 27 px of mark between 4 px of air above and 5 below
        assert!((0..36).all(|x| (0..4).chain(31..36).all(|y| alpha(&m, x, y) == 0)));
        assert_eq!(alpha(&m, 3, 7), 255); // the t's stem, cell (1, 1)
        assert_eq!(alpha(&m, 35, 16), 255); // the chevron's point, cell (11, 4)
        assert_eq!(alpha(&m, 2, 7), 0);
        assert!(m.px.chunks(4).all(|p| p[3] == 0 || (p[0], p[1], p[2]) == (0, 0, 0)));
        assert!(mac_icon(true, false).px.chunks(4).all(|p| p[3] <= 115)); // dimmed to 45%
    }

    #[test]
    fn beside_the_title_the_mac_mark_is_as_big_and_1_pt_higher() {
        let m = mac_icon(false, true);
        assert_eq!((m.width, m.height), (36, 36));
        // the same 27 px of mark, between 2 px of air above and 7 below
        assert!((0..36).all(|x| (0..2).chain(29..36).all(|y| alpha(&m, x, y) == 0)));
        assert_eq!(alpha(&m, 3, 5), 255); // the t's stem, cell (1, 1)
        assert_eq!(alpha(&m, 35, 14), 255); // the chevron's point, cell (11, 4)
        assert_eq!(alpha(&m, 21, 28), 255); // the chevron's foot, cell (7, 8)
        assert_eq!(alpha(&m, 2, 5), 0);
    }

    fn rgb(img: &Rgba, x: u32, y: u32) -> [u8; 3] {
        let i = ((y * img.width + x) * 4) as usize;
        [img.px[i], img.px[i + 1], img.px[i + 2]]
    }

    #[test]
    fn xmas_lights_go_in_pairs_out_from_a_red_tip() {
        let gold: Vec<bool> = (0..9).map(xmas_light_is_gold).collect();
        assert_eq!(gold, [false, false, true, true, false, true, true, false, false]);
    }

    #[test]
    fn mac_xmas_icon_is_the_mark_in_pine_red_and_gold() {
        let m = mac_xmas_icon(false, false, true);
        assert_eq!((m.width, m.height), (36, 36));
        let t = &XMAS_ON_DARK;
        assert_eq!(rgb(&m, 3, 7), t.pine); // the t's stem, cell (1, 1)
        assert_eq!(rgb(&m, 21, 4), t.red); // the chevron's top end, cell (7, 0)
        assert_eq!(rgb(&m, 27, 10), t.gold); // its third block, cell (9, 2)
        assert_eq!(rgb(&m, 35, 16), t.red); // its tip, cell (11, 4)
        assert_eq!(rgb(&m, 4, 3), t.gold); // the star's middle, over the stem
        assert_eq!(rgb(&m, 0, 16), t.red); // a bauble under the crossbar
        assert_eq!(rgb(&m, 10, 16), t.gold);
        // the star reaches the icon's top edge and stays on the stem's column
        assert_eq!(alpha(&m, 4, 0), 255);
        assert_eq!(alpha(&m, 3, 0), 0);
        // no black: it is no template, so nothing in it is meant to be tinted
        assert!(m.px.chunks(4).all(|p| p[3] == 0 || (p[0], p[1], p[2]) != (0, 0, 0)));
        assert!(mac_xmas_icon(true, false, true).px.chunks(4).all(|p| p[3] <= 115)); // dimmed to 45%
    }

    #[test]
    fn mac_xmas_icon_takes_the_deep_tones_on_a_light_bar() {
        let m = mac_xmas_icon(false, false, false);
        let t = &XMAS_ON_LIGHT;
        assert_eq!(rgb(&m, 3, 7), t.pine);
        assert_eq!(rgb(&m, 21, 4), t.red);
        assert_eq!(rgb(&m, 27, 10), t.gold);
    }

    #[test]
    fn beside_the_title_the_xmas_mark_sits_2_px_higher_with_a_smaller_star() {
        let m = mac_xmas_icon(false, true, true);
        assert_eq!(rgb(&m, 3, 5), XMAS_ON_DARK.pine); // the t's stem, cell (1, 1)
        assert_eq!(rgb(&m, 35, 14), XMAS_ON_DARK.red); // the chevron's tip
        assert!((0..36).all(|x| (29..36).all(|y| alpha(&m, x, y) == 0)));
        // a 5 px star: its arms reach x 2..7, not the 7 px star's 1..8
        assert_eq!(alpha(&m, 2, 2), 255);
        assert_eq!(alpha(&m, 1, 2), 0);
    }

    #[test]
    fn win_icon_is_square_with_a_badge_only_for_a_count() {
        let plain = win_icon(16, 0, false, false);
        assert_eq!((plain.width, plain.height), (16, 16));
        assert!(!has_color(&plain, AMBER));
        assert!(has_color(&win_icon(16, 4, false, false), AMBER));
        assert!(has_color(&win_icon(32, 12, false, false), AMBER));
        assert!(has_color(&win_icon(16, 0, true, false), RED));
        assert!(!has_color(&win_icon(16, 4, false, false), RED));
    }

    #[test]
    fn dimmed_win_icon_is_the_glyph_alone() {
        let off = win_icon(16, 4, true, true);
        assert!(!has_color(&off, AMBER));
        assert!(!has_color(&off, RED));
        assert!(off.px.chunks(4).any(|p| p[3] > 0));
    }

    #[test]
    fn badge_text_caps_at_nine() {
        assert_eq!(badge_text(0), "");
        assert_eq!(badge_text(4), "4");
        assert_eq!(badge_text(9), "9");
        assert_eq!(badge_text(12), "9+");
    }

    #[test]
    fn win_icon_size_follows_the_scale() {
        assert_eq!(win_icon_size(1.0), 16);
        assert_eq!(win_icon_size(1.25), 20);
        assert_eq!(win_icon_size(1.5), 24);
        assert_eq!(win_icon_size(1.75), 32);
        assert_eq!(win_icon_size(2.0), 32);
    }

    const GIB: u64 = 1 << 30;

    #[test]
    fn mac_title_and_tooltip() {
        assert_eq!(mac_title(0, false, false, None, None), "");
        assert_eq!(mac_title(4, false, false, None, None), "4");
        assert_eq!(mac_title(12, false, false, None, None), "12");
        assert_eq!(mac_title(4, true, false, None, None), format!("{MAC_ALERT} 4"));
        assert_eq!(mac_title(0, true, false, None, None), MAC_ALERT);
        assert_eq!(mac_title(4, true, true, None, None), "");
        assert_eq!(tooltip(0, false, false, None, None), "arcterm");
        assert_eq!(tooltip(4, true, false, None, None), "arcterm: memory pressure critical, 4 waiting on you");
        assert_eq!(tooltip(1, false, false, None, None), "arcterm: 1 waiting on you");
        assert_eq!(tooltip(4, false, true, None, None), "arcterm: its server is not answering");
    }

    #[test]
    fn free_memory_follows_the_count() {
        let free = Some(GIB + GIB / 10);
        assert_eq!(mac_title(0, false, false, None, free), "1.1 GB");
        assert_eq!(mac_title(4, false, false, None, free), "4 · 1.1 GB");
        assert_eq!(mac_title(0, true, false, None, free), "1.1 GB");
        assert_eq!(mac_title(4, true, false, None, free), "4 · 1.1 GB");
        assert_eq!(mac_title(4, true, true, None, free), "");
        assert_eq!(tooltip(0, false, false, None, free), "arcterm: 1.1 GB free");
        assert_eq!(tooltip(4, true, false, None, free), "arcterm: memory pressure critical, 1.1 GB free, 4 waiting on you");
        assert_eq!(tooltip(4, false, true, None, free), "arcterm: its server is not answering");
    }

    #[test]
    fn the_cpu_stands_between_the_count_and_the_memory() {
        let free = Some(GIB + GIB / 10);
        assert_eq!(mac_title(0, false, false, Some(38), None), "38%");
        assert_eq!(mac_title(0, false, false, Some(38), free), "38% · 1.1 GB");
        assert_eq!(mac_title(4, false, false, Some(38), free), "4 · 38% · 1.1 GB");
        assert_eq!(mac_title(0, true, false, Some(38), None), format!("{MAC_ALERT} 38%"));
        assert_eq!(mac_title(4, true, true, Some(38), free), "");
        assert_eq!(tooltip(0, false, false, Some(5), free), "arcterm: CPU 5%, 1.1 GB free");
    }

    #[test]
    fn a_one_digit_cpu_is_as_wide_as_two() {
        assert_eq!(fmt_cpu(0), "\u{2007}0%");
        assert_eq!(fmt_cpu(5), "\u{2007}5%");
        assert_eq!(fmt_cpu(38), "38%");
        assert_eq!(fmt_cpu(100), "100%");
    }

    #[test]
    fn beside_a_cpu_only_the_memory_figure_is_red() {
        let free = Some(GIB + GIB / 10);
        let title: Vec<u16> = mac_title(4, true, false, Some(5), free).encode_utf16().collect();
        let (at, n) = mac_alert_span(4, true, false, Some(5), free).unwrap();
        assert_eq!(String::from_utf16(&title[at..at + n]).unwrap(), "1.1 GB");
    }

    #[test]
    fn critical_pressure_turns_the_memory_figure_red_or_the_dot_without_one() {
        let free = Some(GIB + GIB / 10);
        let red = |count, alert, offline, mem| {
            let title: Vec<u16> = mac_title(count, alert, offline, None, mem).encode_utf16().collect();
            mac_alert_span(count, alert, offline, None, mem).map(|(at, n)| String::from_utf16(&title[at..at + n]).unwrap())
        };
        assert_eq!(red(0, true, false, free).as_deref(), Some("1.1 GB"));
        assert_eq!(red(4, true, false, free).as_deref(), Some("1.1 GB"));
        assert_eq!(red(12, true, false, None).as_deref(), Some(MAC_ALERT));
        assert_eq!(red(0, true, false, None).as_deref(), Some(MAC_ALERT));
        assert_eq!(red(4, false, false, free), None);
        assert_eq!(red(4, true, true, free), None);
    }

    #[test]
    fn a_click_hides_a_shown_popover_and_shows_a_hidden_one() {
        let guard = Duration::from_millis(250);
        assert_eq!(click_action(true, None, guard), Click::Hide);
        assert_eq!(click_action(false, None, guard), Click::Show);
        assert_eq!(click_action(false, Some(Duration::from_secs(3)), guard), Click::Show);
        // the click on the icon that blurred it shut
        assert_eq!(click_action(false, Some(Duration::from_millis(40)), guard), Click::Ignore);
    }

    #[test]
    fn the_popover_is_kept_unless_memory_is_critical_or_the_icon_is_off() {
        assert!(keeps_popover(false, true));
        assert!(!keeps_popover(true, true));
        assert!(!keeps_popover(false, false));
    }

    #[test]
    fn fmt_mem_reads_as_the_popover_does() {
        assert_eq!(fmt_mem(GIB / 20), "51 MB");
        assert_eq!(fmt_mem(GIB / 5), "0.2 GB");
        assert_eq!(fmt_mem(GIB + GIB / 10), "1.1 GB");
        assert_eq!(fmt_mem(8 * GIB), "8 GB");
        assert_eq!(fmt_mem(99 * GIB + GIB / 2), "99.5 GB");
        assert_eq!(fmt_mem(128 * GIB), "128 GB");
    }

    const MAC_WORK: R = R { x: 0.0, y: 50.0, w: 2880.0, h: 1750.0 }; // below a 50 px (@2x) menu bar
    const WIN_WORK: R = R { x: 0.0, y: 0.0, w: 1920.0, h: 1032.0 }; // above a 48 px taskbar

    #[test]
    fn popover_hangs_under_the_mac_menu_bar() {
        let icon = R { x: 2000.0, y: 0.0, w: 48.0, h: 48.0 };
        let (x, y) = popover_origin(icon, (720.0, 1180.0), MAC_WORK);
        assert_eq!(x, 2024.0 - 360.0);
        assert_eq!(y, 58.0); // inside the work area, 8 px under its top
    }

    #[test]
    fn popover_stands_on_a_bottom_taskbar() {
        let icon = R { x: 1700.0, y: 1040.0, w: 24.0, h: 32.0 };
        let (x, y) = popover_origin(icon, (360.0, 590.0), WIN_WORK);
        assert_eq!(y, 1032.0 - 590.0 - 8.0); // GAP above the work area's bottom, the taskbar's top
        assert_eq!(x, 1712.0 - 180.0);
    }

    #[test]
    fn popover_hangs_from_a_top_taskbar() {
        let work = R { x: 0.0, y: 48.0, w: 1920.0, h: 1032.0 };
        let icon = R { x: 1700.0, y: 8.0, w: 24.0, h: 32.0 };
        let (_, y) = popover_origin(icon, (360.0, 590.0), work);
        assert_eq!(y, 56.0);
    }

    #[test]
    fn popover_sits_beside_a_side_taskbar() {
        let left_work = R { x: 62.0, y: 0.0, w: 1858.0, h: 1080.0 };
        let icon = R { x: 15.0, y: 900.0, w: 32.0, h: 24.0 };
        let (x, y) = popover_origin(icon, (360.0, 590.0), left_work);
        assert_eq!(x, 70.0);
        assert!(y >= 8.0 && y + 590.0 <= 1072.0);
        let right_work = R { x: 0.0, y: 0.0, w: 1858.0, h: 1080.0 };
        let icon = R { x: 1873.0, y: 900.0, w: 32.0, h: 24.0 };
        let (x, _) = popover_origin(icon, (360.0, 590.0), right_work);
        assert_eq!(x, 1858.0 - 360.0 - 8.0);
    }

    #[test]
    fn popover_stays_inside_at_the_screen_edge() {
        let icon = R { x: 1900.0, y: 1040.0, w: 20.0, h: 32.0 };
        let (x, _) = popover_origin(icon, (360.0, 590.0), WIN_WORK);
        assert_eq!(x, 1920.0 - 360.0 - 8.0);
        let tall = popover_origin(icon, (360.0, 5000.0), WIN_WORK);
        assert_eq!(tall.1, 8.0);
    }

    #[test]
    fn a_popover_built_after_a_dead_one_takes_a_label_the_capability_names() {
        assert_eq!(popover_label("tray", 0), "tray");
        assert_eq!(popover_label("tray", 1), "tray-2");
        assert_eq!(popover_label("tray", 2), "tray-3");
        let cap: serde_json::Value = serde_json::from_str(include_str!("../capabilities/tray.json")).unwrap();
        let windows: Vec<&str> = cap["windows"].as_array().unwrap().iter().filter_map(|w| w.as_str()).collect();
        assert!(windows.contains(&"tray") && windows.contains(&"tray-*"), "tray.json windows: {windows:?}");
    }
}
