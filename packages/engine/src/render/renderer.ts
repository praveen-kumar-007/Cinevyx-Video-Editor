import { WebGL2Renderer } from './webgl2';
import { WebGPURenderer, getGpuDevice } from './webgpu';

export type RendererBackend = 'webgpu' | 'webgl2';
export type Rotation = 0 | 90 | 180 | 270;

export interface LayerDraw {
  source: VideoFrame | ImageBitmap | OffscreenCanvas;
  /** Size of the source as stored (before rotation). */
  width: number;
  height: number;
  /** Clockwise rotation needed to display the source upright. */
  rotation: Rotation;
  opacity: number;
}

export interface Renderer {
  readonly backend: RendererBackend;
  readonly canvas: OffscreenCanvas;
  resize(width: number, height: number): void;
  /** Clears to black and draws the layers bottom to top, each fitted inside the canvas. */
  render(layers: readonly LayerDraw[]): void;
  dispose(): void;
}

/** Clip-space rectangle and UV rotation that fit a rotated source inside the canvas ("contain"). */
export function layerUniforms(layer: LayerDraw, canvasW: number, canvasH: number): { rect: [number, number, number, number]; uvm: [number, number, number, number] } {
  const swap = layer.rotation === 90 || layer.rotation === 270;
  const dispW = swap ? layer.height : layer.width;
  const dispH = swap ? layer.width : layer.height;
  const scale = Math.min(canvasW / dispW, canvasH / dispH);
  const hw = (dispW * scale) / canvasW;
  const hh = (dispH * scale) / canvasH;
  // UV = R(-rotation) applied to the centred, y-down quad coordinate.
  const uvm: Record<Rotation, [number, number, number, number]> = {
    0: [1, 0, 0, 1],
    90: [0, 1, -1, 0],
    180: [-1, 0, 0, -1],
    270: [0, -1, 1, 0],
  };
  return { rect: [0, 0, hw, hh], uvm: uvm[layer.rotation] };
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
