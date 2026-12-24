// ASCII 3D Christmas tree (JavaScript port of tree.py, for GitHub Pages)
// A 50-second loop: the tree grows out of the snow (0–4 s), a gold ribbon winds up it (4–11.4 s),
// ornaments and a gift appear from the bottom up (7.5–14 s), the star lights up (14.1–16.5 s),
// and the tree keeps turning on its own the whole time.
'use strict';

// ---------------------------------------------------------------- Parameters
const RAMP = '.:-~=+*soe0%@';             // brightness → character (dark → bright)
const FX = '.*+-:~=';                     // for snow and the ground band
const CHARS = ' ' + RAMP + FX;
const FXI = {};
[...FX].forEach((ch, i) => { FXI[ch] = 1 + RAMP.length + i; });
const BG = [9, 9, 14];
const CELL_ASPECT = 1.4;                  // cell height / cell width

const GROUND_Y = 0, TREE_Y0 = 0.10, TREE_Y1 = 1.56, TREE_R = 0.61, STAR_Y = 1.62;
const LOOP = 50.0;                        // the whole animation repeats every LOOP seconds

const GREEN = [92, 180, 135], SNOW = [165, 170, 178], CREAM = [215, 188, 115], GOLD = [232, 190, 80];
const PINK_PURPLE = [205, 140, 210], SILVER = [200, 205, 215], LIGHT_BLUE = [140, 190, 235];
const ORN_COLORS = [PINK_PURPLE, SILVER, LIGHT_BLUE];         // cycled evenly
const GLOW = 0.96;                        // ribbon + ornament brightness (star = 1): one character step below the star
const GIFT_RED = [180, 42, 48];
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- Timeline
const smooth = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
const growTree = t => smooth(t / 4);
const turnTree = t => 0.34 * t;           // keeps turning on its own for the whole loop
const goldRibbon = t => smooth((t - 4) / 7.4);
const hangOrnaments = t => smooth((t - 7.5) / 6.5);
const lightStar = t => smooth((t - 14.1) / 2.4);
// inverse of start + dur * smooth: the moment a smooth() ramp reaches `frac`
const revealTime = (frac, start, dur) =>
  start + dur * (0.5 - Math.sin(Math.asin(1 - 2 * Math.min(1, Math.max(0, frac))) / 3));
const FINAL_YAW = -turnTree(17.0);        // yaw when the build-up finishes (gift faces front then)

// ---------------------------------------------------------------- Random numbers (fixed seed)
let seed = 7;
function rand() {                         // mulberry32
  seed = (seed + 0x6D2B79F5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
const uni = (a, b) => a + (b - a) * rand();
function gauss(m, s) {
  const u = 1 - rand(), v = rand();
  return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}
const clip255 = v => (v < 0 ? 0 : v > 255 ? 255 : v);

// ---------------------------------------------------------------- Point cloud container
// animation kinds
const K_STATIC = 0, K_POP = 2, K_FADE = 4, K_GROW = 5;
const B = { p: [], n: [], c: [], a: [], t0: [], dur: [], kind: [], shin: [], face: [], glow: [] };

function add(pts, nrm, col, o) {
  const k = pts.length;
  const nArr = Array.isArray(nrm[0]);
  const cArr = Array.isArray(col[0]);
  const aArr = o.anchor && Array.isArray(o.anchor[0]);
  const tArr = Array.isArray(o.t0);
  for (let i = 0; i < k; i++) {
    const p = pts[i], n = nArr ? nrm[i] : nrm, c = cArr ? col[i] : col;
    const a = o.anchor ? (aArr ? o.anchor[i] : o.anchor) : [0, 0, 0];
    const l = Math.hypot(n[0], n[1], n[2]) + 1e-9;
    B.p.push(p[0], p[1], p[2]);
    B.n.push(n[0] / l, n[1] / l, n[2] / l);
    B.c.push(c[0], c[1], c[2]);
    B.a.push(a[0], a[1], a[2]);
    B.t0.push(tArr ? o.t0[i] : o.t0);
    B.dur.push(o.dur ?? 0.6);
    B.kind.push(o.kind || 0);
    B.shin.push(o.shin || 0);
    B.face.push(o.face ? 1 : 0);
    B.glow.push(o.glow || 0);
  }
}

function rotY(v, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [c * v[0] + s * v[2], v[1], -s * v[0] + c * v[2]];
}

function sphere(center, r, step) {        // evenly spaced points on a sphere (Fibonacci)
  const k = Math.max(Math.floor(4 * Math.PI * r * r / (step * step)), 30);
  const pts = [], nrm = [];
  for (let i = 0; i < k; i++) {
    const ii = i + 0.5;
    const phi = Math.acos(1 - 2 * ii / k), th = Math.PI * (1 + Math.sqrt(5)) * ii;
    const n = [Math.cos(th) * Math.sin(phi), Math.cos(phi), Math.sin(th) * Math.sin(phi)];
    pts.push([center[0] + n[0] * r, center[1] + n[1] * r, center[2] + n[2] * r]);
    nrm.push(n);
  }
  return [pts, nrm];
}

function boxFaces(size, step) {
  const [sx, sy, sz] = size;
  const faces = [[[-sx / 2, sy, -sz / 2], [sx, 0, 0], [0, 0, sz], [0, 1, 0]],
                 [[sx / 2, 0, -sz / 2], [0, sy, 0], [0, 0, sz], [1, 0, 0]],
                 [[-sx / 2, 0, -sz / 2], [0, sy, 0], [0, 0, sz], [-1, 0, 0]],
                 [[-sx / 2, 0, sz / 2], [sx, 0, 0], [0, sy, 0], [0, 0, 1]],
                 [[-sx / 2, 0, -sz / 2], [sx, 0, 0], [0, sy, 0], [0, 0, -1]]];
  const pts = [], nrm = [];
  for (const [o, ua, ub, n] of faces) {
    const ns = Math.floor(Math.hypot(...ua) / step) + 1, nt = Math.floor(Math.hypot(...ub) / step) + 1;
    for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
      const s = ns > 1 ? i / (ns - 1) : 0, v = nt > 1 ? j / (nt - 1) : 0;
      pts.push([0, 1, 2].map(d => o[d] + s * ua[d] + v * ub[d]));
      nrm.push(n);
    }
  }
  return [pts, nrm];
}

// ---------------------------------------------------------------- Scene
function treeRadius(y) {
  const h = Math.min(1, Math.max(0, (y - TREE_Y0) / (TREE_Y1 - TREE_Y0)));
  const base = TREE_R * (1 - h);
  const saw = (h * 7) % 1;                        // each tier flares out at its lower edge
  return base * (0.78 + 0.26 * saw ** 1.5) + 0.012;
}

function buildTree() {
  const dr = -TREE_R / (TREE_Y1 - TREE_Y0);
  for (const [scale, dens, dark] of [[1.0, 0.0085, 1.0], [0.82, 0.012, 0.65]]) {
    const hs = TREE_Y1 - TREE_Y0;
    const area = Math.PI * TREE_R * 1.1 * Math.hypot(hs, TREE_R);
    const k = Math.floor(area / (dens * dens));
    const pts = [], nrm = [], col = [];
    for (let i = 0; i < k; i++) {
      const y = TREE_Y0 + hs * (1 - Math.sqrt(rand()));      // denser toward the bottom
      const th = rand() * TAU;
      // branch clumps: a low-frequency pattern varies radius and shading
      const clump = Math.sin(9 * th + 3 * Math.sin(23 * y)) * Math.cos(26 * y + 3 * th);
      const r = treeRadius(y) * scale * (1 + 0.08 * clump + gauss(0, 0.035));
      pts.push([r * Math.cos(th), y, r * Math.sin(th)]);
      nrm.push([Math.cos(th) + gauss(0, 0.35), -dr * scale + gauss(0, 0.35),
                Math.sin(th) + gauss(0, 0.35)]);            // needle texture
      const m = dark * (0.85 + 0.25 * clump) * uni(0.75, 1.2);
      col.push(rand() < 0.07 ? [180, 220, 195] : GREEN.map(v => clip255(v * m)));   // pale needle highlights
    }
    add(pts, nrm, col, { t0: 0, dur: 4.0, kind: K_GROW, shin: 0.12 });
  }
  const pts = [], nrm = [];                       // trunk
  for (let i = 0; i < 500; i++) {
    const th = rand() * TAU, y = uni(0, TREE_Y0 + 0.05);
    pts.push([0.06 * Math.cos(th), y, 0.06 * Math.sin(th)]);
    nrm.push([Math.cos(th), 0, Math.sin(th)]);
  }
  add(pts, nrm, [100, 70, 45], { t0: 0, dur: 4.0, kind: K_GROW });
}

function buildGround() {                          // snow drift around the base (the far ground is a 2D band)
  const step = 0.016, R = 1.0, k = Math.floor(Math.PI * R * R / (step * step));
  const pts = [], nrm = [], col = [];
  for (let i = 0; i < k; i++) {
    const r = R * Math.sqrt(rand()), th = rand() * TAU;
    const y = GROUND_Y + 0.03 * (1 - (r / R) ** 2) + gauss(0, 0.004);
    pts.push([r * Math.cos(th), y, r * Math.sin(th)]);
    nrm.push([gauss(0, 0.35), 1 + gauss(0, 0.35), gauss(0, 0.35)]);
    const m = (1.0 - 0.6 * (r / R) ** 2) * uni(0.7, 1.05);
    col.push(SNOW.map(v => clip255(v * m)));
  }
  add(pts, nrm, col, { t0: -1, kind: K_STATIC, shin: 0.1 });
}

function buildStar() {
  const R = 0.075, r = 0.032, depth = 0.03, step = 0.0045;
  const poly = [];
  for (let i = 0; i < 10; i++) {
    const ang = Math.PI / 2 + i * Math.PI / 5, rad = i % 2 === 0 ? R : r;
    poly.push([rad * Math.cos(ang), rad * Math.sin(ang)]);
  }
  const inside = (x, y) => {                       // ray casting: is the point inside the star?
    let c = false;
    for (let i = 0; i < 10; i++) {
      const a = poly[i], b = poly[(i + 1) % 10];
      if ((a[1] > y) !== (b[1] > y) &&
          x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1] + 1e-12) + a[0]) c = !c;
    }
    return c;
  };
  const pts = [], nrm = [];
  for (let y = -R; y < R; y += step) for (let x = -R; x < R; x += step) {
    if (!inside(x, y)) continue;
    for (const [z, nz] of [[depth / 2, 1], [-depth / 2, -1]]) {
      pts.push([x, y + STAR_Y, z]);
      nrm.push([x * 3, y * 3, nz]);
    }
  }
  add(pts, nrm, [255, 225, 120], { t0: 14.1, dur: 2.4, kind: K_FADE, shin: 0.9, face: true });
}

function buildRibbon() {                          // a flat gold band spiralling up, revealed from the bottom
  const turns = 4.3, kS = 2400, kW = 8, width = 0.062;
  const slope = -TREE_R / (TREE_Y1 - TREE_Y0);    // overall cone slope (ignores tier steps)
  const pts = [], nrm = [], anc = [], t0 = [], col = [];
  for (let i = 0; i < kS; i++) {
    const s = i / (kS - 1);                       // 0 = bottom, 1 = top
    const y = TREE_Y0 + 0.06 + s * (TREE_Y1 - 0.10 - TREE_Y0 - 0.06);
    const th = Math.PI * 0.2 + turns * TAU * s;
    const h = (y - TREE_Y0) / (TREE_Y1 - TREE_Y0);
    const r = TREE_R * (1 - h) * 1.13 + 0.035;    // follow the smooth cone, not the tier steps
    const rx = Math.cos(th), rz = Math.sin(th);
    const c = [r * rx, y, r * rz];
    const ts = revealTime(s, 4.0, 7.4);
    for (let j = 0; j < kW; j++) {
      const v = -width / 2 + width * j / (kW - 1);
      const o = v * slope * 0.5;
      pts.push([c[0] + o * rx, c[1] + v, c[2] + o * rz]);
      nrm.push([rx, 0.35, rz]); anc.push(c); t0.push(ts);
      const m = uni(0.85, 1.05);
      col.push(CREAM.map(x => clip255(x * m)));
    }
  }
  add(pts, nrm, col, { t0, dur: 0.3, kind: K_POP, anchor: anc, shin: 0.1, glow: GLOW });
}

function buildGift() {                            // one red gift with a gold ribbon
  const size = [0.21, 0.18, 0.19];
  const at = rotY([-0.06, GROUND_Y + 0.01, 0.5], -FINAL_YAW);
  const anchor = [at[0], at[1] + size[1] / 2, at[2]];
  const yaw = -FINAL_YAW + 0.15;
  const [bp, bn] = boxFaces(size, 0.009);
  const pts = [], nrm = [], col = [];
  bp.forEach((p, i) => {
    const n = bn[i];
    const rib = (n[0] === 0 && Math.abs(p[0]) < 0.018) || (n[2] === 0 && Math.abs(p[2]) < 0.018);
    const m = uni(0.85, 1.05);
    col.push((rib ? GOLD : GIFT_RED).map(v => clip255(v * m)));
    const q = rotY(p, yaw);
    pts.push([q[0] + at[0], q[1] + at[1], q[2] + at[2]]);
    nrm.push(rotY(n, yaw));
  });
  const t0 = revealTime(0.03, 7.5, 6.5);
  add(pts, nrm, col, { t0, dur: 0.5, kind: K_POP, anchor, shin: 0.3 });
  const sy = size[1];
  const wp = [], wn = [];
  for (const [ps, ns] of [sphere([-0.035, sy + 0.02, 0], 0.03, 0.008),
                          sphere([0.035, sy + 0.02, 0], 0.03, 0.008)]) {
    ps.forEach((p, i) => {
      const q = rotY(p, yaw);
      wp.push([q[0] + at[0], q[1] + at[1], q[2] + at[2]]);
      wn.push(rotY(ns[i], yaw));
    });
  }
  add(wp, wn, GOLD, { t0, dur: 0.5, kind: K_POP, anchor, shin: 0.7 });
}

function buildOrnaments() {
  const k = 40;
  for (let i = 0; i < k; i++) {
    // spread by height, golden-angle spacing so they don't cluster
    const hs = (0.03 + 0.90 * i / (k - 1)) ** 0.8;
    const y = TREE_Y0 + 0.04 + hs * (TREE_Y1 - 0.12 - TREE_Y0 - 0.04);
    const th = i * 2.39996 + gauss(0, 0.25);
    const h = (y - TREE_Y0) / (TREE_Y1 - TREE_Y0);
    const rad = 0.032 + 0.013 * (1 - h) + uni(0, 0.005);
    const cy = y - rad;
    let mr = 0;
    for (let j = 0; j < 9; j++) mr = Math.max(mr, treeRadius(cy - rad + 2 * rad * j / 8));
    const rr = mr * 1.05 + rad * 0.3;
    const c = [rr * Math.cos(th), cy, rr * Math.sin(th)];
    const [p, n] = sphere(c, rad, 0.0045);
    add(p, n, ORN_COLORS[i % ORN_COLORS.length],
        { t0: revealTime(h, 7.5, 6.5), dur: 0.45, kind: K_POP, anchor: c, shin: 0.9, glow: GLOW });
  }
}

buildGround(); buildTree(); buildStar(); buildRibbon(); buildGift(); buildOrnaments();
const NP = B.t0.length;
const P = new Float32Array(B.p), N = new Float32Array(B.n), COL = new Float32Array(B.c);
const ANC = new Float32Array(B.a), T0 = new Float32Array(B.t0), DUR = new Float32Array(B.dur);
const KIND = new Uint8Array(B.kind), SHIN = new Float32Array(B.shin), FACE = new Uint8Array(B.face);
const GLW = new Float32Array(B.glow);
const JIT = new Float32Array(NP).map(() => uni(0.8, 1.12));   // per-point jitter → mixed characters
for (const k in B) B[k] = null;
console.log('points:', NP);

const easeOutBack = p => { const c1 = 1.70158; return 1 + (c1 + 1) * (p - 1) ** 3 + c1 * (p - 1) ** 2; };

// ---------------------------------------------------------------- Renderer
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const CAM_Y = 0.81, CAM_DIST = 6.0, PITCH = 6 * Math.PI / 180;
const SP = Math.sin(PITCH), CP = Math.cos(PITCH);
const L = (() => { const v = [-0.35, 0.6, 0.75], l = Math.hypot(...v); return v.map(x => x / l); })();
const HV = (() => { const v = [L[0], L[1] + SP, L[2] + CP], l = Math.hypot(...v); return v.map(x => x / l); })();

let W, H, cw, ch, cols, rows, nCells, f, dpr, offX, offY;
let atlas, img, buf32, gridC, gridRGB, zbuf, win, winN, winA;
let snow, groundCell, groundCh, groundRGB, glowMap, glowR;
const BG32 = ((255 << 24) | (BG[2] << 16) | (BG[1] << 8) | BG[0]) >>> 0;

function resize() {
  const iw = window.innerWidth, ih = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.6e6 / (iw * ih)));
  W = Math.floor(iw * dpr); H = Math.floor(ih * dpr);
  canvas.width = W; canvas.height = H;
  canvas.style.width = iw + 'px'; canvas.style.height = ih + 'px';
  f = Math.min(H * 3.2, W * 3.84);                // same framing as the 900×1080 Python window
  ch = Math.max(7, Math.round(f / 345));          // cell size scales with the screen
  cw = Math.max(4, Math.round(ch / CELL_ASPECT));
  cols = Math.floor(W / cw); rows = Math.floor(H / ch); nCells = cols * rows;
  offX = Math.floor((W - cols * cw) / 2); offY = Math.floor((H - rows * ch) / 2);

  // glyph atlas: draw each character white on black and use the gray level as a mask
  const oc = document.createElement('canvas');
  oc.width = cw; oc.height = ch;
  const ox = oc.getContext('2d', { willReadFrequently: true });
  const fs = Math.min(ch * 1.05, cw / 0.6);
  ox.font = `${fs}px Menlo, Consolas, "DejaVu Sans Mono", monospace`;
  ox.textAlign = 'center'; ox.textBaseline = 'middle';
  atlas = [...CHARS].map(chr => {
    ox.fillStyle = '#000'; ox.fillRect(0, 0, cw, ch);
    ox.fillStyle = '#fff'; ox.fillText(chr, cw / 2, ch / 2 + 0.5);
    const d = ox.getImageData(0, 0, cw, ch).data, m = new Uint8Array(cw * ch);
    for (let i = 0; i < m.length; i++) m[i] = d[i * 4];
    return m;
  });

  img = ctx.createImageData(W, H);
  buf32 = new Uint32Array(img.data.buffer);
  gridC = new Uint8Array(nCells);
  gridRGB = new Uint8ClampedArray(nCells * 3);
  zbuf = new Float32Array(nCells);
  win = new Int32Array(nCells);
  winN = new Float32Array(nCells * 3);
  winA = new Float32Array(nCells);

  // snowflakes (screen cell coordinates); brightness = distance: brighter flakes are nearer and faster
  const ns = Math.round(420 * nCells / 13800);
  snow = [];
  for (let i = 0; i < ns; i++) {
    const br = uni(0.3, 1) ** 0.8;
    snow.push([rand() * cols, rand() * rows, 2.5 + 7 * br * br + uni(0, 1.5), br]);
  }

  // far ground: a static 2D band of dim dashes below the horizon
  const base = project(0, GROUND_Y, 0)[1];
  const r0 = base - 6, r1 = Math.min(rows, base + 9);
  const palette = [...'---==~~:.+*'].map(c => FXI[c]).concat([1 + RAMP.indexOf('s')]);
  groundCell = []; groundCh = []; groundRGB = [];
  for (let r = Math.max(0, r0); r < r1; r++) {
    const fall = 1 - (r - r0) / Math.max(r1 - r0, 1);   // brighter near the horizon
    const dens = 0.1 + 0.4 * fall * fall;
    const np = fall > 0.6 ? palette.length : palette.length - 3;
    for (let c = 0; c < cols; c++) {
      if (rand() >= dens) continue;
      groundCell.push(r * cols + c);
      groundCh.push(palette[Math.floor(rand() * np)]);
      const b = (0.1 + 0.28 * fall * fall) * uni(0.6, 1.1);
      groundRGB.push(150 * b, 158 * b, 165 * b);
    }
  }

  // soft star glow (added on top of the frame in pixel space)
  glowR = Math.round(90 * f / 3456);
  const n = 2 * glowR;
  glowMap = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const d = Math.hypot(x - glowR, (y - glowR) * 1.1) / glowR;
    glowMap[y * n + x] = Math.max(0, 1 - d) ** 2.2;
  }
}

function project(x, y, z) {
  const qy = y - CAM_Y;
  const depth = CAM_DIST - (qy * SP + z * CP);
  const ys = qy * CP - z * SP;
  return [Math.floor((W / 2 + f * x / depth) / cw), Math.floor((H / 2 - f * ys / depth) / ch), depth];
}

function render(t, yaw, dt) {
  gridC.fill(0); zbuf.fill(1e9); win.fill(-1);
  const cyw = Math.cos(yaw), syw = Math.sin(yaw);
  const hw = W / 2, hh = H / 2;

  // 1) animate → rotate → back-face cull → project → Z-buffer (keep the nearest point per cell)
  for (let i = 0; i < NP; i++) {
    const t0 = T0[i];
    if (t < t0) continue;
    const i3 = i * 3;
    let x = P[i3], y = P[i3 + 1], z = P[i3 + 2], alpha = 1;
    const prog = (t - t0) / DUR[i];
    if (prog < 1) {
      const kind = KIND[i];
      if (kind === K_POP) {                       // pop out from the anchor with a little overshoot
        const e = easeOutBack(prog);
        const ax = ANC[i3], ay = ANC[i3 + 1], az = ANC[i3 + 2];
        x = ax + (x - ax) * e; y = ay + (y - ay) * e; z = az + (z - az) * e;
      } else if (kind === K_GROW) {               // grow up out of the ground, bottom tiers first
        const g = smooth(prog);
        const h = (y - GROUND_Y) / (TREE_Y1 - GROUND_Y);
        if (h > g ** 0.6 + 0.01) continue;
        y = GROUND_Y + (y - GROUND_Y) * (0.8 + 0.2 * g);
        const wide = 1 + 0.08 * (1 - g);
        x *= wide; z *= wide;
      } else if (kind === K_FADE) {
        alpha = smooth(prog);
        if (alpha <= 0.02) continue;
      }
    }
    let nx = N[i3], ny = N[i3 + 1], nz = N[i3 + 2];
    if (!FACE[i]) {                               // the star always faces the camera; everything else rotates
      const x2 = cyw * x + syw * z; z = -syw * x + cyw * z; x = x2;
      const n2 = cyw * nx + syw * nz; nz = -syw * nx + cyw * nz; nx = n2;
    }
    if (ny * SP + nz * CP <= -0.35) continue;
    const qy = y - CAM_Y;
    const depth = CAM_DIST - (qy * SP + z * CP);
    if (depth <= 0.1) continue;
    const col = Math.floor((hw + f * x / depth) / cw);
    const row = Math.floor((hh - f * (qy * CP - z * SP) / depth) / ch);
    if (col < 0 || col >= cols || row < 0 || row >= rows) continue;
    const cell = row * cols + col;
    if (depth < zbuf[cell]) {
      zbuf[cell] = depth; win[cell] = i; winA[cell] = alpha;
      winN[cell * 3] = nx; winN[cell * 3 + 1] = ny; winN[cell * 3 + 2] = nz;
    }
  }

  // 2) lighting: Lambert + Blinn specular; brightness → character
  const nr = RAMP.length;
  for (let cell = 0; cell < nCells; cell++) {
    const i = win[cell];
    if (i < 0) continue;
    const nx = winN[cell * 3], ny = winN[cell * 3 + 1], nz = winN[cell * 3 + 2], alpha = winA[cell];
    const diff = Math.max(0, Math.min(1, nx * L[0] + ny * L[1] + nz * L[2]));
    const cr = COL[i * 3], cg = COL[i * 3 + 1], cb = COL[i * 3 + 2];
    let r, g, b, gc;
    const gl = GLW[i];
    if (gl > 0) {
      // glowing parts (ribbon, ornaments): fixed brightness just below the star, light shading only
      const shade = gl * (0.9 + 0.1 * diff) * alpha, k = 255 * shade / Math.max(cr, cg, cb, 1);
      r = cr * k; g = cg * k; b = cb * k;
      gc = JIT[i] < 0.88 ? nr - 2 : nr - 1;      // mostly '%' (one step below the star's '@'), some '0'
    } else {
      const spec = Math.max(0, Math.min(1, nx * HV[0] + ny * HV[1] + nz * HV[2])) ** 20 * SHIN[i];
      const light = 0.75 + 0.75 * diff + 0.5 * spec;
      r = clip255(cr * light + 110 * spec) * alpha;
      g = clip255(cg * light + 110 * spec) * alpha;
      b = clip255(cb * light + 110 * spec) * alpha;
      const lum = Math.max(r, g, b) / 255 * JIT[i];   // character density follows the brightest channel
      gc = 1 + Math.min(nr - 1, Math.floor(lum ** 1.1 * 1.05 * (nr - 1)));
    }
    gridC[cell] = gc;
    gridRGB[cell * 3] = r; gridRGB[cell * 3 + 1] = g; gridRGB[cell * 3 + 2] = b;
  }

  // 3) far ground band: only in empty cells
  for (let j = 0; j < groundCell.length; j++) {
    const cell = groundCell[j];
    if (gridC[cell]) continue;
    gridC[cell] = groundCh[j];
    gridRGB[cell * 3] = groundRGB[j * 3]; gridRGB[cell * 3 + 1] = groundRGB[j * 3 + 1];
    gridRGB[cell * 3 + 2] = groundRGB[j * 3 + 2];
  }

  // 4) snow: far flakes only in empty (or ground) cells, near flakes in front of everything
  for (const s of snow) {
    s[1] += s[2] * dt;
    s[0] += 0.5 * Math.sin(t * 0.7 + s[3] * 10) * dt;
    if (s[1] >= rows) { s[1] = 0; s[0] = rand() * cols; }
    const sx = ((Math.floor(s[0]) % cols) + cols) % cols, sy = Math.floor(s[1]);
    const br = s[3], near = br > 0.8, cell = sy * cols + sx;
    const cur = gridC[cell];
    if (cur && cur <= RAMP.length && !near) continue;
    gridC[cell] = near ? FXI['*'] : br > 0.55 ? FXI['+'] : FXI['.'];
    const m = 110 + br * 145;
    gridRGB[cell * 3] = 0.97 * m; gridRGB[cell * 3 + 1] = 0.98 * m; gridRGB[cell * 3 + 2] = m;
  }

  // 5) compose: glyph mask × per-cell color, max with the background
  buf32.fill(BG32);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = row * cols + col, gi = gridC[cell];
      if (!gi) continue;
      const mask = atlas[gi];
      const cr = gridRGB[cell * 3], cg = gridRGB[cell * 3 + 1], cb = gridRGB[cell * 3 + 2];
      let base = (offY + row * ch) * W + offX + col * cw, mi = 0;
      for (let yy = 0; yy < ch; yy++, base += W) {
        for (let xx = 0; xx < cw; xx++, mi++) {
          const m = mask[mi];
          if (!m) continue;
          const r = Math.max(BG[0], (cr * m) >> 8), g = Math.max(BG[1], (cg * m) >> 8),
                b = Math.max(BG[2], (cb * m) >> 8);
          buf32[base + xx] = 0xFF000000 | (b << 16) | (g << 8) | r;
        }
      }
    }
  }

  // 6) star glow (additive)
  const k = lightStar(t);
  if (k > 0.01) {
    const [gc, gr] = project(0, STAR_Y, 0);
    const cx = offX + gc * cw + (cw >> 1) - glowR, cy = offY + gr * ch + (ch >> 1) - glowR;
    const n = 2 * glowR;
    for (let y = 0; y < n; y++) {
      const py = cy + y;
      if (py < 0 || py >= H) continue;
      for (let x = 0; x < n; x++) {
        const px = cx + x, a = glowMap[y * n + x] * k;
        if (px < 0 || px >= W || a < 0.004) continue;
        const o = py * W + px, v = buf32[o];
        const r = Math.min(255, (v & 255) + 120 * a), g = Math.min(255, ((v >> 8) & 255) + 95 * a),
              b = Math.min(255, ((v >> 16) & 255) + 35 * a);
        buf32[o] = 0xFF000000 | (b << 16) | (g << 8) | r;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
}

// ---------------------------------------------------------------- Main loop and controls
let t = 0, spin = 0, turn = 0, auto = true, dragging = false, lastX = 0, last = performance.now();
const keys = {};
window.addEventListener('resize', resize);
window.addEventListener('keydown', e => {
  keys[e.key] = true;
  if (e.key === 'a' || e.key === 'A') auto = !auto;
  if (e.key === 'r' || e.key === 'R') t = 0;
});
window.addEventListener('keyup', e => { keys[e.key] = false; });
canvas.addEventListener('pointerdown', e => { dragging = true; lastX = e.clientX; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!dragging) return;
  spin += (e.clientX - lastX) * 0.01; lastX = e.clientX;
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointercancel', () => { dragging = false; });
canvas.addEventListener('dblclick', () => { t = 0; });
setTimeout(() => { document.getElementById('hint').style.opacity = 0; }, 6000);

resize();
const snap = parseFloat(new URLSearchParams(location.search).get('snap'));
function drawSnap() {                             // for testing: ?snap=17 draws that moment directly
  for (const s of snow) s[1] = (s[1] + s[2] * snap) % rows;
  render(snap % LOOP, -turnTree(snap % LOOP), 1 / 30);
}
if (snap > 0) {
  drawSnap();
  window.addEventListener('resize', drawSnap);    // resizing clears the canvas, so redraw
} else {
  requestAnimationFrame(function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (keys.ArrowLeft) spin -= 1.5 * dt;
    if (keys.ArrowRight) spin += 1.5 * dt;
    t += dt;
    if (t >= LOOP) t -= LOOP;
    if (auto) turn = -turnTree(t);
    render(t, turn + spin, dt);
    requestAnimationFrame(frame);
  });
}
