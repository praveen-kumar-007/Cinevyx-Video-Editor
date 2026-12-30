import { type FxDef, UNIFORM_FLOATS, buildWgsl } from '../fx/lang';
import type { GpuBackend, Tex } from './backend';

let devicePromise: Promise<GPUDevice | null> | null = null;

/** One GPU device shared by every renderer in this worker. Null when WebGPU is unavailable. */
export function getGpuDevice(): Promise<GPUDevice | null> {
  devicePromise ??= (async () => {
    try {
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return null;
      // Ask for the largest texture the hardware has (the default is 8192), so 8K and 16K frames fit.
      const device = await adapter.requestDevice({ requiredLimits: { maxTextureDimension2D: adapter.limits.maxTextureDimension2D } });
      void device.lost.then((info) => {
        console.warn('[render] GPU device lost:', info.message);
        devicePromise = null;
      });
      return device;
    } catch {
      return null;
    }
  })();
  return devicePromise;
}

interface GpuTex extends Tex {
  texture: GPUTexture;
  view: GPUTextureView;
}

const TARGET_FORMAT: GPUTextureFormat = 'rgba8unorm';
const UNIFORM_BYTES = UNIFORM_FLOATS * 4;

export class WebGPUBackend implements GpuBackend {
  readonly kind = 'webgpu' as const;
  private readonly ctx: GPUCanvasContext;
  private readonly canvasFormat: GPUTextureFormat;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly sampler: GPUSampler;
  private readonly modules = new Map<string, GPUShaderModule>();
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private readonly sources = new Map<number, GpuTex>();
  private readonly targets = new Map<string, GpuTex>();
  private readonly uniformPool: GPUBuffer[] = [];
  private uniformIndex = 0;
  private encoder: GPUCommandEncoder | null = null;
  private canvasView: GPUTextureView | null = null;

  constructor(readonly canvas: OffscreenCanvas, private readonly device: GPUDevice) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('WebGPU canvas context unavailable');
    this.ctx = ctx;
    this.canvasFormat = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format: this.canvasFormat, alphaMode: 'opaque' });
    this.layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [this.layout] });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  }

  private module(def: FxDef): GPUShaderModule {
    let m = this.modules.get(def.id);
    if (!m) {
      m = this.device.createShaderModule({ label: def.id, code: buildWgsl(def) });
      this.modules.set(def.id, m);
    }
    return m;
  }

  async check(def: FxDef): Promise<string | null> {
    const info = await this.module(def).getCompilationInfo();
    const errors = info.messages.filter((m) => m.type === 'error');
    return errors.length ? errors.map((m) => `line ${m.lineNum}: ${m.message}`).join('; ') : null;
  }

  private pipeline(def: FxDef, format: GPUTextureFormat, blend: boolean): GPURenderPipeline {
    const key = `${def.id}|${format}|${blend ? 1 : 0}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const module = this.module(def);
      p = this.device.createRenderPipeline({
        label: key,
        layout: this.pipelineLayout,
        vertex: { module, entryPoint: 'vs' },
        fragment: {
          module,
          entryPoint: 'fs',
          targets: [
            {
              format,
              blend: blend
                ? { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } }
                : undefined,
            },
          ],
        },
        primitive: { topology: 'triangle-strip' },
      });
      this.pipelines.set(key, p);
    }
    return p;
  }

  beginFrame(): void {
    this.encoder = this.device.createCommandEncoder();
    this.uniformIndex = 0;
    this.canvasView = null;
  }

  private makeTex(w: number, h: number): GpuTex {
    const texture = this.device.createTexture({
      size: [w, h],
      format: TARGET_FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
    });
    return { w, h, texture, view: texture.createView() };
  }

  upload(slot: number, source: VideoFrame | ImageBitmap | OffscreenCanvas, w: number, h: number): Tex {
    let t = this.sources.get(slot);
    if (!t || t.w !== w || t.h !== h) {
      t?.texture.destroy();
      t = this.makeTex(w, h);
      this.sources.set(slot, t);
    }
    this.device.queue.copyExternalImageToTexture({ source }, { texture: t.texture, premultipliedAlpha: true }, [w, h]);
    return t;
  }

  target(name: string, w: number, h: number): Tex {
    let t = this.targets.get(name);
    if (!t || t.w !== w || t.h !== h) {
      t?.texture.destroy();
      t = this.makeTex(w, h);
      this.targets.set(name, t);
    }
    return t;
  }

  private destView(dest: Tex | null): GPUTextureView {
    if (dest) return (dest as GpuTex).view;
    this.canvasView ??= this.ctx.getCurrentTexture().createView();
    return this.canvasView;
  }

  clear(dest: Tex | null): void {
    const pass = this.encoder!.beginRenderPass({
      colorAttachments: [{ view: this.destView(dest), clearValue: { r: 0, g: 0, b: 0, a: dest ? 0 : 1 }, loadOp: 'clear', storeOp: 'store' }],
    });
    pass.end();
  }

  draw(def: FxDef, a: Tex, b: Tex | null, uniforms: Float32Array, dest: Tex | null, blend: boolean): void {
    let buffer = this.uniformPool[this.uniformIndex];
    if (!buffer) {
      buffer = this.device.createBuffer({ size: UNIFORM_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.uniformPool[this.uniformIndex] = buffer;
    }
    this.uniformIndex++;
    this.device.queue.writeBuffer(buffer, 0, uniforms as Float32Array<ArrayBuffer>);
    const bind = this.device.createBindGroup({
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer } },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: (a as GpuTex).view },
        { binding: 3, resource: ((b ?? a) as GpuTex).view },
      ],
    });
    const pass = this.encoder!.beginRenderPass({ colorAttachments: [{ view: this.destView(dest), loadOp: 'load', storeOp: 'store' }] });
    pass.setPipeline(this.pipeline(def, dest ? TARGET_FORMAT : this.canvasFormat, blend));
    pass.setBindGroup(0, bind);
    pass.draw(4);
    pass.end();
  }

  endFrame(): void {
    if (this.encoder) this.device.queue.submit([this.encoder.finish()]);
    this.encoder = null;
    this.canvasView = null;
  }

  dispose(): void {
    for (const t of [...this.sources.values(), ...this.targets.values()]) t.texture.destroy();
    for (const b of this.uniformPool) b.destroy();
    this.sources.clear();
    this.targets.clear();
    this.uniformPool.length = 0;
    this.ctx.unconfigure();
  }
}
