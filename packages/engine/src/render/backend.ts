import type { FxDef } from '../fx/lang';

export type RendererBackend = 'webgpu' | 'webgl2';

/** A texture owned by the back end: an uploaded source or a render target. */
export interface Tex {
  readonly w: number;
  readonly h: number;
}

/**
 * The small set of GPU operations the render graph needs. WebGPU and WebGL2 each implement
 * it; everything above this line (layers, effect chains, transitions) is written once.
 */
export interface GpuBackend {
  readonly kind: RendererBackend;
  readonly canvas: OffscreenCanvas;
  /** Compiles the effect if needed and reports a compile error as text, or null when it is fine. */
  check(def: FxDef): Promise<string | null>;
  beginFrame(): void;
  /** Uploads a picture into the texture kept for `slot` and returns it. Alpha is premultiplied on upload. */
  upload(slot: number, source: VideoFrame | ImageBitmap | OffscreenCanvas, w: number, h: number): Tex;
  /** A render target with this name and size (created or resized on demand, kept between frames). */
  target(name: string, w: number, h: number): Tex;
  clear(dest: Tex | null): void;
  /**
   * Draws a quad with `def`'s shader. `uniforms` holds UNIFORM_FLOATS floats. `dest` null means
   * the canvas. With `blend`, the result is laid over what is there (premultiplied "over").
   */
  draw(def: FxDef, a: Tex, b: Tex | null, uniforms: Float32Array, dest: Tex | null, blend: boolean): void;
  endFrame(): void;
  dispose(): void;
}
