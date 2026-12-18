"""Turns a one-second recording into 3,840 bits. The web page repeats exactly these steps in JavaScript."""
import json
import wave

import numpy as np

RATE, WIN, NFFT, FRAMES, BANDS, LEVELS = 16000, 400, 512, 32, 40, 3                # 25 ms windows
LOW, HIGH, FLOOR = 40, 8000, 1e-6
EVEN = .1                                                                          # loudest 20 ms after even_volume
N_BITS = FRAMES * BANDS * LEVELS                                                   # bit number = (frame * 40 + band) * 3 + level


def read(path):
    with wave.open(str(path)) as w:
        assert (w.getframerate(), w.getnchannels(), w.getsampwidth(), w.getnframes()) == (RATE, 1, 2, RATE), path
        return np.frombuffer(w.readframes(RATE), "<i2") / 32768


def mel_filters():
    "40 overlapping triangles, evenly spaced the way ears hear pitch (the mel scale)."
    top = lambda hz: 2595 * np.log10(1 + hz / 700)
    edges = 700 * (10 ** (np.linspace(top(LOW), top(HIGH), BANDS + 2) / 2595) - 1)
    hz = np.arange(NFFT // 2 + 1) * RATE / NFFT
    left, mid, right = edges[:-2, None], edges[1:-1, None], edges[2:, None]
    return np.maximum(0, np.minimum((hz - left) / (mid - left), (right - hz) / (right - mid)))


MEL = mel_filters()
HANN = .5 - .5 * np.cos(2 * np.pi * np.arange(WIN) / WIN)
# Every word starts at 0.2 s (line_up in train.py). baya and daya differ only in their first moments, so look closely there:
# 20 windows 8 ms apart from 0.16 s, then 12 windows 44 ms apart for the rest of the word.
STARTS = np.concatenate([2560 + np.arange(20) * 128, 5120 + np.arange(12) * 700])


def log_mel(clips):
    "clips x 16000 samples -> clips x 32 frames x 40 bands"
    frames = np.asarray(clips)[:, STARTS[:, None] + np.arange(WIN)] * HANN
    power = np.abs(np.fft.rfft(frames, NFFT)) ** 2
    return np.log(power @ MEL.T + FLOOR)


def even_volume(clips):
    "Turn each clip up or down until its loudest 20 ms is at 0.1, so a shy speaker and a loud one look alike. Only the English circuit does this."
    clips = np.asarray(clips)
    return clips * (EVEN / np.maximum(np.sqrt((clips.reshape(len(clips), 50, 320) ** 2).mean(2)).max(1), 1e-5))[:, None]


def fit(logmel):
    "Learn each band's usual level, and the three cut points, from training clips only."
    mean, std = logmel.mean((0, 1)), logmel.std((0, 1))
    return {"mean": mean.tolist(), "std": std.tolist(), "thresholds": np.quantile((logmel - mean) / std, [.25, .5, .75]).tolist()}


def to_bits(logmel, stats):
    z = (logmel - np.array(stats["mean"])) / np.array(stats["std"])
    return (z[..., None] > np.array(stats["thresholds"])).reshape(len(z), N_BITS)


def settings(stats):
    return {"rate": RATE, "samples": RATE, "window": WIN, "frame_starts": STARTS.tolist(), "fft": NFFT, "frames": FRAMES, "bands": BANDS, "levels": LEVELS,
            "low_hz": LOW, "high_hz": HIGH, "log_floor": FLOOR, "window_shape": "hann: 0.5 - 0.5*cos(2*pi*n/400)",
            "mel_scale": "2595*log10(1 + hz/700), 42 evenly spaced edges, triangle filters with peak 1",
            "line_up": "first slide the clip (wrapping round) so its sound starts at sample 3200: level of each 320-sample block; loud = above max(3 * 10th percentile, 0.08 * loudest); the first of two loud blocks in a row is the start",
            "steps": "frame k starts at sample frame_starts[k]; window; 512-point FFT; squared size; mel filters; log(x + log_floor); (x - mean) / std per band; bit = value > threshold",
            "bit_order": "(frame*40 + band)*3 + level", **stats}


if __name__ == "__main__":
    tone = np.sin(2 * np.pi * 1000 * np.arange(RATE) / RATE)[None] * .3
    m = log_mel(tone)
    centre = 700 * (10 ** (np.linspace(2595 * np.log10(1 + LOW / 700), 2595 * np.log10(1 + HIGH / 700), BANDS + 2)[1:-1] / 2595) - 1)
    assert m.shape == (1, 32, 40) and abs(centre[m[0, 10].argmax()] - 1000) < 60, "a 1,000 Hz tone must light the 1,000 Hz band"
    b = to_bits(m, fit(m + np.random.default_rng(0).normal(size=m.shape))).reshape(32, 40, 3)
    assert (b[..., 0] >= b[..., 1]).all() and (b[..., 1] >= b[..., 2]).all(), "each level can only be on if the one below it is"
    print("features ok,", N_BITS, "bits;", json.dumps(settings(fit(m)))[:80], "...")
