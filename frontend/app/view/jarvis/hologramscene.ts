// Copyright 2026, Command Line Inc.
// SPDX-License-Identifier: Apache-2.0
//
// The hologram's pixels: the HUD (hologramhud.ts's form, the kaeltran16 fork's avatar), packed onto the GPU and bloomed.
// What shows and when is hologrammodel.ts's. Loaded lazily by hologramview.tsx, so three.js costs nothing while Jarvis
// is Sprout.

import {
    AdditiveBlending,
    BufferAttribute,
    BufferGeometry,
    Color,
    DoubleSide,
    Group,
    Mesh,
    MeshBasicMaterial,
    PerspectiveCamera,
    Scene,
    SRGBColorSpace,
    Vector2,
    WebGLRenderer,
    type InterleavedBuffer,
    type InterleavedBufferAttribute,
    type Material,
    type Object3D,
} from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import {
    breathFromPhase,
    buildHudScene,
    growCapacity,
    HUD_MOTION_START,
    HUD_PARTS,
    hudColours,
    hudFillTriangles,
    hudOrbit,
    packHudFills,
    packHudLines,
    stepHudMotion,
    STROKE_WIDTHS,
    STUDY_PX,
    utteranceEnvelope,
    type HudColours,
    type HudMotion,
    type HudPart,
    type Rgb,
} from "./hologramhud";
import { assembleReveal } from "./hologrammodel";

// The bloom runs on display values, after OutputPass, as the fork's avatar does: in linear light its tail is lifted by
// the sRGB encode that follows, and every lit stroke wore a wide haze. The fork's numbers: only the lit core ring, the
// front arcs, the blades and the asking marker pass 0.4.
const BLOOM = 0.35;
const BLOOM_THRESHOLD = 0.4;

// past 1.5 the bloom's targets cost more than the softness they buy at this size (the study's cap)
const MAX_DPR = 1.5;

// The camera, and how far it sees either side of the centre on the plane z = 0. The HUD comes as a flat [-1,1] box
// facing the camera, so scaling it to this half-width lands each stroke where an orthographic camera would.
const CAMERA_Z = 6.3;
const CAMERA_FOV = 36;
const HALF_VIEW = CAMERA_Z * Math.tan(((CAMERA_FOV / 2) * Math.PI) / 180);

// Bloom replaces alpha; this hands it back from the light (the study's formula), so the glow has no rectangular edge on
// the app behind. It runs last, on display values (OutputPass and the bloom are behind it), and writes premultiplied colour into a
// premultiplied canvas. The study's straight-alpha canvas (premultipliedAlpha: false) looks right in Chromium, but
// WKWebView's live compositor shows its colour unweighted wherever alpha is above zero: the faint bloom haze, at
// near-zero alpha, came out as a solid milky disc in the installed app (a WKWebView snapshot does not show it; a
// screencapture of the window does). Premultiplied needs no conversion in either engine. The light cut drops that
// haze, which on the app's lighter backgrounds than the study's near-black read as a square, and the round fade keeps
// any rest of it off the square's edge.
const alphaFromLight = {
    uniforms: { tDiffuse: { value: null } },
    vertexShader: `varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        float linear(float v) { return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
        void main() {
            vec3 shown = min(texture2D(tDiffuse, vUv).rgb, vec3(1.0));
            float light = linear(max(max(shown.r, shown.g), shown.b));
            float edge = 1.0 - smoothstep(0.4, 0.49, distance(vUv, vec2(0.5)));
            float a = clamp((light - 0.008) / 0.992, 0.0, 1.0) * smoothstep(0.02, 0.06, light) * edge;
            gl_FragColor = vec4(shown * a, a);
        }`,
};

export interface HologramColours {
    blue: Color;
    // the asking marker's (hologramhud MARKER_BEARING)
    asking: Color;
}

// Read from the live custom properties, so a theme's own connection colours carry through. The HUD's lit tone is its
// blue lightened (hologramhud hudColours), not a token of its own: a near-white token there is what made the old core
// blow out.
export function readHologramColours(read: (name: string) => string): HologramColours {
    const token = (name: string, fallback: string) => new Color(read(`--color-${name}`) || fallback);
    return {
        blue: token("conn-1", "#53b4ea"),
        asking: token("asking", "#e6b450"),
    };
}

/** What the HUD reads from the pose each frame. */
export interface HudFrame {
    // 0..1 load (hologramhud activityLevel): the breath quickens and pulses run in along the struts
    activity: number;
    // a bubble is up: the form turns square-on and sweeps as it comes up
    speaking: boolean;
    quiet: boolean;
    // reduced motion
    still: boolean;
    // 0..1, already eased: an agent asks you something (hologrammodel easeMix)
    attention: number;
}

// --- the HUD: hologramhud.ts's strokes and fills, rebuilt each frame into buffers that live across frames ---

interface LineBatch {
    material: LineMaterial;
    lines: LineSegments2;
    geometry: LineSegmentsGeometry;
    // segments the geometry's buffers hold
    capacity: number;
    width: number;
}

function lineGeometry(capacity: number): LineSegmentsGeometry {
    const geometry = new LineSegmentsGeometry();
    geometry.setPositions(new Float32Array(capacity * 6));
    geometry.setColors(new Float32Array(capacity * 6));
    return geometry;
}

function fillGeometry(triangles: number): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(triangles * 9), 3));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(triangles * 9), 3));
    return geometry;
}

// LineSegmentsGeometry keeps a segment's start and end in one interleaved buffer
function interleaved(geometry: LineSegmentsGeometry, name: string): InterleavedBuffer {
    return (geometry.getAttribute(name) as InterleavedBufferAttribute).data;
}

// uploads only the floats this frame wrote, not the buffer's whole capacity
function upload(buffer: InterleavedBuffer | BufferAttribute, floats: number): void {
    buffer.clearUpdateRanges();
    buffer.addUpdateRange(0, floats);
    buffer.needsUpdate = true;
}

class HudLayer {
    readonly group = new Group();
    private batches: LineBatch[];
    private fillCapacity = growCapacity(0, 0);
    private fillGeometry = fillGeometry(this.fillCapacity);
    private fillMaterial: MeshBasicMaterial;
    private fillMesh: Mesh;
    private colours: HudColours;
    private motion: HudMotion = HUD_MOTION_START;
    private lastNow: number | null = null;

    // `scale`: the size against the study's 132 px, so a smaller hologram draws thinner strokes rather than the same
    // pixels packed into less room
    constructor(
        private sizePx: number,
        dpr: number,
        colours: HologramColours,
        private assemble: boolean
    ) {
        const scale = sizePx / STUDY_PX;
        const display = (c: Color): Rgb => {
            const srgb = c.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace);
            return [srgb.r, srgb.g, srgb.b];
        };
        this.colours = hudColours(display(colours.blue), display(colours.asking));
        // one batch per stroke weight: a fat line's width is a material uniform
        this.batches = STROKE_WIDTHS.map((width) => {
            const material = new LineMaterial({
                vertexColors: true,
                // pixels, not world units; the resolution is the drawing buffer's, hence the dpr
                worldUnits: false,
                linewidth: width * scale * dpr,
                transparent: true,
                blending: AdditiveBlending,
                // additive summing is order-independent, so depth would only drop overlaps
                depthTest: false,
                depthWrite: false,
            });
            const capacity = growCapacity(0, 0);
            const geometry = lineGeometry(capacity);
            const lines = new LineSegments2(geometry, material);
            // rebuilt every frame inside the camera's box: culling could only drop it on stale bounds
            lines.frustumCulled = false;
            this.group.add(lines);
            return { material, lines, geometry, capacity, width };
        });
        this.fillMaterial = new MeshBasicMaterial({
            vertexColors: true,
            transparent: true,
            blending: AdditiveBlending,
            depthTest: false,
            depthWrite: false,
            // a quad tipped past edge-on winds the other way
            side: DoubleSide,
        });
        this.fillMesh = new Mesh(this.fillGeometry, this.fillMaterial);
        this.fillMesh.frustumCulled = false;
        // the fills are what the strokes sit on
        this.fillMesh.renderOrder = -1;
        this.group.add(this.fillMesh);
    }

    update(t: number, frame: HudFrame): void {
        const now = t * 1000;
        const dt = this.lastNow == null ? 0 : now - this.lastNow;
        this.lastNow = now;
        this.motion = stepHudMotion(this.motion, now, dt, frame.activity, frame.speaking);
        const orbit = hudOrbit(now);
        let reveal: Partial<Record<HudPart, number>> | undefined;
        if (this.assemble) {
            reveal = {};
            HUD_PARTS.forEach((part, i) => (reveal![part] = assembleReveal(t, i)));
        }
        const scene = buildHudScene({
            size: this.sizePx,
            now,
            yaw: orbit.yaw,
            pitch: orbit.pitch,
            breath: breathFromPhase(this.motion.breathPhase),
            utterance: utteranceEnvelope(now, this.motion.spokeAt),
            quiet: frame.quiet,
            still: frame.still,
            activity: frame.activity,
            pulseClock: this.motion.pulseClock,
            attention: frame.attention,
            reveal,
        });

        for (const batch of this.batches) {
            const slice = scene.segments.filter((s) => s.width === batch.width);
            batch.lines.visible = slice.length > 0;
            if (slice.length === 0) {
                continue;
            }
            const capacity = growCapacity(slice.length, batch.capacity);
            if (capacity !== batch.capacity) {
                const next = lineGeometry(capacity);
                batch.geometry.dispose();
                batch.geometry = next;
                batch.lines.geometry = next;
                batch.capacity = capacity;
            }
            const positions = interleaved(batch.geometry, "instanceStart");
            const colors = interleaved(batch.geometry, "instanceColorStart");
            const count = packHudLines(
                slice,
                this.sizePx,
                this.colours,
                positions.array as Float32Array,
                colors.array as Float32Array
            );
            upload(positions, count * 6);
            upload(colors, count * 6);
            batch.geometry.instanceCount = count;
        }

        const triangles = hudFillTriangles(scene.fills);
        this.fillMesh.visible = triangles > 0;
        if (triangles > 0) {
            const capacity = growCapacity(triangles, this.fillCapacity);
            if (capacity !== this.fillCapacity) {
                const next = fillGeometry(capacity);
                this.fillGeometry.dispose();
                this.fillGeometry = next;
                this.fillMesh.geometry = next;
                this.fillCapacity = capacity;
            }
            const positions = this.fillGeometry.getAttribute("position") as BufferAttribute;
            const colors = this.fillGeometry.getAttribute("color") as BufferAttribute;
            packHudFills(
                scene.fills,
                this.sizePx,
                this.colours,
                positions.array as Float32Array,
                colors.array as Float32Array
            );
            upload(positions, triangles * 9);
            upload(colors, triangles * 9);
            this.fillGeometry.setDrawRange(0, triangles * 3);
        }
    }
}

export class HologramScene {
    private constructor(
        private canvas: HTMLCanvasElement | OffscreenCanvas,
        private renderer: WebGLRenderer,
        private composer: EffectComposer,
        private scene: Scene,
        private hud: HudLayer,
        private onLost: (ev: Event) => void
    ) {}

    /** null when the GL context cannot be had: the caller shows Sprout instead of a blank corner. `assemble` builds the
     * HUD layer by layer from the scene's first frame (the startup loader) instead of showing it whole. `devicePixelRatio`
     * is the page's, for a caller with no window to read it from (hologramloader.worker.ts, on an OffscreenCanvas). */
    static create(
        canvas: HTMLCanvasElement | OffscreenCanvas,
        sizePx: number,
        colours: HologramColours,
        onLost: () => void,
        assemble = false,
        devicePixelRatio: number = globalThis.devicePixelRatio
    ): HologramScene | null {
        let renderer: WebGLRenderer;
        try {
            renderer = new WebGLRenderer({
                canvas,
                antialias: true,
                alpha: true,
                // premultiplied: alphaFromLight writes it, and WKWebView composites a straight-alpha canvas wrongly
                premultipliedAlpha: true,
                powerPreference: "low-power",
            });
        } catch {
            return null;
        }
        const dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
        renderer.setPixelRatio(dpr);
        renderer.setSize(sizePx, sizePx, false);
        const scene = new Scene();
        const camera = new PerspectiveCamera(CAMERA_FOV, 1, 0.1, 50);
        camera.position.z = CAMERA_Z;
        const composer = new EffectComposer(renderer);
        composer.setPixelRatio(dpr);
        composer.setSize(sizePx, sizePx);
        composer.addPass(new RenderPass(scene, camera));
        composer.addPass(new OutputPass());
        const bloom = new UnrealBloomPass(new Vector2(sizePx, sizePx), BLOOM, 0.2, BLOOM_THRESHOLD);
        composer.addPass(bloom);
        composer.addPass(new ShaderPass(alphaFromLight));
        const hud = new HudLayer(sizePx, dpr, colours, assemble);
        // the HUD comes as a flat [-1,1] box facing the camera
        hud.group.scale.setScalar(HALF_VIEW);
        scene.add(hud.group);
        const lost = (ev: Event) => {
            ev.preventDefault();
            onLost();
        };
        canvas.addEventListener("webglcontextlost", lost);
        return new HologramScene(canvas, renderer, composer, scene, hud, lost);
    }

    /** t in seconds on the scene's clock. */
    draw(t: number, frame: HudFrame): void {
        this.hud.update(t, frame);
        this.composer.render();
        // Past its ~16 live contexts Chromium loses the one with the oldest flush id (GetLastFlushIdCHROMIUM), and a
        // frame handed to the compositor does not move it: drawing at 15 fps all day, the hologram still read as the
        // oldest and was the one lost, never an idle terminal. An explicit flush keeps it the newest. Non-blocking.
        this.renderer.getContext().flush();
    }

    dispose(): void {
        this.canvas.removeEventListener("webglcontextlost", this.onLost);
        this.scene.traverse((object) => {
            const o = object as Object3D & { geometry?: { dispose(): void }; material?: Material | Material[] };
            o.geometry?.dispose();
            const materials = Array.isArray(o.material) ? o.material : o.material != null ? [o.material] : [];
            materials.forEach((m) => m.dispose());
        });
        this.composer.passes.forEach((pass) => pass.dispose?.());
        this.composer.dispose();
        // three's dispose() keeps the context live, one of Chromium's ~16, until a garbage collection: a resize, a
        // Full/Float switch or a retry after a loss would leave the old one behind, pushing toward the cap whose
        // overflow costs the hologram its own
        this.renderer.forceContextLoss();
        this.renderer.dispose();
    }
}
