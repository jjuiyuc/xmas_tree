"""
ASCII 3D Christmas tree animation (Python + numpy + pygame)

Sequence: snow → tree grows → snowy ground → star → ribbon spirals around → gifts drop → ornaments appear one by one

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
W, H = 1100, 1000
FONT_SIZE = 8
BG = (5, 6, 10)
RAMP = ".:;~=+icouenaeo0O8%@#"      # brightness → character (dark → bright)
FX_CHARS = ".*+-|/\\x"           # for snow, star rays and sparkles
GROUND_Y = 0.0
TREE_Y0, TREE_Y1, TREE_R = 0.14, 1.52, 0.78
STAR_Y = 1.63

# animation timeline (seconds)
T_TREE, T_GROUND, T_STAR, T_RIBBON, T_GIFT, T_ORN = 1.0, 2.6, 3.6, 4.4, 5.2, 6.8
T_LIGHTS = 6.2
ROT_SPEED = 0.45                    # auto-rotate speed (radians/second)
SATURATION = 0.6                    # overall color saturation (1 = original, 0 = grayscale)

GREEN = (70, 200, 80)
SNOW = (165, 180, 205)
RIBBON = (225, 40, 40)
GOLD = (255, 190, 50)
ORN_COLORS = [(230, 40, 40), (255, 180, 40), (240, 120, 180), (60, 110, 240),
              (210, 215, 230), (255, 120, 40), (200, 30, 60)]
GIFT_COLORS = [((120, 70, 200), GOLD), ((40, 160, 70), GOLD), ((220, 45, 40), GOLD),
               ((40, 90, 230), GOLD), ((230, 70, 40), (255, 210, 120))]

rng = np.random.default_rng(7)


# ---------------------------------------------------------------- Point cloud container
class Cloud:
    def __init__(self):
        self.parts = []

    def add(self, p, n, color, t0, dur=0.6, kind=0, anchor=None,
            shin=0.0, emit=0.0, twinkle=False, drop=0.0, glit=0.0, face=False):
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
        glit = np.broadcast_to(np.asarray(glit, float), (k,)).copy()
        tw = rng.uniform(0, 2 * np.pi, k) if (twinkle or glit.any()) else np.full(k, -1.0)
        self.parts.append(dict(p=p, n=n, c=c, a=a, t0=t0,
                               dur=np.full(k, dur), kind=np.full(k, kind, np.int8),
                               shin=np.full(k, shin), emit=np.full(k, emit),
                               tw=tw, drop=np.full(k, drop), glit=glit,
                               face=np.full(k, face)))

    def build(self):
        keys = self.parts[0].keys()
        for k in keys:
            setattr(self, k, np.concatenate([q[k] for q in self.parts]))
        print(f"points: {len(self.p):,}")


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
    h = (y - TREE_Y0) / (TREE_Y1 - TREE_Y0)
    base = TREE_R * (1 - h) ** 1.05
    tiers = 7
    saw = (h * tiers) % 1.0                     # each tier flares out at its lower edge
    return base * (0.80 + 0.22 * saw) + 0.015


def build_tree(cloud):
    anchor = np.array([0, 0.75, 0])
    for layer, (scale, dens, dark) in enumerate([(1.0, 0.0100, 1.0), (0.82, 0.014, 0.6)]):
        hs = TREE_Y1 - TREE_Y0
        area = math.pi * TREE_R * 1.1 * math.hypot(hs, TREE_R)
        k = int(area / dens ** 2)
        y = TREE_Y0 + hs * (1 - np.sqrt(rng.uniform(0, 1, k)))   # denser toward the bottom
        th = rng.uniform(0, 2 * np.pi, k)
        # branch clumps: a low-frequency pattern varies radius and shading
        clump = np.sin(9 * th + 3 * np.sin(23 * y)) * np.cos(26 * y + 3 * th)
        r = tree_radius(y) * scale * (1 + 0.07 * clump + rng.normal(0, 0.03, k))
        dr = (tree_radius(y + 1e-3) - tree_radius(y - 1e-3)) / 2e-3
        p = np.stack([r * np.cos(th), y, r * np.sin(th)], 1)
        n = np.stack([np.cos(th), -dr * scale, np.sin(th)], 1)
        n += rng.normal(0, 0.25, n.shape)                         # needle texture
        g = np.array(GREEN) * dark * (0.8 + 0.3 * clump)[:, None] * rng.uniform(0.7, 1.15, (k, 1))
        g[:, 0] *= rng.uniform(0.6, 1.3, k)
        glit = (rng.uniform(0, 1, k) < 0.05) * 0.9 if layer == 0 else 0.0
        cloud.add(p, n, np.clip(g, 0, 255), T_TREE, dur=1.6, kind=1,
                  anchor=anchor, shin=0.15, glit=glit)
    # trunk
    k = 600
    th = rng.uniform(0, 2 * np.pi, k)
    y = rng.uniform(0.0, TREE_Y0 + 0.05, k)
    p = np.stack([0.07 * np.cos(th), y, 0.07 * np.sin(th)], 1)
    cloud.add(p, np.stack([np.cos(th), 0 * th, np.sin(th)], 1), (110, 70, 40),
              T_TREE, dur=1.6, kind=1, anchor=anchor)


def build_ground(cloud):
    step = 0.015
    k = int(math.pi * 1.25 ** 2 / step ** 2)
    r = 1.25 * np.sqrt(rng.uniform(0, 1, k))
    th = rng.uniform(0, 2 * np.pi, k)
    y = GROUND_Y + 0.02 * (1 - (r / 1.25) ** 2) + rng.normal(0, 0.004, k)
    p = np.stack([r * np.cos(th), y, r * np.sin(th)], 1)
    n = np.tile([0, 1.0, 0], (k, 1)) + rng.normal(0, 0.25, (k, 3))
    c = np.array(SNOW) * rng.uniform(0.8, 1.05, (k, 1))
    cloud.add(p, n, np.clip(c, 0, 255), T_GROUND, dur=1.0, kind=1,
              anchor=[0, GROUND_Y, 0], shin=0.2)


def build_star(cloud):
    R, r, depth, step = 0.15, 0.062, 0.04, 0.006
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
    cloud.add(p, n, GOLD, T_STAR, dur=0.7, kind=2, anchor=[0, STAR_Y, 0],
              shin=0.9, emit=0.6, twinkle=True, glit=0.25, face=True)


def build_ribbon(cloud):
    turns, k_s, k_t, tube = 4.6, 1000, 8, 0.017
    s = np.linspace(0.02, 0.97, k_s)
    y = TREE_Y1 - 0.12 - s * (TREE_Y1 - 0.12 - TREE_Y0 - 0.08)
    th = turns * 2 * np.pi * s
    r = tree_radius(y) + 0.02
    center = np.stack([r * np.cos(th), y, r * np.sin(th)], 1)
    ph = np.linspace(0, 2 * np.pi, k_t, endpoint=False)
    radial = np.stack([np.cos(th), 0 * th, np.sin(th)], 1)
    up = np.array([0, 1.0, 0])
    off = (np.cos(ph)[None, :, None] * radial[:, None, :] +
           np.sin(ph)[None, :, None] * up[None, None, :])
    p = (center[:, None, :] + tube * off).reshape(-1, 3)
    n = off.reshape(-1, 3)
    a = np.repeat(center, k_t, 0)
    t0 = np.repeat(T_RIBBON + s * 2.4, k_t)
    cloud.add(p, n, RIBBON, t0, dur=0.25, kind=2, anchor=a, shin=0.6)


def build_gifts(cloud):
    gifts = [(20, 1.10, (0.30, 0.26, 0.30), 0.3, 0, 0.0),
             (65, 1.12, (0.26, 0.18, 0.34), -0.4, 1, 0.5),
             (112, 1.10, (0.32, 0.26, 0.26), 0.5, 2, 1.0),
             (152, 1.05, (0.22, 0.30, 0.22), 0.2, 3, 1.5),
             (90, 1.0, (0.22, 0.18, 0.22), 0.8, 4, 1.9),
             (200, 1.05, (0.26, 0.20, 0.26), 0.1, 2, 2.3),
             (340, 1.08, (0.24, 0.24, 0.24), 0.6, 1, 2.6)]
    for deg, rad, size, yaw, ci, delay in gifts:
        body, rib_c = GIFT_COLORS[ci]
        a = np.radians(deg)
        at = np.array([rad * np.cos(a), GROUND_Y + 0.01, rad * np.sin(a)])
        anchor = at + np.array([0, size[1] / 2, 0])
        p, n = box_faces(size, 0.012)
        rib = (((n[:, 0] == 0) & (np.abs(p[:, 0]) < 0.03)) |
               ((n[:, 2] == 0) & (np.abs(p[:, 2]) < 0.03)))
        col = np.where(rib[:, None], np.array(rib_c, float), np.array(body, float))
        col = col * rng.uniform(0.85, 1.05, (len(p), 1))
        t0 = T_GIFT + delay
        cloud.add(rot_y(p, yaw) + at, rot_y(n, yaw), np.clip(col, 0, 255), t0,
                  dur=0.9, kind=3, drop=1.4, shin=0.35)
        sy = size[1]
        bows = [sphere([-0.045, sy + 0.025, 0], 0.04, 0.011),
                sphere([0.045, sy + 0.025, 0], 0.04, 0.011),
                sphere([0, sy + 0.02, 0], 0.028, 0.011)]
        bp = np.concatenate([b[0] for b in bows])
        bn = np.concatenate([b[1] for b in bows])
        cloud.add(rot_y(bp, yaw) + at, rot_y(bn, yaw), rib_c, t0, dur=0.9,
                  kind=3, drop=1.4, shin=0.7)


def build_ornaments(cloud):
    k = 32
    # spread by height, golden-angle spacing so they don't cluster
    hs = np.sqrt(np.linspace(0.02, 0.98, k))
    ys = TREE_Y1 - 0.1 - hs * (TREE_Y1 - 0.1 - TREE_Y0 - 0.02)
    ths = np.arange(k) * 2.39996 + rng.normal(0, 0.2, k)
    order = rng.permutation(k)
    for i in range(k):
        y, th = ys[i], ths[i]
        rad = (0.06 + 0.035 * (1 - (y - TREE_Y0) / (TREE_Y1 - TREE_Y0)) + rng.uniform(0, 0.012)) * (2 / 3)
        cy = y - rad
        rr = tree_radius(np.linspace(cy - rad, cy + rad, 9)).max() * 1.1 + rad * 0.45
        c = np.array([rr * np.cos(th), cy, rr * np.sin(th)])
        p, n = sphere(c, rad, 0.0065)
        col = np.array(ORN_COLORS[rng.integers(len(ORN_COLORS))], float)
        t0 = T_ORN + order[i] * 0.1
        cloud.add(p, n, col, t0, dur=0.5, kind=2, anchor=c, shin=1.0,
                  twinkle=True)
        cp, cn = sphere(c + [0, rad, 0], rad * 0.35, 0.007)   # gold cap
        cloud.add(cp, cn, (230, 200, 120), t0, dur=0.5, kind=2, anchor=c, shin=0.8)


def build_lights(cloud):
    """Small twinkling lights on the tree"""
    k = 170
    hs = np.sqrt(rng.uniform(0.01, 1, k))
    ys = TREE_Y1 - 0.05 - hs * (TREE_Y1 - 0.05 - TREE_Y0 - 0.02)
    ths = rng.uniform(0, 2 * np.pi, k)
    palette = [(255, 240, 170)] * 4 + [(255, 200, 80), (255, 120, 120), (140, 200, 255),
                                       (180, 255, 160), (255, 150, 230)]
    for y, th, h in zip(ys, ths, hs):
        rr = tree_radius(np.array([y - 0.02, y, y + 0.02])).max() * 1.1 + 0.012
        c = np.array([rr * np.cos(th), y, rr * np.sin(th)])
        p, n = sphere(c, 0.016, 0.006)
        col = palette[rng.integers(len(palette))]
        cloud.add(p, n, col, T_LIGHTS + h * 1.8, dur=0.3, kind=2, anchor=c,
                  emit=0.9, glit=1.0)


def build_scene():
    cloud = Cloud()
    build_ground(cloud)
    build_tree(cloud)
    build_star(cloud)
    build_ribbon(cloud)
    build_gifts(cloud)
    build_ornaments(cloud)
    build_lights(cloud)
    cloud.build()
    return cloud


# ---------------------------------------------------------------- Easing curves
def ease_out_cubic(p):
    return 1 - (1 - p) ** 3


def ease_out_back(p):
    c1 = 1.70158
    return 1 + (c1 + 1) * (p - 1) ** 3 + c1 * (p - 1) ** 2


def ease_out_bounce(p):
    n1, d1 = 7.5625, 2.75
    return np.select(
        [p < 1 / d1, p < 2 / d1, p < 2.5 / d1],
        [n1 * p * p,
         n1 * (p - 1.5 / d1) ** 2 + 0.75,
         n1 * (p - 2.25 / d1) ** 2 + 0.9375],
        n1 * (p - 2.625 / d1) ** 2 + 0.984375)


# ---------------------------------------------------------------- Renderer
class Renderer:
    """Point cloud → projection → Z-buffer → character grid → compose the whole frame at once with numpy"""

    def __init__(self, screen, cloud):
        self.screen = screen
        self.cloud = cloud
        font = pygame.font.SysFont("menlo,consolas,dejavusansmono,monospace",
                                   FONT_SIZE, bold=True)
        self.cw = font.size("M")[0]
        self.ch = font.get_linesize() - 1
        self.cols, self.rows = W // self.cw, H // self.ch
        self.ramp = RAMP
        chars = " " + RAMP + FX_CHARS
        self.snow_base = 1 + len(RAMP)
        self.fx = {ch_: 1 + len(RAMP) + i for i, ch_ in enumerate(FX_CHARS)}
        atlas = np.zeros((len(chars), self.ch, self.cw), np.float32)
        for i, chr_ in enumerate(chars):
            s = font.render(chr_, True, (255, 255, 255), (0, 0, 0))
            a = pygame.surfarray.array3d(s)[..., 0].T.astype(np.float32) / 255
            h, w = min(a.shape[0], self.ch), min(a.shape[1], self.cw)
            atlas[i, :h, :w] = a[:h, :w]
        self.atlas = atlas
        self.atlas_u8 = (atlas * 255).astype(np.uint8)
        # snowflakes (in screen cell coordinates)
        ns = 750
        br = rng.uniform(0.35, 1, ns) ** 0.7          # brightness = distance: brighter flakes are nearer and faster
        self.snow = np.column_stack([rng.uniform(0, self.cols, ns),
                                     rng.uniform(0, self.rows, ns),
                                     4 + 14 * br ** 2 + rng.uniform(0, 2, ns),
                                     br])
        # sparkles floating around the tree (3D, rotate with the tree)
        nsp = 110
        hy = rng.uniform(0.05, 1.0, nsp)
        yy = TREE_Y0 + hy * (TREE_Y1 - TREE_Y0)
        rr = tree_radius(yy) * rng.uniform(1.05, 1.6, nsp) + 0.03
        th = rng.uniform(0, 2 * np.pi, nsp)
        self.spark = np.column_stack([rr * np.cos(th), yy, rr * np.sin(th)])
        self.spark_ph = rng.uniform(0, 2 * np.pi, nsp)
        self.spark_rate = rng.uniform(1.5, 4.0, nsp)
        self.spark_col = np.array([(255, 250, 220), (255, 225, 120), (200, 230, 255)],
                                  np.float32)[rng.integers(0, 3, nsp)]
        self.cam_target = np.array([0, 0.72, 0])
        self.cam_dist = 5.5
        self.pitch = math.radians(10)
        self.f = H * 1.75
        L = np.array([-0.45, 0.7, 0.6])
        self.L = L / np.linalg.norm(L)
        V = np.array([0, math.sin(self.pitch), math.cos(self.pitch)])
        Hh = self.L + V
        self.Hv = Hh / np.linalg.norm(Hh)
        self.V = V

    def project(self, pts):
        q = pts - self.cam_target
        sp, cp = math.sin(self.pitch), math.cos(self.pitch)
        depth = self.cam_dist - (q[:, 1] * sp + q[:, 2] * cp)
        ys = q[:, 1] * cp - q[:, 2] * sp
        col = ((W / 2 + self.f * q[:, 0] / depth) // self.cw).astype(int)
        row = ((H / 2 - self.f * ys / depth) // self.ch).astype(int)
        return col, row, depth

    def put(self, grid_c, grid_rgb, col, row, ch_, rgb, only_empty=False):
        ok = (col >= 0) & (col < self.cols) & (row >= 0) & (row < self.rows)
        cell = row[ok] * self.cols + col[ok]
        rgb = np.broadcast_to(np.asarray(rgb, np.float32), (len(col), 3))[ok]
        ch_ = np.broadcast_to(np.asarray(ch_), (len(col),))[ok]
        if only_empty:
            e = grid_c[cell] == 0
            cell, rgb, ch_ = cell[e], rgb[e], ch_[e]
        grid_c[cell] = ch_
        grid_rgb[cell] = rgb

    def draw_star_rays(self, t, grid_c, grid_rgb):
        """Star rays: 8 pulsing, slowly turning beams"""
        if t < T_STAR + 0.5:
            return
        fade = min(1.0, (t - T_STAR - 0.5) / 0.8)
        col0, row0, _ = self.project(np.array([[0, STAR_Y, 0]]))
        cx, cy = col0[0] + 0.5, row0[0] + 0.5
        aspect = self.cw / self.ch
        for i in range(8):
            ang = i * np.pi / 4 + t * 0.35
            long_ = i % 2 == 0
            length = (30 if long_ else 16) * (0.7 + 0.3 * math.sin(t * 2.2 + i))
            r = np.arange(7 if long_ else 6, length)
            if len(r) == 0:
                continue
            col = (cx + r * math.cos(ang)).astype(int)
            row = (cy - r * math.sin(ang) * aspect).astype(int)
            a = (ang % np.pi)
            if a < np.pi / 8 or a > 7 * np.pi / 8:
                glyph = "-"
            elif 3 * np.pi / 8 < a < 5 * np.pi / 8:
                glyph = "|"
            else:
                glyph = "/" if a < np.pi / 2 else "\\"
            k = 1 - (r - r[0]) / max(length - r[0], 1)          # fade toward the tip
            rgb = np.array([255, 240, 170])[None, :] * (0.45 + 0.55 * k[:, None] ** 0.5) * fade
            chars = np.full(len(r), self.fx[glyph])
            chars[-1:] = self.fx["+"]
            self.put(grid_c, grid_rgb, col, row, chars, rgb, only_empty=True)
            if long_:                                   # thicken the main rays
                dx, dy = (0, 1) if glyph == "-" else (1, 0) if glyph == "|" else (1, 0)
                self.put(grid_c, grid_rgb, col + dx, row + dy, chars, rgb * 0.6,
                         only_empty=True)

    def draw_sparkles(self, t, yaw, grid_c, grid_rgb):
        """Twinkling + and * sparkles around the tree"""
        if t < T_ORN:
            return
        fade = min(1.0, (t - T_ORN) / 2)
        b = np.clip(np.sin(t * self.spark_rate + self.spark_ph), 0, 1) ** 3 * fade
        on = b > 0.15
        if not on.any():
            return
        pts = rot_y(self.spark[on], yaw)
        col, row, _ = self.project(pts)
        b = b[on]
        rgb = self.spark_col[on] * (0.4 + 0.6 * b[:, None])
        big = b > 0.6
        chars = np.where(big, self.fx["+"], self.fx["*"])
        self.put(grid_c, grid_rgb, col, row, chars, rgb)
        # add a small cross glint to the brightest ones
        if big.any():
            cc, rr_, rg = col[big], row[big], rgb[big] * 0.55
            self.put(grid_c, grid_rgb, np.r_[cc - 1, cc + 1], np.r_[rr_, rr_],
                     self.fx["-"], np.r_[rg, rg], only_empty=True)
            self.put(grid_c, grid_rgb, cc, rr_ - 1, self.fx["|"], rg, only_empty=True)

    def render(self, t, yaw, dt):
        c = self.cloud
        idx = np.nonzero(t >= c.t0)[0]
        prog = (t - c.t0[idx]) / c.dur[idx]
        pos = c.p[idx]
        moving = np.nonzero(prog < 1)[0]          # only interpolate points still animating
        if len(moving):
            pm, km = prog[moving], c.kind[idx[moving]]
            p0, a = pos[moving], c.a[idx[moving]]
            out = p0.copy()
            m = km == 1
            out[m] = a[m] + (p0[m] - a[m]) * ease_out_cubic(pm[m])[:, None]
            m = km == 2
            out[m] = a[m] + (p0[m] - a[m]) * ease_out_back(pm[m])[:, None]
            m = km == 3
            out[m, 1] += (1 - ease_out_bounce(pm[m])) * c.drop[idx[moving]][m]
            pos[moving] = out

        fixed = np.nonzero(c.face[idx])[0]           # the star always faces the camera; everything else rotates
        star_p, star_n = pos[fixed], c.n[idx[fixed]]
        pos = rot_y(pos, yaw)
        nrm = rot_y(c.n[idx], yaw)
        pos[fixed], nrm[fixed] = star_p, star_n
        front = nrm @ self.V > -0.35                # cull back-facing points early to halve later work
        pos, nrm, idx = pos[front], nrm[front], idx[front]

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
        depth, nrm, gi = depth[sel], nrm[sel], idx[sel]

        # Z-buffer: key = cell index (high bits) + quantized depth (low bits); after sorting keep the first (nearest) per cell
        dq = ((depth - 1.0) * 6000).clip(0, 65535).astype(np.int64)    # depth 1–11.9
        order = np.argsort((cell.astype(np.int64) << 16) | dq)
        cs = cell[order]
        first = np.ones(len(cs), bool)
        first[1:] = cs[1:] != cs[:-1]
        keep = order[first]
        cell, nrm, gi = cell[keep], nrm[keep], gi[keep]

        # lighting (visible points only): Lambert + Blinn specular + emission + twinkle
        diff = np.clip(nrm @ self.L, 0, 1)
        spec = np.clip(nrm @ self.Hv, 0, 1) ** 24 * c.shin[gi]
        tw = c.tw[gi]
        twk = np.where(tw >= 0, 0.5 + 0.5 * np.sin(t * 3.0 + tw), 0.0)
        spec = spec * (0.6 + 0.8 * twk)
        light = 0.5 + 0.75 * diff + c.emit[gi] * (0.6 + 0.4 * twk)
        rgb = np.clip(c.c[gi] * (light + 0.6 * spec)[:, None] + 150 * spec[:, None], 0, 255)
        # glitter/lights: each point has its own rate and flashes toward white at the peak
        glit = c.glit[gi]
        gm = glit > 0
        if gm.any():
            rate = 2.5 + (tw[gm] % 1.0) * 4.0
            flash = (0.5 + 0.5 * np.sin(t * rate + tw[gm])) ** 6 * glit[gm]
            rgb[gm] = rgb[gm] * (1 - flash[:, None]) + 255 * flash[:, None]
        lum = (0.3 * rgb[:, 0] + 0.59 * rgb[:, 1] + 0.11 * rgb[:, 2]) / 255

        n_cells = self.cols * self.rows
        grid_c = np.zeros(n_cells, np.int64)
        grid_rgb = np.zeros((n_cells, 3), np.float32)
        nr = len(self.ramp)
        grid_c[cell] = 1 + np.clip((lum ** 0.75 * 1.15 * (nr - 1)).astype(int), 0, nr - 1)
        grid_rgb[cell] = rgb

        # snow: drawn only in empty cells
        sn = self.snow
        sn[:, 1] += sn[:, 2] * dt
        sn[:, 0] += 0.8 * np.sin(t * 0.8 + sn[:, 3] * 10) * dt
        wrap = sn[:, 1] >= self.rows
        sn[wrap, 1] = 0
        sn[wrap, 0] = rng.uniform(0, self.cols, wrap.sum())
        sx = sn[:, 0].astype(int) % self.cols
        sy = sn[:, 1].astype(int)
        sc = sy * self.cols + sx
        br = sn[:, 3]
        near = br > 0.88                       # big near flakes: drawn in front of the tree
        empty = (grid_c[sc] == 0) | near
        sc, b, sx, sy, near = sc[empty], br[empty], sx[empty], sy[empty], near[empty]
        ch_idx = np.where(b > 0.88, self.fx['*'],
                 np.where(b > 0.65, self.fx['+'], self.fx['.']))
        grid_c[sc] = ch_idx
        grid_rgb[sc] = np.array([0.88, 0.94, 1.0]) * (120 + b * 135)[:, None]
        # add dots around big flakes so they look larger
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            nx, ny = sx[near] + dx, sy[near] + dy
            ok = (nx >= 0) & (nx < self.cols) & (ny >= 0) & (ny < self.rows)
            nc = ny[ok] * self.cols + nx[ok]
            nc = nc[grid_c[nc] == 0]
            grid_c[nc] = self.fx['.']
            grid_rgb[nc] = (170, 185, 205)

        self.draw_star_rays(t, grid_c, grid_rgb)
        self.draw_sparkles(t, yaw, grid_c, grid_rgb)

        # tone down saturation: blend each cell's color toward its own gray (keeps brightness)
        gray = (grid_rgb @ np.array([0.3, 0.59, 0.11], np.float32))[:, None]
        grid_rgb = np.clip(gray + (grid_rgb - gray) * SATURATION, 0, 255)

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
        self.screen.blit(self.mask_surf, (0, 0), special_flags=pygame.BLEND_RGB_MAX)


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

    t, yaw, auto = 0.0, 0.0, True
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
                yaw += (e.pos[0] - last_x) * 0.01
                last_x = e.pos[0]
        keys = pygame.key.get_pressed()
        if keys[pygame.K_LEFT]:
            yaw -= 1.5 * dt
        if keys[pygame.K_RIGHT]:
            yaw += 1.5 * dt
        if auto:
            yaw += ROT_SPEED * dt

        t += dt
        ren.render(t, yaw, dt)
        pygame.display.flip()

        if snaps and t >= snaps[0]:
            pygame.image.save(screen, f"snap_{snaps[0]:g}.png")
            print("saved", f"snap_{snaps[0]:g}.png", "fps(cpu)", round(clock.get_fps(), 1))
            snaps.pop(0)
            if not snaps:
                pygame.quit()
                return


if __name__ == "__main__":
    main()
