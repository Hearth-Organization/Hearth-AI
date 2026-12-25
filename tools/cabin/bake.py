#!/usr/bin/env python3
"""Turns the approved mockups' cabin (hearth-workspace hearth-ai/mockups/2026-12-24-ithil-cabin: cabin.py, geo.py) into
the room the app draws: src/renderer/cabin/room.bin.gz (shapes, colours and light) and its few pictures.

The light is worked out here, once, by following real light paths, and kept at every corner of every shape in seven
parts: the fire, the lamps, the small lights, and the sky in the morning, by day, in the evening and at night. The app only
adds them up, so the room looks lit for real and costs the graphics card next to nothing.

    pip install mitsuba drjit nanobind-backend numpy scipy pillow
    python3 bake.py MOCKUP_FOLDER [--spp 192]          (about 20 minutes on 2 cores)
"""
import sys, os, io, json, gzip, time
HERE = os.path.dirname(os.path.abspath(__file__)); SRC = os.path.abspath(sys.argv[1])
SPP = int(sys.argv[sys.argv.index('--spp') + 1]) if '--spp' in sys.argv else 192
OUT = os.path.abspath(os.path.join(HERE, '..', '..', 'src', 'renderer', 'cabin')); os.makedirs(OUT, exist_ok=True)
sys.path.insert(0, HERE); sys.path.insert(1, SRC)
import numpy as np
from PIL import Image
import rend; from rend import mi, tex, pbr, VC, to_mi
import drjit as dr
import geo as g
# Fewer corners on what is small or round: it's drawn live, not once.
_rbox, _lathe, _tube = g.rbox, g.lathe, g.tube
g.rbox = lambda c, s, r=.008, R=None, uvs=1.0, seg=2: _rbox(c, s, r, R, uvs, {2: 1, 3: 2, 4: 3, 5: 4}.get(seg, seg))
g.lathe = lambda prof, c=(0, 0, 0), seg=48, R=None, uvs=1.0: _lathe(prof, c, min(seg, 24), R, uvs)
g.tube = lambda P, r, seg=10, **k: _tube(P, r, min(seg, 16), **k)
import cabin; from cabin import lin, A, H
cabin.rbox, cabin.lathe, cabin.tube = g.rbox, g.lathe, g.tube
KINDS = ('morning', 'day', 'evening', 'night')
t0 = time.time()
def say(*a): print(f'[{time.time() - t0:5.0f}s]', *a, flush=True)

# ---- the shapes ----
PICS = {}
def coarse(m, nu, nv, ku, kv, name):
    """A fine cloth grid as a coarse one with its colours in a picture."""
    I = np.arange(nu * nv).reshape(nu, nv); iu = np.unique(np.r_[np.arange(0, nu, ku), nu - 1]); iv = np.unique(np.r_[np.arange(0, nv, kv), nv - 1])
    if name and name not in PICS: PICS[name] = m['c'].reshape(nu, nv, 3)
    J = I[np.ix_(iu, iv)]; k = J.ravel(); a = np.arange(len(k)).reshape(J.shape); q = [a[:-1, :-1], a[1:, :-1], a[1:, 1:], a[:-1, 1:]]; q = [x.ravel() for x in q]
    f = np.concatenate([np.stack([q[0], q[1], q[2]], 1), np.stack([q[0], q[2], q[3]], 1)])
    uv = np.stack(np.meshgrid(iv / (nv - 1), iu / (nu - 1)), -1).reshape(-1, 2) if name else m['uv'][k]
    return dict(v=m['v'][k], n=m['n'][k], uv=uv, f=f, c=None if name else (m['c'][k] if m['c'] is not None else None))

def split(act):
    """The room's shapes by material, with what moves (the bed's covers, the desk chair) on their own."""
    B, E = cabin.room('evening', act, False, 1.0); P = {}
    for mat, ms in B.items():
        for m in ms:
            n = len(m['v']); lo, hi = m['v'].min(0), m['v'].max(0); key = mat
            if mat == 'cloth' and n == 260 * 160: m = coarse(m, 260, 160, 6, 8, 'rug'); key = 'rug'
            elif mat == 'cloth' and n == 260 * 420: m = coarse(m, 260, 420, 6, 8, 'quilt'); key = 'quilt'
            elif mat == 'cloth' and n == 90 * 60: m = coarse(m, 90, 60, 5, 4, None); key = 'pillow'
            elif mat == 'cloth' and n == 90 * 30: m = coarse(m, 90, 30, 1, 5, None); m = dict(m, n=-m['n'], f=m['f'][:, ::-1]) if m['n'][:, 1].mean() > 0 else m   # the side that faces the room
            elif lo[0] > 2.2 and hi[0] < 2.93 and lo[1] > 1.1 and hi[1] < 1.75 and hi[2] < 1.05 and mat in ('cloth', 'dark'): key = 'chair:' + mat
            P.setdefault(key, []).append(m)
    return {k: g.join(v) if k not in ('cloth',) else g.join(v) for k, v in P.items()}, E
rooms, E = split('away'); bed, _ = split('sleep')
rooms['quilt1'] = bed['quilt']
MATS = cabin.materials('evening'); MATS.update(rug=None, quilt=None)

def flat(name, m):
    """What light bounces off it, for the baking."""
    if name in ('rug', 'quilt', 'quilt1'):
        p = PICS['rug' if name == 'rug' else 'quilt']; i = np.clip((m['uv'][:, 1] * (p.shape[0] - 1)).astype(int), 0, p.shape[0] - 1); j = np.clip((m['uv'][:, 0] * (p.shape[1] - 1)).astype(int), 0, p.shape[1] - 1); return to_mi(dict(m, c=p[i, j]), pbr(VC))
    if name.startswith('art'): return to_mi(m, pbr(tex(cabin.painting(int(name[3])))))
    mat = MATS[name.split(':')[-1] if ':' in name else 'cloth' if name.startswith('pillow') else name]
    return to_mi(m, mat)
solid = {('r_' + n).replace(':', '_'): flat(n, m) for n, m in rooms.items() if n != 'quilt1'}
say('shapes', sum(len(m['v']) for m in rooms.values()), 'corners')

# ---- the lights, in groups ----
def area(rad): return dict(type='area', radiance=dict(type='rgb', value=[float(x) for x in rad]))
def ball(e): return mi.load_dict(dict(type='sphere', center=[float(x) for x in e[1]], radius=float(e[2]), emitter=area(e[3])))
T = mi.ScalarTransform4f
def pane(c, s, im, to, alpha=None):
    d = dict(type='rectangle', to_world=T().look_at(origin=list(map(float, c)), target=[float(c[i] + to[i]) for i in range(3)], up=[0, 0, 1]) @ T().scale([float(s[0]), float(s[1]), 1.]), emitter=dict(type='area', radiance=tex(im[::-1])))
    d['bsdf'] = dict(type='diffuse', reflectance=0.) if alpha is None else dict(type='mask', opacity=tex(alpha[::-1]), nested=dict(type='diffuse', reflectance=0.)); return mi.load_dict(d)
def sky(kind):
    _, e = cabin.room(kind, 'away', False, 0); S = {'view': pane(e['view'][1], e['view'][2], e['view'][3], (0, -1, 0))}
    L = dict(morning=(9., 6.6, 4.4), day=(12., 13., 15.), evening=(3.6, 2.2, 2.6), night=(.55, .85, 1.9))[kind]
    S['sky'] = mi.load_dict(dict(type='rectangle', to_world=T().look_at(origin=[.28, 7.5, 4.7], target=[.28, 4.6, 1.3], up=[0, 0, 1]) @ T().scale([2.4, 1.1, 1.]), emitter=area([x * 1.5 for x in L])))
    if kind != 'night': S['sun'] = mi.load_dict(dict(type='sphere', center=[3.4, 12.5, 7.4] if kind != 'evening' else [2.4, 13., 4.2], radius=.35, emitter=area(dict(morning=[2600., 1750., 950.], day=[2600., 2300., 1900.], evening=[1300., 560., 240.])[kind])))
    f = dict(morning=2.6, day=3.0, evening=1.5, night=.95)[kind] * 1.25; fc = A(1, .88, .76) if kind != 'night' else A(.86, .84, .98)
    S['front'] = mi.load_dict(dict(type='rectangle', to_world=T().look_at(origin=[0, -4.4, 2.5], target=[0, 2, 1.], up=[0, 0, 1]) @ T().scale([3.2, 1.2, 1.]), emitter=area(fc * f))); return S
fc, fa = cabin.flames(); GROUPS = [
    ('fire', lambda: {'fire': pane(E['fire'][1], E['fire'][2], fc * 5, (0, -1, 0), fa), 'glow': ball(E['glow'])}),
    ('lamps', lambda: {'lamp': ball(E['lamp']), 'desk': ball(E['desklamp'])}),
    ('small', lambda: {**{k.replace('.', '_').replace('-', 'm'): ball(e) for k, e in E.items() if k.startswith('cand') or k == 'moon'}, 'string': to_mi(E['string'][1], pbr((.5, .4, .3)), area(E['string'][2]))}),
] + [(k, (lambda k=k: sky(k))) for k in KINDS]

# ---- only what a camera in the room can see, in pieces small enough to hold the light ----
base = mi.load_dict(dict(type='scene', **solid)); rs = np.random.default_rng(1)
eyes = np.concatenate([rs.uniform((-2.3, -3.5, .7), (2.5, 3.4, 2.2), (260, 3)), np.array([[.10, -3.25, 1.68], [2.55, -.62, 1.50], [-1.95, 1.05, 1.45], [-.30, .75, 1.10], [1.58, 3.42, 1.50], [-1.75, -.35, 1.62], [1.86, 3.12, 1.95], [-.25, -.92, 1.50]])])
def pt(a): return mi.Point3f(*[mi.Float(np.ascontiguousarray(a[:, i]).astype(np.float32)) for i in range(3)])
def seen(v, n):
    out = np.zeros(len(v), bool); p = v + n * .004
    for e in eyes:
        todo = np.where(~out)[0]
        if not len(todo): break
        q = p[todo]; d = e - q; front = (d * n[todo]).sum(1) > 0; todo = todo[front]
        if not len(todo): continue
        q = p[todo]; ds = e - q; L = np.linalg.norm(ds, axis=1, keepdims=True); r = mi.Ray3f(pt(q), mi.Vector3f(pt(ds / L))); r.maxt = mi.Float((L[:, 0] - .01).astype(np.float32)); out[todo[~np.array(base.ray_test(r))]] = True
    return out
def inview(m):   # a triangle stays when one of its corners, its middle or a point near a corner can be seen
    s = seen(m['v'], m['n'])[m['f']].any(1); r = np.where(~s)[0]; v, n = m['v'][m['f'][r]], m['n'][m['f'][r]]
    for w in ((1, 1, 1), (4, 1, 1), (1, 4, 1), (1, 1, 4)):
        w = np.array(w)[None, :, None] / sum(w); s[r] |= seen((v * w).sum(1), g.norm((n * w).sum(1)))
    return s
def keep(m, tri):
    f = m['f'][tri]; u, inv = np.unique(f, return_inverse=True); return dict(v=m['v'][u], n=m['n'][u], uv=m['uv'][u], f=inv.reshape(-1, 3), c=None if m['c'] is None else m['c'][u])
def refine(m, L):
    """Cuts every edge longer than L in half until none is left; neighbours stay joined."""
    for _ in range(8):
        f = m['f']; e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1); ln = np.linalg.norm(m['v'][e[:, 0]] - m['v'][e[:, 1]], axis=1); cut = ln > L
        if not cut.any(): break
        ue, inv = np.unique(e[cut], axis=0, return_inverse=True); n0 = len(m['v']); mid = np.full(len(e), -1); mid[cut] = n0 + inv.ravel(); a, b = ue[:, 0], ue[:, 1]
        for k in ('v', 'n', 'uv', 'c'):
            if m[k] is not None: m = {**m, k: np.concatenate([m[k], (m[k][a] + m[k][b]) / 2])}
        m['n'] = g.norm(m['n']); M = mid.reshape(3, -1).T; F = []; c = M >= 0; s = c.sum(1)
        F.append(f[s == 0]); x = f[s == 3]; y = M[s == 3]; F += [np.stack([x[:, 0], y[:, 0], y[:, 2]], 1), np.stack([y[:, 0], x[:, 1], y[:, 1]], 1), np.stack([y[:, 2], y[:, 1], x[:, 2]], 1), y]
        for i in range(3):
            j, k = (i + 1) % 3, (i + 2) % 3; w = (s == 1) & c[:, i]; x, y = f[w], M[w]; F += [np.stack([x[:, i], y[:, i], x[:, k]], 1), np.stack([y[:, i], x[:, j], x[:, k]], 1)]
            w = (s == 2) & ~c[:, i]; x, y = f[w], M[w]; F += [np.stack([x[:, i], x[:, j], y[:, j]], 1), np.stack([x[:, i], y[:, j], y[:, k]], 1), np.stack([y[:, k], y[:, j], x[:, k]], 1)]
        m['f'] = np.concatenate([q for q in F if len(q)])
    return m
LEN = dict(floor0=.20, floor1=.20, floor2=.20, log0=.20, log1=.20, log2=.20, rug=.16, stone=.14, ceil=.60, dark=.30, oak=.18, iron=.2, paint=.2)
def facing(m, z):   # drops the cracks between boards
    return keep(m, (m['n'][m['f']].mean(1)[:, 2] * z) > .5)
for n in ('floor0', 'floor1', 'floor2'): rooms[n] = facing(rooms[n], 1)
c_ = rooms['ceil']; rooms['ceil'] = keep(c_, (c_['v'][c_['f']][:, :, 2].max(1) < H - .05) | (c_['n'][c_['f']].mean(1)[:, 2] < -.5))
if (rooms['rug']['n'][:, 2]).mean() < 0: rooms['rug'] = dict(rooms['rug'], n=-rooms['rug']['n'], f=rooms['rug']['f'][:, ::-1])
for n in list(rooms):
    m = refine(rooms[n], LEN.get(n, .16)); rooms[n] = m if n == 'quilt1' else keep(m, inview(m))
tot = sum(len(m['v']) for m in rooms.values()); say('kept', tot, 'corners', sum(len(m['f']) for m in rooms.values()), 'triangles', {n: len(m['v']) for n, m in rooms.items()})
if '--shapes' in sys.argv: sys.exit()

# ---- the light ----
def light(scene, v, n, seed, depth=5):
    """Mean light arriving at each corner: straight from the lights, and after bouncing round the room."""
    N = len(v); acc = np.zeros((N, 3)); C = 16; it = mi.load_dict(dict(type='path', max_depth=depth, rr_depth=4, hide_emitters=True)); idx = dr.repeat(dr.arange(mi.UInt32, N), C)
    P = dr.gather(mi.Point3f, pt(v), idx); Nn = dr.gather(mi.Vector3f, mi.Vector3f(pt(n)), idx); fr = mi.Frame3f(Nn)
    for s in range(0, SPP, C):
        sm = mi.load_dict(dict(type='independent')); sm.seed(seed * 7919 + s, N * C); si = dr.zeros(mi.SurfaceInteraction3f, N * C); si.p = P + Nn * .003; si.n = mi.Normal3f(Nn); si.t = 1.; si.sh_frame = fr
        ds, w = scene.sample_emitter_direction(si, sm.next_2d(), True); L = mi.Color3f(w) * dr.maximum(dr.dot(ds.d, Nn), 0) / dr.pi
        L += it.sample(scene, sm, mi.Ray3f(si.p, fr.to_world(mi.warp.square_to_cosine_hemisphere(sm.next_2d()))))[0]
        L = np.nan_to_num(np.array(L).T if np.array(L).shape[0] == 3 else np.array(L)); acc += np.minimum(L, 60).reshape(N, C, 3).sum(1)
    return acc / (np.ceil(SPP / C) * C)
def smooth(m, x, k):
    """Takes the grain out: each corner leans on neighbours that face the same way."""
    f = m['f']; e = np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]); e = np.concatenate([e, e[:, ::-1]]); w = np.clip((m['n'][e[:, 0]] * m['n'][e[:, 1]]).sum(1), 0, 1) ** 8
    for _ in range(k): s = np.zeros_like(x); np.add.at(s, e[:, 0], x[e[:, 1]] * w[:, None]); d = np.zeros(len(x)); np.add.at(d, e[:, 0], w); x = (x + .5 * s) / (1 + .5 * d)[:, None]
    return x
names = list(rooms); V = np.concatenate([rooms[n]['v'] for n in names]); Nm = g.norm(np.concatenate([rooms[n]['n'] for n in names])); LT = []
for i, (gn, mk) in enumerate(GROUPS):
    x = light(mi.load_dict(dict(type='scene', **solid, **{'e_' + k: s for k, s in mk().items()})), V, Nm, i + 1); o = 0; y = np.empty_like(x)
    for n in names: k = len(rooms[n]['v']); y[o:o + k] = smooth(rooms[n], x[o:o + k], 2); o += k
    LT.append(y); say(gn, 'mean', y.mean(0).round(3), 'max', np.percentile(y, 99.9).round(2))

# ---- write it: y up, as three.js wants it ----
def yup(a): return np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
P3 = yup(V); lo, hi = P3.min(0), P3.max(0); blob = []; off = 0
def put(a):
    global off
    b = a.tobytes(); b += b'\0' * (-len(b) % 4); blob.append(b); r = [off, int(a.size)]; off += len(b); return r
def at(e): return [float(x) for x in e[1]]
bulbs = E['string'][1]['v'].reshape(-1, 45, 3).mean(1)   # each bulb is one small ball of 45 corners
emit = dict(fire=[at(E['fire']), list(map(float, E['fire'][2]))], view=[at(E['view']), list(map(float, E['view'][2]))], screen=[at(E['screen']), list(map(float, E['screen'][2]))],
            lamp=at(E['lamp']), moon=[at(E['moon']), float(E['moon'][2])], cand=[at(e) for k, e in E.items() if k.startswith('cand')], string=np.round(bulbs, 4).tolist())
scale = [float(max(np.percentile(y, 99.9), 1e-3)) for y in LT]; head = dict(lo=lo.tolist(), hi=hi.tolist(), groups=[n for n, _ in GROUPS], scale=scale, emit=emit, parts=[]); o = 0
for n in names:
    m = rooms[n]; k = len(m['v']); s = slice(o, o + k); o += k; uv = m['uv'] - np.floor(m['uv'].min(0)); us = float(max(uv.max(), 1e-3)); d = dict(name=n, count=k, uvs=us)
    d['pos'] = put(np.round((P3[s] - lo) / (hi - lo) * 65535).astype('<u2')); d['nor'] = put(np.round(np.c_[yup(Nm[s]), np.zeros(k)] * 127).astype('i1')); d['uv'] = put(np.round(uv / us * 65535).astype('<u2'))
    if m['c'] is not None: d['col'] = put(np.round(np.c_[np.sqrt(np.clip(m['c'], 0, 1)), np.ones(k)] * 255).astype('u1'))
    q = np.stack([np.sqrt(np.clip(y[s] / sc, 0, 1)) for y, sc in zip(LT, scale)], 1); q = (np.round(q * 127) * 2).astype('u1')   # corner, group, colour
    d['lit'] = [put(np.concatenate([q[:, i], np.full((k, 1), 255, 'u1')], 1)) for i in range(len(LT))]; d['idx'] = put(m['f'].astype('<u4' if k > 65535 else '<u2').ravel()); parts = head['parts'].append(d)
# ---- pictures, in the same file ----
PIX = {}
def srgb(x): x = np.clip(x, 0, 1); return np.where(x <= .0031308, 12.92 * x, 1.055 * x ** (1 / 2.4) - .055)
def save(a, n, q=82, size=None):
    im = Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype('u1')); im = im.resize(size, Image.LANCZOS) if size else im; bio = io.BytesIO(); im.save(bio, 'WEBP', quality=q, method=6); PIX[n[:-5]] = np.frombuffer(bio.getvalue(), 'u1')
for k in KINDS:
    for paint in (0, 1): save(srgb(cabin.view(k, paint=bool(paint)) / 1.6), f'view-{k}{"-paint" if paint else ""}.webp', 78, (1280, 626))   # /1.6: the moon and bright clouds keep their light
save(srgb(PICS['rug']), 'rug.webp', 90); save(srgb(PICS['quilt']), 'quilt.webp', 90)
for i in range(3): save(srgb(cabin.painting(i)), f'art{i}.webp', 86)
save(srgb(cabin.screen('desk')), 'screen.webp', 88)
from cabin import fnoise
G = 1024; v = np.linspace(0, 1, G, endpoint=False)[:, None]; w = fnoise(G, G, 1, 5.5, 2.0, 20); t = .5 + .5 * np.sin(2 * np.pi * (6 * v + 1.15 * w)); f = np.clip(fnoise(G, G, .35, 9, 1.0, 21), -2.5, 2.5) / 5 + .5
m = np.clip(.62 * t ** 1.3 + .55 * (f - .5) + .2, 0, 1); nz = np.clip(fnoise(G, G, 1, 1, 1.15, 3), -3, 3) / 6 + .5; bl = np.clip(fnoise(G, G, 1, 2, 2.2, 22), -2, 2) / 4 + .5
save(np.stack([m, nz, bl], -1), 'grain.webp', 88)   # wood, roughness, blotches
head['pics'] = {n: put(b) for n, b in PIX.items()}
j = json.dumps(head).encode(); j += b' ' * (-len(j) % 4)
with open(os.path.join(OUT, 'room.bin.gz'), 'wb') as f: f.write(gzip.compress(np.array([len(j)], '<u4').tobytes() + j + b''.join(blob), 9, mtime=0))
say('done', {n: os.path.getsize(os.path.join(OUT, n)) for n in sorted(os.listdir(OUT))})
