// From one second of sound to an answer: the same steps as features.py and train.py, so the same 3,840 bits come out.

// Slide the clip so its sound starts 0.2 s in (line_up in train.py).
function lineUp(clip) {
  const level = Array.from({ length: 50 }, (_, i) => { let s = 0; for (let j = i * 320; j < i * 320 + 320; j++) s += clip[j] * clip[j]; return Math.sqrt(s / 320); });
  const sorted = [...level].sort((p, q) => p - q), tenth = sorted[4] + (sorted[5] - sorted[4]) * .9;
  const line = Math.max(3 * tenth, .08 * sorted[49]);
  const start = level.findIndex((v, i) => i < 49 && v > line && level[i + 1] > line);
  if (start < 0) return clip;
  const out = new Float64Array(clip.length), by = 3200 - start * 320 + clip.length;
  for (let i = 0; i < clip.length; i++) out[(i + by) % clip.length] = clip[i];
  return out;
}

function createEar(f) {
  const { window: WIN, frame_starts: starts, fft: N, frames, bands, levels, rate } = f;
  const hann = Float64Array.from({ length: WIN }, (_, n) => .5 - .5 * Math.cos(2 * Math.PI * n / WIN));
  const mel = hz => 2595 * Math.log10(1 + hz / 700), hzOf = m => 700 * (10 ** (m / 2595) - 1);
  const edges = Array.from({ length: bands + 2 }, (_, i) => hzOf(mel(f.low_hz) + (mel(f.high_hz) - mel(f.low_hz)) * i / (bands + 1)));
  const filters = Array.from({ length: bands }, (_, b) => Float64Array.from({ length: N / 2 + 1 }, (_, k) => {
    const hz = k * rate / N, [l, m, r] = edges.slice(b, b + 3);
    return Math.max(0, Math.min((hz - l) / (m - l), (r - hz) / (r - m)));
  }));
  const cos = Float64Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N)), sin = Float64Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N));
  const re = new Float64Array(N), im = new Float64Array(N), bitsWide = Math.log2(N);
  const flip = Uint16Array.from({ length: N }, (_, i) => { let r = 0; for (let b = 0; b < bitsWide; b++) r |= (i >> b & 1) << (bitsWide - 1 - b); return r; });
  function transform() {                                       // the usual in-place FFT
    for (let i = 0; i < N; i++) if (flip[i] > i) [re[i], re[flip[i]]] = [re[flip[i]], re[i]];
    for (let size = 2; size <= N; size *= 2) for (let at = 0; at < N; at += size) for (let j = 0, p = at, q = at + size / 2; j < size / 2; j++, p++, q++) {
      const c = cos[j * N / size], s = sin[j * N / size], x = re[q] * c - im[q] * s, y = re[q] * s + im[q] * c;
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
    }
  }
  return {
    centre: band => edges[band + 1],
    // bit number = (frame * 40 + band) * 3 + level
    bits(clip) {
      const out = new Uint8Array(frames * bands * levels);
      if (f.even_volume) {                                     // English only: turn the clip up or down until its loudest 20 ms is at this level (even_volume in features.py)
        let most = 0;
        for (let i = 0; i < clip.length; i += 320) { let s = 0; for (let j = i; j < i + 320; j++) s += clip[j] * clip[j]; most = Math.max(most, Math.sqrt(s / 320)); }
        const gain = f.even_volume / Math.max(most, 1e-5);
        clip = clip.map(v => v * gain);
      }
      for (let t = 0; t < frames; t++) {
        re.fill(0); im.fill(0);
        for (let n = 0; n < WIN; n++) re[n] = clip[starts[t] + n] * hann[n];
        transform();
        for (let b = 0; b < bands; b++) {
          let sum = 0;
          for (let k = 0; k <= N / 2; k++) if (filters[b][k]) sum += filters[b][k] * (re[k] * re[k] + im[k] * im[k]);
          const z = (Math.log(sum + f.log_floor) - f.mean[b]) / f.std[b];
          f.thresholds.forEach((line, l) => out[(t * bands + b) * levels + l] = z > line ? 1 : 0);
        }
      }
      return out;
    },
  };
}

// The frozen gates: whole numbers only. A tie goes to the earlier word, as in train.py.
function evaluate(layers, groupSize, bits) {
  const values = [bits];
  for (const { g, a, b } of layers) {
    const x = values.at(-1);
    values.push(Uint8Array.from(g, (gate, i) => (gate >> (3 - 2 * x[a[i]] - x[b[i]])) & 1));
  }
  const votes = Array(values.at(-1).length / groupSize).fill(0);
  values.at(-1).forEach((v, i) => votes[Math.floor(i / groupSize)] += v);
  return { values, votes, answer: votes.indexOf(Math.max(...votes)) };
}

if (typeof module !== "undefined") module.exports = { lineUp, createEar, evaluate };
