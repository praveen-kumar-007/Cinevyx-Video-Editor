import { type FxDef, GLSL_VERTEX, buildGlslFragment } from '../fx/lang';
import type { GpuBackend, Tex } from './backend';

interface GlTex extends Tex {
  texture: WebGLTexture;
  /** Present for render targets. */
  fbo: WebGLFramebuffer | null;
}

interface Program {
  program: WebGLProgram;
  m: WebGLUniformLocation | null;
  t: WebGLUniformLocation | null;
  uvm: WebGLUniformLocation | null;
  res: WebGLUniformLocation | null;
  p: WebGLUniformLocation | null;
  texA: WebGLUniformLocation | null;
  texB: WebGLUniformLocation | null;
}

export class WebGL2Backend implements GpuBackend {
  readonly kind = 'webgl2' as const;
  private readonly gl: WebGL2RenderingContext;
  private readonly vao: WebGLVertexArrayObject;
  private readonly programs = new Map<string, Program | string>();
  private readonly sources = new Map<number, GlTex>();
  private readonly targets = new Map<string, GlTex>();
  private readonly scratch = new Float32Array(4);

  constructor(readonly canvas: OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Neither WebGPU nor WebGL2 is available on this device');
    this.gl = gl;
    this.vao = gl.createVertexArray()!;
  }

  /** Compiles on first use. A failure is remembered as its error text. */
  private program(def: FxDef): Program | string {
    const cached = this.programs.get(def.id);
    if (cached) return cached;
    const { gl } = this;
    const compile = (type: number, src: string): WebGLShader | string => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (gl.getShaderParameter(sh, gl.COMPILE_STATUS)) return sh;
      const log = gl.getShaderInfoLog(sh) ?? 'compile failed';
      gl.deleteShader(sh);
      return log;
    };
    let result: Program | string;
    const vs = compile(gl.VERTEX_SHADER, GLSL_VERTEX);
    const fs = compile(gl.FRAGMENT_SHADER, buildGlslFragment(def));
    if (typeof vs === 'string' || typeof fs === 'string') {
      result = typeof vs === 'string' ? vs : (fs as string);
    } else {
      const program = gl.createProgram()!;
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        result = gl.getProgramInfoLog(program) ?? 'link failed';
      } else {
        const loc = (n: string) => gl.getUniformLocation(program, n);
        result = { program, m: loc('u_m'), t: loc('u_t'), uvm: loc('u_uvm'), res: loc('u_res'), p: loc('u_p'), texA: loc('u_texA'), texB: loc('u_texB') };
      }
    }
    this.programs.set(def.id, result);
    return result;
  }

  async check(def: FxDef): Promise<string | null> {
    const p = this.program(def);
    return typeof p === 'string' ? p.trim() : null;
  }

  beginFrame(): void {
    const { gl } = this;
    gl.bindVertexArray(this.vao);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  private makeTex(w: number, h: number, renderable: boolean): GlTex {
    const { gl } = this;
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    let fbo: WebGLFramebuffer | null = null;
    if (renderable) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return { w, h, texture, fbo };
  }

  private free(t: GlTex | undefined): void {
    if (!t) return;
    this.gl.deleteTexture(t.texture);
    if (t.fbo) this.gl.deleteFramebuffer(t.fbo);
  }

  upload(slot: number, source: VideoFrame | ImageBitmap | OffscreenCanvas, w: number, h: number): Tex {
    const { gl } = this;
    let t = this.sources.get(slot);
    if (!t || t.w !== w || t.h !== h) {
      this.free(t);
      t = this.makeTex(w, h, false);
      this.sources.set(slot, t);
    }
    gl.bindTexture(gl.TEXTURE_2D, t.texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return t;
  }

  target(name: string, w: number, h: number): Tex {
    let t = this.targets.get(name);
    if (!t || t.w !== w || t.h !== h) {
      this.free(t);
      t = this.makeTex(w, h, true);
      this.targets.set(name, t);
    }
    return t;
  }

  private bind(dest: Tex | null): void {
    const { gl } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dest ? (dest as GlTex).fbo : null);
    gl.viewport(0, 0, dest ? dest.w : this.canvas.width, dest ? dest.h : this.canvas.height);
  }

  clear(dest: Tex | null): void {
    const { gl } = this;
    this.bind(dest);
    gl.clearColor(0, 0, 0, dest ? 0 : 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  draw(def: FxDef, a: Tex, b: Tex | null, uniforms: Float32Array, dest: Tex | null, blend: boolean): void {
    const { gl } = this;
    const p = this.program(def);
    if (typeof p === 'string') return; // A broken effect draws nothing; check() reports why.
    this.bind(dest);
    gl.useProgram(p.program);
    if (blend) gl.enable(gl.BLEND);
    else gl.disable(gl.BLEND);
    gl.uniform4fv(p.m, uniforms.subarray(0, 4));
    // Targets are stored with the picture's top row first, like uploaded images, so rendering
    // into one flips clip-space y. This keeps "uv (0,0) is top-left" true everywhere.
    this.scratch.set(uniforms.subarray(4, 8));
    this.scratch[3] = dest ? -1 : 1;
    gl.uniform4fv(p.t, this.scratch);
    gl.uniform4fv(p.uvm, uniforms.subarray(8, 12));
    gl.uniform4fv(p.res, uniforms.subarray(12, 16));
    if (p.p) gl.uniform4fv(p.p, uniforms.subarray(16));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, (a as GlTex).texture);
    gl.uniform1i(p.texA, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, ((b ?? a) as GlTex).texture);
    gl.uniform1i(p.texB, 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.activeTexture(gl.TEXTURE0);
  }

  endFrame(): void {
    this.gl.bindFramebuffer(this.gl.FRAMEBUFFER, null);
    this.gl.flush();
  }

  dispose(): void {
    for (const t of [...this.sources.values(), ...this.targets.values()]) this.free(t);
    for (const p of this.programs.values()) if (typeof p !== 'string') this.gl.deleteProgram(p.program);
    this.sources.clear();
    this.targets.clear();
    this.programs.clear();
    this.gl.deleteVertexArray(this.vao);
  }
}
