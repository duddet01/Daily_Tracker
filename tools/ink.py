"""Ink-in-water background generator.

Particles of "ink" are released from a point near the top edge and carried by a slowly
changing swirl field (the curl of smoothed noise, so it has no sources or sinks, like water)
plus a gentle sinking drift. Every step each particle leaves a little ink where it is; the
accumulated trails give the dense core and the fine wispy filaments of ink in water.

Output: a greyscale PNG with an alpha channel (white pixels, alpha = amount of ink), used in CSS
as a mask, so one image works as black ink on paper (light theme) and pale smoke on black (dark).

usage: python ink.py OUT.png WIDTH HEIGHT SEED SRC_X SRC_Y [DRIFT_X DRIFT_Y]
"""
import sys
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates
from PIL import Image

out, W, H, seed = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
sx, sy = float(sys.argv[5]), float(sys.argv[6])                 # source, as fractions of W and H
dx_, dy_ = (float(sys.argv[7]), float(sys.argv[8])) if len(sys.argv) > 8 else (-0.22, 0.55)
rng = np.random.default_rng(seed)

import os
E = lambda k, d: float(os.environ.get(k, d))
U = min(W, H) / 540                                             # scale: the look stays the same at any resolution
G = 4                                                           # velocity grid is 4x coarser than the image
gw, gh = W // G + 2, H // G + 2

def swirl_field():
    psi = np.zeros((gh, gw))
    for sigma, amp in ((2.2, .35), (5, .8), (11, 1.3), (24, 1.7), (48, 1.6)):
        n = gaussian_filter(rng.standard_normal((gh, gw)), sigma * U * E('INK_SCALE', '1'), mode='wrap')
        psi += amp * n / (n.std() + 1e-9)
    gy, gx = np.gradient(psi)
    vx, vy = gy, -gx                                            # curl of the stream function
    m = np.percentile(np.hypot(vx, vy), 99)
    return vx / m, vy / m

fields = [swirl_field() for _ in range(3)]

N, STEPS = int(__import__('os').environ.get('INK_N', '420000')), int(__import__('os').environ.get('INK_STEPS', '480'))
release = rng.uniform(0, .62, N) * STEPS                       # ink keeps pouring in for a while
px = sx * W + rng.normal(0, E('INK_SPREAD', '.018') * W, N)
py = sy * H + rng.normal(0, E('INK_SPREAD', '.018') * .7 * W, N)
# a little initial push downwards, stronger for the core
vx0 = rng.normal(0, .25, N); vy0 = np.abs(rng.normal(1.2, .5, N))
weight = rng.uniform(.25, 1., N) ** 2
alive = np.ones(N, bool)
dens = np.zeros(H * W)
speed = 540 * U * E('INK_SPEED', '.0030')                                               # pixels per step at unit velocity
sink = np.array([dx_, dy_])

for step in range(STEPS):
    on = alive & (release <= step)
    if not on.any(): continue
    idx = np.nonzero(on)[0]
    age = step - release[idx]
    tau = step / STEPS * (len(fields) - 1)                      # the swirls slowly change over time
    k = min(int(tau), len(fields) - 2); f = tau - k
    gx_, gy_ = px[idx] / G, py[idx] / G
    def samp(a): return map_coordinates(a, [gy_, gx_], order=1, mode='nearest')
    ux = (1 - f) * samp(fields[k][0]) + f * samp(fields[k + 1][0])
    uy = (1 - f) * samp(fields[k][1]) + f * samp(fields[k + 1][1])
    jet = np.exp(-age / 40.)                                    # the initial push fades out
    swirl = E('INK_SWIRL', '1') * (1.0 + 1.4 * (1 - np.exp(-age / 80.)))   # swirls take over as the ink slows
    px[idx] += speed * (swirl * ux + sink[0] + jet * vx0[idx])
    py[idx] += speed * (swirl * uy + sink[1] * (1 - .5 * jet) + jet * vy0[idx] * 1.6)
    ix, iy = px[idx].astype(int), py[idx].astype(int)
    inside = (ix >= 0) & (ix < W) & (iy >= 0) & (iy < H)
    alive[idx[~inside & ((py[idx] > H + 40) | (px[idx] < -40) | (px[idx] > W + 40))]] = False
    w = weight[idx][inside] * np.exp(-age[inside] / 260.)       # ink thins out as it spreads
    dens += np.bincount(iy[inside] * W + ix[inside], weights=w, minlength=H * W)

d = dens.reshape(H, W)
ds = gaussian_filter(d, .6 * U)
ref = np.percentile(ds[ds > 0], float(__import__('os').environ.get('INK_REF', '93')))
sharp = 1 - np.exp(-ds / ref * .9)                              # filaments and the dense core
soft = 1 - np.exp(-gaussian_filter(d, 7 * U) / ref * .35)          # faint haze around them
a = np.clip(.9 * sharp + .3 * soft, 0, 1)
a = np.clip(a + .55 * (a - gaussian_filter(a, 3.5 * U)), 0, .97)   # crisper edges, like ink sheets seen edge-on
alpha = (a * 255).astype(np.uint8)
img = np.dstack([np.full_like(alpha, 255)] * 3 + [alpha])
Image.fromarray(img, 'RGBA').save(out, optimize=True)
print(out, W, H, 'coverage %.1f%%' % (100 * (a > .05).mean()))
