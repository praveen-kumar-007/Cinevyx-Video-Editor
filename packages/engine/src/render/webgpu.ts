import type { LayerDraw, Renderer } from './renderer';
import { layerUniforms } from './renderer';
import { LAYER_WGSL } from './shaders';

let devicePromise: Promise<GPUDevice | null> | null = null;

/** One GPU device shared by every renderer in this worker. Null when WebGPU is unavailable. */
export function getGpuDevice(): Promise<GPUDevice | null> {
  devicePromise ??= (async () => {
    try {
      const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
      if (!adapter) return null;
      const device = await adapter.requestDevice();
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

interface LayerSlot {
  texture: GPUTexture | null;
  uniform: GPUBuffer;
  bindGroup: GPUBindGroup | null;
  w: number;
  h: number;
}

export class WebGPURenderer implements Renderer {
  readonly backend = 'webgpu' as const;
  private readonly ctx: GPUCanvasContext;
  private readonly format: GPUTextureFormat;
  private readonly pipeline: GPURenderPipeline;
  private readonly sampler: GPUSampler;
  private readonly slots: LayerSlot[] = [];

  constructor(readonly canvas: OffscreenCanvas, private readonly device: GPUDevice) {
    const ctx = canvas.getContext('webgpu');
    if (!ctx) throw new Error('WebGPU canvas context unavailable');
    this.ctx = ctx;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    ctx.configure({ device, format: this.format, alphaMode: 'opaque' });
    const module = device.createShaderModule({ code: LAYER_WGSL });
    this.pipeline = device.createRenderPipeline({
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: {
        module,
        entryPoint: 'fs',
        targets: [
          {
            format: this.format,
            blend: {
              color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            },
          },
        ],
      },
      primitive: { topology: 'triangle-strip' },
    });
    this.sampler = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  }

  resize(width: number, height: number): void {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  private slot(i: number): LayerSlot {
    let s = this.slots[i];
    if (!s) {
      s = {
        texture: null,
        uniform: this.device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
        bindGroup: null,
        w: 0,
        h: 0,
      };
      this.slots[i] = s;
    }
    return s;
  }

  render(layers: readonly LayerDraw[]): void {
    const { device } = this;
    layers.forEach((layer, i) => {
      const s = this.slot(i);
      if (!s.texture || s.w !== layer.width || s.h !== layer.height) {
        s.texture?.destroy();
        s.texture = device.createTexture({
          size: [layer.width, layer.height],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        });
        s.w = layer.width;
        s.h = layer.height;
        s.bindGroup = device.createBindGroup({
          layout: this.pipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: s.uniform } },
            { binding: 1, resource: this.sampler },
            { binding: 2, resource: s.texture.createView() },
          ],
        });
      }
      device.queue.copyExternalImageToTexture({ source: layer.source }, { texture: s.texture }, [layer.width, layer.height]);
      const u = layerUniforms(layer, this.canvas.width, this.canvas.height);
      device.queue.writeBuffer(s.uniform, 0, new Float32Array([...u.rect, ...u.uvm, layer.opacity, 0, 0, 0]));
    });

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: this.ctx.getCurrentTexture().createView(), clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' },
      ],
    });
    pass.setPipeline(this.pipeline);
    layers.forEach((_, i) => {
      pass.setBindGroup(0, this.slots[i]!.bindGroup!);
      pass.draw(4);
    });
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    for (const s of this.slots) {
      s.texture?.destroy();
      s.uniform.destroy();
    }
    this.slots.length = 0;
    this.ctx.unconfigure();
  }
}
