// ASCII 3D Christmas tree (JavaScript port of tree.py, for GitHub Pages)
// Sequence: snow → tree grows → snowy ground → star → ribbon wraps around → gifts drop → ornaments and lights twinkle
'use strict';

// ---------------------------------------------------------------- Parameters
const RAMP = '.:;~=+icouenaeo0O8%@#';      // brightness → character (dark → bright)
const FX = '.*+-|/\\x';                    // for snow, star rays and sparkles
const CHARS = ' ' + RAMP + FX;
const FXI = {};
[...FX].forEach((ch, i) => { FXI[ch] = 1 + RAMP.length + i; });
const BG = [5, 6, 10];

const GROUND_Y = 0, TREE_Y0 = 0.14, TREE_Y1 = 1.52, TREE_R = 0.78, STAR_Y = 1.63;
const T_TREE = 1.0, T_GROUND = 2.6, T_STAR = 3.6, T_RIBBON = 4.4, T_GIFT = 5.2, T_ORN = 6.8;
const T_LIGHTS = 6.2;
const ROT_SPEED = 0.45;                    // auto-rotate speed (radians/second)
const SATURATION = 0.6;                   // overall color saturation (1 = original, 0 = grayscale)

const GREEN = [70, 200, 80], SNOW = [165, 180, 205], RIBBON = [225, 40, 40], GOLD = [255, 190, 50];
const ORN_COLORS = [[230, 40, 40], [255, 180, 40], [240, 120, 180], [60, 110, 240],
                    [210, 215, 230], [255, 120, 40], [200, 30, 60]];
const GIFT_COLORS = [[[120, 70, 200], GOLD], [[40, 160, 70], GOLD], [[220, 45, 40], GOLD],
                     [[40, 90, 230], GOLD], [[230, 70, 40], [255, 210, 120]]];
const TAU = Math.PI * 2;

// ---------------------------------------------------------------- Random numbers (fixed seed)
let seed = 7;
function rand() {                         // mulberry32
  seed = (seed + 0x6D2B79F5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}
const uni = (a, b) => a + (b - a) * rand();
const randint = n => Math.floor(rand() * n);
function gauss(m, s) {
  const u = 1 - rand(), v = rand();
  return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
}
const clip255 = v => (v < 0 ? 0 : v > 255 ? 255 : v);

// ---------------------------------------------------------------- Point cloud container
const B = { p: [], n: [], c: [], a: [], t0: [], dur: [], kind: [], shin: [], emit: [],
            tw: [], drop: [], glit: [], face: [] };

function add(pts, nrm, col, o) {
  const k = pts.length;
  const nArr = Array.isArray(nrm[0]);
  const cArr = Array.isArray(col[0]);
  const aArr = o.anchor && Array.isArray(o.anchor[0]);
  const tArr = Array.isArray(o.t0);
  const gArr = Array.isArray(o.glit);
  const g0 = gArr ? 0 : (o.glit || 0);
  const useTw = o.twinkle || (gArr ? o.glit.some(v => v > 0) : g0 > 0);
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
    B.emit.push(o.emit || 0);
    B.tw.push(useTw ? rand() * TAU : -1);
    B.drop.push(o.drop || 0);
    B.glit.push(gArr ? o.glit[i] : g0);
    B.face.push(o.face ? 1 : 0);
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
  const h = (y - TREE_Y0) / (TREE_Y1 - TREE_Y0);
  const base = TREE_R * Math.pow(Math.max(1 - h, 0), 1.05);
  const saw = (((h * 7) % 1) + 1) % 1;          // each tier flares out at its lower edge
  return base * (0.80 + 0.22 * saw) + 0.015;
}
const maxRadius = (y0, y1, n) => {
  let m = 0;
  for (let i = 0; i < n; i++) m = Math.max(m, treeRadius(y0 + (y1 - y0) * i / (n - 1)));
  return m;
};

function buildTree() {
  const anchor = [0, 0.75, 0];
  [[1.0, 0.0100, 1.0], [0.82, 0.014, 0.6]].forEach(([scale, dens, dark], layer) => {
    const hs = TREE_Y1 - TREE_Y0;
    const area = Math.PI * TREE_R * 1.1 * Math.hypot(hs, TREE_R);
    const k = Math.floor(area / (dens * dens));
    const pts = [], nrm = [], col = [], glit = [];
    for (let i = 0; i < k; i++) {
      const y = TREE_Y0 + hs * (1 - Math.sqrt(rand()));      // denser toward the bottom
      const th = rand() * TAU;
      const clump = Math.sin(9 * th + 3 * Math.sin(23 * y)) * Math.cos(26 * y + 3 * th);
      const r = treeRadius(y) * scale * (1 + 0.07 * clump + gauss(0, 0.03));
      const dr = (treeRadius(y + 1e-3) - treeRadius(y - 1e-3)) / 2e-3;
      pts.push([r * Math.cos(th), y, r * Math.sin(th)]);
      nrm.push([Math.cos(th) + gauss(0, 0.25), -dr * scale + gauss(0, 0.25),
                Math.sin(th) + gauss(0, 0.25)]);            // needle texture
      const m = dark * (0.8 + 0.3 * clump) * uni(0.7, 1.15);
      col.push([clip255(GREEN[0] * m * uni(0.6, 1.3)), clip255(GREEN[1] * m), clip255(GREEN[2] * m)]);
      glit.push(layer === 0 && rand() < 0.05 ? 0.9 : 0);
    }
    add(pts, nrm, col, { t0: T_TREE, dur: 1.6, kind: 1, anchor, shin: 0.15, glit });
  });
  const pts = [], nrm = [];                       // trunk
  for (let i = 0; i < 600; i++) {
    const th = rand() * TAU, y = uni(0, TREE_Y0 + 0.05);
    pts.push([0.07 * Math.cos(th), y, 0.07 * Math.sin(th)]);
    nrm.push([Math.cos(th), 0, Math.sin(th)]);
  }
  add(pts, nrm, [110, 70, 40], { t0: T_TREE, dur: 1.6, kind: 1, anchor });
}

function buildGround() {
  const step = 0.015, k = Math.floor(Math.PI * 1.25 * 1.25 / (step * step));
  const pts = [], nrm = [], col = [];
  for (let i = 0; i < k; i++) {
    const r = 1.25 * Math.sqrt(rand()), th = rand() * TAU;
    const y = GROUND_Y + 0.02 * (1 - (r / 1.25) ** 2) + gauss(0, 0.004);
    pts.push([r * Math.cos(th), y, r * Math.sin(th)]);
    nrm.push([gauss(0, 0.25), 1 + gauss(0, 0.25), gauss(0, 0.25)]);
    const m = uni(0.8, 1.05);
    col.push(SNOW.map(v => clip255(v * m)));
  }
  add(pts, nrm, col, { t0: T_GROUND, dur: 1.0, kind: 1, anchor: [0, GROUND_Y, 0], shin: 0.2 });
}

function buildStar() {
  const R = 0.15, r = 0.062, depth = 0.04, step = 0.006;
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
  add(pts, nrm, GOLD, { t0: T_STAR, dur: 0.7, kind: 2, anchor: [0, STAR_Y, 0],
                        shin: 0.9, emit: 0.6, twinkle: true, glit: 0.25, face: true });
}

function buildRibbon() {
  const turns = 4.6, kS = 1000, kT = 8, tube = 0.017;
  const pts = [], nrm = [], anc = [], t0 = [];
  for (let i = 0; i < kS; i++) {
    const s = 0.02 + (0.97 - 0.02) * i / (kS - 1);
    const y = TREE_Y1 - 0.12 - s * (TREE_Y1 - 0.12 - TREE_Y0 - 0.08);
    const th = turns * TAU * s, r = treeRadius(y) + 0.02;
    const c = [r * Math.cos(th), y, r * Math.sin(th)];
    for (let j = 0; j < kT; j++) {
      const ph = TAU * j / kT;
      const off = [Math.cos(ph) * Math.cos(th), Math.sin(ph), Math.cos(ph) * Math.sin(th)];
      pts.push([c[0] + tube * off[0], c[1] + tube * off[1], c[2] + tube * off[2]]);
      nrm.push(off); anc.push(c); t0.push(T_RIBBON + s * 2.4);
    }
  }
  add(pts, nrm, RIBBON, { t0, dur: 0.25, kind: 2, anchor: anc, shin: 0.6 });
}

function buildGifts() {
  const gifts = [[20, 1.10, [0.30, 0.26, 0.30], 0.3, 0, 0.0],
                 [65, 1.12, [0.26, 0.18, 0.34], -0.4, 1, 0.5],
                 [112, 1.10, [0.32, 0.26, 0.26], 0.5, 2, 1.0],
                 [152, 1.05, [0.22, 0.30, 0.22], 0.2, 3, 1.5],
                 [90, 1.0, [0.22, 0.18, 0.22], 0.8, 4, 1.9],
                 [200, 1.05, [0.26, 0.20, 0.26], 0.1, 2, 2.3],
                 [340, 1.08, [0.24, 0.24, 0.24], 0.6, 1, 2.6]];
  for (const [deg, rad, size, yaw, ci, delay] of gifts) {
    const [body, ribC] = GIFT_COLORS[ci];
    const a = deg * Math.PI / 180;
    const at = [rad * Math.cos(a), GROUND_Y + 0.01, rad * Math.sin(a)];
    const [bp, bn] = boxFaces(size, 0.012);
    const pts = [], nrm = [], col = [];
    bp.forEach((p, i) => {
      const n = bn[i];
      const rib = (n[0] === 0 && Math.abs(p[0]) < 0.03) || (n[2] === 0 && Math.abs(p[2]) < 0.03);
      const m = uni(0.85, 1.05);
      col.push((rib ? ribC : body).map(v => clip255(v * m)));
      const q = rotY(p, yaw);
      pts.push([q[0] + at[0], q[1] + at[1], q[2] + at[2]]);
      nrm.push(rotY(n, yaw));
    });
    const t0 = T_GIFT + delay;
    add(pts, nrm, col, { t0, dur: 0.9, kind: 3, drop: 1.4, shin: 0.35 });
    const sy = size[1];
    const bows = [sphere([-0.045, sy + 0.025, 0], 0.04, 0.011),
                  sphere([0.045, sy + 0.025, 0], 0.04, 0.011),
                  sphere([0, sy + 0.02, 0], 0.028, 0.011)];
    const wp = [], wn = [];
    for (const [ps, ns] of bows) ps.forEach((p, i) => {
      const q = rotY(p, yaw);
      wp.push([q[0] + at[0], q[1] + at[1], q[2] + at[2]]);
      wn.push(rotY(ns[i], yaw));
    });
    add(wp, wn, ribC, { t0, dur: 0.9, kind: 3, drop: 1.4, shin: 0.7 });
  }
}

function buildOrnaments() {
  const k = 32;
  const order = [...Array(k).keys()];
  for (let i = k - 1; i > 0; i--) { const j = randint(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
  for (let i = 0; i < k; i++) {
    // spread by height, golden-angle spacing so they don't cluster
    const hs = Math.sqrt(0.02 + 0.96 * i / (k - 1));
    const y = TREE_Y1 - 0.1 - hs * (TREE_Y1 - 0.1 - TREE_Y0 - 0.02);
    const th = i * 2.39996 + gauss(0, 0.2);
    const rad = (0.06 + 0.035 * (1 - (y - TREE_Y0) / (TREE_Y1 - TREE_Y0)) + uni(0, 0.012)) * (2 / 3);
    const cy = y - rad;
    const rr = maxRadius(cy - rad, cy + rad, 9) * 1.1 + rad * 0.45;
    const c = [rr * Math.cos(th), cy, rr * Math.sin(th)];
    const [p, n] = sphere(c, rad, 0.0065);
    const t0 = T_ORN + order[i] * 0.1;
    add(p, n, ORN_COLORS[randint(ORN_COLORS.length)], { t0, dur: 0.5, kind: 2, anchor: c, shin: 1.0, twinkle: true });
    const [cp, cn] = sphere([c[0], c[1] + rad, c[2]], rad * 0.35, 0.007);   // gold cap
    add(cp, cn, [230, 200, 120], { t0, dur: 0.5, kind: 2, anchor: c, shin: 0.8 });
  }
}

function buildLights() {                          // Small twinkling lights on the tree
  const palette = [[255, 240, 170], [255, 240, 170], [255, 240, 170], [255, 240, 170],
                   [255, 200, 80], [255, 120, 120], [140, 200, 255], [180, 255, 160], [255, 150, 230]];
  for (let i = 0; i < 170; i++) {
    const h = Math.sqrt(uni(0.01, 1));
    const y = TREE_Y1 - 0.05 - h * (TREE_Y1 - 0.05 - TREE_Y0 - 0.02);
    const th = rand() * TAU;
    const rr = maxRadius(y - 0.02, y + 0.02, 3) * 1.1 + 0.012;
    const c = [rr * Math.cos(th), y, rr * Math.sin(th)];
    const [p, n] = sphere(c, 0.016, 0.006);
    add(p, n, palette[randint(palette.length)],
        { t0: T_LIGHTS + h * 1.8, dur: 0.3, kind: 2, anchor: c, emit: 0.9, glit: 1.0 });
  }
}

buildGround(); buildTree(); buildStar(); buildRibbon(); buildGifts(); buildOrnaments(); buildLights();
const NP = B.t0.length;
const P = new Float32Array(B.p), N = new Float32Array(B.n), COL = new Float32Array(B.c);
const ANC = new Float32Array(B.a), T0 = new Float32Array(B.t0), DUR = new Float32Array(B.dur);
const KIND = new Uint8Array(B.kind), SHIN = new Float32Array(B.shin), EMIT = new Float32Array(B.emit);
const TW = new Float32Array(B.tw), DROP = new Float32Array(B.drop), GLIT = new Float32Array(B.glit);
const FACE = new Uint8Array(B.face);
for (const k in B) B[k] = null;
console.log('points:', NP);

// ---------------------------------------------------------------- Easing curves
const easeOutCubic = p => 1 - (1 - p) ** 3;
const easeOutBack = p => { const c1 = 1.70158; return 1 + (c1 + 1) * (p - 1) ** 3 + c1 * (p - 1) ** 2; };
function easeOutBounce(p) {
  const n1 = 7.5625, d1 = 2.75;
  if (p < 1 / d1) return n1 * p * p;
  if (p < 2 / d1) return n1 * (p -= 1.5 / d1) * p + 0.75;
  if (p < 2.5 / d1) return n1 * (p -= 2.25 / d1) * p + 0.9375;
  return n1 * (p -= 2.625 / d1) * p + 0.984375;
}

// ---------------------------------------------------------------- Renderer
const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const CAM_Y = 0.72, CAM_DIST = 5.5, PITCH = 10 * Math.PI / 180;
const SP = Math.sin(PITCH), CP = Math.cos(PITCH);
const L = (() => { const v = [-0.45, 0.7, 0.6], l = Math.hypot(...v); return v.map(x => x / l); })();
const HV = (() => { const v = [L[0], L[1] + SP, L[2] + CP], l = Math.hypot(...v); return v.map(x => x / l); })();

let W, H, cw, ch, cols, rows, nCells, f, dpr;
let atlas, img, buf32, gridC, gridRGB, zbuf, win, winN;
let snow;
const BG32 = ((255 << 24) | (BG[2] << 16) | (BG[1] << 8) | BG[0]) >>> 0;

// sparkles floating around the tree (3D, rotate with the tree)
const NSP = 110;
const spark = [];
for (let i = 0; i < NSP; i++) {
  const yy = TREE_Y0 + uni(0.05, 1.0) * (TREE_Y1 - TREE_Y0);
  const rr = treeRadius(yy) * uni(1.05, 1.6) + 0.03, th = rand() * TAU;
  spark.push({ p: [rr * Math.cos(th), yy, rr * Math.sin(th)], ph: rand() * TAU, rate: uni(1.5, 4.0),
               c: [[255, 250, 220], [255, 225, 120], [200, 230, 255]][randint(3)] });
}

function resize() {
  const iw = window.innerWidth, ih = window.innerHeight;
  dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2.6e6 / (iw * ih)));
  W = Math.floor(iw * dpr); H = Math.floor(ih * dpr);
  canvas.width = W; canvas.height = H;
  canvas.style.width = iw + 'px'; canvas.style.height = ih + 'px';
  f = Math.min(H * 1.75, W * 1.85);
  ch = Math.max(6, Math.round(f / 175));          // cell size scales with the screen
  cw = Math.max(3, Math.round(ch / 2));
  cols = Math.floor(W / cw); rows = Math.floor(H / ch); nCells = cols * rows;

  // glyph atlas: draw each character white on black and use the gray level as a mask
  const oc = document.createElement('canvas');
  oc.width = cw; oc.height = ch;
  const ox = oc.getContext('2d', { willReadFrequently: true });
  const fs = Math.min(ch * 0.95, cw / 0.6);
  ox.font = `bold ${fs}px Menlo, Consolas, "DejaVu Sans Mono", monospace`;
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

  // snowflakes (screen cell coordinates); brightness = distance: brighter flakes are nearer and faster
  const ns = Math.round(750 * nCells / 22000);
  snow = [];
  for (let i = 0; i < ns; i++) {
    const br = uni(0.35, 1) ** 0.7;
    snow.push([rand() * cols, rand() * rows, 4 + 14 * br * br + uni(0, 2), br]);
  }
}

function project(x, y, z) {
  const qy = y - CAM_Y;
  const depth = CAM_DIST - (qy * SP + z * CP);
  const ys = qy * CP - z * SP;
  return [Math.floor((W / 2 + f * x / depth) / cw), Math.floor((H / 2 - f * ys / depth) / ch), depth];
}

function put(col, row, g, r, gg, b, onlyEmpty) {
  if (col < 0 || col >= cols || row < 0 || row >= rows) return;
  const cell = row * cols + col;
  if (onlyEmpty && gridC[cell]) return;
  gridC[cell] = g;
  gridRGB[cell * 3] = r; gridRGB[cell * 3 + 1] = gg; gridRGB[cell * 3 + 2] = b;
}

function drawStarRays(t) {                        // 8 pulsing, slowly turning star rays
  if (t < T_STAR + 0.5) return;
  const fade = Math.min(1, (t - T_STAR - 0.5) / 0.8);
  const [c0, r0] = project(0, STAR_Y, 0);
  const cx = c0 + 0.5, cy = r0 + 0.5, aspect = cw / ch;
  for (let i = 0; i < 8; i++) {
    const ang = i * Math.PI / 4 + t * 0.35, long = i % 2 === 0;
    const length = (long ? 30 : 16) * (0.7 + 0.3 * Math.sin(t * 2.2 + i));
    const start = long ? 7 : 6;
    if (length <= start) continue;
    const a = ang % Math.PI;
    let glyph;
    if (a < Math.PI / 8 || a > 7 * Math.PI / 8) glyph = '-';
    else if (a > 3 * Math.PI / 8 && a < 5 * Math.PI / 8) glyph = '|';
    else glyph = a < Math.PI / 2 ? '/' : '\\';
    const [dx, dy] = glyph === '-' ? [0, 1] : [1, 0];
    const last = Math.ceil(length - start) - 1;
    for (let j = 0, r = start; r < length; j++, r++) {
      const col = Math.floor(cx + r * Math.cos(ang)), row = Math.floor(cy - r * Math.sin(ang) * aspect);
      const k = 1 - (r - start) / Math.max(length - start, 1);    // fade toward the tip
      const m = (0.45 + 0.55 * Math.sqrt(k)) * fade;
      const g = j === last ? FXI['+'] : FXI[glyph];
      put(col, row, g, 255 * m, 240 * m, 170 * m, true);
      if (long) put(col + dx, row + dy, g, 153 * m, 144 * m, 102 * m, true);   // thicken the main rays
    }
  }
}

function drawSparkles(t, yaw) {                   // Twinkling + and * sparkles around the tree
  if (t < T_ORN) return;
  const fade = Math.min(1, (t - T_ORN) / 2);
  for (const s of spark) {
    const b = Math.max(0, Math.sin(t * s.rate + s.ph)) ** 3 * fade;
    if (b <= 0.15) continue;
    const q = rotY(s.p, yaw);
    const [col, row] = project(q[0], q[1], q[2]);
    const m = 0.4 + 0.6 * b, big = b > 0.6;
    const r = s.c[0] * m, g = s.c[1] * m, bl = s.c[2] * m;
    put(col, row, big ? FXI['+'] : FXI['*'], r, g, bl, false);
    if (big) {                                    // add a small cross glint to the brightest ones
      put(col - 1, row, FXI['-'], r * 0.55, g * 0.55, bl * 0.55, true);
      put(col + 1, row, FXI['-'], r * 0.55, g * 0.55, bl * 0.55, true);
      put(col, row - 1, FXI['|'], r * 0.55, g * 0.55, bl * 0.55, true);
    }
  }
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
    let x = P[i3], y = P[i3 + 1], z = P[i3 + 2];
    const prog = (t - t0) / DUR[i];
    if (prog < 1) {
      const kind = KIND[i];
      if (kind === 3) {
        y += (1 - easeOutBounce(prog)) * DROP[i];
      } else if (kind) {
        const e = kind === 1 ? easeOutCubic(prog) : easeOutBack(prog);
        const ax = ANC[i3], ay = ANC[i3 + 1], az = ANC[i3 + 2];
        x = ax + (x - ax) * e; y = ay + (y - ay) * e; z = az + (z - az) * e;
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
      zbuf[cell] = depth; win[cell] = i;
      winN[cell * 3] = nx; winN[cell * 3 + 1] = ny; winN[cell * 3 + 2] = nz;
    }
  }

  // 2) lighting: Lambert + Blinn specular + emission + twinkle + glitter; brightness → character
  const nr = RAMP.length;
  for (let cell = 0; cell < nCells; cell++) {
    const i = win[cell];
    if (i < 0) continue;
    const nx = winN[cell * 3], ny = winN[cell * 3 + 1], nz = winN[cell * 3 + 2];
    const diff = Math.max(0, Math.min(1, nx * L[0] + ny * L[1] + nz * L[2]));
    let spec = Math.max(0, Math.min(1, nx * HV[0] + ny * HV[1] + nz * HV[2])) ** 24 * SHIN[i];
    const tw = TW[i];
    const twk = tw >= 0 ? 0.5 + 0.5 * Math.sin(t * 3.0 + tw) : 0;
    spec *= 0.6 + 0.8 * twk;
    const light = 0.5 + 0.75 * diff + EMIT[i] * (0.6 + 0.4 * twk) + 0.6 * spec;
    let r = clip255(COL[i * 3] * light + 150 * spec);
    let g = clip255(COL[i * 3 + 1] * light + 150 * spec);
    let b = clip255(COL[i * 3 + 2] * light + 150 * spec);
    const gl = GLIT[i];
    if (gl > 0) {                                 // each point has its own rate and flashes toward white at the peak
      const rate = 2.5 + (tw % 1) * 4.0;
      const fl = (0.5 + 0.5 * Math.sin(t * rate + tw)) ** 6 * gl;
      r = r * (1 - fl) + 255 * fl; g = g * (1 - fl) + 255 * fl; b = b * (1 - fl) + 255 * fl;
    }
    const lum = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
    gridC[cell] = 1 + Math.min(nr - 1, Math.floor(lum ** 0.75 * 1.15 * (nr - 1)));
    gridRGB[cell * 3] = r; gridRGB[cell * 3 + 1] = g; gridRGB[cell * 3 + 2] = b;
  }

  // 3) snow: normally only in empty cells; big near flakes go in front of the tree
  for (const s of snow) {
    s[1] += s[2] * dt;
    s[0] += 0.8 * Math.sin(t * 0.8 + s[3] * 10) * dt;
    if (s[1] >= rows) { s[1] = 0; s[0] = rand() * cols; }
    const sx = ((Math.floor(s[0]) % cols) + cols) % cols, sy = Math.floor(s[1]);
    const br = s[3], near = br > 0.88, cell = sy * cols + sx;
    if (gridC[cell] && !near) continue;
    const g = near ? FXI['*'] : br > 0.65 ? FXI['+'] : FXI['.'];
    const m = 120 + br * 135;
    put(sx, sy, g, 0.88 * m, 0.94 * m, m, false);
    if (near) {
      put(sx - 1, sy, FXI['.'], 170, 185, 205, true); put(sx + 1, sy, FXI['.'], 170, 185, 205, true);
      put(sx, sy - 1, FXI['.'], 170, 185, 205, true); put(sx, sy + 1, FXI['.'], 170, 185, 205, true);
    }
  }

  drawStarRays(t);
  drawSparkles(t, yaw);

  // 4) compose: glyph mask × per-cell color, max with the background
  buf32.fill(BG32);
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cell = row * cols + col, gi = gridC[cell];
      if (!gi) continue;
      const mask = atlas[gi];
      // tone down saturation: blend toward the cell's own gray (keeps brightness)
      const r0 = gridRGB[cell * 3], g0 = gridRGB[cell * 3 + 1], b0 = gridRGB[cell * 3 + 2];
      const gray = 0.3 * r0 + 0.59 * g0 + 0.11 * b0;
      const cr = Math.max(0, Math.min(255, gray + (r0 - gray) * SATURATION)) | 0;
      const cg = Math.max(0, Math.min(255, gray + (g0 - gray) * SATURATION)) | 0;
      const cb = Math.max(0, Math.min(255, gray + (b0 - gray) * SATURATION)) | 0;
      let base = row * ch * W + col * cw, mi = 0;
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
  ctx.putImageData(img, 0, 0);
}

// ---------------------------------------------------------------- Main loop and controls
let t = 0, yaw = 0, auto = true, dragging = false, lastX = 0, last = performance.now();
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
  yaw += (e.clientX - lastX) * 0.01; lastX = e.clientX;
});
canvas.addEventListener('pointerup', () => { dragging = false; });
canvas.addEventListener('pointercancel', () => { dragging = false; });
canvas.addEventListener('dblclick', () => { t = 0; });
setTimeout(() => { document.getElementById('hint').style.opacity = 0; }, 6000);

resize();
const snap = parseFloat(new URLSearchParams(location.search).get('snap'));
function drawSnap() {                             // for testing: ?snap=14 draws that moment directly
  for (const s of snow) s[1] = (s[1] + s[2] * snap) % rows;
  render(snap, ROT_SPEED * snap, 1 / 30);
}
if (snap > 0) {
  drawSnap();
  window.addEventListener('resize', drawSnap);    // resizing clears the canvas, so redraw
} else {
  requestAnimationFrame(function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (keys.ArrowLeft) yaw -= 1.5 * dt;
    if (keys.ArrowRight) yaw += 1.5 * dt;
    if (auto && !dragging) yaw += ROT_SPEED * dt;
    t += dt;
    render(t, yaw, dt);
    requestAnimationFrame(frame);
  });
}
