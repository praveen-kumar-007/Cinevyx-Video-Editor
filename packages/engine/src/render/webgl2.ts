import type { LayerDraw, Renderer } from './renderer';
import { layerUniforms } from './renderer';
import { LAYER_GLSL_FS, LAYER_GLSL_VS } from './shaders';

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(`Shader compile failed: ${gl.getShaderInfoLog(sh)}`);
  return sh;
}

export class WebGL2Renderer implements Renderer {
  readonly backend = 'webgl2' as const;
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly vao: WebGLVertexArrayObject;
  private readonly textures: WebGLTexture[] = [];
  private readonly loc: { m: WebGLUniformLocation; t: WebGLUniformLocation; uvm: WebGLUniformLocation; tex: WebGLUniformLocation };

  constructor(readonly canvas: OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, premultipliedAlpha: true, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Neither WebGPU nor WebGL2 is available on this device');
    this.gl = gl;
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, LAYER_GLSL_VS));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, LAYER_GLSL_FS));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Shader link failed: ${gl.getProgramInfoLog(program)}`);
    this.program = program;
    this.vao = gl.createVertexArray()!;
    this.loc = {
      m: gl.getUniformLocation(program, 'u_m')!,
      t: gl.getUniformLocation(program, 'u_t')!,
      uvm: gl.getUniformLocation(program, 'u_uvm')!,
      tex: gl.getUniformLocation(program, 'u_tex')!,
    };
  }

  resize(width: number, height: number): void {
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
  }

  render(layers: readonly LayerDraw[]): void {
    const { gl } = this;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.loc.tex, 0);
    layers.forEach((layer, i) => {
      let tex = this.textures[i];
      if (!tex) {
        tex = gl.createTexture()!;
        this.textures[i] = tex;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      } else {
        gl.bindTexture(gl.TEXTURE_2D, tex);
      }
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer.source);
      const u = layerUniforms(layer, this.canvas.width, this.canvas.height);
      gl.uniform4fv(this.loc.m, u.subarray(0, 4));
      gl.uniform4fv(this.loc.t, u.subarray(4, 8));
      gl.uniform4fv(this.loc.uvm, u.subarray(8, 12));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    });
    gl.flush();
  }

  dispose(): void {
    for (const t of this.textures) this.gl.deleteTexture(t);
    this.textures.length = 0;
    this.gl.deleteProgram(this.program);
    this.gl.deleteVertexArray(this.vao);
  }
}
