"""Renders the app's built-in ringtones to sound files for Android (res/raw).

The tones match js/sound.js, which plays the same patterns live with the Web Audio API.
Each tone gets two files: a short one (two rounds) and a long one (~28 s, getting
louder), used when "Keep ringing until I respond" is on.

usage: python make_tones.py OUT_DIR
"""
import subprocess, sys, wave
from pathlib import Path
import numpy as np

SR = 44100
OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)
BELL = [(1, 1), (2.76, .35), (5.4, .12)]
WOOD = [(1, 1), (3.99, .25), (10.1, .05)]

def osc(kind, f, t):
    ph = 2 * np.pi * f * t
    if kind == 'sine': return np.sin(ph)
    if kind == 'triangle': return 2 / np.pi * np.arcsin(np.sin(ph))
    if kind == 'square': return np.sign(np.sin(ph)) * .7
    raise ValueError(kind)

def note(buf, f, t0, dur, vol, kind='sine', partials=((1, 1),), attack=.008):
    for mult, amp in partials:
        d = dur * (.6 if mult > 1 else 1)
        n = int((d + .05) * SR); i0 = int(t0 * SR)
        t = np.arange(n) / SR
        peak = max(2e-4, vol * amp)
        # exponential rise to the peak, then exponential decay to silence (like the Web Audio ramps)
        with np.errstate(over='ignore', invalid='ignore'):
            rise = 1e-4 * (peak / 1e-4) ** np.minimum(t / attack, 1)
            fall = peak * (1e-4 / peak) ** np.clip((t - attack) / max(d - attack, 1e-3), 0, 1)
        env = np.where(t < attack, rise, fall)
        env[t > d] = 0
        seg = osc(kind, f * mult, t) * env
        end = min(len(buf), i0 + n); buf[i0:end] += seg[:end - i0]

PATTERNS = {
    'chime': lambda b, t: (note(b, 1318.5, t, 1.6, .32, partials=BELL), note(b, 987.8, t + .38, 2.2, .3, partials=BELL), 2.4)[-1],
    'marimba': lambda b, t: ([note(b, f, t + i * .14, .5, .34, partials=WOOD) for i, f in enumerate([523.3, 659.3, 784, 1046.5, 784, 1046.5])], 1.5)[-1],
    'rise': lambda b, t: ([note(b, f, t + i * .17, 1 - i * .08, .24, 'triangle') for i, f in enumerate([523.3, 659.3, 784, 1046.5, 1318.5])], 1.7)[-1],
    'bells': lambda b, t: ([note(b, f, t, 2.4, .2, partials=BELL) for f in (1046.5, 1318.5, 1568)], [note(b, f, t + .55, 2, .2, partials=BELL) for f in (784, 987.8)], 2.8)[-1],
    'pulse': lambda b, t: ([note(b, 880, t + d, .16, .26) for d in (0, .26, .52)], 1.3)[-1],
    'alarm': lambda b, t: ([note(b, 1046.5, t + g * .55 + i * .1, .07, .12, 'square', attack=.004) for g in range(2) for i in range(4)], 1.25)[-1],
}

def render(name, total, rounds_max, grow):
    buf = np.zeros(int((total + 3) * SR))
    t, r = 0.05, 0
    while r < rounds_max:
        gain = min(1, .55 + r * .15) if grow else 1
        part = np.zeros_like(buf)
        length = PATTERNS[name](part, t)
        buf += part * gain
        t += length + .7; r += 1
        if t > total: break
    end = int(min(len(buf), (t + 2.2) * SR))
    buf = buf[:end]
    buf /= max(1e-6, np.abs(buf).max() / .89)            # normalise to a strong but clean level
    return buf

def save(buf, path_ogg):
    wav = path_ogg.with_suffix('.wav')
    with wave.open(str(wav), 'w') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((buf * 32767).astype('<i2').tobytes())
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', str(wav), '-c:a', 'libvorbis', '-q:a', '4', str(path_ogg)], check=True)
    wav.unlink()

for name in PATTERNS:
    save(render(name, 4, 2, False), OUT / f'ring_{name}_short.ogg')
    save(render(name, 27, 99, True), OUT / f'ring_{name}_long.ogg')
    print(name, 'ok')
