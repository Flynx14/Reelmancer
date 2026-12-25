// Bildbearbeitung auf der Grafikkarte: Greenscreen, Farbkorrektur und Effekte als Kette von Durchgängen.
// Alle Durchgänge rechnen mit vormultipliziertem Alpha; uv zeigt mit +y nach oben.
const VERTEX = `#version 300 es
in vec2 p; out vec2 uv; uniform float flip;
void main() { uv = vec2(p.x, mix(p.y, 1.0 - p.y, flip)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const HEAD = `#version 300 es
precision highp float; precision highp sampler3D;
in vec2 uv; out vec4 o;
uniform sampler2D src; uniform vec2 size; uniform float time, a;
vec4 T(vec2 p) { return texture(src, clamp(p, 0.0, 1.0)); }
float R(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float L(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
uniform sampler2D mask, plate;
float M(vec2 p) { return texture(mask, vec2(p.x, 1.0 - p.y)).a; }
`;
const BODY_HELP = `uniform vec3 tone;
float ring(vec2 p, float r) { float m = 0.0; for (int i = 0; i < 24; i++) { float t = float(i) * 0.2618; m = max(m, M(p + vec2(cos(t), sin(t) * size.x / size.y) * r)); } return m; }
float near(vec2 p, float r) { float s = 0.0; for (int i = 0; i < 40; i++) { float q = sqrt(float(i) + 0.5) / 6.32, t = float(i) * 2.39996; s += M(p + vec2(cos(t), sin(t) * size.x / size.y) * q * r); } return s / 40.0; }
float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(R(i), R(i + vec2(1.0, 0.0)), f.x), mix(R(i + vec2(0.0, 1.0)), R(i + 1.0), f.x), f.y); }
vec4 wide(vec2 p, float r) { vec4 s = vec4(0.0); for (int i = 0; i < 48; i++) { float q = sqrt(float(i) + 0.5) / 6.93, t = float(i) * 2.39996; s += T(p + vec2(cos(t), sin(t) * size.x / size.y) * q * r); } return s / 48.0; }
`;
const SHADERS = {
  copy: `void main() { vec4 c = texture(src, uv); o = vec4(c.rgb * c.a, c.a); }`,
  chroma: `uniform vec3 key; uniform float strength, soft, spill;
vec2 hue(vec3 c) { return vec2(dot(c, vec3(-0.1687, -0.3313, 0.5)), dot(c, vec3(0.5, -0.4187, -0.0813))); }
void main() {
  vec4 c = texture(src, uv); c.rgb /= max(c.a, 0.001);
  float edge = strength * 0.6;
  float k = smoothstep(edge, edge + max(soft * 0.4, 0.002), distance(hue(c.rgb), hue(key)));
  if (key.g >= key.r && key.g >= key.b) c.g = mix(c.g, min(c.g, max(c.r, c.b)), spill);
  else if (key.b >= key.r) c.b = mix(c.b, min(c.b, max(c.r, c.g)), spill);
  else c.r = mix(c.r, min(c.r, max(c.g, c.b)), spill);
  o = vec4(c.rgb, 1.0) * c.a * k;
}`,
  grade: `uniform sampler2D curves; uniform sampler3D lut; uniform float lutSize, lutMix; uniform vec3 bands[8], wheels[4];
vec3 toHsl(vec3 c) {
  float hi = max(c.r, max(c.g, c.b)), lo = min(c.r, min(c.g, c.b)), l = (hi + lo) / 2.0, d = hi - lo;
  if (d < 1e-5) return vec3(0.0, 0.0, l);
  float s = d / (1.0 - abs(2.0 * l - 1.0) + 1e-5);
  float h = hi == c.r ? mod((c.g - c.b) / d, 6.0) : hi == c.g ? (c.b - c.r) / d + 2.0 : (c.r - c.g) / d + 4.0;
  return vec3(h / 6.0, min(s, 1.0), l);
}
vec3 toRgb(vec3 h) {
  vec3 k = clamp(abs(mod(h.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return h.z + h.y * (k - 0.5) * (1.0 - abs(2.0 * h.z - 1.0));
}
const float CENTER[9] = float[9](0.0, 0.0833, 0.1667, 0.3333, 0.5, 0.6667, 0.7778, 0.8889, 1.0);
void main() {
  vec4 c = texture(src, uv); vec3 v = clamp(c.rgb / max(c.a, 0.001), 0.0, 1.0);
  vec3 h = toHsl(v), shift = vec3(0.0);
  for (int i = 0; i < 8; i++) if (h.x >= CENTER[i] && h.x <= CENTER[i + 1]) {
    float f = smoothstep(0.0, 1.0, (h.x - CENTER[i]) / (CENTER[i + 1] - CENTER[i]));
    shift = mix(bands[i], bands[i == 7 ? 0 : i + 1], f); break;
  }
  float w = smoothstep(0.02, 0.15, h.y);
  h.x = fract(h.x + shift.x * w / 12.0 + 1.0); h.y = clamp(h.y * (1.0 + shift.y * w), 0.0, 1.0); h.z = clamp(h.z + shift.z * w * 0.3, 0.0, 1.0);
  v = toRgb(h);
  vec3 x = (v * 255.0 + 0.5) / 256.0;
  v = vec3(texture(curves, vec2(x.r, 0.5)).r, texture(curves, vec2(x.g, 0.5)).g, texture(curves, vec2(x.b, 0.5)).b);
  float l = L(v); v = clamp(v + wheels[0] * (1.0 - l) * (1.0 - l) + wheels[1] * 3.2 * l * (1.0 - l) + wheels[2] * l * l + wheels[3], 0.0, 1.0);
  if (lutMix > 0.0) v = mix(v, texture(lut, (v * (lutSize - 1.0) + 0.5) / lutSize).rgb, lutMix);
  o = vec4(v * c.a, c.a);
}`,
  tone: `uniform float tint, highlights, shadows, whites, blacks, brilliance, sharpen, clarity, grain, fade;
void main() {
  vec4 c = T(uv); float al = max(c.a, 0.001); vec3 v = c.rgb / al; vec2 e = 1.0 / size;
  if (sharpen > 0.0) { vec3 n = (T(uv + vec2(e.x, 0.0)).rgb + T(uv - vec2(e.x, 0.0)).rgb + T(uv + vec2(0.0, e.y)).rgb + T(uv - vec2(0.0, e.y)).rgb) / 4.0 / al; v += (v - n) * sharpen * 2.5; }
  if (clarity != 0.0) { vec3 s = vec3(0.0); for (int i = 0; i < 16; i++) { float r = sqrt(float(i) + 0.5) / 4.0, t = float(i) * 2.39996; s += T(uv + vec2(cos(t), sin(t) * size.x / size.y) * r * 0.03).rgb; } v += (v - s / 16.0 / al) * clarity * 0.8; }
  float l = clamp(L(v), 0.0, 1.0), d = shadows * 1.8 * l * (1.0 - l) * (1.0 - l) + highlights * 1.8 * l * l * (1.0 - l) + brilliance * (0.9 * l * (1.0 - l) * (1.2 - l));
  v *= max(0.0, l + d) / max(l, 0.02);
  v += whites * 0.35 * l * l * l + blacks * 0.35 * (1.0 - l) * (1.0 - l) * (1.0 - l);
  v += vec3(tint, -tint, tint) * vec3(0.1, 0.12, 0.1) * (0.3 + l);
  v = mix(v, v * 0.72 + 0.17, fade);
  v += (R(floor(uv * size / 1.5) + floor(time * 24.0) * 17.0) - 0.5) * 0.4 * grain;
  o = vec4(clamp(v, 0.0, 1.0) * c.a, c.a);
}`,
  wave: `void main() { o = T(uv + vec2(sin(uv.y * 18.0 + time * 5.0), cos(uv.x * 14.0 + time * 4.0) * 0.6) * 0.03 * a); }`,
  swirl: `void main() { vec2 q = (uv - 0.5) * vec2(size.x / size.y, 1.0); float t = a * 5.0 * smoothstep(0.75, 0.0, length(q)); q = mat2(cos(t), -sin(t), sin(t), cos(t)) * q; o = T(q * vec2(size.y / size.x, 1.0) + 0.5); }`,
  ripple: `void main() { vec2 q = (uv - 0.5) * vec2(size.x / size.y, 1.0); float r = length(q); o = T(uv + normalize(q + 0.0001) * sin(r * 45.0 - time * 9.0) * 0.02 * a * smoothstep(0.0, 0.1, r)); }`,
  tiles: `void main() { float n = 1.0 + floor(a * 3.0 + 0.5); o = T(fract(uv * n)); }`,
  beat: `void main() { float k = exp(-4.0 * fract(time * 2.0)); o = T((uv - 0.5) * (1.0 - 0.35 * a * k) + 0.5); }`,
  blurry: `void main() { vec4 s = vec4(0.0); for (int i = 0; i < 48; i++) { float r = sqrt(float(i) + 0.5) / 6.93, t = float(i) * 2.39996; s += T(uv + vec2(cos(t), sin(t) * size.x / size.y) * r * 0.035 * a); } o = s / 48.0; }`,
  neon: `void main() { vec2 e = 2.0 / size; vec4 c = T(uv); vec3 g = abs(T(uv + vec2(e.x, 0.0)).rgb - T(uv - vec2(e.x, 0.0)).rgb) + abs(T(uv + vec2(0.0, e.y)).rgb - T(uv - vec2(0.0, e.y)).rgb);
  float k = clamp(L(g) * 3.0, 0.0, 1.0); vec3 n = 0.55 + 0.45 * cos(6.283 * (uv.x + uv.y * 0.5 + time * 0.2 + vec3(0.0, 0.33, 0.67))); o = vec4(mix(c.rgb, (c.rgb * 0.12 + n * k) * c.a, a), c.a); o.rgb = min(o.rgb, o.a); }`,
  nightcam: `void main() { vec4 c = T(uv); float l = L(c.rgb) * 1.5 + (R(floor(uv * size / 2.0) + floor(time * 24.0) * 7.0) - 0.5) * 0.25 * c.a; l *= 0.85 + 0.15 * sin(uv.y * size.y * 1.2); l *= smoothstep(0.85, 0.35, length(uv - 0.5)); o = vec4(clamp(mix(c.rgb, vec3(0.15, 1.0, 0.3) * l, a), 0.0, c.a), c.a); }`,
  thermal: `void main() { vec4 c = T(uv); float l = L(c.rgb) / max(c.a, 0.001); vec3 k = l < 0.33 ? mix(vec3(0.05, 0.0, 0.35), vec3(0.7, 0.0, 0.6), l * 3.0) : l < 0.66 ? mix(vec3(0.7, 0.0, 0.6), vec3(1.0, 0.45, 0.0), l * 3.0 - 1.0) : mix(vec3(1.0, 0.45, 0.0), vec3(1.0, 1.0, 0.75), l * 3.0 - 2.0); o = vec4(mix(c.rgb, k * c.a, a), c.a); o.rgb = min(o.rgb, o.a); }`,
  duotone: `void main() { vec4 c = T(uv); float l = smoothstep(0.05, 0.9, L(c.rgb) / max(c.a, 0.001)); o = vec4(mix(c.rgb, mix(vec3(0.16, 0.05, 0.42), vec3(1.0, 0.72, 0.55), l) * c.a, a), c.a); }`,
  negative: `void main() { vec4 c = T(uv); o = vec4(mix(c.rgb, vec3(c.a) - c.rgb, a), c.a); }`,
  emboss: `void main() { vec2 e = 1.5 / size; vec4 c = T(uv); vec3 d = T(uv + e).rgb - T(uv - e).rgb; o = vec4(mix(c.rgb, clamp(vec3(0.5 + L(d) * 2.0), 0.0, 1.0) * c.a, a), c.a); }`,
  crt: `void main() { vec2 q = uv - 0.5; q *= 1.0 + dot(q, q) * 0.35 * a; vec2 p = q + 0.5; float in1 = step(0.0, p.x) * step(p.x, 1.0) * step(0.0, p.y) * step(p.y, 1.0); vec4 c = T(p);
  vec3 m = mod(floor(uv.x * size.x / 2.0), 3.0) == 0.0 ? vec3(1.2, 0.8, 0.8) : mod(floor(uv.x * size.x / 2.0), 3.0) == 1.0 ? vec3(0.8, 1.2, 0.8) : vec3(0.8, 0.8, 1.2);
  c.rgb *= mix(vec3(1.0), m * (0.8 + 0.2 * sin(p.y * size.y * 1.57)), a) * mix(1.0, in1, step(0.01, a)); o = vec4(min(c.rgb, c.a), c.a); }`,
  snow: `void main() { vec4 c = T(uv); float s = 0.0; for (int i = 0; i < 5; i++) { float f = float(i), n = 7.0 + f * 5.0; vec2 q = uv * vec2(size.x / size.y, 1.0) * n; q.y += time * (1.6 + f * 0.7); q.x += sin(time * 0.6 + f * 2.0 + floor(q.y) * 1.3) * 0.5;
  vec2 g = floor(q), p = vec2(R(g + f * 17.0), R(g * 1.7 + f * 31.0)) * 0.7 + 0.15; s += smoothstep(0.16, 0.03, length(fract(q) - p)) * step(0.45, R(g + 90.0 + f)) * (1.0 - f * 0.13); } o = vec4(min(c.rgb + s * a * c.a, c.a), c.a); }`,
  rain: `void main() { vec4 c = T(uv); float s = 0.0; for (int i = 0; i < 4; i++) { float f = float(i); vec2 q = uv * vec2(size.x / size.y, 1.0); q.x += q.y * 0.12; q *= vec2(45.0 + f * 22.0, 2.4 + f * 0.6); float col = floor(q.x); q.y += time * (7.0 + f * 1.5) + R(vec2(col, f)) * 9.0; s += smoothstep(0.5, 0.1, abs(fract(q.x) - 0.5)) * smoothstep(0.75, 1.0, fract(q.y)) * step(0.55, R(vec2(col, floor(q.y) + f * 7.0))) * 0.5; } o = vec4(min(c.rgb * (1.0 - 0.25 * a) + s * a * c.a, c.a), c.a); }`,
  sparkle: `void main() { vec4 c = T(uv); float s = 0.0; for (int i = 0; i < 3; i++) { float f = float(i); vec2 q = uv * vec2(size.x / size.y, 1.0) * (6.0 + f * 4.0), g = floor(q), p = fract(q) - 0.5 - (vec2(R(g + f), R(g * 1.3 + f + 5.0)) - 0.5) * 0.5; float t = max(0.0, sin(time * (1.5 + R(g)) * 3.0 + R(g + 3.0) * 6.28)); s += t * step(0.6, R(g + 40.0 + f)) * (0.012 / (abs(p.x) * abs(p.y) * 40.0 + 0.012)) * smoothstep(0.5, 0.0, length(p)); } o = vec4(min(c.rgb + vec3(1.0, 0.93, 0.75) * s * a * c.a, c.a), c.a); }`,
  leak: `void main() { vec4 c = T(uv); float x = 0.5 + 0.55 * sin(time * 0.9), y = 0.5 + 0.4 * cos(time * 0.7); float k = smoothstep(0.75, 0.0, length((uv - vec2(x, 1.0 - y * 0.4)) * vec2(1.3, 0.8))), m = smoothstep(0.6, 0.0, length((uv - vec2(1.0 - x, 0.1)) * vec2(0.9, 1.3))); vec3 g = vec3(1.0, 0.45, 0.12) * k + vec3(0.9, 0.15, 0.4) * m * 0.7; o = vec4(min(c.rgb + (vec3(c.a) - c.rgb) * g * a, c.a), c.a); }`,
  rgb: `void main() { vec2 d = vec2(a * 0.025, 0.0); vec4 m = T(uv), l = T(uv + d), r = T(uv - d); o = vec4(l.r, m.g, r.b, max(m.a, max(l.a, r.a))); }`,
  glitch: `void main() {
  float k = floor(time * 12.0), line = floor(uv.y * 22.0), on = step(1.0 - a * 0.45, R(vec2(line * 7.1, k * 3.7)));
  vec2 q = uv + vec2((R(vec2(line * 3.3 + 9.0, k)) - 0.5) * 0.25 * a * on, 0.0); float d = a * 0.014 * (0.4 + R(vec2(k, 2.0)));
  vec4 m = T(q), l = T(q + vec2(d, 0.0)), r = T(q - vec2(d, 0.0)); o = vec4(l.r, m.g, r.b, m.a); }`,
  vhs: `void main() {
  vec2 q = uv; q.x += (sin(uv.y * 70.0 + time * 7.0) * 0.0015 + (R(vec2(floor(uv.y * 240.0), floor(time * 25.0))) - 0.5) * 0.006) * a;
  float band = smoothstep(0.06, 0.0, abs(fract(uv.y + time * 0.13) - 0.5)); q.x += band * 0.02 * a;
  vec4 m = T(q); vec4 b = (T(q + vec2(0.006 * a, 0.0)) + T(q + vec2(0.012 * a, 0.0))) / 2.0;
  vec3 c = mix(m.rgb, vec3(b.r, m.g, T(q - vec2(0.006 * a, 0.0)).b), 0.8);
  c = mix(c, vec3(L(c)), 0.25 * a) * (1.0 - 0.18 * a * step(0.5, fract(uv.y * size.y / 4.0))) + (R(uv * size + time * 60.0) - 0.5) * 0.14 * a * m.a;
  o = vec4(clamp(c, 0.0, m.a), m.a); }`,
  grain: `void main() { vec4 c = T(uv); float n = R(floor(uv * size / 1.5) + floor(time * 24.0) * 17.0) - 0.5; o = vec4(clamp(c.rgb + n * 0.45 * a * c.a, 0.0, c.a), c.a); }`,
  pixel: `void main() { float s = max(1.0, a * size.y * 0.08); o = T((floor(uv * size / s) + 0.5) * s / size); }`,
  shake: `void main() { float k = floor(time * 15.0); vec2 d = (vec2(R(vec2(k, 1.0)), R(vec2(k, 8.0))) - 0.5) * 0.09 * a; o = T((uv - 0.5) * (1.0 - 0.1 * a) + 0.5 + d); }`,
  zoomblur: `void main() { vec4 s = vec4(0.0); for (int i = 0; i < 20; i++) s += T(0.5 + (uv - 0.5) * (1.0 - a * 0.35 * float(i) / 20.0)); o = s / 20.0; }`,
  mirror: `void main() { o = mix(T(uv), T(vec2(uv.x > 0.5 ? 1.0 - uv.x : uv.x, uv.y)), step(0.01, a)); }`,
  kaleido: `void main() { vec2 q = (uv - 0.5) * vec2(size.x / size.y, 1.0); float r = length(q), seg = 6.28318 / (4.0 + floor(a * 8.0)), t = mod(atan(q.y, q.x) + time * 0.2, seg); t = abs(t - seg / 2.0);
  o = T(abs(vec2(cos(t), sin(t)) * r * vec2(size.y / size.x, 1.0)) + 0.25); }`,
  glow: `void main() { vec4 c = T(uv); vec3 s = vec3(0.0); float n = 0.0;
  for (int i = 0; i < 40; i++) { float r = sqrt(float(i) + 0.5) / 6.3, t = float(i) * 2.39996; vec3 v = T(uv + vec2(cos(t), sin(t) * size.x / size.y) * r * 0.05).rgb; s += v * smoothstep(0.35, 0.9, L(v)) * (1.2 - r); n += 1.2 - r; }
  o = vec4(min(c.rgb + s / n * a * 1.6, c.a), c.a); }`,
  sketch: `void main() { vec2 e = 1.5 / size; float gx = 0.0, gy = 0.0;
  for (int i = -1; i <= 1; i++) { float k = i == 0 ? 2.0 : 1.0; gx += k * (L(T(uv + e * vec2(1.0, i)).rgb) - L(T(uv + e * vec2(-1.0, i)).rgb)); gy += k * (L(T(uv + e * vec2(i, 1.0)).rgb) - L(T(uv + e * vec2(i, -1.0)).rgb)); }
  vec4 c = T(uv); float g = clamp(1.0 - length(vec2(gx, gy)) * 1.6, 0.0, 1.0); o = vec4(mix(c.rgb, vec3(g) * c.a, a), c.a); }`,
  film: `void main() { vec4 c = T(uv + vec2(0.0, (R(vec2(floor(time * 12.0), 3.0)) - 0.5) * 0.008 * a)); vec3 sep = L(c.rgb) * vec3(1.08, 0.92, 0.7);
  float f = 1.0 - 0.18 * a * R(vec2(floor(time * 16.0), 5.0)), v = smoothstep(0.95, 0.35, length(uv - 0.5) * 1.2);
  float x = R(vec2(floor(time * 8.0), 11.0)), scratch = step(abs(uv.x - x), 0.0009) * 0.4 * a; float n = (R(floor(uv * size / 2.0) + floor(time * 24.0) * 13.0) - 0.5) * 0.22 * a;
  o = vec4(clamp((mix(c.rgb, sep, a) * f * mix(1.0, v, a)) + (scratch + n) * c.a, 0.0, c.a), c.a); }`,
  fisheye: `void main() { vec2 q = uv - 0.5; float r = length(q) * 1.4142; o = T(0.5 + q * mix(1.0, 0.45 + 0.55 * r * r, a)); }`,
  halftone: `void main() { float s = max(3.0, size.y * (0.006 + 0.02 * a)); mat2 m = mat2(0.7071, -0.7071, 0.7071, 0.7071); vec2 g = m * uv * size / s, c = (floor(g) + 0.5);
  vec4 v = T(transpose(m) * c * s / size); float r = sqrt(1.0 - L(v.rgb)) * 0.72, d = smoothstep(r, r - 0.12, length(g - c)); o = vec4(mix(vec3(0.97, 0.95, 0.9) * v.a, v.rgb * 0.45, d), v.a); }`,
  poster: `void main() { vec4 c = T(uv); float n = mix(12.0, 3.0, a); o = vec4(floor(c.rgb * n + 0.5) / n * step(0.001, c.a), c.a); o.rgb = min(o.rgb, o.a); }`,
  skin: `void main() { vec4 c = T(uv); vec3 s = vec3(0.0); float n = 0.0; for (int i = 0; i < 36; i++) { float r = sqrt(float(i) + 0.5) / 6.0, t = float(i) * 2.39996; vec3 v = T(uv + vec2(cos(t), sin(t) * size.x / size.y) * r * 0.012).rgb; float d = distance(v, c.rgb), w = exp(-d * d * 90.0); s += v * w; n += w; }
  vec3 k = c.rgb / max(c.a, 0.001); float cb = dot(k, vec3(-0.1687, -0.3313, 0.5)), cr = dot(k, vec3(0.5, -0.4187, -0.0813)); float m = smoothstep(0.015, 0.05, cr) * smoothstep(0.24, 0.17, cr) * smoothstep(0.02, -0.02, cb) * smoothstep(0.1, 0.25, L(k)); o = vec4(mix(c.rgb, s / max(n, 0.001) * mix(1.0, 1.05, a), m * a), c.a); o.rgb = min(o.rgb, o.a); }`,
  clean: `void main() { vec4 c = T(uv); vec3 s = c.rgb; float n = 1.0; vec2 e = 1.0 / size; for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { vec3 v = T(uv + vec2(x, y) * e).rgb; float d = distance(v, c.rgb), w = exp(-d * d / (0.0008 + a * a * 0.03)) * exp(-float(x * x + y * y) / 9.0); s += v * w; n += w; } o = vec4(s / n, c.a); }`,
  zoomwave: `void main() { float k = 0.5 + 0.5 * sin(time * 3.0); o = T((uv - 0.5) * (1.0 - 0.3 * a * k) + 0.5); }`,
  ghost: `void main() { vec2 q = uv - 0.5; vec4 c = T(uv); vec3 s = c.rgb; for (int i = 1; i <= 4; i++) { float f = float(i); s = max(s, T(q * (1.0 - f * 0.05 * a) + 0.5 + vec2(sin(time * 2.0 + f), cos(time * 1.6 + f)) * 0.012 * f * a).rgb * (0.85 - f * 0.16)); } o = vec4(min(s, c.a), c.a); }`,
  oil: `void main() { vec2 e = (1.0 + a * 4.0) / size; vec3 best = vec3(0.0); float low = 1e9; for (int q = 0; q < 4; q++) { vec2 g = vec2(q == 0 || q == 2 ? -1.0 : 1.0, q < 2 ? -1.0 : 1.0); vec3 m = vec3(0.0), v = vec3(0.0); for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec3 t = T(uv + g * vec2(x, y) * e * 0.75).rgb; m += t; v += t * t; } m /= 16.0; v = abs(v / 16.0 - m * m); float d = v.r + v.g + v.b; if (d < low) { low = d; best = m; } } o = vec4(best, T(uv).a); }`,
  letterbox: `void main() { vec4 c = T(uv); float b = 0.16 * a; o = vec4(c.rgb * step(b, uv.y) * step(uv.y, 1.0 - b), c.a); }`,
  // Personenfunktionen: M(uv) ist die Wahrscheinlichkeit, dass dort eine Person ist
  gain: `uniform float gain; void main() { vec4 c = T(uv); o = vec4(min(c.rgb * gain, c.a), c.a); }`,
  // Vergrößern entlang der Kanten: Der Filter streckt sich längs jeder Kante, so bleiben Linien glatt statt stufig
  upscale: `uniform vec2 from; void main() { vec2 p = uv * from - 0.5, b = floor(p), f = p - b; vec4 c[16]; float l[16];
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec4 v = T((b + vec2(x, y) - 0.5) / from); c[y * 4 + x] = v; l[y * 4 + x] = L(v.rgb); }
  float xx = 0.0, yy = 0.0, xy = 0.0; for (int y = 1; y < 3; y++) for (int x = 1; x < 3; x++) { int i = y * 4 + x; float gx = l[i + 1] - l[i - 1], gy = l[i + 4] - l[i - 4], w = (x == 1 ? 1.0 - f.x : f.x) * (y == 1 ? 1.0 - f.y : f.y); xx += gx * gx * w; yy += gy * gy * w; xy += gx * gy * w; }
  float d = sqrt((xx - yy) * (xx - yy) + 4.0 * xy * xy), e = d / (xx + yy + 1e-5) * smoothstep(0.0002, 0.01, xx + yy), t = 0.5 * atan(2.0 * xy, xx - yy + 1e-7); vec2 n = vec2(cos(t), sin(t));
  vec4 s = vec4(0.0), lo = min(min(c[5], c[6]), min(c[9], c[10])), hi = max(max(c[5], c[6]), max(c[9], c[10])); float sum = 0.0;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) { vec2 q = vec2(x, y) - 1.0 - f; float r = length(vec2(dot(q, n) * mix(1.0, 1.12, e), dot(q, vec2(-n.y, n.x)) * mix(1.0, 0.55, e))); float w = r < 0.001 ? 1.0 : r < 2.0 ? 2.0 * sin(3.14159 * r) * sin(1.5708 * r) / (9.8696 * r * r) : 0.0; s += c[y * 4 + x] * w; sum += w; }
  o = clamp(s / sum, lo - (hi - lo) * 0.06, hi + (hi - lo) * 0.06); o.a = clamp(o.a, 0.0, 1.0); o.rgb = clamp(o.rgb, 0.0, o.a); }`,
  crisp: `uniform float reach; void main() { vec4 c = T(uv); vec2 e = reach / size; vec3 n = T(uv + vec2(0, e.y)).rgb, s = T(uv - vec2(0, e.y)).rgb, w = T(uv - vec2(e.x, 0)).rgb, k = T(uv + vec2(e.x, 0)).rgb, m = (n + s + w + k) * 0.25; vec3 lo = min(c.rgb, min(min(n, s), min(w, k))), hi = max(c.rgb, max(max(n, s), max(w, k)));
  float span = L(hi - lo); vec3 v = c.rgb + (c.rgb - m) * a * 2.4 * smoothstep(0.008, 0.05, span) * (1.0 - 0.5 * smoothstep(0.3, 0.8, span)); vec3 room = (hi - lo) * 0.12; o = vec4(clamp(clamp(v, lo - room, hi + room), 0.0, c.a), c.a); }`,
  // Bildrauschen: vergleicht kleine Muster in der Umgebung und mittelt nur gleiche; Farbrauschen wird stärker geglättet
  quiet: `void main() { vec4 c = T(uv); vec2 e = 1.0 / size; float h = 0.0006 + a * a * 0.016; vec3 s = vec3(0.0); float sw = 0.0, cw = 0.0; vec2 cs = vec2(0.0); vec3 p[5]; vec2 k[5] = vec2[5](vec2(0.0), vec2(1.0, 0.0), vec2(-1.0, 0.0), vec2(0.0, 1.0), vec2(0.0, -1.0)); for (int i = 0; i < 5; i++) p[i] = T(uv + k[i] * e).rgb;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { vec2 q = uv + vec2(x, y) * e; float d = 0.0; vec3 mid = vec3(0.0); for (int i = 0; i < 5; i++) { vec3 t = T(q + k[i] * e).rgb; if (i == 0) mid = t; vec3 z = t - p[i]; d += dot(z, z); } d /= 5.0; float w = exp(-max(0.0, d - h * 0.35) / h), v = exp(-max(0.0, d - h * 0.35) / (h * 3.0)); s += mid * w; sw += w; float g = L(mid); cs += vec2(mid.r - g, mid.b - g) * v; cw += v; }
  vec3 v = s / sw; float g = L(v); vec2 ch = cs / cw; vec3 z = vec3(g + ch.x, 0.0, g + ch.y); z.g = (g - 0.2126 * z.r - 0.0722 * z.b) / 0.7152; v = mix(v, z, 0.7); o = vec4(clamp(mix(c.rgb, v, smoothstep(0.0, 0.08, a)), 0.0, c.a), c.a); }`,
  // Rauschen über die Zeit: ruhige Stellen übernehmen das vorige, schon beruhigte Bild
  calm: `void main() { vec4 c = T(uv); vec2 e = 1.0 / size; vec3 d = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 q = uv + vec2(x, y) * e * 1.5; d += T(q).rgb - texture(plate, vec2(q.x, 1.0 - q.y)).rgb; } float m = length(d / 9.0); vec4 b = texture(plate, vec2(uv.x, 1.0 - uv.y)); o = mix(c, b, (0.35 + 0.45 * a) * (1.0 - smoothstep(0.012, 0.03 + 0.03 * a, m))); }`,
  enhance: `void main() { vec4 c = T(uv); vec2 e = 1.0 / size; vec3 s = c.rgb, lo = c.rgb, hi = c.rgb, far = vec3(0.0); float n = 1.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec3 t = T(uv + vec2(x, y) * e).rgb; float d = distance(t, c.rgb), w = exp(-d * d / 0.004) * exp(-float(x * x + y * y) / 4.0); s += t * w; n += w; if (abs(x) + abs(y) <= 2) { lo = min(lo, t); hi = max(hi, t); } far += t; }
  s /= n; far /= 25.0; vec3 d = s - far; float edge = smoothstep(0.006, 0.05, abs(L(d))); vec3 v = mix(c.rgb, s, a * 0.85 * (1.0 - edge)) + d * edge * a * 1.5;
  vec3 room = (hi - lo) * 0.25 * a; v = clamp(v, lo - room, hi + room); float l = L(v); v = mix(vec3(l), v, 1.0 + 0.08 * a); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  // Fläche entfernen: von jedem Punkt in alle Richtungen bis zum Rand laufen und die Randfarben nach Nähe mischen
  erase: `void main() { vec4 c = T(uv); float m = M(uv); if (m < 0.004) { o = c; return; } vec3 s = vec3(0.0); float n = 0.0, ratio = size.x / size.y, turn = R(uv * size) * 0.196;
  for (int i = 0; i < 32; i++) { float t = float(i) * 0.19635 + turn; vec2 d = vec2(cos(t), sin(t) * ratio); float r = 0.004; int k = 0; for (; k < 48; k++) { if (M(uv + d * r) < 0.004) break; r *= 1.09; r += 0.0015; } vec2 p = uv + d * (r + 0.004); if (k == 48 || p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) continue;
    vec3 v = (T(p).rgb + T(p + d * 0.006).rgb + T(p + d * 0.012).rgb) / 3.0; float w = 1.0 / (r * r + 0.0002); s += v * w; n += w; }
  vec3 v = n > 0.0 ? s / n : c.rgb; v += (R(uv * size + floor(time * 24.0)) - 0.5) * 0.012; o = vec4(mix(c.rgb, clamp(v, 0.0, 1.0) * c.a, smoothstep(0.0, 0.35, m)), c.a); }`,
  patch: `void main() { vec4 c = T(uv); vec3 v = texture(plate, vec2(uv.x, 1.0 - uv.y)).rgb; o = vec4(mix(c.rgb, v * c.a, smoothstep(0.0, 0.5, M(uv))), c.a); }`,
  // Zwischenbild: mask ist das Bewegungsfeld (rot waagerecht, grün senkrecht), plate das nächste Bild
  flow: `uniform float reach; void main() { vec2 f = (texture(mask, vec2(uv.x, 1.0 - uv.y)).rg - 0.50196) * reach * vec2(1.0, -1.0); vec2 p = uv - f * a, q = uv + f * (1.0 - a); vec4 x = T(p), y = texture(plate, vec2(q.x, 1.0 - q.y)); float d = distance(x.rgb, y.rgb);
  o = mix(mix(x, y, a), a < 0.5 ? x : y, smoothstep(0.25, 0.6, d)); }`,
  beauty: `uniform float smoothing, white, rosy; void main() { vec4 c = T(uv); vec3 s = vec3(0.0); float n = 0.0; for (int i = 0; i < 48; i++) { float r = sqrt(float(i) + 0.5) / 6.93, t = float(i) * 2.39996; vec3 v = T(uv + vec2(cos(t), sin(t) * size.x / size.y) * r * 0.014).rgb; float d = distance(v, c.rgb), w = exp(-d * d * 70.0); s += v * w; n += w; }
  vec3 k = c.rgb / max(c.a, 0.001); float cb = dot(k, vec3(-0.1687, -0.3313, 0.5)), cr = dot(k, vec3(0.5, -0.4187, -0.0813)); float m = smoothstep(0.01, 0.05, cr) * smoothstep(0.26, 0.18, cr) * smoothstep(0.03, -0.02, cb) * smoothstep(0.08, 0.22, L(k)) * smoothstep(0.3, 0.6, M(uv));
  vec3 v = mix(c.rgb, s / max(n, 0.001), m * smoothing); v += v * (c.a - v) * white * 0.9 * m; v *= mix(vec3(1.0), vec3(1.07, 0.97, 0.985), rosy * m); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  shape: `uniform float cx, wide, top, bottom, hx, hy, hr, slim, tall, head;
  float inside(float r) { return smoothstep(2.2, 1.0, r); }
  void main() { vec2 p = vec2(uv.x, 1.0 - uv.y); float ratio = size.x / size.y;
  vec2 d = (p - vec2(hx, hy)) * vec2(ratio, 1.0); float r = length(d) / max(hr * 1.25, 0.001); p = vec2(hx, hy) + (p - vec2(hx, hy)) * (1.0 + head * 0.3 * inside(r));
  float hip = top + (bottom - top) * 0.52, lift = tall * 0.1 * (bottom - top), edge = hip - lift; if (tall != 0.0) p.y = p.y < edge ? p.y * hip / max(edge, 0.001) : p.y < bottom ? hip + (p.y - edge) * (bottom - hip) / max(bottom - edge, 0.001) : p.y;
  float x = (p.x - cx) / max(wide * 1.15, 0.001); p.x = cx + (p.x - cx) * (1.0 + slim * 0.3 * inside(abs(x)) * smoothstep(top - 0.02, top + 0.06, p.y));
  o = T(vec2(p.x, 1.0 - p.y)); }`,
  light: `uniform vec3 tone; uniform float lx, ly, power, dark; void main() { vec4 c = T(uv); vec2 g = vec2(0.0), q = vec2(1.0, size.x / size.y); for (int i = 1; i <= 4; i++) { float r = float(i) * 0.014; g += vec2(M(uv + vec2(r, 0.0) * q) - M(uv - vec2(r, 0.0) * q), M(uv + vec2(0.0, r) * q) - M(uv - vec2(0.0, r) * q)) / float(i); }
  vec2 e = 3.0 / size; float ll = max(c.a, 0.001); vec2 f = vec2(L(T(uv + vec2(e.x, 0.0)).rgb) - L(T(uv - vec2(e.x, 0.0)).rgb), L(T(uv + vec2(0.0, e.y)).rgb) - L(T(uv - vec2(0.0, e.y)).rgb)) / ll;
  vec3 normal = normalize(vec3(-g * 1.3 - f * 0.7, 0.75)), from = vec3((vec2(lx, ly) - (uv - 0.5) * 2.0) * vec2(size.x / size.y, 1.0), 0.7); float dist = length(from), lam = max(0.0, dot(normal, from / dist)) / (0.6 + dist * dist * 0.45), m = smoothstep(0.3, 0.7, M(uv));
  vec3 v = c.rgb * (1.0 - dark * mix(0.8, 0.5, m)); v += (c.rgb * 1.5 + 0.06 * c.a) * tone * lam * power * mix(0.3, 1.6, m); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyOutline: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float r = 0.004 + a * 0.012, k = smoothstep(0.35, 0.6, ring(uv, r)) * (1.0 - m); v = mix(v, tone * c.a, k); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyAura: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float k = near(uv, 0.05 + 0.1 * a) * (1.0 - m); v += tone * c.a * pow(k, 0.8) * 2.2 * a; o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyNeon: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float k = max(0.0, ring(uv, 0.006) - smoothstep(0.35, 0.65, M(uv))), g = near(uv, 0.05); vec3 n = mix(tone, 0.5 + 0.5 * cos(6.283 * (uv.y + time * 0.4 + vec3(0.0, 0.33, 0.67))), 0.35); v = v * (1.0 - 0.45 * a) + n * c.a * (k * 1.6 + g * (1.0 - m) * 1.1) * a; o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyEcho: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float t = time * 1.6; vec3 s = v; for (int i = 4; i >= 1; i--) { float f = float(i) * 0.055 * a; for (int j = 0; j < 2; j++) { vec2 p = uv + vec2(j == 0 ? f : -f, 0.0); float k = smoothstep(0.35, 0.65, M(p)) * (1.0 - float(i) * 0.17); s = mix(s, mix(T(p).rgb, tone * c.a, 0.25 + 0.1 * float(i)), k * 0.75); } } v = mix(s, c.rgb, m); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyFire: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float k = 0.0; for (int i = 1; i <= 8; i++) { float f = float(i) / 8.0; vec2 p = uv - vec2((cloud(vec2(uv.x * 9.0, uv.y * 7.0 - time * 3.0)) - 0.5) * 0.07 * f, f * (0.08 + 0.16 * a) * cloud(vec2(uv.x * 14.0, uv.y * 5.0 - time * 4.0 + f))); k = max(k, M(p) * (1.0 - f * 0.8)); } k *= 1.0 - m; vec3 fire = mix(tone * 0.9, vec3(1.0, 0.95, 0.6), smoothstep(0.35, 0.95, k)); v = mix(v, min(v + fire * c.a, c.a), smoothstep(0.12, 0.6, k) * a * 1.2); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodySparks: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float s = 0.0; for (int i = 0; i < 4; i++) { float f = float(i); vec2 q = uv * vec2(size.x / size.y, 1.0) * (16.0 + f * 7.0) - vec2(0.0, time * (1.5 + f * 0.5)), g = floor(q); vec2 p = fract(q) - 0.25 - 0.5 * vec2(R(g + f), R(g + f + 7.0)); s += smoothstep(0.12, 0.0, length(p)) * step(0.5, R(g + 31.0 * f)); } float k = ring(uv, 0.03 + 0.07 * a) * (1.0 - m); v += tone * c.a * s * k * 1.5 * a + tone * c.a * near(uv, 0.04) * (1.0 - m) * 0.4 * a; o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyElectric: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float k = 0.0; for (int i = 0; i < 3; i++) { float f = float(i), n = cloud(uv * 16.0 + vec2(f * 9.0, floor(time * 14.0) * 3.7 + f)) - 0.5; vec2 p = uv + vec2(n, cloud(uv.yx * 19.0 + f + floor(time * 14.0)) - 0.5) * 0.05 * (0.4 + a); float d = abs(near(p, 0.03) - 0.32); k += smoothstep(0.07, 0.0, d) * (1.0 - f * 0.25); } v += (tone * 0.9 + 0.35) * c.a * k * a * (1.0 - m * 0.7); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyHolo: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float n = 0.7 + 0.3 * sin(uv.y * size.y * 0.9 - time * 9.0), e = ring(uv, 0.005) - m * near(uv, 0.02); vec3 h = tone * c.a * (L(v) * 1.3 + 0.12) * n + tone * c.a * max(0.0, e) * 0.9; h *= 0.88 + 0.12 * step(0.1, R(vec2(floor(time * 18.0), 3.0))); v = mix(v, h, max(m, step(0.5, ring(uv, 0.005))) * a); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyBlur: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; v = mix(wide(uv, 0.008 + 0.05 * a).rgb, v, smoothstep(0.25, 0.6, M(uv))); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyGray: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; v = mix(mix(v, vec3(L(v)) * (1.0 - 0.25 * a), a), v, m); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyColor: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; v = mix(mix(v, tone * c.a, a), v, m); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodySpot: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float beam = smoothstep(0.55, 0.1, abs((uv.x - 0.5) * (1.6 - uv.y) * 1.4)); v = v * mix(1.0 - 0.85 * a, 1.0, m) + tone * c.a * beam * 0.22 * a * uv.y * (1.0 - m); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyPixel: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float s = max(2.0, size.y * (0.01 + 0.05 * a)); vec2 p = (floor(uv * size / s) + 0.5) * s / size; v = mix(T(p).rgb, v, m); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  bodyShadow: `${BODY_HELP}void main() { vec4 c = T(uv); float m = smoothstep(0.35, 0.65, M(uv)); vec3 v = c.rgb; float k = near(uv + vec2(-0.05, 0.025) * a, 0.03) * (1.0 - m); v *= 1.0 - 0.8 * k * min(1.0, a * 1.5); o = vec4(clamp(v, 0.0, c.a), c.a); }`,
  strobe: `void main() { vec4 c = T(uv); float f = exp(-6.0 * fract(time * 2.0)); o = vec4(mix(c.rgb, vec3(c.a), f * a * 0.9), c.a); }`,
};
export const EFFECTS = {
  glitch: 'Glitch', rgb: 'Farbversatz', vhs: 'VHS', film: 'Alter Film', grain: 'Filmkorn', glow: 'Leuchten', shake: 'Wackeln', strobe: 'Blitz',
  zoomblur: 'Zoom-Unschärfe', fisheye: 'Fischauge', mirror: 'Spiegel', kaleido: 'Kaleidoskop', pixel: 'Pixel', halftone: 'Rasterdruck', sketch: 'Skizze', poster: 'Plakat',
  wave: 'Wellen', swirl: 'Wirbel', ripple: 'Wasserringe', tiles: 'Mehrfachbild', beat: 'Zoom im Takt', blurry: 'Weichzeichner', neon: 'Neonkanten', nightcam: 'Nachtsicht', thermal: 'Wärmebild', duotone: 'Zweifarbig', negative: 'Negativ', emboss: 'Prägung', crt: 'Röhrenbild', snow: 'Schneefall', rain: 'Regen', sparkle: 'Funkeln', leak: 'Lichteinfall', skin: 'Haut glätten', clean: 'Bildrauschen mindern', zoomwave: 'Atmen', ghost: 'Geisterbild', oil: 'Ölgemälde', letterbox: 'Kinobalken',
};
/** Effekte an der Person; jede hat eine eigene Farbe. */
export const BODY = { bodyOutline: ['Umriss', '#ffffff'], bodyAura: ['Aura', '#4fd8ff'], bodyNeon: ['Neonkontur', '#ff3fa4'], bodyEcho: ['Doppelgänger', '#8f6bff'], bodyFire: ['Flammen', '#ff6a1a'], bodySparks: ['Funkenregen', '#ffd36b'], bodyElectric: ['Blitze', '#6bb8ff'], bodyHolo: ['Hologramm', '#46e6d0'], bodyShadow: ['Schlagschatten', '#000000'], bodySpot: ['Rampenlicht', '#fff2cc'], bodyBlur: ['Hintergrund unscharf', '#ffffff'], bodyGray: ['Hintergrund grau', '#ffffff'], bodyColor: ['Hintergrund einfarbig', '#1d4ed8'], bodyPixel: ['Hintergrund verpixelt', '#ffffff'] };
export const defaultChroma = () => ({ color: '#00c800', strength: 0.35, soft: 0.15, spill: 0.6 });

let gpu;
function setup() {
  const canvas = new OffscreenCanvas(16, 16);
  const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, antialias: false });
  if (!gl) throw new Error('Effekte brauchen WebGL 2, das hier nicht verfügbar ist.');
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const texture = (kind = gl.TEXTURE_2D) => {
    const t = gl.createTexture(); gl.bindTexture(kind, t);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(kind, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) if (k !== gl.TEXTURE_WRAP_R || kind === gl.TEXTURE_3D) gl.texParameteri(kind, k, gl.CLAMP_TO_EDGE);
    return t;
  };
  const source = texture(), targets = [0, 1].map(() => ({ tex: texture(), fbo: gl.createFramebuffer(), w: 0, h: 0 }));
  return { canvas, gl, texture, source, targets, extra: [texture(), texture()], programs: new Map(), curves: new WeakMap(), luts: new WeakMap() };
}
function program(name) {
  const { gl, programs } = gpu;
  if (!programs.has(name)) {
    const pr = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, HEAD + SHADERS[name]]]) {
      const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`${name}: ${gl.getShaderInfoLog(s)}`);
      gl.attachShader(pr, s);
    }
    gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(pr)}`);
    programs.set(name, { pr, at: new Map() });
  }
  return programs.get(name);
}

/** Schickt ein Bild durch die Durchgänge. Die gelieferte Leinwand gilt bis zum nächsten Aufruf. */
export function process(frame, w, h, passes, time = 0) {
  if (!gpu || gpu.gl.isContextLost()) gpu = setup();
  const { canvas, gl, source, targets, texture } = gpu;
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, source);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
  let input = source;
  const list = passes[0]?.name === 'upscale' ? passes : [{ name: 'copy' }, ...passes];
  list.forEach((pass, i) => {
    const { pr, at } = program(pass.name), loc = (n) => { if (!at.has(n)) at.set(n, gl.getUniformLocation(pr, n)); return at.get(n); };
    gl.useProgram(pr);
    const last = i === list.length - 1, target = last ? null : targets[i % 2];
    if (target && (target.w !== w || target.h !== h)) {
      gl.bindTexture(gl.TEXTURE_2D, target.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.tex, 0);
      target.w = w; target.h = h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fbo ?? null);
    gl.uniform1i(loc('src'), 0); gl.uniform1f(loc('flip'), i === 0 ? 1 : 0); gl.uniform2f(loc('size'), w, h); gl.uniform1f(loc('time'), time); gl.uniform1f(loc('a'), pass.amount ?? 1);
    for (const [k, v] of Object.entries(pass.uniforms ?? {})) { if (Array.isArray(v)) v.length === 2 ? gl.uniform2f(loc(k), v[0], v[1]) : gl.uniform3fv(loc(k), v); else gl.uniform1f(loc(k), v); }
    for (const [k, unit] of [['mask', 3], ['plate', 4]]) if (pass[k]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, gpu.extra[unit - 3]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pass[k]); gl.uniform1i(loc(k), unit); gl.activeTexture(gl.TEXTURE0); }
    if (pass.name === 'grade') {
      gl.activeTexture(gl.TEXTURE1);
      if (!gpu.curves.has(pass.table)) { gpu.curves.set(pass.table, texture()); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, pass.table); }
      gl.bindTexture(gl.TEXTURE_2D, gpu.curves.get(pass.table)); gl.uniform1i(loc('curves'), 1);
      gl.activeTexture(gl.TEXTURE2);
      const lut = pass.lut ?? EMPTY_LUT;
      if (!gpu.luts.has(lut)) { gpu.luts.set(lut, texture(gl.TEXTURE_3D)); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, lut.size, lut.size, lut.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.data); }
      gl.bindTexture(gl.TEXTURE_3D, gpu.luts.get(lut)); gl.uniform1i(loc('lut'), 2); gl.uniform1f(loc('lutSize'), lut.size);
      gl.activeTexture(gl.TEXTURE0);
    }
    gl.bindTexture(gl.TEXTURE_2D, input);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    input = target?.tex;
  });
  return canvas;
}
const EMPTY_LUT = { size: 2, data: new Uint8Array(32) };
