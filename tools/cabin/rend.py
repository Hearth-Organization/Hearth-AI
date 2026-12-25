"""The few names the mockups' cabin.py takes from its renderer, without the parts baking doesn't need."""
import mitsuba as mi
mi.set_variant('llvm_ad_rgb')
import numpy as np, tempfile, os
mi.set_log_level(mi.LogLevel.Error)
VC = dict(type='mesh_attribute', name='vertex_color')
_t = tempfile.mkdtemp(); _n = [0]

def tex(a, raw=False, srgb=None):
    a = np.asarray(a, np.float32); a = a[..., None] if a.ndim == 2 else a
    return dict(type='bitmap', bitmap=mi.Bitmap(np.ascontiguousarray(a)), raw=True)

def pbr(col, *a, **k):   # light bounces off everything as if it were matt: enough for baking
    return dict(type='twosided', bsdf=dict(type='diffuse', reflectance=col if isinstance(col, dict) else dict(type='rgb', value=[float(min(x, .95)) for x in col])))

def to_mi(m, bsdf, emitter=None):
    _n[0] += 1; path = f'{_t}/{_n[0]}.ply'; vc = m['c'] is not None
    names = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'u', 'v'] + (['r', 'g', 'b'] if vc else [])
    cols = [m['v'], m['n'], m['uv']] + ([np.clip(m['c'], 0, .95)] if vc else [])
    fa = np.empty(len(m['f']), dtype=[('n', 'u1'), ('i', '<i4', 3)]); fa['n'] = 3; fa['i'] = m['f']
    with open(path, 'wb') as f:
        f.write(('ply\nformat binary_little_endian 1.0\nelement vertex %d\n%selement face %d\nproperty list uchar int vertex_indices\nend_header\n' % (len(m['v']), ''.join(f'property float {n}\n' for n in names), len(fa))).encode())
        f.write(np.concatenate(cols, 1).astype('<f4').tobytes()); f.write(fa.tobytes())
    d = dict(type='ply', filename=path, bsdf=bsdf)
    if emitter: d['emitter'] = emitter
    r = mi.load_dict(d); os.remove(path); return r
