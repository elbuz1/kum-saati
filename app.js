// Sude ❤ Enes kum saati - tarayıcı sürümü (WebGL2).
// Masaüstündeki sand.py ve renderer.py ile aynı mantık.
import * as S from "./shaders.js";

const DESIGN_W = 1080, DESIGN_H = 1920, UNIT = 330, HOURGLASS_Y = 850, COUNTER_Y = 1700;
const STRIDE = 15, SOLID = 0, GLOW = 2, MAX_ZOOM = 22;
const canvas = document.getElementById("c");
const hint = document.getElementById("hint");
const counterEl = document.getElementById("counter");

const fail = msg => { hint.textContent = msg; hint.style.opacity = 1; throw new Error(msg); };
const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false })
  || fail("Bu tarayıcı WebGL2 desteklemiyor.");
const floatOk = gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float");

const [meta, data, atlas] = await Promise.all([
  fetch("meta.json").then(r => r.json()),
  fetch("data.bin").then(r => r.arrayBuffer()),
  new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = "atlas.png"; }),
]);
const C = meta.config, K = meta.sand, A = meta.atlas, N = meta.n;
const f32 = name => new Float32Array(data, meta.index[name][0], meta.index[name][1] / 4);

// ---- yardımcılar ------------------------------------------------------------
const clip = x => x < 0 ? 0 : x > 1 ? 1 : x;
const smooth = x => { x = clip(x); return x * x * (3 - 2 * x); };
const mod = (a, b) => ((a % b) + b) % b;

function radius(y) {
  const { y: Y, r: R, m: M } = meta.radius;
  const a = Math.min(Math.abs(y), Y[Y.length - 1]);
  let i = 0;
  while (i < Y.length - 2 && a >= Y[i + 1]) i++;
  const h = Y[i + 1] - Y[i], t = (a - Y[i]) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * R[i] + (t3 - 2 * t2 + t) * h * M[i]
    + (-2 * t3 + 3 * t2) * R[i + 1] + (t3 - t2) * h * M[i + 1];
}

function put(out, i, x, y, z, nx, ny, nz, r, g, b, a, size, glyph, kind, bg) {
  const o = i * STRIDE;
  out[o] = x; out[o + 1] = y; out[o + 2] = z;
  out[o + 3] = nx; out[o + 4] = ny; out[o + 5] = nz;
  out[o + 6] = r; out[o + 7] = g; out[o + 8] = b;
  out[o + 9] = a; out[o + 10] = size; out[o + 11] = glyph;
  out[o + 12] = kind; out[o + 13] = bg; out[o + 14] = 0;
}

// ---- kum --------------------------------------------------------------------
const target = f32("target"), normal = f32("normal"), color = f32("color"), pile = f32("pile"),
  tone = f32("tone"), jit = f32("jit"), phase = f32("phase"), leave = f32("leave"),
  back = f32("back"), sPhase = f32("s_phase"), sJit = f32("s_jit"), hearts = f32("hearts");
const grainData = new Float32Array(N * STRIDE);
const streamData = new Float32Array(K.STREAM_N * STRIDE);
const heartData = new Float32Array((hearts.length / 4) * STRIDE);

function grains(t) {
  let bloomSum = 0;
  for (let i = 0; i < N; i++) {
    const i3 = i * 3, jx = jit[i3], jy = jit[i3 + 1], jz = jit[i3 + 2];
    let x = pile[i3], y = pile[i3 + 1], z = pile[i3 + 2];
    const dt = t - leave[i];
    const s = dt / K.SLIDE, f = (dt - K.SLIDE) / K.FALL;
    if (s > 0 && s <= 1) {                       // yığından boyuna
      const e = smooth(s);
      x += (jx * .010 - x) * e; z += (jz * .010 - z) * e;
      y += (.045 - y) * Math.pow(s, 2.2);
    }
    if (f > 0 && f <= 1) {                       // ince sütun halinde düşüş
      y = .045 + (K.LAND_Y - .045) * Math.pow(f, 1.6);
      const spread = .012 + .022 * f;
      x = jx * spread; z = jz * spread;
    }
    let bloom = clip((dt - K.SLIDE - K.FALL) / K.SETTLE);
    if (dt > K.SLIDE + K.FALL) {                 // güldeki yerine
      const k = bloom, e = 1 - Math.pow(1 - k, 3), arc = Math.sin(Math.PI * k);
      x = jx * .034 + (target[i3] - jx * .034) * e + arc * .10 * jy;
      y = K.LAND_Y + (target[i3 + 1] - K.LAND_Y) * e + .13 * arc * (1 - k);
      z = jz * .034 + (target[i3 + 2] - jz * .034) * e + arc * .10 * jx;
    }
    const u = (t - C.POUR - C.HOLD - back[i]) / K.RETURN_FLIGHT;
    if (u > 0) {                                 // geri yükseliş
      const k = smooth(u);
      const ax = target[i3], ay = target[i3 + 1], az = target[i3 + 2];
      const bx = pile[i3], by = pile[i3 + 1], bz = pile[i3 + 2];
      const th0 = Math.atan2(ax, az), th1 = Math.atan2(bx, bz);
      const th = th0 + (mod(th1 - th0, 2 * Math.PI) + 2 * Math.PI) * k;
      y = ay + (by - ay) * k;
      const r0 = Math.hypot(ax, az), r1 = Math.hypot(bx, bz), wall = radius(y) * .80;
      const lift = Math.pow(Math.max(0, Math.sin(Math.PI * k)), .6);
      const r = (r0 + (r1 - r0) * k) * (1 - lift) + wall * lift;
      x = r * Math.sin(th); z = r * Math.cos(th);
      bloom = 1 - smooth(u * 1.6);
    }
    const limit = radius(y) * .95, rr = Math.hypot(x, z);
    if (rr > limit) { x *= limit / rr; z *= limit / rr; }

    const tw = 1 + clip(Math.sin(t * 2.2 + phase[i] * 40) - .93) * 7;
    const g = tone[i] * tw;
    const gr = C.GOLD[0] * g, gg = C.GOLD[1] * g, gb = C.GOLD[2] * g;
    const flying = bloom > .02 && bloom < .985;
    put(grainData, i, x, y, z,
      normal[i3] * bloom,
      .55 + (normal[i3 + 1] - .55) * bloom,
      .83 + (normal[i3 + 2] - .83) * bloom,
      gr + (color[i3] - gr) * bloom, gg + (color[i3 + 1] - gg) * bloom, gb + (color[i3 + 2] - gb) * bloom,
      1, .054 - .020 * bloom + (flying ? .008 : 0), A.tile, SOLID, flying ? 0 : .48 + .07 * bloom);
    bloomSum += bloom;
  }
  return bloomSum / N;
}

function stream(t) {
  for (let i = 0; i < K.STREAM_N; i++) {
    const k = (sPhase[i] + t / .62) % 1;
    const y = .07 + (K.LAND_Y - .07) * Math.pow(k, 1.5);
    const spread = .011 + .020 * k;
    let x = sJit[i * 2] * spread, z = sJit[i * 2 + 1] * spread;
    const limit = radius(y) * .9, rr = Math.hypot(x, z);
    if (rr > limit) { x *= limit / rr; z *= limit / rr; }
    const fade = smooth(k / .08) * smooth((1 - k) / .16);
    put(streamData, i, x, y, z, 0, 0, 1, C.GOLD[0] * 1.05, C.GOLD[1] * 1.05, C.GOLD[2] * 1.05,
      fade, .016 + .026 * fade, A.tile, GLOW, 0);
  }
}

function floatHearts(t) {
  for (let i = 0; i < hearts.length / 4; i++) {
    const a = hearts[i * 4], b = hearts[i * 4 + 1], c = hearts[i * 4 + 2], d = hearts[i * 4 + 3];
    const x = (a < .5 ? -1 : 1) * (1.02 + .65 * Math.abs(a - .5) * 2);
    const k = (b + t * (.008 + .012 * d)) % 1;
    const alpha = smooth(k / .15) * smooth((1 - k) / .2) * (.25 + .45 * d);
    put(heartData, i, x + .05 * Math.sin(t * .5 + c * 6), -1.3 + 3 * k, -1.2 + 1.6 * c,
      0, 0, 1, 1, .66, .55, alpha, .022 + .026 * c, A.heart, GLOW, 0);
  }
}

// ---- WebGL ------------------------------------------------------------------
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) fail(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) fail(gl.getProgramInfoLog(p));
  const cache = {};
  p.u = name => cache[name] ??= gl.getUniformLocation(p, name);
  return p;
}
const pPoints = program(S.POINT_VS, S.POINT_FS), pBg = program(S.QUAD_VS, S.BACKGROUND_FS),
  pBlur = program(S.QUAD_VS, S.BLUR_FS), pCompose = program(S.QUAD_VS, S.COMPOSE_FS);

const ATTRS = [["in_pos", 3], ["in_normal", 3], ["in_color", 3], ["in_alpha", 1], ["in_size", 1],
  ["in_glyph", 1], ["in_kind", 1], ["in_bg", 1], ["in_shine", 1]];
function cloud(source, type, count) {
  const vao = gl.createVertexArray(), buf = gl.createBuffer(), bytes = type === gl.HALF_FLOAT ? 2 : 4;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, source, type === gl.HALF_FLOAT ? gl.STATIC_DRAW : gl.DYNAMIC_DRAW);
  let offset = 0;
  for (const [name, size] of ATTRS) {
    const loc = gl.getAttribLocation(pPoints, name);
    if (loc >= 0) {
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, type, false, STRIDE * bytes, offset * bytes);
    }
    offset += size;
  }
  gl.bindVertexArray(null);
  return { vao, buf, count, source };
}
const fixed = name => {
  const [at, len] = meta.index[name];
  return cloud(new Uint8Array(data, at, len), gl.HALF_FLOAT, len / (STRIDE * 2));
};
const glass = fixed("glass"), frame = fixed("frame"), promise = fixed("promise");
const sandCloud = cloud(grainData, gl.FLOAT, N), streamCloud = cloud(streamData, gl.FLOAT, K.STREAM_N),
  heartCloud = cloud(heartData, gl.FLOAT, hearts.length / 4);

const draw = c => { gl.bindVertexArray(c.vao); gl.drawArrays(gl.POINTS, 0, c.count); };
function update(c) {
  gl.bindBuffer(gl.ARRAY_BUFFER, c.buf);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, c.source);
}
const quadVao = gl.createVertexArray();
const quad = () => { gl.bindVertexArray(quadVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); };

const atlasTex = gl.createTexture();
gl.bindTexture(gl.TEXTURE_2D, atlasTex);
gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, atlas);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 5);
gl.generateMipmap(gl.TEXTURE_2D);
gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

function renderTarget(w, h, depth) {
  const tex = gl.createTexture(), fbo = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, floatOk ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA,
    floatOk ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  let rb = null;
  if (depth) {
    rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rb);
  }
  return { tex, fbo, rb, w, h };
}

let targets = null, W = 0, H = 0, dpr = 1;
function resize() {
  dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(64, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(64, Math.round(canvas.clientHeight * dpr));
  if (w === W && h === H) return;
  W = canvas.width = w; H = canvas.height = h;
  if (targets) for (const t of targets.all) {
    gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); if (t.rb) gl.deleteRenderbuffer(t.rb);
  }
  const scene = renderTarget(w, h, true);
  const small = d => renderTarget(Math.max(1, w / d | 0), Math.max(1, h / d | 0), false);
  const half = [small(2), small(2)], eighth = [small(6), small(6)];
  targets = { scene, half, eighth, all: [scene, ...half, ...eighth] };
  view = clampView(view);
}

function bindTex(unit, tex) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }

function blur(source, [a, b], threshold) {
  gl.useProgram(pBlur);
  gl.uniform4f(pBlur.u("rect"), -1, -1, 2, 2);
  gl.uniform1i(pBlur.u("source"), 0);
  for (const [src, dst, sx, sy, thr] of [[source, a, 1.3 / a.w, 0, threshold],
    [a.tex, b, 0, 1.3 / a.h, 0], [b.tex, a, 1.3 / a.w, 0, 0]]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, dst.w, dst.h);
    bindTex(0, src);
    gl.uniform2f(pBlur.u("step_uv"), sx, sy);
    gl.uniform1f(pBlur.u("threshold"), thr);
    quad();
  }
}

// ---- yakınlaştırma ve gezme --------------------------------------------------
let view = { z: 1, x: 0, y: 0 };                 // x, y: tuval pikseli, y yukarı

function clampView({ z, x, y }) {
  z = Math.min(MAX_ZOOM, Math.max(1, z));
  const lx = (z - 1) * W / 2, ly = (z - 1) * H / 2;
  return { z, x: Math.min(lx, Math.max(-lx, x)), y: Math.min(ly, Math.max(-ly, y)) };
}
function zoomAt(factor, clientX, clientY) {      // parmağın altı yerinde kalır
  const z = Math.min(MAX_ZOOM, Math.max(1, view.z * factor)), k = z / view.z;
  const dx = clientX * dpr - W / 2, dy = H / 2 - clientY * dpr;
  view = clampView({ z, x: dx - (dx - view.x) * k, y: dy - (dy - view.y) * k });
  if (z > 1.3) hint.style.opacity = 0;
}
const pointers = new Map();
let lastTap = 0, moved = 0;
canvas.addEventListener("pointerdown", e => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) moved = 0;
});
canvas.addEventListener("pointermove", e => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  const others = [...pointers.entries()].filter(([id]) => id !== e.pointerId).map(v => v[1]);
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  moved += Math.abs(dx) + Math.abs(dy);
  if (others.length) {                           // iki parmak: aç / kapa / taşı
    const q = others[0];
    const before = Math.hypot(p.x - q.x, p.y - q.y), after = Math.hypot(e.clientX - q.x, e.clientY - q.y);
    view = clampView({ z: view.z, x: view.x + dx / 2 * dpr, y: view.y - dy / 2 * dpr });
    if (before > 0) zoomAt(after / before, (e.clientX + q.x) / 2, (e.clientY + q.y) / 2);
  } else {
    view = clampView({ z: view.z, x: view.x + dx * dpr, y: view.y - dy * dpr });
  }
  p.x = e.clientX; p.y = e.clientY;
});
const release = e => {
  if (!pointers.delete(e.pointerId) || e.type !== "pointerup" || pointers.size || moved > 12) return;
  const now = performance.now();
  if (now - lastTap < 320) {                     // çift dokunma: yaklaş / geri dön
    if (view.z > 1.05) view = { z: 1, x: 0, y: 0 };
    else zoomAt(12, e.clientX, e.clientY);
    lastTap = 0;
  } else lastTap = now;
};
canvas.addEventListener("pointerup", release);
canvas.addEventListener("pointercancel", release);
canvas.addEventListener("wheel", e => {
  e.preventDefault();
  zoomAt(Math.exp(-e.deltaY * .0016), e.clientX, e.clientY);
}, { passive: false });

// ---- sayaç ------------------------------------------------------------------
const startMs = Date.parse(meta.start);
let shown = -1;
function counter() {
  const total = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
  const s = Math.min(canvas.clientWidth / DESIGN_W, canvas.clientHeight / DESIGN_H);
  counterEl.style.fontSize = `${Math.max(15, 62 * s)}px`;
  counterEl.style.top = `${canvas.clientHeight / 2 + (COUNTER_Y - DESIGN_H / 2) * s}px`;
  if (total === shown) return;
  shown = total;
  const parts = [[Math.floor(total / 86400), 3, "GÜN"], [Math.floor(total / 3600) % 24, 2, "SAAT"],
    [Math.floor(total / 60) % 60, 2, "DAKİKA"], [total % 60, 2, "SANİYE"]];
  counterEl.innerHTML = parts.map(([v, n, l]) =>
    `<span>${String(v).padStart(n, "0")}<small>${l}</small></span>`).join("<i>:</i>");
}

// ---- kare -------------------------------------------------------------------
function render(t) {
  resize();
  const scale = Math.min(W / DESIGN_W, H / DESIGN_H);
  const near = 1 - smooth(t / C.INTRO);
  let unit = UNIT * scale * (1 + 1.7 * near);
  const lookY = -.07 * (1 - near);
  const baseY = H / 2 + (DESIGN_H / 2 - HOURGLASS_Y) * scale;
  let cx = W / 2, cy = baseY + (H / 2 - baseY) * near;
  unit *= view.z;
  cx = W / 2 + (cx - W / 2) * view.z + view.x;
  cy = H / 2 + (cy - H / 2) * view.z + view.y;
  const eye = [0, C.CAM_HEIGHT, C.CAM_DIST];
  const dist = Math.hypot(lookY - eye[1], -eye[2]);
  const fwd = [0, (lookY - eye[1]) / dist, -eye[2] / dist];
  const up = [0, -fwd[2], fwd[1]];
  const yaw = C.SWAY_ANGLE * Math.sin(2 * Math.PI * t / C.SWAY_PERIOD);

  const bloom = grains(t % C.CYCLE);
  stream(t); floatHearts(t);
  update(sandCloud); update(streamCloud); update(heartCloud);

  const { scene, half, eighth } = targets;
  gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fbo);
  gl.viewport(0, 0, W, H);
  gl.depthMask(true);
  gl.clearColor(0, 0, 0, 1); gl.clearDepth(1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);

  const mix = smooth(bloom * 1.15);
  gl.useProgram(pBg);
  gl.uniform4f(pBg.u("rect"), -1, -1, 2, 2);
  gl.uniform3f(pBg.u("tint"), ...C.BG_SAND.map((v, i) => v * (1 - mix) + C.BG_ROSE[i] * mix));
  gl.uniform2f(pBg.u("viewport"), W, H);
  gl.uniform2f(pBg.u("centre"), cx, cy);
  gl.uniform1f(pBg.u("unit"), unit);
  quad();

  gl.useProgram(pPoints);
  const cols = A.cols;
  gl.uniform2f(pPoints.u("grid"), cols, atlas.height / A.cell);
  gl.uniform1i(pPoints.u("atlas"), 0);
  gl.uniform1f(pPoints.u("dot_glyph"), A.dot);
  gl.uniform1f(pPoints.u("tile_glyph"), A.tile);
  gl.uniform1f(pPoints.u("grain_scale"), Math.pow(view.z, -.32));
  gl.uniform3f(pPoints.u("eye"), ...eye);
  gl.uniform3f(pPoints.u("cam_up"), ...up);
  gl.uniform3f(pPoints.u("cam_fwd"), ...fwd);
  gl.uniform1f(pPoints.u("yaw"), yaw);
  gl.uniform1f(pPoints.u("focal"), unit * dist);
  gl.uniform2f(pPoints.u("centre"), cx, cy);
  gl.uniform2f(pPoints.u("viewport"), W, H);
  bindTex(0, atlasTex);

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  draw(heartCloud);
  gl.enable(gl.DEPTH_TEST);
  draw(frame); draw(sandCloud);
  gl.depthMask(false);
  draw(streamCloud);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
  draw(glass);
  gl.disable(gl.DEPTH_TEST);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  draw(promise);
  gl.disable(gl.BLEND);

  blur(scene.tex, half, floatOk ? .70 : .60);
  blur(half[0].tex, eighth, 0);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, W, H);
  gl.useProgram(pCompose);
  gl.uniform4f(pCompose.u("rect"), -1, -1, 2, 2);
  bindTex(0, scene.tex); bindTex(1, half[0].tex); bindTex(2, eighth[0].tex);
  gl.uniform1i(pCompose.u("scene"), 0);
  gl.uniform1i(pCompose.u("bloom1"), 1);
  gl.uniform1i(pCompose.u("bloom2"), 2);
  gl.uniform1f(pCompose.u("bloom_gain"), 1 / (1 + .45 * (view.z - 1)));
  quad();
  gl.activeTexture(gl.TEXTURE0);
  counter();
}

// ?t=36&z=8 : test için sabit an ve yakınlaştırma
const query = new URLSearchParams(location.search);
const start = performance.now() - 1000 * Number(query.get("t") || 0);
resize();
if (query.has("z")) zoomAt(Number(query.get("z")), canvas.clientWidth / 2, canvas.clientHeight * .36);
canvas.addEventListener("webglcontextlost", e => e.preventDefault());
canvas.addEventListener("webglcontextrestored", () => location.reload());
setTimeout(() => hint.style.opacity = 0, 9000);
(function loop(now) {
  render(Math.max(0, (now - start) / 1000));
  requestAnimationFrame(loop);
})(performance.now());
