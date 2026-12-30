import { WebGL2Renderer } from './webgl2';
import { WebGPURenderer, getGpuDevice } from './webgpu';

export type RendererBackend = 'webgpu' | 'webgl2';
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

export interface LayerDraw {
  source: VideoFrame | ImageBitmap | OffscreenCanvas;
  /** Size of the source as stored (before rotation). */
  width: number;
  height: number;
  /** Clockwise rotation needed to display the source upright. */
  rotation: Rotation;
  place: Placement;
  opacity: number;
}

/** Placement that fits a picture of the given displayed size inside the canvas, then applies the clip's transform. */
export function fitPlacement(displayW: number, displayH: number, canvasW: number, canvasH: number, tr: { x: number; y: number; scale: number; rotation: number }): Placement {
  const s = Math.min(canvasW / displayW, canvasH / displayH) * tr.scale;
  return { cx: 0.5 + tr.x, cy: 0.5 + tr.y, w: (displayW * s) / canvasW, h: (displayH * s) / canvasH, rotation: tr.rotation };
}

export interface Renderer {
  readonly backend: RendererBackend;
  readonly canvas: OffscreenCanvas;
  resize(width: number, height: number): void;
  /** Clears to black and draws the layers bottom to top. */
  render(layers: readonly LayerDraw[]): void;
  dispose(): void;
}

const UVM: Record<Rotation, [number, number, number, number]> = {
  0: [1, 0, 0, 1],
  90: [0, 1, -1, 0],
  180: [-1, 0, 0, -1],
  270: [0, -1, 1, 0],
};

/** The twelve floats the layer shader needs: matrix, translation + opacity, UV rotation. */
export function layerUniforms(layer: LayerDraw, canvasW: number, canvasH: number): Float32Array {
  const { cx, cy, w, h, rotation } = layer.place;
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const aspect = canvasW / canvasH;
  // Unit quad -> rotated rectangle in pixels (y down) -> clip space (y up).
  const m = [w * cos, -w * sin * aspect, (h * sin) / aspect, h * cos];
  return new Float32Array([...m, (cx - 0.5) * 2, -(cy - 0.5) * 2, layer.opacity, 0, ...UVM[layer.rotation]]);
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
        return new WebGPURenderer(canvas, device);
      } catch (err) {
        console.warn('[render] WebGPU setup failed, falling back to WebGL2:', err);
      }
    }
  }
  return new WebGL2Renderer(canvas);
}
