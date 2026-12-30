/**
 * The layer compositing shader, in WGSL (WebGPU) and GLSL ES 3.00 (WebGL2).
 * Both must stay line-for-line equivalent; tests render the same frame through each back end
 * and compare pixels.
 *
 * Uniforms: m = 2x2 matrix (a, b, c, d) and t = (tx, ty) place the unit quad in clip space;
 * t.z is opacity; uvm = 2x2 texture-coordinate rotation for sources stored sideways.
 * Textures hold premultiplied alpha.
 */
export const LAYER_WGSL = /* wgsl */ `
struct Uniforms {
  m: vec4f,
  t: vec4f,
  uvm: vec4f,
};
@group(0) @binding(0) var<uniform> u: Uniforms;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var tex: texture_2d<f32>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f,
};

@vertex
fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var corners = array<vec2f, 4>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0), vec2f(1.0, 1.0));
  let q = corners[i];
  var o: VOut;
  o.pos = vec4f(u.m.x * q.x + u.m.z * q.y + u.t.x, u.m.y * q.x + u.m.w * q.y + u.t.y, 0.0, 1.0);
  let c = vec2f(q.x, -q.y);
  o.uv = vec2f(dot(u.uvm.xy, c), dot(u.uvm.zw, c)) * 0.5 + 0.5;
  return o;
}

@fragment
fn fs(v: VOut) -> @location(0) vec4f {
  return textureSample(tex, samp, v.uv) * u.t.z;
}
`;

export const LAYER_GLSL_VS = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 u_m;
uniform vec4 u_t;
uniform vec4 u_uvm;
out vec2 v_uv;
void main() {
  vec2 corners[4] = vec2[4](vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0), vec2(1.0, 1.0));
  vec2 q = corners[gl_VertexID];
  gl_Position = vec4(u_m.x * q.x + u_m.z * q.y + u_t.x, u_m.y * q.x + u_m.w * q.y + u_t.y, 0.0, 1.0);
  vec2 c = vec2(q.x, -q.y);
  v_uv = vec2(dot(u_uvm.xy, c), dot(u_uvm.zw, c)) * 0.5 + 0.5;
}
`;

export const LAYER_GLSL_FS = /* glsl */ `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec4 u_t;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = texture(u_tex, v_uv) * u_t.z;
}
`;
