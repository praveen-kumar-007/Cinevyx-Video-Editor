import { type FxDef, UNIFORM_FLOATS } from '../fx/lang';
import { BLEND_INDEX, INTERNAL_BLEND, INTERNAL_LAYER, INTERNAL_MIX, packParams } from '../fx/registry';
import type { GpuBackend, RendererBackend, Tex } from './backend';
import { WebGL2Backend } from './webgl2';
import { WebGPUBackend, getGpuDevice } from './webgpu';

export type { RendererBackend } from './backend';
export type Rotation = 0 | 90 | 180 | 270;

/** Where a layer sits on the canvas, in units that do not depend on the render resolution. */
export interface Placement {
  /** Centre, as a fraction of the canvas (0.5, 0.5 is the middle). */
  cx: number;
  cy: number;
  /** Size, as a fraction of canvas width and height. */
  w: number;
  h: number;
  /** Degrees, clockwise. */
  rotation: number;
}

/** One effect to run, with its settings already evaluated for this frame. */
export interface FxPass {
  def: FxDef;
  params: Float32Array;
}

export interface LayerDraw {
  source: VideoFrame | ImageBitmap | OffscreenCanvas;
  /** Size of the source as stored (before rotation). */
  width: number;
  height: number;
  /** Clockwise rotation needed to display the source upright. */
  rotation: Rotation;
  place: Placement;
  opacity: number;
  effects: FxPass[];
  /** Blend mode name; absent or 'normal' for plain layering. */
  blend?: string;
}

/** Effects applied to everything drawn so far (an adjustment clip). */
export interface AdjustDraw {
  adjust: FxPass[];
  /** 0 leaves the picture untouched, 1 applies the effects fully. */
  strength: number;
}

/** Two layers of one track blended by a transition shader. Either side may be missing (transparent). */
export interface TransitionDraw {
  transition: FxPass;
  /** 0 at the start of the transition, 1 at the end. */
  progress: number;
  a: LayerDraw | null;
  b: LayerDraw | null;
}

export type DrawItem = LayerDraw | TransitionDraw | AdjustDraw;

/** Placement that fits a picture of the given displayed size inside the canvas, then applies the clip's transform. */
export function fitPlacement(displayW: number, displayH: number, canvasW: number, canvasH: number, tr: { x: number; y: number; scale: number; rotation: number }): Placement {
  const s = Math.min(canvasW / displayW, canvasH / displayH) * tr.scale;
  return { cx: 0.5 + tr.x, cy: 0.5 + tr.y, w: (displayW * s) / canvasW, h: (displayH * s) / canvasH, rotation: tr.rotation };
}

const UVM: Record<Rotation, [number, number, number, number]> = {
  0: [1, 0, 0, 1],
  90: [0, 1, -1, 0],
  180: [-1, 0, 0, -1],
  270: [0, -1, 1, 0],
};

const FULL: Placement = { cx: 0.5, cy: 0.5, w: 1, h: 1, rotation: 0 };

/**
 * The render graph. Preview and export both draw through this class, on whichever back end the
 * device has, so the picture is the same everywhere.
 *
 * Per frame: each layer's source is uploaded, run through its effect chain at working
 * resolution, and laid onto an accumulation target with its transform; transitions render
 * their two sides to full-canvas targets and blend them; the result is copied to the canvas.
 */
export class Renderer {
  private readonly u = new Float32Array(UNIFORM_FLOATS);
  private slot = 0;

  constructor(private readonly gpu: GpuBackend) {}

  get backend(): RendererBackend {
    return this.gpu.kind;
  }

  get canvas(): OffscreenCanvas {
    return this.gpu.canvas;
  }

  resize(width: number, height: number): void {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  /** Compile check for one effect on this back end: null if fine, otherwise the compiler's message. */
  check(def: FxDef): Promise<string | null> {
    return this.gpu.check(def);
  }

  private uniforms(place: Placement, opacity: number, rotation: Rotation, resW: number, resH: number, time: number, progress: number, params: Float32Array | null): Float32Array {
    const u = this.u;
    const rad = (place.rotation * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const aspect = this.canvas.width / this.canvas.height;
    // Unit quad -> rotated rectangle in pixels (y down) -> clip space (y up).
    u[0] = place.w * cos;
    u[1] = -place.w * sin * aspect;
    u[2] = (place.h * sin) / aspect;
    u[3] = place.h * cos;
    u[4] = (place.cx - 0.5) * 2;
    u[5] = -(place.cy - 0.5) * 2;
    u[6] = opacity;
    u[7] = 1;
    u.set(UVM[rotation], 8);
    u[12] = resW;
    u[13] = resH;
    u[14] = time;
    u[15] = progress;
    if (params) u.set(params, 16);
    else u.fill(0, 16);
    return u;
  }

  /** Uploads a layer and runs its effects. Returns the texture to composite and the rotation still to apply. */
  private process(layer: LayerDraw, time: number): { tex: Tex; rotation: Rotation } {
    const slot = this.slot++;
    let tex = this.gpu.upload(slot, layer.source, layer.width, layer.height);
    if (layer.effects.length === 0) return { tex, rotation: layer.rotation };
    const sideways = layer.rotation === 90 || layer.rotation === 270;
    const dw = sideways ? layer.height : layer.width;
    const dh = sideways ? layer.width : layer.height;
    // Work at the size the layer is shown at, never above the source's own resolution.
    const k = Math.min(1, Math.max((layer.place.w * this.canvas.width) / dw, (layer.place.h * this.canvas.height) / dh));
    const ww = Math.max(16, Math.round(dw * k));
    const wh = Math.max(16, Math.round(dh * k));
    let rotation = layer.rotation;
    layer.effects.forEach((pass, i) => {
      const dst = this.gpu.target(`fx${slot}-${i % 2}`, ww, wh);
      // The first pass also turns a sideways source upright.
      this.gpu.draw(pass.def, tex, null, this.uniforms(FULL, 1, rotation, ww, wh, time, 0, pass.params), dst, false);
      tex = dst;
      rotation = 0;
    });
    return { tex, rotation };
  }

  private drawLayer(layer: LayerDraw, dest: Tex, time: number): void {
    const { tex, rotation } = this.process(layer, time);
    this.gpu.draw(INTERNAL_LAYER, tex, null, this.uniforms(layer.place, layer.opacity, rotation, dest.w, dest.h, time, 0, null), dest, true);
  }

  /** Clears to black and draws the items bottom to top. `time` is the timeline time in seconds (for animated effects). */
  render(items: readonly DrawItem[], time = 0): void {
    const { gpu } = this;
    const cw = this.canvas.width;
    const ch = this.canvas.height;
    this.slot = 0;
    gpu.beginFrame();
    // The picture is built up in one of two full-size targets; passes that must read what is
    // already there (blend modes, adjustment clips) write into the other and the two swap.
    let acc = gpu.target('acc-0', cw, ch);
    let spare = gpu.target('acc-1', cw, ch);
    const swap = () => {
      const t = acc;
      acc = spare;
      spare = t;
    };
    const full = (params: Float32Array | null) => this.uniforms(FULL, 1, 0, cw, ch, time, 0, params);
    gpu.clear(acc);
    for (const item of items) {
      if ('adjust' in item) {
        if (item.adjust.length === 0 || item.strength <= 0) continue;
        let cur = acc;
        item.adjust.forEach((pass, i) => {
          const dst = gpu.target(`adj-${i % 2}`, cw, ch);
          gpu.draw(pass.def, cur, null, full(pass.params), dst, false);
          cur = dst;
        });
        gpu.draw(INTERNAL_MIX, acc, cur, full(packParams(INTERNAL_MIX, { amount: { v: Math.min(1, item.strength) } })), spare, false);
        swap();
      } else if (!('transition' in item) && item.blend && item.blend !== 'normal' && BLEND_INDEX[item.blend] !== undefined) {
        const lay = gpu.target('blend-layer', cw, ch);
        gpu.clear(lay);
        this.drawLayer({ ...item, opacity: 1 }, lay, time);
        gpu.draw(INTERNAL_BLEND, acc, lay, full(packParams(INTERNAL_BLEND, { mode: { v: BLEND_INDEX[item.blend]! }, amount: { v: item.opacity } })), spare, false);
        swap();
      } else if ('transition' in item) {
        const ta = gpu.target('tr-a', cw, ch);
        const tb = gpu.target('tr-b', cw, ch);
        gpu.clear(ta);
        gpu.clear(tb);
        if (item.a) this.drawLayer(item.a, ta, time);
        if (item.b) this.drawLayer(item.b, tb, time);
        gpu.draw(item.transition.def, ta, tb, this.uniforms(FULL, 1, 0, cw, ch, time, item.progress, item.transition.params), acc, true);
      } else {
        this.drawLayer(item, acc, time);
      }
    }
    gpu.clear(null);
    gpu.draw(INTERNAL_LAYER, acc, null, this.uniforms(FULL, 1, 0, cw, ch, time, 0, null), null, false);
    gpu.endFrame();
  }

  dispose(): void {
    this.gpu.dispose();
  }
}

/**
 * Creates a renderer on the canvas. Tries WebGPU first unless `prefer` says otherwise, then
 * falls back to WebGL2. Throws only if neither works.
 */
export async function createRenderer(canvas: OffscreenCanvas, prefer?: RendererBackend): Promise<Renderer> {
  if (prefer !== 'webgl2') {
    const device = await getGpuDevice();
    if (device) {
      try {
        return new Renderer(new WebGPUBackend(canvas, device));
      } catch (err) {
        console.warn('[render] WebGPU setup failed, falling back to WebGL2:', err);
      }
    }
  }
  return new Renderer(new WebGL2Backend(canvas));
}
