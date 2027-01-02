import type { SceneId } from '../lib/themes';

export interface AmbientShaderFrameParams {
  sceneId: SceneId;
  time: number;
  energy: number;
  ar: number;
  ag: number;
  ab: number;
  sr: number;
  sg: number;
  sb: number;
  bars?: Float32Array | number[] | null;
}

const SCENE_INDEX: Record<SceneId, number> = {
  calm: 0,
  aurora: 1,
  waves: 2,
  silk: 3,
  lava: 4,
  halo: 5,
  cosmos: 6,
  fireflies: 7,
  neon: 8,
  kaleidoscope: 9,
  blackhole: 10,
  bars: 11,
};

const VERT_SRC_GL2 = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const VERT_SRC_GL1 = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAG_BODY = `
uniform vec2 u_res;
uniform float u_time;
uniform float u_energy;
uniform vec3 u_accent;
uniform vec3 u_secondary;
uniform int u_scene;
uniform float u_bars[32];

#define PI 3.14159265359

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

float hash21(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    v += a * noise2(p);
    p = rot * p * 2.03 + vec2(17.1, 31.7);
    a *= 0.5;
  }
  return v;
}

vec4 renderAurora(vec2 uv, float t, float e, vec3 acc, vec3 sec) {
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float frac = (fi + 0.5) / 6.0;
    float sway = sin(t * 0.55 + fi * 1.15) * 0.09 + cos(t * 0.34 - fi * 0.7) * 0.05;
    float cx = frac + sway + sin(uv.y * 3.8 + t * 0.85 + fi * 1.2) * (0.045 + e * 0.03);
    float rw = 0.11 + mod(fi, 3.0) * 0.03 + e * 0.04;
    float dx = (uv.x - cx) / rw;
    float ribbon = exp(-dx * dx * 1.35);
    float topY = 0.06 + sin(t * 0.48 + fi * 1.3) * 0.05;
    float botY = 0.78 + cos(t * 0.4 + fi * 0.9) * 0.12 + e * 0.08;
    float vMask = smoothstep(topY - 0.12, topY + 0.18, 1.0 - uv.y) *
                  smoothstep(1.0 - botY - 0.15, 1.0 - botY + 0.22, uv.y);
    float shimmer = 0.72 + 0.28 * sin(uv.y * 8.0 - t * 1.4 + fi * 2.1);
    float w = ribbon * vMask * shimmer * (0.28 + e * 0.18);
    vec3 c = mod(fi, 2.0) < 0.5 ? acc : sec;
    col += c * w;
    alpha += w;
  }
  return vec4(col, clamp(alpha * 0.85, 0.0, 0.92));
}

vec4 renderWaves(vec2 uv, float t, float e, vec3 acc, vec3 sec) {
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  float y = 1.0 - uv.y;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float baseY = 0.42 + fi * 0.115;
    float amp = 0.045 + fi * 0.015 + e * 0.07;
    float freq = 6.2 + fi * 1.7;
    float spd = t * (0.85 + fi * 0.18) * (mod(fi, 2.0) < 0.5 ? 1.0 : -0.8);
    float waveY = baseY +
      sin(uv.x * freq + spd + fi * 1.4) * amp +
      cos(uv.x * freq * 0.55 - spd * 0.65) * (amp * 0.45);
    float fillMask = smoothstep(waveY - 0.015, waveY + 0.03, y);
    float depthFade = exp(-max(0.0, y - waveY) * 2.8);
    float crest = exp(-pow((y - waveY) * 42.0, 2.0));
    vec3 c = mod(fi, 2.0) < 0.5 ? acc : sec;
    float fillA = fillMask * depthFade * (0.22 + e * 0.1);
    float crestA = crest * (0.48 + e * 0.25);
    col += c * (fillA + crestA * 1.15);
    alpha += fillA + crestA;
  }
  return vec4(col, clamp(alpha * 0.82, 0.0, 0.92));
}

vec4 renderSilk(vec2 uv, float t, float e, vec3 acc, vec3 sec) {
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 6; i++) {
    float fi = float(i);
    float drift = sin(t * 0.5 + fi * 1.1) * 0.1;
    float curve = mix(0.12 + fi * 0.13 + drift, 0.86 - fi * 0.11 - drift * 0.7, uv.x);
    curve += sin(uv.x * PI * 1.4 + t * 0.65 + fi) * 0.14;
    float thick = 0.08 + mod(fi, 3.0) * 0.028 + e * 0.04;
    float d = abs((1.0 - uv.y) - curve) / thick;
    float band = exp(-d * d * 1.6);
    float edgeFade = smoothstep(0.0, 0.28, uv.x) * smoothstep(1.0, 0.72, uv.x);
    float w = band * (0.35 + 0.65 * edgeFade) * (0.24 + e * 0.15);
    vec3 c = mod(fi, 2.0) < 0.5 ? acc : sec;
    col += c * w;
    alpha += w;
  }
  return vec4(col, clamp(alpha * 0.85, 0.0, 0.9));
}

vec4 renderLava(vec2 uv, float t, float e, vec3 acc, vec3 sec, float aspect) {
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
  vec3 col = vec3(0.0);
  float field = 0.0;
  for (int i = 0; i < 8; i++) {
    float fi = float(i);
    float bx = -0.35 + hash11(fi * 9.0 + 1.0) * 0.7;
    float by = -0.32 + hash11(fi * 9.0 + 2.0) * 0.64;
    float ax = 0.12 + hash11(fi * 9.0 + 3.0) * 0.16;
    float ay = 0.14 + hash11(fi * 9.0 + 4.0) * 0.18;
    float fx = 0.18 + hash11(fi * 9.0 + 5.0) * 0.22;
    float fy = 0.14 + hash11(fi * 9.0 + 6.0) * 0.20;
    float ph = hash11(fi * 9.0 + 7.0) * 6.2831;
    float br = (0.13 + hash11(fi * 9.0 + 8.0) * 0.1) * (1.0 + sin(t * 0.5 + ph) * 0.15 + e * 0.26);
    vec2 center = vec2((bx + sin(t * fx + ph) * ax) * aspect, by + cos(t * fy + ph * 1.2) * ay);
    float dist = length(p - center);
    float blob = exp(-pow(dist / max(0.05, br), 2.0) * 1.4);
    vec3 c = mod(fi, 2.0) < 0.5 ? acc : sec;
    col += c * blob * (0.36 + e * 0.18);
    field += blob * 0.34;
  }
  return vec4(col, clamp(field, 0.0, 0.9));
}

vec4 renderHalo(vec2 uv, float t, float e, vec3 acc, vec3 sec, float aspect) {
  vec2 p = vec2((uv.x - 0.5) * aspect, (1.0 - uv.y) - 0.48);
  float dist = length(p);
  float maxR = min(aspect, 1.0) * 0.48;
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float cycle = fract(t * 0.22 + fi / 5.0);
    float rad = maxR * (0.16 + cycle * 0.84) + e * maxR * 0.12;
    float fade = sin(cycle * PI);
    float width = 0.018 + (1.0 - cycle) * 0.032 + e * 0.016;
    float ring = exp(-pow((dist - rad) / width, 2.0));
    float w = ring * fade * (0.4 + e * 0.22);
    vec3 c = mod(fi, 2.0) < 0.5 ? acc : sec;
    col += c * w;
    alpha += w;
  }
  float core = exp(-pow(dist / max(0.08, maxR * 0.36), 2.0)) * (0.28 + e * 0.18);
  col += mix(acc, sec, 0.35) * core;
  alpha += core;
  return vec4(col, clamp(alpha, 0.0, 0.92));
}

vec4 renderCosmos(vec2 uv, float t, float e, vec3 acc, vec3 sec, float aspect) {
  vec2 p = vec2(uv.x * aspect, uv.y);
  float n1 = fbm(p * 2.2 + vec2(t * 0.04, -t * 0.03));
  float n2 = fbm(p * 3.1 - vec2(t * 0.03, t * 0.05) + 4.2);
  vec3 neb = acc * smoothstep(0.35, 0.85, n1) * (0.2 + e * 0.12)
           + sec * smoothstep(0.38, 0.88, n2) * (0.16 + e * 0.1);
  vec3 col = neb;
  float alpha = length(neb) * 0.95;

  for (int i = 0; i < 42; i++) {
    float fi = float(i);
    float sx = fract(hash11(fi * 7.0 + 1.0) + t * (hash11(fi * 7.0 + 4.0) - 0.5) * 0.005);
    float sy = fract(hash11(fi * 7.0 + 2.0) - t * (0.0012 + hash11(fi * 7.0 + 5.0) * 0.003));
    vec2 sp = vec2(sx * aspect, sy);
    float r = 0.0022 + hash11(fi * 7.0 + 3.0) * 0.0035;
    float tw = 0.32 + 0.68 * (0.5 + 0.5 * sin(t * (0.9 + hash11(fi * 7.0 + 7.0) * 2.2) + fi * 1.7));
    float d = length(p - sp);
    float star = exp(-pow(d / r, 2.0)) * tw;
    vec3 sc = mix(mod(fi, 3.0) < 0.5 ? sec : acc, vec3(1.0), 0.55);
    col += sc * star * (0.9 + e * 0.35);
    alpha += star * 0.8;
  }
  return vec4(col, clamp(alpha, 0.0, 0.95));
}

vec4 renderFireflies(vec2 uv, float t, float e, vec3 acc, vec3 sec, float aspect) {
  vec2 p = vec2(uv.x * aspect, uv.y);
  vec3 col = vec3(0.0);
  float alpha = 0.0;
  for (int i = 0; i < 24; i++) {
    float fi = float(i);
    float bx = 0.08 + hash11(fi * 11.0 + 1.0) * 0.84;
    float by = 0.10 + hash11(fi * 11.0 + 2.0) * 0.80;
    float ax = 0.06 + hash11(fi * 11.0 + 3.0) * 0.14;
    float ay = 0.06 + hash11(fi * 11.0 + 4.0) * 0.14;
    float ph = hash11(fi * 11.0 + 9.0) * 6.2831;
    float fx = 0.28 + hash11(fi * 11.0 + 5.0) * 0.45;
    float fy = 0.22 + hash11(fi * 11.0 + 7.0) * 0.40;
    vec2 fp = vec2(
      (bx + sin(t * fx + ph) * ax) * aspect,
      by + cos(t * fy + ph * 1.3) * ay
    );
    float pulse = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(t * (1.1 + hash11(fi * 11.0 + 10.0) * 1.8) + ph), 1.6);
    float r = (0.014 + hash11(fi * 11.0 + 11.0) * 0.018) * (1.0 + e * 0.45);
    float d = length(p - fp);
    float halo = exp(-pow(d / r, 2.0) * 1.8);
    float core = exp(-pow(d / (r * 0.28), 2.0));
    vec3 c = mod(fi, 3.0) == 1.0 ? sec : acc;
    col += (c * halo * 0.72 + vec3(1.0, 0.98, 0.92) * core * 0.9) * pulse;
    alpha += (halo * 0.65 + core * 0.45) * pulse;
  }
  return vec4(col, clamp(alpha, 0.0, 0.95));
}

vec4 renderNeon(vec2 uv, float t, float e, vec3 acc, vec3 sec) {
  float y = 1.0 - uv.y;
  float horizon = 0.54;
  vec3 col = vec3(0.0);
  float alpha = 0.0;

  // Horizon glow
  float hGlow = exp(-pow((y - horizon) / 0.11, 2.0)) * (0.28 + e * 0.18);
  col += mix(acc, sec, 0.35) * hGlow;
  alpha += hGlow;

  // Crisp horizon line
  float hLine = exp(-pow((y - horizon) * 180.0, 2.0)) * (0.85 + e * 0.2);
  col += acc * hLine;
  alpha += hLine;

  // Upward neon beams
  if (y < horizon) {
    for (int i = 0; i < 5; i++) {
      float fi = float(i);
      float bx = 0.14 + fi * 0.18 + sin(t * 0.5 + fi) * 0.02;
      float beam = exp(-pow((uv.x - bx) / 0.022, 2.0)) * smoothstep(0.08, horizon, y);
      col += sec * beam * (0.18 + e * 0.14);
      alpha += beam * 0.16;
    }
  } else {
    // Perspective grid floor
    float depth = max(0.012, (y - horizon) / (1.0 - horizon));
    float perspX = (uv.x - 0.5) / depth;
    float gx = abs(fract(perspX * 3.5 + 0.5) - 0.5);
    float lineX = exp(-pow(gx / (0.04 / depth), 2.0)) * smoothstep(0.0, 0.12, depth);
    float zScroll = sqrt(depth) * 10.0 - t * 1.45;
    float gz = abs(fract(zScroll) - 0.5);
    float lineZ = exp(-pow(gz / 0.055, 2.0)) * (0.18 + depth * 0.72);
    float grid = lineX * (0.35 + e * 0.2) + lineZ * (0.42 + e * 0.22);
    col += mix(acc, sec, depth) * grid;
    alpha += grid;
  }
  return vec4(col, clamp(alpha, 0.0, 0.94));
}

vec4 renderKaleidoscope(vec2 uv, float t, float e, vec3 acc, vec3 sec, float aspect) {
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
  float r = length(p);
  float a = atan(p.y, p.x) + t * 0.18;
  float sector = PI / 3.0;
  float ma = abs(mod(a, sector) - sector * 0.5);
  vec2 kp = vec2(cos(ma), sin(ma)) * r;

  float petalEnv = exp(-pow((r - (0.24 + sin(t * 0.9) * 0.03 + e * 0.07)) / 0.16, 2.0));
  float petalEdge = exp(-pow(abs(kp.y - sin(kp.x * 12.0 + t) * 0.045) * 42.0, 2.0));
  float inner = exp(-pow((r - (0.14 + e * 0.04)) / 0.05, 2.0));
  float ring = exp(-pow((r - (0.30 + e * 0.04)) / 0.01, 2.0));

  vec3 col = acc * (petalEnv * 0.24 + petalEdge * 0.52 + ring * 0.35)
           + sec * (inner * 0.42 + petalEdge * 0.24);
  float alpha = petalEnv * 0.24 + petalEdge * 0.5 + inner * 0.36 + ring * 0.35;
  return vec4(col, clamp(alpha, 0.0, 0.92));
}

vec4 renderBlackhole(vec2 uv, float t, float e, vec3 acc, vec3 sec, float aspect) {
  vec2 p = vec2((uv.x - 0.5) * aspect, (1.0 - uv.y) - 0.48);
  float coreR = min(aspect, 1.0) * (0.14 + e * 0.025);
  float d = length(p);

  // Lensing halo
  float lens = exp(-pow(max(0.0, d - coreR * 0.9) / (coreR * 1.45), 2.0)) * (0.34 + e * 0.18);
  vec3 col = mix(acc, sec, smoothstep(coreR, coreR * 2.6, d)) * lens;
  float alpha = lens;

  // Tilted accretion disk
  float rot = -0.24 + sin(t * 0.25) * 0.04;
  float c = cos(rot);
  float s = sin(rot);
  vec2 dp = mat2(c, -s, s, c) * p;
  dp.y /= 0.36;
  float dr = length(dp);
  float da = atan(dp.y, dp.x);
  float diskMask = smoothstep(coreR * 1.15, coreR * 1.5, dr) * exp(-max(0.0, dr - coreR * 1.5) / (coreR * 1.2));
  float streaks = 0.5 + 0.5 * sin(da * 6.0 - t * 2.4 + dr * 12.0);
  float disk = diskMask * (0.35 + streaks * 0.65) * (0.48 + e * 0.25);
  col += mix(acc, sec, streaks) * disk;
  alpha += disk;

  // Event horizon dark core + photon ring
  float horizonMask = smoothstep(coreR * 1.02, coreR * 0.94, d);
  float photonRing = exp(-pow((d - coreR * 1.02) / (coreR * 0.055), 2.0)) * (0.82 + e * 0.2);
  col = mix(col, vec3(0.015, 0.015, 0.035), horizonMask);
  col += acc * photonRing;
  alpha = max(alpha, horizonMask * 0.94) + photonRing;
  return vec4(col, clamp(alpha, 0.0, 0.96));
}

vec4 renderBars(vec2 uv, float t, float e, vec3 acc, vec3 sec) {
  float idxF = clamp(uv.x * 32.0, 0.0, 31.999);
  int idx = int(floor(idxF));
  float frac = fract(idxF);
  float barVal = 0.14;
  for (int i = 0; i < 32; i++) {
    if (i == idx) {
      barVal = u_bars[i];
    }
  }
  float barGap = smoothstep(0.08, 0.22, frac) * smoothstep(0.92, 0.78, frac);
  float h = clamp(0.06 + barVal * (0.46 + e * 0.36), 0.04, 0.88);
  float inBar = smoothstep(h + 0.01, h - 0.01, uv.y) * barGap;
  float peak = exp(-pow((uv.y - (h + 0.018)) * 95.0, 2.0)) * barGap;
  vec3 barCol = mix(acc, sec, clamp(uv.y / max(0.1, h), 0.0, 1.0));
  vec3 col = barCol * inBar * (0.58 + e * 0.25) + acc * peak * 0.82;
  float alpha = inBar * 0.75 + peak * 0.75;
  return vec4(col, clamp(alpha, 0.0, 0.92));
}

vec4 computeSceneColor() {
  vec2 uv = v_uv;
  float aspect = max(0.1, u_res.x / max(1.0, u_res.y));
  if (u_scene == 1) return renderAurora(uv, u_time, u_energy, u_accent, u_secondary);
  if (u_scene == 2) return renderWaves(uv, u_time, u_energy, u_accent, u_secondary);
  if (u_scene == 3) return renderSilk(uv, u_time, u_energy, u_accent, u_secondary);
  if (u_scene == 4) return renderLava(uv, u_time, u_energy, u_accent, u_secondary, aspect);
  if (u_scene == 5) return renderHalo(uv, u_time, u_energy, u_accent, u_secondary, aspect);
  if (u_scene == 6) return renderCosmos(uv, u_time, u_energy, u_accent, u_secondary, aspect);
  if (u_scene == 7) return renderFireflies(uv, u_time, u_energy, u_accent, u_secondary, aspect);
  if (u_scene == 8) return renderNeon(uv, u_time, u_energy, u_accent, u_secondary);
  if (u_scene == 9) return renderKaleidoscope(uv, u_time, u_energy, u_accent, u_secondary, aspect);
  if (u_scene == 10) return renderBlackhole(uv, u_time, u_energy, u_accent, u_secondary, aspect);
  if (u_scene == 11) return renderBars(uv, u_time, u_energy, u_accent, u_secondary);
  return vec4(0.0);
}
`;

const FRAG_SRC_GL2 = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 fragColor;
${FRAG_BODY}
void main() {
  fragColor = computeSceneColor();
}
`;

const FRAG_SRC_GL1 = `precision highp float;
varying vec2 v_uv;
${FRAG_BODY}
void main() {
  gl_FragColor = computeSceneColor();
}
`;

type GlContext = WebGL2RenderingContext | WebGLRenderingContext;

function compileShader(gl: GlContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

interface GlResources {
  program: WebGLProgram;
  vbo: WebGLBuffer;
  posLoc: number;
  uRes: WebGLUniformLocation | null;
  uTime: WebGLUniformLocation | null;
  uEnergy: WebGLUniformLocation | null;
  uAccent: WebGLUniformLocation | null;
  uSecondary: WebGLUniformLocation | null;
  uScene: WebGLUniformLocation | null;
  uBars: WebGLUniformLocation | null;
}

function buildGlResources(gl: GlContext, isGl2: boolean): GlResources | null {
  const vert = compileShader(gl, gl.VERTEX_SHADER, isGl2 ? VERT_SRC_GL2 : VERT_SRC_GL1);
  const frag = compileShader(gl, gl.FRAGMENT_SHADER, isGl2 ? FRAG_SRC_GL2 : FRAG_SRC_GL1);
  if (!vert || !frag) {
    if (vert) gl.deleteShader(vert);
    if (frag) gl.deleteShader(frag);
    return null;
  }

  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vert);
    gl.deleteShader(frag);
    return null;
  }
  gl.attachShader(program, vert);
  gl.attachShader(program, frag);
  gl.linkProgram(program);
  gl.deleteShader(vert);
  gl.deleteShader(frag);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }

  const vbo = gl.createBuffer();
  if (!vbo) {
    gl.deleteProgram(program);
    return null;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]),
    gl.STATIC_DRAW
  );

  const posLoc = gl.getAttribLocation(program, 'a_pos');
  const uRes = gl.getUniformLocation(program, 'u_res');
  const uTime = gl.getUniformLocation(program, 'u_time');
  const uEnergy = gl.getUniformLocation(program, 'u_energy');
  const uAccent = gl.getUniformLocation(program, 'u_accent');
  const uSecondary = gl.getUniformLocation(program, 'u_secondary');
  const uScene = gl.getUniformLocation(program, 'u_scene');
  const uBars = gl.getUniformLocation(program, 'u_bars[0]') ?? gl.getUniformLocation(program, 'u_bars');

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);

  return {
    program,
    vbo,
    posLoc,
    uRes,
    uTime,
    uEnergy,
    uAccent,
    uSecondary,
    uScene,
    uBars,
  };
}

export class AmbientShaderRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: GlContext;
  private readonly isGl2: boolean;
  private program: WebGLProgram;
  private vbo: WebGLBuffer;
  private posLoc: number;
  private uRes: WebGLUniformLocation | null;
  private uTime: WebGLUniformLocation | null;
  private uEnergy: WebGLUniformLocation | null;
  private uAccent: WebGLUniformLocation | null;
  private uSecondary: WebGLUniformLocation | null;
  private uScene: WebGLUniformLocation | null;
  private uBars: WebGLUniformLocation | null;
  private readonly barsBuf = new Float32Array(32);
  private disposed = false;
  private contextLost = false;
  private onRestoredCb: (() => void) | null = null;

  private readonly onContextLost = (e: Event) => {
    e.preventDefault();
    this.contextLost = true;
  };

  private readonly onContextRestored = () => {
    if (this.disposed) return;
    const res = buildGlResources(this.gl, this.isGl2);
    if (!res) {
      this.contextLost = true;
      return;
    }
    this.program = res.program;
    this.vbo = res.vbo;
    this.posLoc = res.posLoc;
    this.uRes = res.uRes;
    this.uTime = res.uTime;
    this.uEnergy = res.uEnergy;
    this.uAccent = res.uAccent;
    this.uSecondary = res.uSecondary;
    this.uScene = res.uScene;
    this.uBars = res.uBars;
    this.contextLost = false;
    this.onRestoredCb?.();
  };

  private constructor(
    canvas: HTMLCanvasElement,
    gl: GlContext,
    isGl2: boolean,
    res: GlResources
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.isGl2 = isGl2;
    this.program = res.program;
    this.vbo = res.vbo;
    this.posLoc = res.posLoc;
    this.uRes = res.uRes;
    this.uTime = res.uTime;
    this.uEnergy = res.uEnergy;
    this.uAccent = res.uAccent;
    this.uSecondary = res.uSecondary;
    this.uScene = res.uScene;
    this.uBars = res.uBars;

    canvas.addEventListener('webglcontextlost', this.onContextLost);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  setOnContextRestored(cb: (() => void) | null): void {
    this.onRestoredCb = cb;
  }

  static create(canvas: HTMLCanvasElement): AmbientShaderRenderer | null {
    const attrs: WebGLContextAttributes = {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    };

    const gl2 = canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null;
    const isGl2 = Boolean(gl2);
    const gl: GlContext | null =
      gl2 ??
      ((canvas.getContext('webgl', attrs) ||
        canvas.getContext('experimental-webgl', attrs)) as WebGLRenderingContext | null);

    if (!gl) return null;

    const res = buildGlResources(gl, isGl2);
    if (!res) return null;

    return new AmbientShaderRenderer(canvas, gl, isGl2, res);
  }

  resize(cssWidth: number, cssHeight: number, scale = 0.6): void {
    if (this.disposed || this.contextLost) return;
    const safeW = Math.max(240, Math.ceil(cssWidth * scale));
    const safeH = Math.max(150, Math.ceil(cssHeight * scale));
    if (this.canvas.width !== safeW || this.canvas.height !== safeH) {
      this.canvas.width = safeW;
      this.canvas.height = safeH;
    }
    this.gl.viewport(0, 0, safeW, safeH);
  }

  releaseBackingStore(): void {
    if (this.disposed) return;
    if (this.canvas.width !== 0 || this.canvas.height !== 0) {
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
  }

  render(params: AmbientShaderFrameParams): void {
    if (this.disposed || this.contextLost) return;
    const gl = this.gl;
    if (this.canvas.width === 0 || this.canvas.height === 0) return;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.program);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vbo);
    gl.enableVertexAttribArray(this.posLoc);
    gl.vertexAttribPointer(this.posLoc, 2, gl.FLOAT, false, 0, 0);

    if (this.uRes) gl.uniform2f(this.uRes, this.canvas.width, this.canvas.height);
    if (this.uTime) gl.uniform1f(this.uTime, params.time);
    if (this.uEnergy) gl.uniform1f(this.uEnergy, params.energy);
    if (this.uAccent) gl.uniform3f(this.uAccent, params.ar / 255, params.ag / 255, params.ab / 255);
    if (this.uSecondary) gl.uniform3f(this.uSecondary, params.sr / 255, params.sg / 255, params.sb / 255);
    if (this.uScene) gl.uniform1i(this.uScene, SCENE_INDEX[params.sceneId] ?? 0);

    if (this.uBars) {
      if (params.bars && params.bars.length > 0) {
        for (let i = 0; i < 32; i++) {
          this.barsBuf[i] = params.bars[i] ?? 0;
        }
      } else {
        for (let i = 0; i < 32; i++) {
          const centerBias = 1 - Math.abs((i / 31) * 2 - 1) * 0.35;
          const wave =
            0.5 +
            0.35 * Math.sin(params.time * 2.1 + i * 0.42) +
            0.15 * Math.cos(params.time * 3.4 - i * 0.78);
          this.barsBuf[i] = (0.08 + wave * (0.28 + params.energy * 0.48) * centerBias);
        }
      }
      gl.uniform1fv(this.uBars, this.barsBuf);
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.gl.deleteBuffer(this.vbo);
    this.gl.deleteProgram(this.program);
    this.releaseBackingStore();
  }
}
