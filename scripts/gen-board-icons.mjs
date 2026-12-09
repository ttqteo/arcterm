#!/usr/bin/env node
// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0

// Builds the drawer's icon table, pkg/boarddrawer/icons.json: name -> hand-drawn Excalidraw shapes in a 64x64 box.
// Go embeds the file (pkg/boarddrawer/icon.go) and expands an `add` icon entry or a graph node's `icon` from it. The
// table is generated ahead of time, never at app run time; run it when the catalog or an input library changes:
//
//   node scripts/gen-board-icons.mjs
//
// Two sources are merged (docs/superpowers/specs/2026-12-09-board-icons-design.md, "The builder's decisions"):
//   - two hand-drawn .excalidrawlib files under scripts/board-icons/ (MIT, LICENSE beside them): a name in the two
//     library maps below takes that library item, its `text` elements dropped (the label sits under the icon);
//   - every other name takes the Lucide icon from node_modules/lucide-react, its path/circle/rect/ellipse converted to
//     `line`/`ellipse`/`rectangle` (curves and arcs flattened to points).
// Both come out as the same element shape, fitted into the 64x64 box with their aspect ratio kept and centred. The
// table holds geometry only: no stroke colour, stroke width, roughness, ids or groups. Go stamps those at expansion,
// in one place, so the three sources look alike.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..");

export const LIB_DIR = join(HERE, "board-icons");
export const LUCIDE_DIR = join(REPO, "node_modules", "lucide-react", "dist", "esm", "icons");
export const OUT_FILE = join(REPO, "pkg", "boarddrawer", "icons.json");

// The side of the box every icon is fitted into.
export const BOX = 64;

// ---- the catalog -----------------------------------------------------------------------------------------------

// library item name -> table name; 24 icons. The library's BPMN/UML items (Yes, No, Event, Gateway, Pool...) are
// notation rather than pictures of things, so they are left out.
export const IT_ICONS = {
    Document: "document",
    Image: "image",
    Folder: "folder",
    Email: "email",
    Video: "video",
    Microphone: "microphone",
    Camera: "camera",
    Model: "model",
    Network: "network",
    Internet: "internet",
    User: "user",
    Home: "home",
    "Pie chart": "pie-chart",
    "Bar chart": "bar-chart",
    Firewall: "firewall",
    Cloud: "cloud",
    Database: "database",
    Drive: "drive",
    Server: "server",
    Host: "host",
    Device: "device",
    Settings: "settings",
    Key: "key",
    Timer: "timer",
};

// library item name -> table name; 6 icons. Its Server and Firewall are not taken: the IT icons win those names, for
// their flat style.
export const NETWORK_TOPOLOGY = {
    "Computer (3D)": "computer",
    VPN: "vpn",
    Switch: "switch",
    Hub: "hub",
    Router: "router",
    Client: "client",
};

// table name -> Lucide icon name; 76 icons.
export const LUCIDE = {
    // software and architecture (44)
    queue: "rows-3",
    api: "webhook",
    browser: "app-window",
    terminal: "square-terminal",
    file: "file",
    "file-code": "file-code",
    "file-text": "file-text",
    json: "file-json",
    "git-branch": "git-branch",
    "git-merge": "git-merge",
    "git-commit": "git-commit-horizontal",
    "pull-request": "git-pull-request",
    globe: "globe",
    cpu: "cpu",
    memory: "memory-stick",
    plug: "plug",
    layers: "layers",
    package: "package",
    container: "container",
    workflow: "workflow",
    clock: "clock",
    calendar: "calendar",
    code: "code-xml",
    table: "table",
    search: "search",
    laptop: "laptop",
    monitor: "monitor",
    building: "building-2",
    users: "users",
    activity: "activity",
    "line-chart": "chart-line",
    gauge: "gauge",
    cache: "database-zap",
    refresh: "refresh-cw",
    rocket: "rocket",
    zap: "zap",
    book: "book-open",
    checklist: "list-checks",
    link: "link",
    inbox: "inbox",
    send: "send",
    bell: "bell",
    phone: "smartphone",
    filter: "filter",
    // AI and agents (12)
    bot: "bot",
    brain: "brain",
    "neural-net": "brain-circuit",
    prompt: "message-square",
    chat: "messages-square",
    sparkles: "sparkles",
    magic: "wand-sparkles",
    tool: "wrench",
    hammer: "hammer",
    notebook: "notebook-pen",
    scroll: "scroll-text",
    lightbulb: "lightbulb",
    // security and verification (20)
    shield: "shield",
    "shield-check": "shield-check",
    "shield-alert": "shield-alert",
    bug: "bug",
    lock: "lock",
    unlock: "lock-open",
    check: "check",
    "check-circle": "circle-check",
    "x-circle": "circle-x",
    "test-tube": "test-tube",
    flask: "flask-conical",
    patch: "bandage",
    target: "target",
    crosshair: "crosshair",
    scan: "scan-search",
    eye: "eye",
    fingerprint: "fingerprint",
    warning: "triangle-alert",
    badge: "badge-check",
    "clipboard-check": "clipboard-check",
};

const LIBRARIES = [
    { file: "mateuszbaransanok_it-icons.excalidrawlib", source: "it-icons", names: IT_ICONS },
    { file: "dwelle_network-topology-icons.excalidrawlib", source: "network-topology", names: NETWORK_TOPOLOGY },
];

const NAME_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// ---- numbers ---------------------------------------------------------------------------------------------------

// Two decimals, so a regeneration diffs cleanly; never -0.
function r2(v) {
    const r = Math.round(v * 100) / 100;
    return r === 0 ? 0 : r;
}

function num(v, fallback = 0) {
    if (v == null || v === "") {
        return fallback;
    }
    const n = Number.parseFloat(v);
    if (!Number.isFinite(n)) {
        throw new Error(`not a number: ${JSON.stringify(v)}`);
    }
    return n;
}

// ---- SVG paths -------------------------------------------------------------------------------------------------

const ARITY = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

// A path's `d` as a list of {cmd, args}: the command letter as written (lower case is relative) and its numbers. A
// command followed by more numbers than it takes repeats (`M` then pairs means `M` then `L`s). Numbers may touch
// (`M.5.5`, `1-2`) and an arc's two flags are one character each (`a1 1 0 011 1`).
export function parsePath(d) {
    const out = [];
    const n = d.length;
    let i = 0;
    const skip = () => {
        while (i < n && /[\s,]/.test(d[i])) {
            i++;
        }
    };
    const readNumber = () => {
        skip();
        NUMBER.lastIndex = i;
        const m = NUMBER.exec(d);
        if (m == null) {
            throw new Error(`bad number at ${i} in path "${d}"`);
        }
        i = NUMBER.lastIndex;
        return Number.parseFloat(m[0]);
    };
    const readFlag = () => {
        skip();
        if (d[i] !== "0" && d[i] !== "1") {
            throw new Error(`bad arc flag at ${i} in path "${d}"`);
        }
        return d[i++] === "1" ? 1 : 0;
    };
    for (;;) {
        skip();
        if (i >= n) {
            break;
        }
        const letter = d[i++];
        const up = letter.toUpperCase();
        if (!(up in ARITY)) {
            throw new Error(`unknown path command "${letter}" in path "${d}"`);
        }
        if (ARITY[up] === 0) {
            out.push({ cmd: letter, args: [] });
            continue;
        }
        let cmd = letter;
        for (let first = true; ; first = false) {
            skip();
            if (!first && (i >= n || !/[+\-.\d]/.test(d[i]))) {
                break;
            }
            const args = [];
            for (let k = 0; k < ARITY[up]; k++) {
                args.push(up === "A" && (k === 3 || k === 4) ? readFlag() : readNumber());
            }
            out.push({ cmd, args });
            // the pairs after an `M`'s first are `L`s (`m`: `l`s)
            if (up === "M") {
                cmd = letter === "M" ? "L" : "l";
            }
        }
    }
    return out;
}

const CURVE_SEGMENTS = 8;
const ARC_STEP_DEG = 15;
const SAME = 1e-6;

function cubicPoints(p0, p1, p2, p3) {
    const pts = [];
    for (let k = 1; k <= CURVE_SEGMENTS; k++) {
        const t = k / CURVE_SEGMENTS;
        const u = 1 - t;
        pts.push([
            u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
            u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
        ]);
    }
    return pts;
}

function quadPoints(p0, p1, p2) {
    const pts = [];
    for (let k = 1; k <= CURVE_SEGMENTS; k++) {
        const t = k / CURVE_SEGMENTS;
        const u = 1 - t;
        pts.push([u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0], u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1]]);
    }
    return pts;
}

// An SVG arc in endpoint form (SVG 1.1 F.6.5) as points after (x1, y1): converted to centre form, then one segment
// per ARC_STEP_DEG of sweep, at least two. The last point is the endpoint itself.
function arcPoints(x1, y1, rx, ry, rotationDeg, largeArc, sweep, x2, y2) {
    if (x1 === x2 && y1 === y2) {
        return [];
    }
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    if (rx === 0 || ry === 0) {
        return [[x2, y2]];
    }
    const phi = (rotationDeg * Math.PI) / 180;
    const cosP = Math.cos(phi);
    const sinP = Math.sin(phi);
    const dx = (x1 - x2) / 2;
    const dy = (y1 - y2) / 2;
    const x1p = cosP * dx + sinP * dy;
    const y1p = -sinP * dx + cosP * dy;
    const lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
    if (lambda > 1) {
        const s = Math.sqrt(lambda);
        rx *= s;
        ry *= s;
    }
    const num2 = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
    const den = rx * rx * y1p * y1p + ry * ry * x1p * x1p;
    let coef = Math.sqrt(Math.max(0, num2 / den));
    if (largeArc === sweep) {
        coef = -coef;
    }
    const cxp = (coef * rx * y1p) / ry;
    const cyp = (-coef * ry * x1p) / rx;
    const cx = cosP * cxp - sinP * cyp + (x1 + x2) / 2;
    const cy = sinP * cxp + cosP * cyp + (y1 + y2) / 2;
    const angle = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    const ux = (x1p - cxp) / rx;
    const uy = (y1p - cyp) / ry;
    const theta = angle(1, 0, ux, uy);
    let delta = angle(ux, uy, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
    if (!sweep && delta > 0) {
        delta -= 2 * Math.PI;
    } else if (sweep && delta < 0) {
        delta += 2 * Math.PI;
    }
    const segments = Math.max(2, Math.ceil((Math.abs(delta) * 180) / Math.PI / ARC_STEP_DEG - 1e-9));
    const pts = [];
    for (let k = 1; k < segments; k++) {
        const t = theta + (delta * k) / segments;
        pts.push([
            cosP * rx * Math.cos(t) - sinP * ry * Math.sin(t) + cx,
            sinP * rx * Math.cos(t) + cosP * ry * Math.sin(t) + cy,
        ]);
    }
    pts.push([x2, y2]);
    return pts;
}

// A path's subpaths as polylines: [{points: [[x, y], ...], closed}]. Every command, absolute and relative, is
// handled; Béziers become 8 segments, arcs one segment per 15 degrees (at least 2). `Z`, or a subpath that ends where
// it began, closes the polyline: its last point equals its first. A subpath with a single point draws nothing and is
// left out.
export function flattenPath(d) {
    const done = [];
    let sub = null;
    let x = 0;
    let y = 0;
    let startX = 0;
    let startY = 0;
    let prev = ""; // the previous command, upper case, for S and T
    let lastCtrl = null; // the previous C/S/Q/T control point, for S and T
    const finish = (closedByZ) => {
        if (sub == null) {
            return;
        }
        const pts = sub.points;
        if (pts.length >= 2) {
            const [fx, fy] = pts[0];
            const [lx, ly] = pts[pts.length - 1];
            const sameEnd = Math.abs(fx - lx) < SAME && Math.abs(fy - ly) < SAME;
            if (sameEnd) {
                pts[pts.length - 1] = [fx, fy];
            } else if (closedByZ) {
                pts.push([fx, fy]);
            }
            done.push({ points: pts, closed: closedByZ || sameEnd });
        }
        sub = null;
    };
    const begin = (px, py) => {
        finish(false);
        sub = { points: [[px, py]] };
        startX = px;
        startY = py;
    };
    const lineTo = (px, py) => {
        if (sub == null) {
            begin(x, y);
        }
        sub.points.push([px, py]);
        x = px;
        y = py;
    };
    const curveTo = (pts) => {
        if (sub == null) {
            begin(x, y);
        }
        for (const p of pts) {
            sub.points.push(p);
        }
        [x, y] = pts[pts.length - 1];
    };
    for (const { cmd, args } of parsePath(d)) {
        const rel = cmd !== cmd.toUpperCase();
        const up = cmd.toUpperCase();
        const ox = rel ? x : 0;
        const oy = rel ? y : 0;
        if (prev === "" && up !== "M") {
            throw new Error(`path must start with M: "${d}"`);
        }
        switch (up) {
            case "M":
                x = args[0] + ox;
                y = args[1] + oy;
                begin(x, y);
                lastCtrl = null;
                break;
            case "L":
                lineTo(args[0] + ox, args[1] + oy);
                lastCtrl = null;
                break;
            case "H":
                lineTo(args[0] + ox, y);
                lastCtrl = null;
                break;
            case "V":
                lineTo(x, args[0] + oy);
                lastCtrl = null;
                break;
            case "C": {
                const p1 = [args[0] + ox, args[1] + oy];
                const p2 = [args[2] + ox, args[3] + oy];
                const p3 = [args[4] + ox, args[5] + oy];
                curveTo(cubicPoints([x, y], p1, p2, p3));
                lastCtrl = p2;
                break;
            }
            case "S": {
                const p1 = prev === "C" || prev === "S" ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
                const p2 = [args[0] + ox, args[1] + oy];
                const p3 = [args[2] + ox, args[3] + oy];
                curveTo(cubicPoints([x, y], p1, p2, p3));
                lastCtrl = p2;
                break;
            }
            case "Q": {
                const p1 = [args[0] + ox, args[1] + oy];
                const p2 = [args[2] + ox, args[3] + oy];
                curveTo(quadPoints([x, y], p1, p2));
                lastCtrl = p1;
                break;
            }
            case "T": {
                const p1 = prev === "Q" || prev === "T" ? [2 * x - lastCtrl[0], 2 * y - lastCtrl[1]] : [x, y];
                const p2 = [args[0] + ox, args[1] + oy];
                curveTo(quadPoints([x, y], p1, p2));
                lastCtrl = p1;
                break;
            }
            case "A": {
                const ex = args[5] + ox;
                const ey = args[6] + oy;
                const pts = arcPoints(x, y, args[0], args[1], args[2], args[3], args[4], ex, ey);
                if (pts.length > 0) {
                    curveTo(pts);
                }
                lastCtrl = null;
                break;
            }
            case "Z":
                finish(true);
                x = startX;
                y = startY;
                lastCtrl = null;
                break;
        }
        prev = up;
    }
    finish(false);
    return done;
}

// ---- Lucide -> elements ----------------------------------------------------------------------------------------

// A line from absolute points: x, y at the first point, `points` relative to it, width/height the points' extent.
function lineElement(abs) {
    const [x0, y0] = abs[0];
    const points = abs.map(([px, py]) => [px - x0, py - y0]);
    const xs = points.map((p) => p[0]);
    const ys = points.map((p) => p[1]);
    return {
        type: "line",
        x: x0,
        y: y0,
        width: Math.max(...xs) - Math.min(...xs),
        height: Math.max(...ys) - Math.min(...ys),
        points,
    };
}

// A Lucide icon node (`__iconNode`: [[tag, attrs], ...] on a 24x24 grid) as table elements, still on that grid.
// `path` gives one `line` per subpath; `circle`/`ellipse` an `ellipse`; `rect` a `rectangle` (with `rx`, rounded);
// `line`/`polyline`/`polygon` a `line`. Any other tag throws.
export function lucideNodeToElements(node) {
    const out = [];
    for (const [tag, a] of node) {
        switch (tag) {
            case "path":
                for (const sub of flattenPath(a.d)) {
                    out.push(lineElement(sub.points));
                }
                break;
            case "circle": {
                const r = num(a.r);
                out.push({ type: "ellipse", x: num(a.cx) - r, y: num(a.cy) - r, width: 2 * r, height: 2 * r });
                break;
            }
            case "ellipse": {
                const rx = num(a.rx);
                const ry = num(a.ry);
                out.push({ type: "ellipse", x: num(a.cx) - rx, y: num(a.cy) - ry, width: 2 * rx, height: 2 * ry });
                break;
            }
            case "rect": {
                const el = { type: "rectangle", x: num(a.x), y: num(a.y), width: num(a.width), height: num(a.height) };
                if (num(a.rx) > 0 || num(a.ry) > 0) {
                    el.roundness = { type: 3 };
                }
                out.push(el);
                break;
            }
            case "line":
                out.push(
                    lineElement([
                        [num(a.x1), num(a.y1)],
                        [num(a.x2), num(a.y2)],
                    ])
                );
                break;
            case "polyline":
            case "polygon": {
                const nums = String(a.points)
                    .split(/[\s,]+/)
                    .filter((s) => s !== "")
                    .map((s) => num(s));
                if (nums.length < 4 || nums.length % 2 !== 0) {
                    throw new Error(`bad ${tag} points: ${JSON.stringify(a.points)}`);
                }
                const abs = [];
                for (let k = 0; k < nums.length; k += 2) {
                    abs.push([nums[k], nums[k + 1]]);
                }
                if (tag === "polygon") {
                    abs.push([...abs[0]]);
                }
                out.push(lineElement(abs));
                break;
            }
            default:
                throw new Error(`unsupported Lucide tag "${tag}"`);
        }
    }
    return out;
}

// The `__iconNode` of a Lucide icon from the package's ESM file. The file is read as text and the literal evaluated
// in an empty context: lucide-react has no "type": "module", so Node cannot import dist/esm/icons/*.js. An alias file
// (`export { default } from './funnel.js'`) is followed.
export function readLucideNode(name, dir = LUCIDE_DIR, depth = 0) {
    const text = readFileSync(join(dir, `${name}.js`), "utf8");
    const m = /const __iconNode = (\[[\s\S]*?\]);\r?\n/.exec(text);
    if (m != null) {
        return vm.runInNewContext(`(${m[1]})`, Object.create(null));
    }
    const alias = /export \{ default \} from '\.\/([a-z0-9-]+)\.js'/.exec(text);
    if (alias != null && depth < 3) {
        return readLucideNode(alias[1], dir, depth + 1);
    }
    throw new Error(`Lucide icon "${name}": no __iconNode in ${join(dir, `${name}.js`)}`);
}

// ---- library item -> elements ----------------------------------------------------------------------------------

const LIB_SHAPES = new Set(["rectangle", "ellipse", "diamond", "line"]);

function isTransparent(color) {
    if (color == null || color === "" || color === "transparent") {
        return true;
    }
    // #rgba / #rrggbbaa with a zero alpha
    return /^#[0-9a-f]{3}0$/i.test(color) || /^#[0-9a-f]{6}00$/i.test(color);
}

// An element that draws nothing: opacity 0, or neither a stroke nor a fill. The IT icons each carry an invisible
// circle that frames the icon; the table keeps no opacity, so it would come out as a visible ring.
function isInvisible(el) {
    return el.opacity === 0 || (isTransparent(el.strokeColor) && isTransparent(el.backgroundColor));
}

// A library item ({name, elements}) as table elements, in the item's own coordinates. `text` elements, deleted ones
// and invisible ones are dropped; only a non-transparent fill, an angle and a roundness are kept from the source. An
// item left with nothing throws, so an empty icon is never written.
export function libraryItemToElements(item) {
    const out = [];
    for (const el of item.elements) {
        if (el.isDeleted || el.type === "text") {
            continue;
        }
        if (!LIB_SHAPES.has(el.type)) {
            throw new Error(`library item "${item.name}": unsupported element type "${el.type}"`);
        }
        if (isInvisible(el)) {
            continue;
        }
        let t;
        if (el.type === "line") {
            t = lineElement(el.points.map(([px, py]) => [el.x + px, el.y + py]));
        } else {
            t = { type: el.type, x: el.x, y: el.y, width: el.width, height: el.height };
        }
        if (el.angle) {
            t.angle = el.angle;
        }
        if (el.roundness != null && el.roundness.type) {
            t.roundness = { type: el.roundness.type };
        }
        if (!isTransparent(el.backgroundColor)) {
            t.backgroundColor = el.backgroundColor;
            t.fillStyle = el.fillStyle || "solid";
        }
        out.push(t);
    }
    if (out.length === 0) {
        throw new Error(`library item "${item.name}" has no element once its text is dropped`);
    }
    return out;
}

// ---- normalization ---------------------------------------------------------------------------------------------

function rotate(px, py, cx, cy, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [(px - cx) * c - (py - cy) * s + cx, (px - cx) * s + (py - cy) * c + cy];
}

// The box an element covers, rotation included: {minX, minY, maxX, maxY}. A rotated element turns about the centre of
// its own box (a line's: of its points).
export function elementBounds(el) {
    const angle = el.angle || 0;
    let pts;
    let cx;
    let cy;
    if (el.type === "line") {
        const abs = el.points.map(([px, py]) => [el.x + px, el.y + py]);
        const xs = abs.map((p) => p[0]);
        const ys = abs.map((p) => p[1]);
        cx = (Math.min(...xs) + Math.max(...xs)) / 2;
        cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        pts = abs;
    } else {
        cx = el.x + el.width / 2;
        cy = el.y + el.height / 2;
        if (el.type === "ellipse") {
            const a = el.width / 2;
            const b = el.height / 2;
            const hx = Math.hypot(a * Math.cos(angle), b * Math.sin(angle));
            const hy = Math.hypot(a * Math.sin(angle), b * Math.cos(angle));
            return { minX: cx - hx, minY: cy - hy, maxX: cx + hx, maxY: cy + hy };
        }
        if (el.type === "diamond") {
            pts = [
                [cx, el.y],
                [el.x + el.width, cy],
                [cx, el.y + el.height],
                [el.x, cy],
            ];
        } else {
            pts = [
                [el.x, el.y],
                [el.x + el.width, el.y],
                [el.x + el.width, el.y + el.height],
                [el.x, el.y + el.height],
            ];
        }
    }
    if (angle !== 0) {
        pts = pts.map(([px, py]) => rotate(px, py, cx, cy, angle));
    }
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

// Elements fitted into the BOX x BOX square: scaled to fit the longer side, aspect ratio kept, centred, every number
// rounded to 2 decimals. A box edge is rounded as an edge (x, then x + width), so the rounded elements still lie
// inside 0..64 when the true ones do. An angle is not a coordinate and keeps 4 decimals.
export function normalizeElements(elements) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const el of elements) {
        const b = elementBounds(el);
        minX = Math.min(minX, b.minX);
        minY = Math.min(minY, b.minY);
        maxX = Math.max(maxX, b.maxX);
        maxY = Math.max(maxY, b.maxY);
    }
    const bw = maxX - minX;
    const bh = maxY - minY;
    if (!(bw > 0 || bh > 0)) {
        throw new Error("icon has no extent");
    }
    const s = BOX / Math.max(bw, bh);
    const tx = (BOX - bw * s) / 2 - minX * s;
    const ty = (BOX - bh * s) / 2 - minY * s;
    const fx = (v) => v * s + tx;
    const fy = (v) => v * s + ty;
    return elements.map((el) => {
        const out = { type: el.type };
        if (el.type === "line") {
            const abs = el.points.map(([px, py]) => [r2(fx(el.x + px)), r2(fy(el.y + py))]);
            const [x0, y0] = abs[0];
            out.x = x0;
            out.y = y0;
            const points = abs.map(([px, py]) => [r2(px - x0), r2(py - y0)]);
            const xs = points.map((p) => p[0]);
            const ys = points.map((p) => p[1]);
            out.width = r2(Math.max(...xs) - Math.min(...xs));
            out.height = r2(Math.max(...ys) - Math.min(...ys));
            out.points = points;
        } else {
            out.x = r2(fx(el.x));
            out.y = r2(fy(el.y));
            out.width = r2(r2(fx(el.x + el.width)) - out.x);
            out.height = r2(r2(fy(el.y + el.height)) - out.y);
        }
        if (el.angle) {
            out.angle = Math.round(el.angle * 10000) / 10000;
        }
        if (el.roundness != null) {
            out.roundness = { ...el.roundness };
        }
        if (el.backgroundColor != null) {
            out.backgroundColor = el.backgroundColor;
            out.fillStyle = el.fillStyle;
        }
        return out;
    });
}

// ---- the table -------------------------------------------------------------------------------------------------

// The whole table: name -> {source, elements}, from the two libraries and Lucide. Throws on a missing or ambiguous
// library item, a missing Lucide icon, a name used twice or a name that is not lowercase-hyphenated.
export function buildTable({ libDir = LIB_DIR, lucideDir = LUCIDE_DIR } = {}) {
    const table = {};
    const add = (name, source, elements) => {
        if (!NAME_RE.test(name)) {
            throw new Error(`icon name "${name}" is not lowercase and hyphenated`);
        }
        if (name in table) {
            throw new Error(`icon name "${name}" is in the table twice`);
        }
        table[name] = { source, elements };
    };
    for (const lib of LIBRARIES) {
        const items = JSON.parse(readFileSync(join(libDir, lib.file), "utf8")).libraryItems;
        for (const [itemName, name] of Object.entries(lib.names)) {
            const found = items.filter((it) => it.name === itemName);
            if (found.length !== 1) {
                throw new Error(`${lib.file}: ${found.length} items named "${itemName}", expected 1`);
            }
            add(name, lib.source, normalizeElements(libraryItemToElements(found[0])));
        }
    }
    for (const [name, lucide] of Object.entries(LUCIDE)) {
        add(name, "lucide", normalizeElements(lucideNodeToElements(readLucideNode(lucide, lucideDir))));
    }
    return Object.fromEntries(Object.keys(table).sort().map((k) => [k, table[k]]));
}

// An object as one line of JSON with its keys sorted, at every depth.
function canonical(v) {
    if (Array.isArray(v)) {
        return `[${v.map(canonical).join(",")}]`;
    }
    if (v != null && typeof v === "object") {
        return `{${Object.keys(v)
            .sort()
            .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
            .join(",")}}`;
    }
    return JSON.stringify(v);
}

// The file's text: names sorted, every key sorted, one element per line, so one changed icon is one changed block.
export function serializeTable(table) {
    const names = Object.keys(table).sort();
    const lines = ["{"];
    names.forEach((name, i) => {
        const icon = table[name];
        lines.push(`  ${JSON.stringify(name)}: {`);
        lines.push(`    "elements": [`);
        icon.elements.forEach((el, j) => {
            lines.push(`      ${canonical(el)}${j < icon.elements.length - 1 ? "," : ""}`);
        });
        lines.push("    ],");
        lines.push(`    "source": ${JSON.stringify(icon.source)}`);
        lines.push(`  }${i < names.length - 1 ? "," : ""}`);
    });
    lines.push("}");
    return `${lines.join("\n")}\n`;
}

function main() {
    const table = buildTable();
    writeFileSync(OUT_FILE, serializeTable(table));
    const bySource = {};
    for (const icon of Object.values(table)) {
        bySource[icon.source] = (bySource[icon.source] || 0) + 1;
    }
    console.log(`wrote ${Object.keys(table).length} icons to ${OUT_FILE}`, bySource);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    main();
}
