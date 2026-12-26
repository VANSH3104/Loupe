/**
 * Dual-clip GLSL transitions, shared by preview and export.
 *
 * Contract (gl-transitions style): a body defines `vec4 transition(vec2 uv)`
 * (uv origin bottom-left) and may call `getFromColor(uv)` / `getToColor(uv)`
 * and read `progress` (0..1), `ratio` (width / height) and `u_resolution`.
 * The wrapper declares `u_from`, `u_to`, `u_progress`, `ratio`, `u_resolution`.
 * Colours are premultiplied. progress 0 must be exactly `from`, 1 exactly `to`.
 */
import type { GlTransitionId } from "@/types/editor";

export interface GlTransition {
  id: GlTransitionId;
  name: string;
  body: string;
}

export const GL_TRANSITIONS: readonly GlTransition[] = [
  {
    id: "dissolve",
    name: "Grain Dissolve",
    body: `
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  float n = hash(floor(uv * vec2(ratio, 1.0) * (180.0 / sqrt(k))));
  float edge = 0.1 / k;
  float t = smoothstep(n - edge, n + edge, p * (1.0 + 2.0 * edge) - edge);
  return mix(getFromColor(uv), getToColor(uv), t);
}`,
  },
  {
    id: "wipe",
    name: "Soft Wipe",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float edgeWidth = 0.05 / clamp(u_intensity, 0.25, 2.5);
  float edge = p * (1.0 + 2.0 * edgeWidth) - edgeWidth;
  return mix(getToColor(uv), getFromColor(uv), smoothstep(edge - edgeWidth, edge + edgeWidth, uv.x));
}`,
  },
  {
    id: "crosswarp",
    name: "Cross Warp",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  float warp = min(k, 1.6) * 0.45;
  float spread = 0.5 * min(k, 1.5);
  float t = smoothstep(0.0, 1.0, p * (1.0 + spread) - (1.0 - uv.x) * spread);
  vec2 c = uv - 0.5;
  vec2 uvFrom = clamp(c * (1.0 - t * warp) + 0.5, 0.0, 1.0);
  vec2 uvTo = clamp(c * (1.0 - (1.0 - t) * warp) + 0.5, 0.0, 1.0);
  return mix(getFromColor(uvFrom), getToColor(uvTo), t);
}`,
  },
  {
    id: "zoom",
    name: "Zoom Through",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  vec2 c = uv - 0.5;
  float z = 0.45 * min(clamp(u_intensity, 0.25, 2.5), 1.8);
  vec2 uvA = clamp(c * (1.0 - z * p) + 0.5, 0.0, 1.0);
  vec2 uvB = clamp(c * (1.0 + z * (p - 1.0)) + 0.5, 0.0, 1.0);
  return mix(getFromColor(uvA), getToColor(uvB), smoothstep(0.15, 0.85, p));
}`,
  },
  {
    id: "slide",
    name: "Push Slide",
    body: `
vec4 transition(vec2 uv) {
  float p = smoothstep(0.0, 1.0, clamp(progress, 0.0, 1.0));
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float x = uv.x + p;
  return x < 1.0 ? getFromColor(vec2(x, uv.y)) : getToColor(vec2(x - 1.0, uv.y));
}`,
  },
  {
    id: "circle",
    name: "Circle Open",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  vec2 d = (uv - 0.5) * vec2(ratio, 1.0);
  float radius = p * (length(vec2(ratio, 1.0) * 0.5) + 0.04) - 0.02;
  return mix(getToColor(uv), getFromColor(uv), smoothstep(radius - 0.02, radius + 0.02, length(d)));
}`,
  },
  {
    id: "flash",
    name: "Flash",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  float env = pow(sin(p * 3.14159265), 1.45);
  vec2 dir = (uv - 0.5) * (0.008 * env * k);
  vec4 fromC = vec4(
    getFromColor(clamp(uv + dir, 0.0, 1.0)).r,
    getFromColor(uv).g,
    getFromColor(clamp(uv - dir, 0.0, 1.0)).b,
    getFromColor(uv).a
  );
  vec4 toC = vec4(
    getToColor(clamp(uv + dir, 0.0, 1.0)).r,
    getToColor(uv).g,
    getToColor(clamp(uv - dir, 0.0, 1.0)).b,
    getToColor(uv).a
  );
  float cut = smoothstep(0.38, 0.62, p);
  vec4 base = mix(fromC, toC, cut);
  float whiteMix = clamp(env * k, 0.0, 1.0);
  float bloom = env * 0.25 * k;
  vec3 rgb = mix(base.rgb, vec3(1.0) * base.a, whiteMix) + vec3(1.0) * bloom * (1.0 - whiteMix) * base.a;
  return vec4(clamp(rgb, 0.0, 1.0), base.a);
}`,
  },
  {
    id: "film-burn",
    name: "Film Burn",
    body: `
float fbHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float fbNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(fbHash(i), fbHash(i + vec2(1.0, 0.0)), u.x),
    mix(fbHash(i + vec2(0.0, 1.0)), fbHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float fbFbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * fbNoise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  vec4 fromC = getFromColor(uv);
  vec4 toC = getToColor(uv);
  float n = fbFbm(uv * vec2(ratio * 2.5, 2.5) + vec2(p * 1.4, -p * 0.7));
  float burn = smoothstep(0.0, 0.5, p) * (1.0 - smoothstep(0.5, 1.0, p));
  float k = clamp(u_intensity, 0.25, 2.5);
  float leak = smoothstep(0.25, 0.85, n + burn * 0.65 - 0.35) * burn;
  float cut = smoothstep(n * 0.35 + 0.15, n * 0.35 + 0.55, p);
  vec4 base = mix(fromC, toC, cut);
  vec3 warm = mix(vec3(1.0, 0.38, 0.08), vec3(1.0, 0.9, 0.55), leak);
  vec3 rgb = base.rgb + warm * leak * 1.35 * k * base.a;
  return vec4(clamp(rgb, 0.0, 1.0), base.a);
}`,
  },
  {
    id: "grid",
    name: "Grid",
    body: `
float gridHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  vec2 g = vec2(6.0, 4.0);
  vec2 cell = floor(uv * g);
  vec2 lc = fract(uv * g);
  float order = 0.0;
  if (u_mode < 0.5) {
    // 0: Horizontal sweep (left -> right)
    order = cell.x / max(1.0, g.x - 1.0);
  } else if (u_mode < 1.5) {
    // 1: Vertical sweep (top -> bottom)
    order = 1.0 - cell.y / max(1.0, g.y - 1.0);
  } else if (u_mode < 2.5) {
    // 2: Random scatter
    order = gridHash(cell);
  } else {
    // 3: Center radial
    vec2 center = (g - 1.0) * 0.5;
    order = length(cell - center) / max(0.001, length(center));
  }
  float stagger = 0.55;
  float tp = smoothstep(0.0, 1.0, clamp(p * (1.0 + stagger) - order * stagger, 0.0, 1.0));
  float s = abs(cos(tp * 3.14159265));
  vec2 c = lc - 0.5;
  if (u_mode > 0.5 && u_mode < 1.5) {
    c.y /= max(s, 0.001);
  } else {
    c.x /= max(s, 0.001);
  }
  float gap = 0.04 * min(k, 1.6) * sin(tp * 3.14159265);
  if (max(abs(c.x), abs(c.y)) > 0.5 - gap) {
    return vec4(0.0, 0.0, 0.0, 1.0);
  }
  vec2 q = clamp((cell + c + 0.5) / g, 0.0, 1.0);
  return tp < 0.5 ? getFromColor(q) : getToColor(q);
}`,
  },
  {
    id: "grid-shift-unwrap",
    name: "Grid Shift Unwrap",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.4, 2.2);
  vec2 g = vec2(3.0, 3.0);
  vec2 cell = floor(uv * g);
  vec2 lc = fract(uv * g);
  float rowDir = mod(cell.y, 2.0) < 0.5 ? 1.0 : -1.0;
  float rowDelay = (2.0 - cell.y) * 0.12 + cell.x * 0.06;
  float tp = smoothstep(0.0, 1.0, clamp((p * 1.32) - rowDelay, 0.0, 1.0));
  float ease = tp * tp * (3.0 - 2.0 * tp);
  // Dark grid hairline seams during shift
  float seam = 0.014 * sin(p * 3.14159265);
  if (lc.x < seam || lc.x > 1.0 - seam || lc.y < seam || lc.y > 1.0 - seam) {
    return vec4(0.02, 0.02, 0.03, 1.0);
  }
  // Simultaneous slide-shift + unwrap reveal of incoming clip
  float shift = ease * rowDir * k;
  float localX = lc.x - shift;
  vec2 fromUv = vec2(uv.x - ease * rowDir / g.x, uv.y);
  vec2 toUv = vec2(uv.x + (1.0 - ease) * rowDir / g.x, uv.y);
  if (rowDir > 0.0) {
    return localX >= 0.0 ? getFromColor(clamp(fromUv, 0.0, 1.0)) : getToColor(clamp(toUv, 0.0, 1.0));
  }
  return localX <= 1.0 ? getFromColor(clamp(fromUv, 0.0, 1.0)) : getToColor(clamp(toUv, 0.0, 1.0));
}`,
  },
  {
    id: "grid-snake",
    name: "Grid Snake",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  vec2 g = vec2(4.0, 3.0);
  vec2 cell = floor(uv * g);
  vec2 lc = fract(uv * g);
  float rowFromTop = (g.y - 1.0) - cell.y;
  float colInSnake = mod(rowFromTop, 2.0) < 0.5 ? cell.x : (g.x - 1.0 - cell.x);
  float idx = rowFromTop * g.x + colInSnake;
  float total = g.x * g.y - 1.0;
  float order = idx / max(1.0, total);
  float stagger = 0.62;
  float tp = smoothstep(0.0, 1.0, clamp(p * (1.0 + stagger) - order * stagger, 0.0, 1.0));
  float snakeDir = mod(rowFromTop, 2.0) < 0.5 ? 1.0 : -1.0;
  float seam = 0.016 * sin(p * 3.14159265);
  if (lc.x < seam || lc.x > 1.0 - seam || lc.y < seam || lc.y > 1.0 - seam) {
    return vec4(0.02, 0.02, 0.03, 1.0);
  }
  float slide = tp * snakeDir;
  float check = snakeDir > 0.0 ? lc.x - slide : (1.0 - lc.x) + slide;
  if (check < 0.0) {
    vec2 toUv = clamp((cell + vec2(lc.x + (1.0 - tp) * snakeDir * 0.25, lc.y)) / g, 0.0, 1.0);
    return getToColor(toUv);
  }
  vec2 fromUv = clamp((cell + vec2(lc.x - tp * snakeDir * 0.25, lc.y)) / g, 0.0, 1.0);
  return getFromColor(fromUv);
}`,
  },
  {
    id: "person-focus",
    name: "Person Focus",
    body: `
vec4 sampleDisc(bool fromTex, vec2 uv, float radiusPx) {
  vec4 acc = vec4(0.0);
  vec2 px = radiusPx / max(u_resolution, vec2(1.0));
  for (int i = 0; i < 16; i++) {
    float fi = float(i);
    float r = sqrt((fi + 0.5) / 16.0);
    float a = fi * 2.39996323;
    vec2 q = clamp(uv + vec2(cos(a), sin(a)) * r * px, 0.001, 0.999);
    acc += fromTex ? getFromColor(q) : getToColor(q);
  }
  return acc / 16.0;
}
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  float bell = sin(p * 3.14159265);
  float zoom = 1.0 + 0.08 * bell * min(k, 1.8);
  vec2 zUv = clamp((uv - vec2(0.5, 0.45)) / zoom + vec2(0.5, 0.45), 0.001, 0.999);
  vec2 d = (zUv - vec2(0.5, 0.45)) * vec2(ratio, 1.0);
  float fallbackMask = 1.0 - smoothstep(0.18, 0.58, length(d));
  float mA = u_hasFromMask > 0.5 ? texture(u_fromMask, zUv).a : fallbackMask;
  float mB = u_hasToMask > 0.5 ? texture(u_toMask, zUv).a : fallbackMask;
  float bgBlur = 22.0 * bell * k;
  vec4 sharpA = getFromColor(zUv);
  vec4 sharpB = getToColor(zUv);
  vec4 blurA = bgBlur > 0.5 ? sampleDisc(true, zUv, bgBlur) : sharpA;
  vec4 blurB = bgBlur > 0.5 ? sampleDisc(false, zUv, bgBlur) : sharpB;
  vec4 a = mix(blurA, sharpA, smoothstep(0.2, 0.8, mA));
  vec4 b = mix(blurB, sharpB, smoothstep(0.2, 0.8, mB));
  float cut = smoothstep(0.25, 0.75, p);
  vec4 res = mix(a, b, cut);
  vec4 blurMix = mix(blurA, blurB, cut);
  vec3 backdrop = mix(vec3(0.06, 0.06, 0.08), blurMix.rgb * 0.45, clamp(blurMix.a, 0.0, 1.0));
  vec3 rgb = res.rgb + backdrop * (1.0 - clamp(res.a, 0.0, 1.0));
  return vec4(clamp(rgb, 0.0, 1.0), 1.0);
}`,
  },
  {
    id: "directional-wipe",
    name: "Directional Wipe",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  vec2 dir = normalize(vec2(1.0, 0.65));
  float smoothness = 0.08 / clamp(u_intensity, 0.25, 2.5);
  vec2 v = normalize(dir);
  v /= abs(v.x) + abs(v.y);
  float d = v.x * 0.5 + v.y * 0.5;
  float m = (1.0 - step(p, 0.0)) * (1.0 - smoothstep(-smoothness, 0.0, v.x * uv.x + v.y * uv.y - (d - 0.5 + p * (1.0 + smoothness))));
  return mix(getFromColor(uv), getToColor(uv), m);
}`,
  },
  {
    id: "cross-zoom",
    name: "Cross Zoom",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  float strength = 0.35 * min(k, 1.8);
  vec2 center = vec2(0.5);
  float dissolve = smoothstep(0.15, 0.85, p);
  vec2 toCenter = center - uv;
  vec4 acc = vec4(0.0);
  float total = 0.0;
  float blurAmt = sin(p * 3.14159265) * strength;
  for (int i = 0; i < 12; i++) {
    float percent = (float(i) + 0.5) / 12.0;
    float weight = 4.0 * (percent - percent * percent);
    vec2 sampleUv = clamp(uv + toCenter * percent * blurAmt, 0.0, 1.0);
    acc += mix(getFromColor(sampleUv), getToColor(sampleUv), dissolve) * weight;
    total += weight;
  }
  return acc / max(total, 0.0001);
}`,
  },
  {
    id: "rgb-split",
    name: "RGB Split",
    body: `
float rgbHash(float n) { return fract(sin(n) * 43758.5453123); }
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  float burst = sin(p * 3.14159265);
  float row = floor(uv.y * 28.0);
  float jitter = (rgbHash(row + floor(p * 24.0)) - 0.5) * 0.06 * burst * k;
  float split = 0.025 * burst * k;
  vec2 baseUv = clamp(vec2(uv.x + jitter, uv.y), 0.0, 1.0);
  vec2 uvR = clamp(baseUv + vec2(split, 0.0), 0.0, 1.0);
  vec2 uvB = clamp(baseUv - vec2(split, 0.0), 0.0, 1.0);
  float cut = smoothstep(0.42, 0.58, p);
  vec4 cFrom = vec4(getFromColor(uvR).r, getFromColor(baseUv).g, getFromColor(uvB).b, getFromColor(baseUv).a);
  vec4 cTo = vec4(getToColor(uvR).r, getToColor(baseUv).g, getToColor(uvB).b, getToColor(baseUv).a);
  return mix(cFrom, cTo, cut);
}`,
  },
  {
    id: "window-slice",
    name: "Window Slice",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float count = 10.0;
  float smoothness = 0.45 / clamp(u_intensity, 0.5, 2.0);
  float pr = smoothstep(-smoothness, 0.0, uv.x - p * (1.0 + smoothness));
  float s = step(pr, fract(count * uv.x));
  return mix(getFromColor(uv), getToColor(uv), s);
}`,
  },
  {
    id: "portal-expand",
    name: "Portal Expand",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  vec2 c = (uv - 0.5) * vec2(ratio, 1.0);
  float dist = max(abs(c.x) / max(ratio, 0.001), abs(c.y)) * 2.0;
  float radius = smoothstep(0.0, 1.0, p);
  float edge = 0.035 / min(k, 1.8);
  float mask = 1.0 - smoothstep(radius - edge, radius + edge, dist);
  vec2 portalUv = clamp((uv - 0.5) / max(0.35 + 0.65 * radius, 0.001) + 0.5, 0.0, 1.0);
  vec4 inner = getToColor(portalUv);
  vec4 outer = getFromColor(uv);
  float rim = smoothstep(edge * 2.0, 0.0, abs(dist - radius)) * sin(p * 3.14159265);
  vec4 blended = mix(outer, inner, mask);
  return vec4(clamp(blended.rgb + vec3(rim * 0.35 * k) * blended.a, 0.0, 1.0), blended.a);
}`,
  },
  {
    id: "swirl",
    name: "Swirl",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  float radius = 1.0;
  vec2 c = uv - 0.5;
  float dist = length(c);
  if (dist < radius) {
    float percent = (radius - dist) / radius;
    float a = (p <= 0.5) ? mix(0.0, 1.0, p * 2.0) : mix(1.0, 0.0, (p - 0.5) * 2.0);
    float theta = percent * percent * a * 8.0 * min(k, 1.6) * 3.14159265 / 4.0;
    float s = sin(theta);
    float cs = cos(theta);
    c = vec2(dot(c, vec2(cs, -s)), dot(c, vec2(s, cs)));
  }
  vec2 q = clamp(c + 0.5, 0.0, 1.0);
  return mix(getFromColor(q), getToColor(q), smoothstep(0.25, 0.75, p));
}`,
  },
  {
    id: "radial",
    name: "Radial Wipe",
    body: `
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  vec2 rp = uv * 2.0 - 1.0;
  float a = atan(rp.y, rp.x);
  float pa = p * 6.28318530718 - 3.14159265359;
  float smoothness = 0.25 / clamp(u_intensity, 0.25, 2.5);
  return mix(getToColor(uv), getFromColor(uv), smoothstep(0.0, smoothness, a - pa));
}`,
  },
  {
    id: "silhouette-flash",
    name: "Silhouette Flash",
    body: `
float sfSampleMask(vec2 q, float cut) {
  float mA = u_hasFromMask > 0.5 ? texture(u_fromMask, clamp(q, 0.001, 0.999)).a : 0.0;
  float mB = u_hasToMask > 0.5 ? texture(u_toMask, clamp(q, 0.001, 0.999)).a : 0.0;
  if (u_hasFromMask > 0.5 && u_hasToMask > 0.5) return mix(mA, mB, cut);
  return u_hasFromMask > 0.5 ? mA : mB;
}
vec4 transition(vec2 uv) {
  float p = clamp(progress, 0.0, 1.0);
  if (p <= 0.0) return getFromColor(uv);
  if (p >= 1.0) return getToColor(uv);
  float k = clamp(u_intensity, 0.25, 2.5);
  float cut = smoothstep(0.45, 0.65, p);
  vec4 base = mix(getFromColor(uv), getToColor(uv), cut);
  float flashEnv = pow(sin(p * 3.14159265), 1.2);
  bool hasMask = u_hasFromMask > 0.5 || u_hasToMask > 0.5;
  if (!hasMask) {
    float luma = dot(base.rgb, vec3(0.299, 0.587, 0.114));
    float hi = clamp(smoothstep(0.45, 0.92, luma) * 0.45 * flashEnv * k, 0.0, 1.0);
    return vec4(clamp(mix(base.rgb, vec3(1.0) * base.a, hi), 0.0, 1.0), base.a);
  }
  float subj = (
    sfSampleMask(uv, cut) * 2.0 +
    sfSampleMask(uv + vec2(1.5, 0.0) / max(u_resolution, vec2(1.0)), cut) +
    sfSampleMask(uv - vec2(1.5, 0.0) / max(u_resolution, vec2(1.0)), cut) +
    sfSampleMask(uv + vec2(0.0, 1.5) / max(u_resolution, vec2(1.0)), cut) +
    sfSampleMask(uv - vec2(0.0, 1.5) / max(u_resolution, vec2(1.0)), cut)
  ) / 6.0;
  float subjMask = smoothstep(0.50, 0.70, subj);
  float whiteAmt = clamp(flashEnv * 1.25 * k, 0.0, 1.0) * subjMask;
  vec3 rgb = mix(base.rgb, vec3(1.0) * base.a, whiteAmt);
  if (u_outlineWidth > 0.01) {
    vec2 px = clamp(u_outlineWidth, 0.0, 20.0) / max(u_resolution, vec2(1.0));
    float maxN = subj;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.78539816;
      maxN = max(maxN, sfSampleMask(uv + vec2(cos(a), sin(a)) * px, cut));
    }
    float dilated = smoothstep(0.50, 0.70, maxN);
    float ring = clamp(dilated - subjMask, 0.0, 1.0) * clamp(flashEnv * 1.35, 0.0, 1.0);
    rgb = mix(rgb, clamp(u_outlineColor, 0.0, 1.0) * base.a, ring);
  }
  return vec4(clamp(rgb, 0.0, 1.0), base.a);
}`,
  },
];

const customGlTransitions = new Map<string, GlTransition>();

/**
 * Registers or updates a custom GLSL transition at runtime so AI-generated
 * transition presets can be evaluated by `renderGlTransitionToCanvas`.
 */
export function registerCustomGlTransition(transition: {
  id: string;
  name: string;
  body: string;
}): GlTransition {
  const id = transition.id.trim();
  const body = transition.body.trim();
  if (!id) throw new Error("Custom GL transition id is required");
  if (!/\btransition\s*\(\s*vec2\s+\w+\s*\)/.test(body)) {
    throw new Error(`Custom GL transition "${id}" must define vec4 transition(vec2 uv)`);
  }
  // Validate wrapper assembly
  buildGlTransitionShader(body);
  const entry: GlTransition = { id, name: transition.name || id, body };
  customGlTransitions.set(id, entry);
  return entry;
}

export function listCustomGlTransitions(): GlTransition[] {
  return Array.from(customGlTransitions.values());
}

export function getGlTransition(id: string | undefined): GlTransition | undefined {
  if (!id) return undefined;
  return GL_TRANSITIONS.find((t) => t.id === id) ?? customGlTransitions.get(id);
}

export function buildGlTransitionShader(body: string): string {
  return `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_from;
uniform sampler2D u_to;
uniform sampler2D u_fromMask;
uniform sampler2D u_toMask;
uniform float u_hasFromMask;
uniform float u_hasToMask;
uniform float u_progress;
uniform float u_intensity;
uniform float u_mode;
uniform float ratio;
uniform vec2 u_resolution;
uniform vec3 u_outlineColor;
uniform float u_outlineWidth;
out vec4 fragColor;
#define progress u_progress
vec4 getFromColor(vec2 uv) { return texture(u_from, uv); }
vec4 getToColor(vec2 uv) { return texture(u_to, uv); }
${body}
void main() { fragColor = transition(v_uv); }
`;
}

const VERTEX = `#version 300 es
in vec2 a_position;
out vec2 v_uv;
void main() {
  v_uv = a_position * 0.5 + 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

interface Pass {
  program: WebGLProgram;
  from: WebGLUniformLocation | null;
  to: WebGLUniformLocation | null;
  fromMask: WebGLUniformLocation | null;
  toMask: WebGLUniformLocation | null;
  hasFromMask: WebGLUniformLocation | null;
  hasToMask: WebGLUniformLocation | null;
  progress: WebGLUniformLocation | null;
  intensity: WebGLUniformLocation | null;
  mode: WebGLUniformLocation | null;
  ratio: WebGLUniformLocation | null;
  resolution: WebGLUniformLocation | null;
  outlineColor: WebGLUniformLocation | null;
  outlineWidth: WebGLUniformLocation | null;
}

interface Resources {
  gl: WebGL2RenderingContext;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
  textures: [WebGLTexture, WebGLTexture, WebGLTexture, WebGLTexture];
  textureSizes: [[number, number], [number, number], [number, number], [number, number]];
  passes: Map<GlTransitionId, Pass>;
}

const resources = new WeakMap<HTMLCanvasElement, Resources>();
const contextResources = new WeakMap<WebGL2RenderingContext, Resources>();

function createResources(gl: WebGL2RenderingContext): Resources {
  const vao = gl.createVertexArray()!;
  const buffer = gl.createBuffer()!;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const textures = [
    gl.createTexture()!,
    gl.createTexture()!,
    gl.createTexture()!,
    gl.createTexture()!,
  ] as [WebGLTexture, WebGLTexture, WebGLTexture, WebGLTexture];
  for (const t of textures) {
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  return {
    gl,
    vao,
    buffer,
    textures,
    textureSizes: [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ],
    passes: new Map(),
  };
}

function getTexImageDimensions(source: TexImageSource): [number, number] | null {
  if (typeof HTMLVideoElement !== "undefined" && source instanceof HTMLVideoElement) {
    return source.videoWidth > 0 && source.videoHeight > 0 ? [source.videoWidth, source.videoHeight] : null;
  }
  if (typeof HTMLImageElement !== "undefined" && source instanceof HTMLImageElement) {
    return source.naturalWidth > 0 && source.naturalHeight > 0 ? [source.naturalWidth, source.naturalHeight] : null;
  }
  if (typeof VideoFrame !== "undefined" && source instanceof VideoFrame) {
    return source.displayWidth > 0 && source.displayHeight > 0 ? [source.displayWidth, source.displayHeight] : null;
  }
  const sized = source as { width?: number; height?: number };
  if (typeof sized.width === "number" && typeof sized.height === "number" && sized.width > 0 && sized.height > 0) {
    return [sized.width, sized.height];
  }
  return null;
}

function uploadTransitionTexture(
  gl: WebGL2RenderingContext,
  res: Resources,
  unit: 0 | 1 | 2 | 3,
  source: TexImageSource
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, res.textures[unit]);
  const dims = getTexImageDimensions(source);
  const [prevW, prevH] = res.textureSizes[unit];
  if (dims && dims[0] === prevW && dims[1] === prevH && typeof gl.texSubImage2D === "function") {
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    return;
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  res.textureSizes[unit][0] = dims ? dims[0] : 0;
  res.textureSizes[unit][1] = dims ? dims[1] : 0;
}

function buildPass(gl: WebGL2RenderingContext, transition: GlTransition): Pass | string {
  const program = gl.createProgram()!;
  const sources: Array<[number, string]> = [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, buildGlTransitionShader(transition.body)],
  ];
  for (const [type, source] of sources) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader) ?? "compile error";
      gl.deleteShader(shader);
      gl.deleteProgram(program);
      return log;
    }
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.bindAttribLocation(program, 0, "a_position");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) ?? "link error";
    gl.deleteProgram(program);
    return log;
  }
  return {
    program,
    from: gl.getUniformLocation(program, "u_from"),
    to: gl.getUniformLocation(program, "u_to"),
    fromMask: gl.getUniformLocation(program, "u_fromMask"),
    toMask: gl.getUniformLocation(program, "u_toMask"),
    hasFromMask: gl.getUniformLocation(program, "u_hasFromMask"),
    hasToMask: gl.getUniformLocation(program, "u_hasToMask"),
    progress: gl.getUniformLocation(program, "u_progress"),
    intensity: gl.getUniformLocation(program, "u_intensity"),
    mode: gl.getUniformLocation(program, "u_mode"),
    ratio: gl.getUniformLocation(program, "ratio"),
    resolution: gl.getUniformLocation(program, "u_resolution"),
    outlineColor: gl.getUniformLocation(program, "u_outlineColor"),
    outlineWidth: gl.getUniformLocation(program, "u_outlineWidth"),
  };
}

function parseOutlineColor(color?: [number, number, number] | string): [number, number, number] {
  if (!color) return [1, 1, 1];
  if (Array.isArray(color)) return color;
  const hex = color.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    return [
      parseInt(hex.slice(0, 2), 16) / 255,
      parseInt(hex.slice(2, 4), 16) / 255,
      parseInt(hex.slice(4, 6), 16) / 255,
    ];
  }
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    return [
      parseInt(hex[0] + hex[0], 16) / 255,
      parseInt(hex[1] + hex[1], 16) / 255,
      parseInt(hex[2] + hex[2], 16) / 255,
    ];
  }
  return [1, 1, 1];
}

export interface GlTransitionSources {
  fromTex?: WebGLTexture | null;
  toTex?: WebGLTexture | null;
  from?: TexImageSource;
  to?: TexImageSource;
}

export interface GlTransitionMaskOptions {
  fromMask?: TexImageSource | null;
  toMask?: TexImageSource | null;
  outlineColor?: [number, number, number] | string;
  outlineWidth?: number;
}

function drawTransitionPass(
  gl: WebGL2RenderingContext,
  res: Resources,
  id: GlTransitionId,
  sources: GlTransitionSources,
  progress: number,
  width: number,
  height: number,
  intensity = 1,
  mode = 0,
  maskOptions?: GlTransitionMaskOptions
): { ok: boolean; error?: string } {
  const transition = getGlTransition(id);
  if (!transition) return { ok: false, error: `Unknown transition "${id}"` };
  let pass = res.passes.get(id);
  if (!pass) {
    const built = buildPass(gl, transition);
    if (typeof built === "string") return { ok: false, error: built };
    pass = built;
    res.passes.set(id, pass);
  }

  gl.viewport(0, 0, width, height);
  gl.useProgram(pass.program);
  gl.bindVertexArray(res.vao);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);

  if (sources.fromTex) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sources.fromTex);
  } else if (sources.from) {
    uploadTransitionTexture(gl, res, 0, sources.from);
  }
  if (sources.toTex) {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sources.toTex);
  } else if (sources.to) {
    uploadTransitionTexture(gl, res, 1, sources.to);
  }
  gl.uniform1i(pass.from, 0);
  gl.uniform1i(pass.to, 1);

  const hasFromMask = Boolean(maskOptions?.fromMask);
  const hasToMask = Boolean(maskOptions?.toMask);
  if (maskOptions?.fromMask) {
    uploadTransitionTexture(gl, res, 2, maskOptions.fromMask);
  }
  if (maskOptions?.toMask) {
    uploadTransitionTexture(gl, res, 3, maskOptions.toMask);
  }
  if (pass.fromMask) gl.uniform1i(pass.fromMask, 2);
  if (pass.toMask) gl.uniform1i(pass.toMask, 3);
  if (pass.hasFromMask) gl.uniform1f(pass.hasFromMask, hasFromMask ? 1 : 0);
  if (pass.hasToMask) gl.uniform1f(pass.hasToMask, hasToMask ? 1 : 0);
  gl.uniform1f(pass.progress, Math.max(0, Math.min(1, progress)));
  if (pass.intensity) gl.uniform1f(pass.intensity, Math.max(0, intensity));
  if (pass.mode) gl.uniform1f(pass.mode, mode);
  gl.uniform1f(pass.ratio, width / Math.max(1, height));
  gl.uniform2f(pass.resolution, width, height);
  if (pass.outlineColor) {
    const [r, g, b] = parseOutlineColor(maskOptions?.outlineColor);
    gl.uniform3f?.(pass.outlineColor, r, g, b);
  }
  if (pass.outlineWidth) {
    gl.uniform1f(pass.outlineWidth, Math.max(0, maskOptions?.outlineWidth ?? 0));
  }
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindVertexArray(null);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  return { ok: true };
}

/**
 * Renders one transition frame directly inside an existing `WebGL2RenderingContext`
 * onto the currently bound framebuffer, avoiding a second WebGL2 context.
 */
export function renderGlTransitionInContext(
  gl: WebGL2RenderingContext,
  id: GlTransitionId,
  sources: GlTransitionSources,
  progress: number,
  width: number,
  height: number,
  intensity = 1,
  mode = 0,
  maskOptions?: GlTransitionMaskOptions
): { ok: boolean; error?: string } {
  if (gl.isContextLost()) return { ok: false, error: "WebGL2 unavailable" };
  let res = contextResources.get(gl);
  if (!res || !gl.isVertexArray(res.vao)) {
    res = createResources(gl);
    contextResources.set(gl, res);
  }
  return drawTransitionPass(gl, res, id, sources, progress, width, height, intensity, mode, maskOptions);
}

/** Releases transition passes/buffers/textures cached for an external `WebGL2RenderingContext`. */
export function disposeGlTransitionContext(gl: WebGL2RenderingContext): void {
  const res = contextResources.get(gl);
  if (!res) return;
  for (const pass of res.passes.values()) gl.deleteProgram(pass.program);
  for (const t of res.textures) gl.deleteTexture(t);
  gl.deleteVertexArray(res.vao);
  gl.deleteBuffer(res.buffer);
  contextResources.delete(gl);
}

/** Renders one transition frame into `canvas`, reusing its context, programs and textures. */
export function renderGlTransitionToCanvas(
  canvas: HTMLCanvasElement,
  id: GlTransitionId,
  from: TexImageSource,
  to: TexImageSource,
  progress: number,
  width: number,
  height: number,
  intensity = 1,
  mode = 0,
  maskOptions?: GlTransitionMaskOptions
): { ok: boolean; error?: string } {
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl || gl.isContextLost()) return { ok: false, error: "WebGL2 unavailable" };
  let res = resources.get(canvas);
  if (!res || res.gl !== gl || !gl.isVertexArray(res.vao)) {
    res = createResources(gl);
    resources.set(canvas, res);
  }
  return drawTransitionPass(
    gl,
    res,
    id,
    { from, to },
    progress,
    width,
    height,
    intensity,
    mode,
    maskOptions
  );
}

/** Deletes the programs, buffers and textures and releases the context. */
export function disposeGlTransitionCanvas(canvas: HTMLCanvasElement): void {
  const res = resources.get(canvas);
  if (!res) return;
  const { gl } = res;
  for (const pass of res.passes.values()) gl.deleteProgram(pass.program);
  for (const t of res.textures) gl.deleteTexture(t);
  gl.deleteVertexArray(res.vao);
  gl.deleteBuffer(res.buffer);
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  resources.delete(canvas);
}
