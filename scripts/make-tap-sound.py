# Makes apps/mobile/modules/melo-store/android/src/main/res/raw/melo_tap.wav (and a listening sample).
# Usage: python scripts/make-tap-sound.py <out.wav> <sample.wav>   (needs numpy)
"""Melo Moment's tap sound: a small clapperboard-style clap, made from scratch.
Two band-passed noise bursts (a crack and a brighter top) over a short falling 'thump'."""
import sys, wave
import numpy as np

SR = 44100
rng = np.random.default_rng(419)

def bandpass(x, f0, q):
    # RBJ biquad band-pass (constant 0 dB peak gain)
    w0 = 2 * np.pi * f0 / SR
    alpha = np.sin(w0) / (2 * q)
    b0, b1, b2 = alpha, 0.0, -alpha
    a0, a1, a2 = 1 + alpha, -2 * np.cos(w0), 1 - alpha
    b0, b1, b2, a1, a2 = b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0
    y = np.zeros_like(x)
    x1 = x2 = y1 = y2 = 0.0
    for i, xi in enumerate(x):
        yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
        y[i] = yi
        x2, x1, y2, y1 = x1, xi, y1, yi
    return y

def burst(dur, f0, q, gain, power):
    n = int(SR * dur)
    env = (1 - np.arange(n) / n) ** power
    return bandpass(rng.uniform(-1, 1, n) * env, f0, q) * gain

def thump(dur, f_start, f_end, gain):
    n = int(SR * dur)
    t = np.arange(n) / SR
    f = f_start * (f_end / f_start) ** (t / dur)          # exponential slide down
    phase = 2 * np.pi * np.cumsum(f) / SR
    env = (1 - np.arange(n) / n) ** 3
    return np.sin(phase) * env * gain

def make(total, parts):
    out = np.zeros(int(SR * total))
    for offset, sig in parts:
        i = int(SR * offset)
        out[i:i + len(sig)] += sig[: len(out) - i]
    fade = int(SR * 0.004)
    out[-fade:] *= np.linspace(1, 0, fade)
    return out / np.max(np.abs(out)) * 0.89               # about -1 dBFS

def save(path, x):
    pcm = (x * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(pcm.tobytes())

tap = make(0.075, [
    (0.000, burst(0.055, 1900, 0.85, 1.0, 5)),   # the crack
    (0.008, burst(0.045, 3000, 1.0, 0.45, 5)),   # brighter top, a moment later
    (0.000, thump(0.060, 160, 75, 0.55)),        # the body
])
save(sys.argv[1], tap)

# A listening sample: the tap a few times, like tapping around the app.
gap = np.zeros(int(SR * 0.45))
save(sys.argv[2], np.concatenate([tap, gap, tap, gap, tap * 0.6, gap, tap * 0.3, gap]))
print('ok', len(tap) / SR, 's')
