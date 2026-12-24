"""
ASCII 3D Christmas tree animation (Python + numpy + pygame)

A 50-second loop, timed by the functions in the "Timeline" section:
  0–4 s      the tree grows up out of the snow
  4–11.4 s   a gold ribbon winds around it from the bottom up
  7.5–14 s   ornaments (and the gift) appear from the bottom up
  14.1–16.5  the star at the top lights up
  0–50 s     the tree keeps turning on its own; the loop then restarts

Controls:
  Left-drag / ← →       rotate
  A                     toggle auto-rotate (on by default)
  R                     replay the animation
  Esc                   quit

Run: python tree.py
Screenshot test: python tree.py --snap 3,6,12   (saves PNGs at the given seconds, then exits)
"""
import sys
import math
import numpy as np
import pygame

# ---------------------------------------------------------------- Parameters
W, H = 900, 1080
FONT_SIZE = 11
CELL_ASPECT = 1.4                   # cell height / cell width
BG = (9, 9, 14)
RAMP = ".:-~=+*soe0%@"              # brightness → character (dark → bright)
FX_CHARS = ".*+-:~="                # for snow and the ground band
GROUND_Y = 0.0
TREE_Y0, TREE_Y1, TREE_R = 0.10, 1.56, 0.61
STAR_Y = 1.62
LOOP = 50.0                         # the whole animation repeats every LOOP seconds

GREEN = (92, 180, 135)
SNOW = (165, 170, 178)
CREAM = (215, 188, 115)             # gold ribbon
GOLD = (232, 190, 80)
PINK_PURPLE, SILVER, LIGHT_BLUE = (205, 140, 210), (200, 205, 215), (140, 190, 235)
ORN_COLORS = [PINK_PURPLE, SILVER, LIGHT_BLUE]              # cycled evenly
GLOW = 0.96                   # ribbon + ornament brightness (star = 1): one character step below the star
GIFT_RED = (180, 42, 48)

rng = np.random.default_rng(7)


# ---------------------------------------------------------------- Timeline
def smooth(x):
    x = np.clip(x, 0.0, 1.0)
    return x * x * (3 - 2 * x)


def grow_tree(t):
    return smooth(t / 4)


def turn_tree(t):
    # keeps turning on its own for the whole loop
    speed = .34
    return speed * t


def gold_ribbon(t):
    return smooth((t - 4) / 7.4)


def hang_ornaments(t):
    return smooth((t - 7.5) / 6.5)


def light_star(t):
    return smooth((t - 14.1) / 2.4)


def reveal_time(frac, start, dur):
    """Inverse of start + dur * smooth: the moment a smooth() ramp reaches `frac`"""
    frac = np.clip(frac, 0.0, 1.0)
    return start + dur * (0.5 - np.sin(np.arcsin(1 - 2 * frac) / 3))


FINAL_YAW = -turn_tree(17.0)       # yaw when the build-up finishes (gift faces front then)


# ---------------------------------------------------------------- Point cloud container
class Cloud:
    def __init__(self):
        self.parts = []

    def add(self, p, n, color, t0, dur=0.6, kind=0, anchor=None, shin=0.0, face=False, glow=0.0):
        p = np.asarray(p, float)
        n = np.asarray(n, float)
        k = len(p)
        if n.ndim == 1:
            n = np.tile(n, (k, 1))
        n = n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-9)
        c = np.asarray(color, float)
        if c.ndim == 1:
            c = np.tile(c, (k, 1))
        a = np.zeros((k, 3)) if anchor is None else np.asarray(anchor, float)
        if a.ndim == 1:
            a = np.tile(a, (k, 1))
        t0 = np.broadcast_to(np.asarray(t0, float), (k,))
        self.parts.append(dict(p=p, n=n, c=c, a=a, t0=t0,
                               dur=np.full(k, dur), kind=np.full(k, kind, np.int8),
                               shin=np.full(k, shin), face=np.full(k, face),
                               glow=np.full(k, glow)))

    def build(self):
        keys = self.parts[0].keys()
        for k in keys:
            setattr(self, k, np.concatenate([q[k] for q in self.parts]))
        self.jit = rng.uniform(0.8, 1.12, len(self.p))
        print(f"points: {len(self.p):,}")


# animation kinds
K_STATIC, K_POP, K_FADE, K_GROW = 0, 2, 4, 5


def rot_y(v, yaw):
    c, s = math.cos(yaw), math.sin(yaw)
    v = np.asarray(v, float)
    out = v.copy()
    out[..., 0] = c * v[..., 0] + s * v[..., 2]
    out[..., 2] = -s * v[..., 0] + c * v[..., 2]
    return out


def sphere(center, r, step):
    k = max(int(4 * math.pi * r * r / step ** 2), 30)
    i = np.arange(k) + 0.5
    phi = np.arccos(1 - 2 * i / k)
    th = np.pi * (1 + 5 ** 0.5) * i
    n = np.stack([np.cos(th) * np.sin(phi), np.cos(phi), np.sin(th) * np.sin(phi)], 1)
    return np.asarray(center) + n * r, n


def box_faces(size, step):
    sx, sy, sz = size
    faces = [((-sx / 2, sy, -sz / 2), (sx, 0, 0), (0, 0, sz), (0, 1, 0)),
             ((sx / 2, 0, -sz / 2), (0, sy, 0), (0, 0, sz), (1, 0, 0)),
             ((-sx / 2, 0, -sz / 2), (0, sy, 0), (0, 0, sz), (-1, 0, 0)),
             ((-sx / 2, 0, sz / 2), (sx, 0, 0), (0, sy, 0), (0, 0, 1)),
             ((-sx / 2, 0, -sz / 2), (sx, 0, 0), (0, sy, 0), (0, 0, -1))]
    pts, nr = [], []
    for o, ua, ub, n in faces:
        o, ua, ub = np.array(o, float), np.array(ua, float), np.array(ub, float)
        ns, nt = int(np.linalg.norm(ua) / step) + 1, int(np.linalg.norm(ub) / step) + 1
        s, v = np.meshgrid(np.linspace(0, 1, ns), np.linspace(0, 1, nt))
        pts.append(o + s.reshape(-1, 1) * ua + v.reshape(-1, 1) * ub)
        nr.append(np.tile(np.array(n, float), (ns * nt, 1)))
    return np.concatenate(pts), np.concatenate(nr)


# ---------------------------------------------------------------- Scene
def tree_radius(y):
    h = np.clip((y - TREE_Y0) / (TREE_Y1 - TREE_Y0), 0, 1)
    base = TREE_R * (1 - h) ** 1.0
    tiers = 7
    saw = (h * tiers) % 1.0                     # each tier flares out at its lower edge
    return base * (0.78 + 0.26 * saw ** 1.5) + 0.012


def build_tree(cloud):
    for layer, (scale, dens, dark) in enumerate([(1.0, 0.0085, 1.0), (0.82, 0.012, 0.65)]):
        hs = TREE_Y1 - TREE_Y0
        area = math.pi * TREE_R * 1.1 * math.hypot(hs, TREE_R)
        k = int(area / dens ** 2)
        y = TREE_Y0 + hs * (1 - np.sqrt(rng.uniform(0, 1, k)))   # denser toward the bottom
        th = rng.uniform(0, 2 * np.pi, k)
        # branch clumps: a low-frequency pattern varies radius and shading
        clump = np.sin(9 * th + 3 * np.sin(23 * y)) * np.cos(26 * y + 3 * th)
        r = tree_radius(y) * scale * (1 + 0.08 * clump + rng.normal(0, 0.035, k))
        dr = -TREE_R / (TREE_Y1 - TREE_Y0)
        p = np.stack([r * np.cos(th), y, r * np.sin(th)], 1)
        n = np.stack([np.cos(th), np.full(k, -dr * scale), np.sin(th)], 1)
        n += rng.normal(0, 0.35, n.shape)                         # needle texture
        g = np.array(GREEN) * dark * (0.85 + 0.25 * clump)[:, None] * rng.uniform(0.75, 1.2, (k, 1))
        g[rng.uniform(0, 1, k) < 0.07] = (180, 220, 195)          # pale needle highlights
        cloud.add(p, n, np.clip(g, 0, 255), 0.0, dur=4.0, kind=K_GROW, shin=0.12)
    # trunk
    k = 500
    th = rng.uniform(0, 2 * np.pi, k)
    y = rng.uniform(0.0, TREE_Y0 + 0.05, k)
    p = np.stack([0.06 * np.cos(th), y, 0.06 * np.sin(th)], 1)
    cloud.add(p, np.stack([np.cos(th), 0 * th, np.sin(th)], 1), (100, 70, 45),
              0.0, dur=4.0, kind=K_GROW)


def build_ground(cloud):
    """Snow drift right around the base of the tree (the far ground is a 2D band)"""
    step, R = 0.016, 1.0
    k = int(math.pi * R ** 2 / step ** 2)
    r = R * np.sqrt(rng.uniform(0, 1, k))
    th = rng.uniform(0, 2 * np.pi, k)
    y = GROUND_Y + 0.03 * (1 - (r / R) ** 2) + rng.normal(0, 0.004, k)
    p = np.stack([r * np.cos(th), y, r * np.sin(th)], 1)
    n = np.tile([0, 1.0, 0], (k, 1)) + rng.normal(0, 0.35, (k, 3))
    c = np.array(SNOW) * (1.0 - 0.6 * (r / R) ** 2)[:, None] * rng.uniform(0.7, 1.05, (k, 1))
    cloud.add(p, n, np.clip(c, 0, 255), -1.0, kind=K_STATIC, shin=0.1)


def build_star(cloud):
    R, r, depth, step = 0.075, 0.032, 0.03, 0.0045
    ang = np.pi / 2 + np.arange(10) * np.pi / 5
    rad = np.where(np.arange(10) % 2 == 0, R, r)
    poly = np.stack([rad * np.cos(ang), rad * np.sin(ang)], 1)
    xs, ys = np.meshgrid(np.arange(-R, R, step), np.arange(-R, R, step))
    q = np.stack([xs.ravel(), ys.ravel()], 1)
    inside = np.zeros(len(q), bool)                # ray casting: is the point inside the star?
    for i in range(10):
        a, b = poly[i], poly[(i + 1) % 10]
        cond = (a[1] > q[:, 1]) != (b[1] > q[:, 1])
        xint = (b[0] - a[0]) * (q[:, 1] - a[1]) / (b[1] - a[1] + 1e-12) + a[0]
        inside ^= cond & (q[:, 0] < xint)
    q = q[inside]
    pts, nrm = [], []
    for z, nz in [(depth / 2, 1), (-depth / 2, -1)]:
        pts.append(np.column_stack([q[:, 0], q[:, 1] + STAR_Y, np.full(len(q), z)]))
        nrm.append(np.column_stack([q[:, 0] * 3, q[:, 1] * 3, np.full(len(q), nz)]))
    p, n = np.concatenate(pts), np.concatenate(nrm)
    cloud.add(p, n, (255, 225, 120), 14.1, dur=2.4, kind=K_FADE, shin=0.9, face=True)


def build_ribbon(cloud):
    """A flat gold band spiralling up the tree, revealed from the bottom by gold_ribbon(t)"""
    turns, k_s, k_w, width = 4.3, 2400, 8, 0.062
    s = np.linspace(0.0, 1.0, k_s)                       # 0 = bottom, 1 = top
    y = TREE_Y0 + 0.06 + s * (TREE_Y1 - 0.10 - TREE_Y0 - 0.06)
    th = np.pi * 0.2 + turns * 2 * np.pi * s
    h = (y - TREE_Y0) / (TREE_Y1 - TREE_Y0)
    r = TREE_R * (1 - h) * 1.13 + 0.035                   # follow the smooth cone, not the tier steps
    center = np.stack([r * np.cos(th), y, r * np.sin(th)], 1)
    radial = np.stack([np.cos(th), 0 * th, np.sin(th)], 1)
    v = np.linspace(-width / 2, width / 2, k_w)
    # the band lies on the cone surface: offset vertically, shrinking radius slightly with height
    slope = np.full_like(y, -TREE_R / (TREE_Y1 - TREE_Y0))      # overall cone slope (ignores tier steps)
    p = (center[:, None, :] + v[None, :, None] * np.array([0, 1.0, 0])
         + (v[None, :, None] * slope[:, None, None] * 0.5) * radial[:, None, :]).reshape(-1, 3)
    n = np.repeat(radial + np.array([0, 0.35, 0]), k_w, 0)
    a = np.repeat(center, k_w, 0)
    t0 = np.repeat(reveal_time(s, 4.0, 7.4), k_w)
    col = np.array(CREAM) * rng.uniform(0.85, 1.05, (len(p), 1))
    cloud.add(p, n, np.clip(col, 0, 255), t0, dur=0.3, kind=K_POP, anchor=a, shin=0.1,
              glow=GLOW)


def build_gift(cloud):
    """One red gift with a gold ribbon; it ends up front and center when the tree stops"""
    size = (0.21, 0.18, 0.19)
    at = rot_y(np.array([-0.06, GROUND_Y + 0.01, 0.5]), -FINAL_YAW)
    anchor = at + np.array([0, size[1] / 2, 0])
    yaw = -FINAL_YAW + 0.15
    p, n = box_faces(size, 0.009)
    rib = (((n[:, 0] == 0) & (np.abs(p[:, 0]) < 0.018)) |
           ((n[:, 2] == 0) & (np.abs(p[:, 2]) < 0.018)))
    col = np.where(rib[:, None], np.array(GOLD, float), np.array(GIFT_RED, float))
    col = col * rng.uniform(0.85, 1.05, (len(p), 1))
    t0 = reveal_time(0.03, 7.5, 6.5)
    cloud.add(rot_y(p, yaw) + at, rot_y(n, yaw), np.clip(col, 0, 255), t0,
              dur=0.5, kind=K_POP, anchor=anchor, shin=0.3)
    sy = size[1]
    bows = [sphere([-0.035, sy + 0.02, 0], 0.03, 0.008),
            sphere([0.035, sy + 0.02, 0], 0.03, 0.008)]
    bp = np.concatenate([b[0] for b in bows])
    bn = np.concatenate([b[1] for b in bows])
    cloud.add(rot_y(bp, yaw) + at, rot_y(bn, yaw), GOLD, t0, dur=0.5,
              kind=K_POP, anchor=anchor, shin=0.7)


def build_ornaments(cloud):
    k = 40
    # spread by height, golden-angle spacing so they don't cluster
    hs = np.linspace(0.03, 0.93, k) ** 0.8
    ys = TREE_Y0 + 0.04 + hs * (TREE_Y1 - 0.12 - TREE_Y0 - 0.04)
    ths = np.arange(k) * 2.39996 + rng.normal(0, 0.25, k)
    for i in range(k):
        y, th = ys[i], ths[i]
        h = (y - TREE_Y0) / (TREE_Y1 - TREE_Y0)
        rad = 0.032 + 0.013 * (1 - h) + rng.uniform(0, 0.005)
        cy = y - rad
        rr = tree_radius(np.linspace(cy - rad, cy + rad, 9)).max() * 1.05 + rad * 0.3
        c = np.array([rr * np.cos(th), cy, rr * np.sin(th)])
        p, n = sphere(c, rad, 0.0045)
        col = np.array(ORN_COLORS[i % len(ORN_COLORS)], float)
        t0 = reveal_time(h, 7.5, 6.5)
        cloud.add(p, n, col, t0, dur=0.45, kind=K_POP, anchor=c, shin=0.9, glow=GLOW)


def build_scene():
    cloud = Cloud()
    build_ground(cloud)
    build_tree(cloud)
    build_star(cloud)
    build_ribbon(cloud)
    build_gift(cloud)
    build_ornaments(cloud)
    cloud.build()
    return cloud


# ---------------------------------------------------------------- Easing curves
def ease_out_back(p):
    c1 = 1.70158
    return 1 + (c1 + 1) * (p - 1) ** 3 + c1 * (p - 1) ** 2


# ---------------------------------------------------------------- Renderer
class Renderer:
    """Point cloud → projection → Z-buffer → character grid → compose the whole frame at once with numpy"""

    def __init__(self, screen, cloud):
        self.screen = screen
        self.cloud = cloud
        font = pygame.font.SysFont("menlo,consolas,dejavusansmono,monospace", FONT_SIZE)
        self.cw = font.size("M")[0]
        self.ch = round(self.cw * CELL_ASPECT)
        self.cols, self.rows = W // self.cw, H // self.ch
        self.ramp = RAMP
        chars = " " + RAMP + FX_CHARS
        self.fx = {ch_: 1 + len(RAMP) + i for i, ch_ in enumerate(FX_CHARS)}
        glyphs = []
        for chr_ in chars:
            s = font.render(chr_, True, (255, 255, 255), (0, 0, 0))
            glyphs.append(pygame.surfarray.array3d(s)[..., 0].T.astype(np.float32) / 255)
        # crop every glyph to the same ch-tall window, centred on the inked rows
        ink = np.nonzero(np.max([g.max(1) for g in glyphs], 0) > 0.2)[0]
        top = max(0, (ink[0] + ink[-1] + 1) // 2 - self.ch // 2)
        atlas = np.zeros((len(chars), self.ch, self.cw), np.float32)
        for i, a in enumerate(glyphs):
            a = a[top:top + self.ch, :self.cw]
            atlas[i, :a.shape[0], :a.shape[1]] = a
        self.atlas_u8 = (atlas * 255).astype(np.uint8)

        # snowflakes (in screen cell coordinates)
        ns = 420
        br = rng.uniform(0.3, 1, ns) ** 0.8           # brightness = distance: brighter flakes are nearer and faster
        self.snow = np.column_stack([rng.uniform(0, self.cols, ns),
                                     rng.uniform(0, self.rows, ns),
                                     2.5 + 7 * br ** 2 + rng.uniform(0, 1.5, ns),
                                     br])

        self.cam_target = np.array([0, 0.81, 0])
        self.cam_dist = 6.0
        self.pitch = math.radians(6)
        self.f = H * 3.2
        L = np.array([-0.35, 0.6, 0.75])
        self.L = L / np.linalg.norm(L)
        V = np.array([0, math.sin(self.pitch), math.cos(self.pitch)])
        Hh = self.L + V
        self.Hv = Hh / np.linalg.norm(Hh)
        self.V = V

        # far ground: a static 2D band of dim dashes below the horizon
        _, base, _ = self.project(np.array([[0, GROUND_Y, 0]]))
        r0 = int(base[0]) - 6
        r1 = min(self.rows, int(base[0]) + 9)
        rows_ = np.arange(r0, r1)
        cells, chs, rgbs = [], [], []
        palette = [self.fx[c] for c in "---==~~:.+*"] + [1 + RAMP.index(c) for c in "s"]
        for r in rows_:
            fall = 1 - (r - r0) / max(r1 - r0, 1)       # brighter near the horizon
            dens = 0.1 + 0.4 * fall ** 2
            on = rng.uniform(0, 1, self.cols) < dens
            cs = np.nonzero(on)[0]
            cells.append(r * self.cols + cs)
            pick = rng.integers(0, len(palette) if fall > 0.6 else len(palette) - 3, len(cs))
            chs.append(np.array(palette)[pick])
            b = (0.1 + 0.28 * fall ** 2) * rng.uniform(0.6, 1.1, len(cs))
            rgbs.append(np.array([150, 158, 165])[None, :] * b[:, None])
        self.ground_cell = np.concatenate(cells)
        self.ground_ch = np.concatenate(chs)
        self.ground_rgb = np.concatenate(rgbs).astype(np.float32)

        # soft star glow (added on top of the frame in pixel space)
        gr = 90
        yy, xx = np.mgrid[-gr:gr, -gr:gr]
        d = np.hypot(xx, yy * 1.1) / gr
        glow = np.clip(1 - d, 0, 1) ** 2.2
        self.glow = (glow[..., None] * np.array([120, 95, 35])).astype(np.float32)
        self.glow_r = gr

    def project(self, pts):
        q = pts - self.cam_target
        sp, cp = math.sin(self.pitch), math.cos(self.pitch)
        depth = self.cam_dist - (q[:, 1] * sp + q[:, 2] * cp)
        ys = q[:, 1] * cp - q[:, 2] * sp
        col = ((W / 2 + self.f * q[:, 0] / depth) // self.cw).astype(int)
        row = ((H / 2 - self.f * ys / depth) // self.ch).astype(int)
        return col, row, depth

    def render(self, t, yaw, dt):
        c = self.cloud
        idx = np.nonzero(t >= c.t0)[0]
        prog = (t - c.t0[idx]) / c.dur[idx]
        pos = c.p[idx].copy()
        alpha = np.ones(len(idx))
        moving = np.nonzero(prog < 1)[0]          # only animate points that are still changing
        if len(moving):
            pm, km = prog[moving], c.kind[idx[moving]]
            p0, a = pos[moving], c.a[idx[moving]]
            out = p0.copy()
            m = km == K_POP                         # pop out from the anchor with a little overshoot
            out[m] = a[m] + (p0[m] - a[m]) * ease_out_back(pm[m])[:, None]
            m = km == K_GROW                        # grow up out of the ground, bottom tiers first
            if m.any():
                g = smooth(pm[m])
                h = (p0[m, 1] - GROUND_Y) / (TREE_Y1 - GROUND_Y)
                out[m, 1] = GROUND_Y + (p0[m, 1] - GROUND_Y) * (0.8 + 0.2 * g)
                wide = 1 + 0.08 * (1 - g)
                out[m, 0] *= wide
                out[m, 2] *= wide
                alpha[moving[m]] = (h <= g ** 0.6 + 0.01).astype(float)
            m = km == K_FADE
            alpha[moving[m]] = smooth(pm[m])
            pos[moving] = out
        vis = alpha > 0.02
        pos, idx, alpha = pos[vis], idx[vis], alpha[vis]

        fixed = np.nonzero(c.face[idx])[0]           # the star always faces the camera; everything else rotates
        star_p, star_n = pos[fixed], c.n[idx[fixed]]
        pos = rot_y(pos, yaw)
        nrm = rot_y(c.n[idx], yaw)
        pos[fixed], nrm[fixed] = star_p, star_n
        front = nrm @ self.V > -0.35                # cull back-facing points early to halve later work
        pos, nrm, idx, alpha = pos[front], nrm[front], idx[front], alpha[front]

        # camera projection
        q = pos - self.cam_target
        sp, cp = math.sin(self.pitch), math.cos(self.pitch)
        depth = self.cam_dist - (q[:, 1] * sp + q[:, 2] * cp)
        ys = q[:, 1] * cp - q[:, 2] * sp
        sx = W / 2 + self.f * q[:, 0] / depth
        sy = H / 2 - self.f * ys / depth
        col = (sx // self.cw).astype(int)
        row = (sy // self.ch).astype(int)
        ok = ((col >= 0) & (col < self.cols) & (row >= 0) & (row < self.rows)
              & (depth > 0.1))

        sel = np.nonzero(ok)[0]
        cell = row[sel] * self.cols + col[sel]
        depth, nrm, gi, alpha = depth[sel], nrm[sel], idx[sel], alpha[sel]

        # Z-buffer: key = cell index (high bits) + quantized depth (low bits); after sorting keep the first (nearest) per cell
        dq = ((depth - 1.0) * 6000).clip(0, 65535).astype(np.int64)    # depth 1–11.9
        order = np.argsort((cell.astype(np.int64) << 16) | dq)
        cs = cell[order]
        first = np.ones(len(cs), bool)
        first[1:] = cs[1:] != cs[:-1]
        keep = order[first]
        cell, nrm, gi, alpha = cell[keep], nrm[keep], gi[keep], alpha[keep]

        # lighting (visible points only): Lambert + Blinn specular
        diff = np.clip(nrm @ self.L, 0, 1)
        spec = np.clip(nrm @ self.Hv, 0, 1) ** 20 * c.shin[gi]
        light = 0.75 + 0.75 * diff
        rgb = np.clip(c.c[gi] * (light + 0.5 * spec)[:, None] + 110 * spec[:, None], 0, 255)
        rgb *= alpha[:, None]
        lum = rgb.max(1) / 255                      # character density follows the brightest channel
        # glowing parts (ribbon, ornaments): fixed brightness just below the star, light shading only
        gl = c.glow[gi]
        gm = gl > 0
        if gm.any():
            base = c.c[gi[gm]]
            shade = gl[gm] * (0.9 + 0.1 * diff[gm]) * alpha[gm]
            rgb[gm] = base / base.max(1, keepdims=True) * (255 * shade)[:, None]
            lum[gm] = shade

        n_cells = self.cols * self.rows
        grid_c = np.zeros(n_cells, np.int64)
        grid_rgb = np.zeros((n_cells, 3), np.float32)
        nr = len(self.ramp)
        lum = lum * c.jit[gi]                          # per-point jitter so neighbouring cells use mixed characters
        grid_c[cell] = 1 + np.clip((lum ** 1.1 * 1.05 * (nr - 1)).astype(int), 0, nr - 1)
        if gm.any():                                # mostly '%' (one step below the star's '@'), some '0' for texture
            grid_c[cell[gm]] = np.where(c.jit[gi[gm]] < 0.88, nr - 2, nr - 1)
        grid_rgb[cell] = rgb

        # far ground band: only in empty cells
        e = grid_c[self.ground_cell] == 0
        grid_c[self.ground_cell[e]] = self.ground_ch[e]
        grid_rgb[self.ground_cell[e]] = self.ground_rgb[e]

        # snow: far flakes only in empty cells, near flakes in front of everything
        sn = self.snow
        sn[:, 1] += sn[:, 2] * dt
        sn[:, 0] += 0.5 * np.sin(t * 0.7 + sn[:, 3] * 10) * dt
        wrap = sn[:, 1] >= self.rows
        sn[wrap, 1] = 0
        sn[wrap, 0] = rng.uniform(0, self.cols, wrap.sum())
        sx = sn[:, 0].astype(int) % self.cols
        sy = sn[:, 1].astype(int)
        sc = sy * self.cols + sx
        br = sn[:, 3]
        near = br > 0.8
        empty = (grid_c[sc] == 0) | (grid_c[sc] > len(RAMP)) | near
        sc, b = sc[empty], br[empty]
        grid_c[sc] = np.where(b > 0.8, self.fx['*'], np.where(b > 0.55, self.fx['+'], self.fx['.']))
        grid_rgb[sc] = np.array([0.97, 0.98, 1.0]) * (110 + b * 145)[:, None]

        # compose: glyph mask (grayscale) × per-cell color (scaled to pixels), done by pygame's C code
        R, C, ch, cw = self.rows, self.cols, self.ch, self.cw
        mask = self.atlas_u8[grid_c.reshape(R, C)].transpose(0, 2, 1, 3).reshape(R * ch, C * cw)
        mask_rgb = np.repeat(mask[:, :, None], 3, axis=2)
        self.mask_surf = pygame.image.frombuffer(mask_rgb.tobytes(), (C * cw, R * ch), "RGB")
        color = grid_rgb.astype(np.uint8).reshape(R, C, 3)
        csurf = pygame.image.frombuffer(color.tobytes(), (C, R), "RGB")
        csurf = pygame.transform.scale(csurf, (C * cw, R * ch))
        self.mask_surf.blit(csurf, (0, 0), special_flags=pygame.BLEND_RGB_MULT)
        self.screen.fill(BG)
        self.screen.blit(self.mask_surf, ((W - C * cw) // 2, (H - R * ch) // 2),
                         special_flags=pygame.BLEND_RGB_MAX)

        # star glow
        k = float(light_star(t))
        if k > 0.01:
            gx, gy, _ = self.project(np.array([[0, STAR_Y, 0]]))
            g = np.ascontiguousarray((self.glow * k).astype(np.uint8))
            gs = pygame.image.frombuffer(g.tobytes(), g.shape[1::-1], "RGB")
            self.screen.blit(gs, (gx[0] * cw + cw // 2 + (W - C * cw) // 2 - self.glow_r,
                                  gy[0] * ch + ch // 2 + (H - R * ch) // 2 - self.glow_r),
                             special_flags=pygame.BLEND_RGB_ADD)


# ---------------------------------------------------------------- Main
def main():
    snaps = []
    if "--snap" in sys.argv:
        import os
        os.environ["SDL_VIDEODRIVER"] = "dummy"
        snaps = [float(x) for x in sys.argv[sys.argv.index("--snap") + 1].split(",")]

    pygame.init()
    screen = pygame.display.set_mode((W, H))
    pygame.display.set_caption("Christmas Tree")
    cloud = build_scene()
    ren = Renderer(screen, cloud)
    clock = pygame.time.Clock()

    t, total, spin, auto = 0.0, 0.0, 0.0, True
    turn = 0.0                                   # the timeline's own rotation
    dragging, last_x = False, 0
    while True:
        dt = 1 / 30 if snaps else min(clock.tick(60) / 1000, 0.05)
        for e in pygame.event.get():
            if e.type == pygame.QUIT or (e.type == pygame.KEYDOWN and e.key == pygame.K_ESCAPE):
                pygame.quit()
                return
            if e.type == pygame.KEYDOWN:
                if e.key == pygame.K_r:
                    t = 0.0
                elif e.key == pygame.K_a:
                    auto = not auto
            if e.type == pygame.MOUSEBUTTONDOWN and e.button == 1:
                dragging, last_x = True, e.pos[0]
            if e.type == pygame.MOUSEBUTTONUP and e.button == 1:
                dragging = False
            if e.type == pygame.MOUSEMOTION and dragging:
                spin += (e.pos[0] - last_x) * 0.01
                last_x = e.pos[0]
        keys = pygame.key.get_pressed()
        if keys[pygame.K_LEFT]:
            spin -= 1.5 * dt
        if keys[pygame.K_RIGHT]:
            spin += 1.5 * dt

        t += dt
        total += dt
        if t >= LOOP:
            t -= LOOP
        if auto:
            turn = -turn_tree(t)
        ren.render(t, turn + spin, dt)
        pygame.display.flip()

        if snaps and total >= snaps[0]:
            pygame.image.save(screen, f"snap_{snaps[0]:g}.png")
            print("saved", f"snap_{snaps[0]:g}.png", "fps(cpu)", round(clock.get_fps(), 1))
            snaps.pop(0)
            if not snaps:
                pygame.quit()
                return


if __name__ == "__main__":
    main()
