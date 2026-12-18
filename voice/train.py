"""Trains the voice circuit on this computer with NumPy only: same gates, wiring and voting as Phase 1.

python3 train.py check               check the hand-written maths and show how the clips are split
python3 train.py try NAME PART EPOCHS train one setup without one third of the clips, then score it on that third
python3 train.py test NAME EPOCHS     the same for all three thirds at once; saves the total in scores.json
python3 train.py final NAME EPOCHS    train on every clip, freeze the gates, prune, check, save
The setup in use is tau60-stretch-lined with 90 epochs.
"""
import json
import subprocess
import sys
import time
from collections import defaultdict
from pathlib import Path

import numpy as np

import features as F

HERE = Path(__file__).parent
DATA = HERE.parent / "voice_data"
CLASSES = ["baya", "daya", "chito", "susto", "nothing"]
NOTHING = 4
SHIFT = 1600                                                    # training slides clips by up to this many samples (100 ms)
STRETCH = 0                                                     # and speaks them up to this much faster or slower
#                c0  ca  cb cab      gate = c0 + ca*a + cb*b + cab*a*b, for gate 0 to 15 (the Phase 1 table)
COEF = np.array([(0, 0, 0, 0), (0, 0, 0, 1), (0, 1, 0, -1), (0, 1, 0, 0), (0, 0, 1, -1), (0, 0, 1, 0), (0, 1, 1, -2), (0, 1, 1, -1),
                 (1, -1, -1, 1), (1, -1, -1, 2), (1, 0, -1, 0), (1, 0, -1, 1), (1, -1, 0, 0), (1, -1, 0, 1), (1, 0, 0, -1), (1, 0, 0, 0)], "f4")


# ---------------- clips ----------------
def load():
    """Every clip with its word and a part number 0-2. Clips recorded in one run stay in one part,
    so a test clip never has a near-twin from the same run in training."""
    clips, words, parts = [], [], []
    for w, word in enumerate(CLASSES):
        runs = defaultdict(list)
        for f in sorted((DATA / word).glob("*.wav")):
            runs[f.name.rsplit("_", 1)[0]].append(f)
        if word == "nothing":                                   # held for minutes, so cut each long run into three stretches
            groups = [[], [], []]
            for files in runs.values():
                for i, f in enumerate(files):
                    groups[i * 3 // len(files)].append(f)
        else:                                                   # biggest runs first, each into the emptiest part
            groups = [[], [], []]
            for files in sorted(runs.values(), key=len, reverse=True):
                min(groups, key=len).extend(files)
        for p, files in enumerate(groups):
            for f in files:
                clips.append(F.read(f)); words.append(w); parts.append(p)
    return np.array(clips), np.array(words), np.array(parts)


def line_up(clip):
    "Slide a clip so its sound starts 0.2 s in. The first consonant then always lands on the same input bits."
    level = np.sqrt((clip.reshape(50, 320) ** 2).mean(1))
    loud = level > max(3 * np.percentile(level, 10), .08 * level.max())
    start = np.flatnonzero(loud[:-1] & loud[1:])
    return np.roll(clip, 3200 - start[0] * 320) if start.size else clip


def fade_join(a, b):
    ramp = np.clip((np.arange(F.RATE) - F.RATE // 2) / 320 + .5, 0, 1)
    return a * (1 - ramp) + b * ramp


def fake_nothing(rng, clips, words):
    "A loud sound that is not a command, made from the commands themselves, so loud alone can never mean command."
    pick = lambda *w: clips[rng.choice(np.flatnonzero(np.isin(words, w)))]
    kind = rng.integers(4)
    if kind == 0:
        return pick(0, 1, 2, 3)[::-1]                                             # a word played backwards
    if kind == 1:                                                                 # "ba-to", "chi-ya": half of one word, half of another
        pair = [pick(0, 1), pick(2, 3)]
        return fade_join(*(pair if rng.random() < .5 else pair[::-1]))
    n = np.arange(F.RATE)
    shape = np.exp(-np.maximum(0, n - rng.integers(2000, 9000)) / rng.uniform(150, 4000)) * (n > 1500)
    if kind == 2:                                                                 # clap, knock, rustle
        noise = rng.normal(size=F.RATE)
        return .2 * shape * (np.convolve(noise, np.ones(8) / 4, "same") if rng.random() < .5 else noise)
    hum = sum(np.sin(2 * np.pi * rng.uniform(90, 350) * k * n / F.RATE) / k for k in range(1, 8))   # hum, beep
    return .12 * shape * hum


def augment(rng, clip, quiet):
    "Slide it a little, change its speed and volume, add some room noise."
    if STRETCH:
        n = np.arange(F.RATE)
        clip = np.interp(3200 + (n - 3200) * rng.uniform(1 - STRETCH, 1 + STRETCH), n, clip)      # the start at 0.2 s stays put
    clip = np.roll(clip, rng.integers(-SHIFT, SHIFT + 1)) * 10 ** rng.uniform(-.5, .3)
    if rng.random() < .7:
        noise = quiet[rng.integers(len(quiet))] if rng.random() < .5 else rng.normal(size=F.RATE)
        clip = clip + noise / (np.sqrt((noise ** 2).mean()) + 1e-9) * 10 ** rng.uniform(-4, -2.1)
    return np.clip(clip, -1, 1)


def batch(rng, clips, words, n):
    "Balanced: each command 17%, nothing 32% (half of it real recordings, half made up)."
    y = rng.choice(5, n, p=[.17, .17, .17, .17, .32])
    quiet = clips[words == NOTHING]
    where = [np.flatnonzero(words == w) for w in range(5)]
    raw = [fake_nothing(rng, clips, words) if w == NOTHING and rng.random() < .5 else clips[rng.choice(where[w])] for w in y]
    return np.array([augment(rng, c, quiet) for c in raw]), y


# ---------------- the network ----------------
def wire(rng, n_in, n_out, local):
    "Input A uses every earlier output at least once. Input B is another one: any, or (first layer, local) a close neighbour in time and pitch."
    a = rng.permutation(np.concatenate([rng.permutation(n_in), rng.integers(0, n_in, n_out - n_in)]))
    if not local:
        return a, (a + rng.integers(1, n_in, n_out)) % n_in
    b = a.copy()
    while (same := np.flatnonzero(a == b)).size:
        t, m = a[same] // 120, a[same] // 3 % 40
        t2 = np.clip(t + rng.integers(-3, 4, same.size), 0, 31); m2 = np.clip(m + rng.integers(-3, 4, same.size), 0, 39)
        b[same] = (t2 * 40 + m2) * 3 + rng.integers(0, 3, same.size)
    return a, b


class Layer:
    def __init__(self, rng, n_in, n_out, local=False):
        self.n_in, (self.a, self.b) = n_in, wire(rng, n_in, n_out, local)
        self.logits = (.1 * rng.normal(size=(n_out, 16))).astype("f4")
        self.logits[:, 3] += 5                                                    # start as "pass A"
        self.m, self.v = np.zeros_like(self.logits), np.zeros_like(self.logits)
        self.sums = [(np.argsort(i, kind="stable"), *np.unique(np.sort(i), return_index=True)) for i in (self.a, self.b)]

    def forward(self, x):                                                         # x is gates x clips
        e = np.exp(self.logits - self.logits.max(1, keepdims=True))
        self.p = e / e.sum(1, keepdims=True)
        self.c = self.p @ COEF
        self.xa, self.xb = x[self.a], x[self.b]
        c0, ca, cb, cab = self.c.T[:, :, None]
        self.da = ca + cab * self.xb                                              # how much the output moves when input A moves
        return c0 + self.da * self.xa + cb * self.xb

    def backward(self, g, need_input):
        ga = g * self.xa
        dc = np.stack([g.sum(1), ga.sum(1), np.einsum("ij,ij->i", g, self.xb), np.einsum("ij,ij->i", ga, self.xb)], 1)
        dg = dc @ COEF.T
        self.grad = self.p * (dg - (self.p * dg).sum(1, keepdims=True))
        if not need_input:
            return None
        back = np.zeros((self.n_in, g.shape[1]), "f4")
        db = self.c[:, 2:3] + self.c[:, 3:4] * self.xa
        for d, (order, rows, starts) in zip((g * self.da, g * db), self.sums):
            back[rows] += np.add.reduceat(d[order], starts, axis=0)
        return back

    def step(self, t, lr):                                                        # Adam
        self.m += .1 * (self.grad - self.m); self.v += .001 * (self.grad ** 2 - self.v)
        self.logits -= lr * (self.m / (1 - .9 ** t)) / (np.sqrt(self.v / (1 - .999 ** t)) + 1e-8)


class Net:
    def __init__(self, width=8000, depth=6, tau=30, local=True, seed=0):
        rng = np.random.default_rng(seed)
        self.tau = tau
        self.layers = [Layer(rng, F.N_BITS if k == 0 else width, width, local and k == 0) for k in range(depth)]

    def backprop(self, bits, y):
        "How wrong the answers are, and which way each score should move (left in every layer's grad)."
        x = bits.T.astype("f4")
        for l in self.layers:
            x = l.forward(x)
        s = x.reshape(5, -1, len(y)).sum(1) / self.tau
        p = np.exp(s - s.max(0)); p /= p.sum(0)
        loss = -np.log(p[y, np.arange(len(y))] + 1e-12).mean()
        p[y, np.arange(len(y))] -= 1
        g = np.repeat(p / (self.tau * len(y)), x.shape[0] // 5, axis=0).astype("f4")
        for k in range(len(self.layers) - 1, -1, -1):
            g = self.layers[k].backward(g, k > 0)
        return loss

    def train_step(self, bits, y, t, lr):
        loss = self.backprop(bits, y)
        for l in self.layers:
            l.step(t, lr)
        return loss

    def votes(self, bits, hard=True):
        if hard:                                                                  # the real circuit: one gate each, true 0/1 values
            x = bits.T
            for l in self.layers:
                x = (l.logits.argmax(1)[:, None] >> (3 - 2 * x[l.a].astype(int) - x[l.b])) & 1
            return x.reshape(5, -1, len(bits)).sum(1).T
        x = bits.T.astype("f4")
        for l in self.layers:
            x = l.forward(x)
        return x.reshape(5, -1, len(bits)).sum(1).T


def fit_net(clips, words, *, epochs, seed=0, lr=.02, every=10, report=None, **setup):
    "One epoch = 10 batches of 128 freshly changed clips."
    rng = np.random.default_rng(seed + 100)
    stats = F.fit(F.log_mel(batch(rng, clips, words, 1500)[0]))
    net, t0, t = Net(seed=seed, **setup), time.time(), 0
    for epoch in range(1, epochs + 1):
        loss, pace = 0, lr * min(1, .05 + 1.9 * (1 - epoch / epochs)) if STRETCH else lr            # smaller and smaller steps in the second half
        for _ in range(10):
            x, y = batch(rng, clips, words, 128)
            t += 1
            loss += net.train_step(F.to_bits(F.log_mel(x), stats), y, t, pace) / 10
        if report and (epoch % every == 0 or epoch == epochs):
            print(f"epoch {epoch:3d} | loss {loss:.3f} | {report(net, stats)} | {time.time() - t0:.0f}s", flush=True)
    return net, stats


def check_gradients():
    "Compare the hand-written backward pass with nudging scores one at a time."
    rng = np.random.default_rng(1)
    net = Net(width=F.N_BITS, depth=3, tau=30, local=True)
    bits, y = rng.random((16, F.N_BITS)) < .5, rng.integers(0, 5, 16)
    for l in net.layers:
        l.logits[:] = rng.normal(size=l.logits.shape); l.logits = l.logits.astype("f8")
    def loss():
        x = bits.T.astype("f8")
        for l in net.layers: x = l.forward(x)
        s = x.reshape(5, -1, 16).sum(1) / net.tau
        return (np.log(np.exp(s - s.max(0)).sum(0)) + s.max(0) - s[y, np.arange(16)]).mean()
    net.train_step(bits, y, 1, 0)
    grads = [l.grad.copy() for l in net.layers]
    for k, l in enumerate(net.layers):
        for i, j in [np.unravel_index(abs(grads[k]).argmax(), grads[k].shape), (5, 6)]:
            keep = l.logits[i, j]
            l.logits[i, j] = keep + 1e-4; up = loss(); l.logits[i, j] = keep - 1e-4; down = loss(); l.logits[i, j] = keep
            assert abs((up - down) / 2e-4 - grads[k][i, j]) < 1e-3 * abs(grads[k]).max(), (k, i, j, (up - down) / 2e-4, grads[k][i, j])
    print("gradients match")


# ---------------- scoring ----------------
def tests(clips, words, seed=5):
    "Clips this network never heard, plus loud non-commands made only from those clips."
    rng = np.random.default_rng(seed)
    return F.log_mel(clips), words, F.log_mel([fake_nothing(rng, clips, words) for _ in range(200)])


def score(net, stats, test):
    real, y, fake = test
    hard, soft = net.votes(F.to_bits(real, stats)).argmax(1), net.votes(F.to_bits(real, stats), False).argmax(1)
    cmd = y != NOTHING
    return {"hard": float((hard == y)[cmd].mean()), "soft": float((soft == y)[cmd].mean()), "quiet_false": float((hard != NOTHING)[~cmd].mean()),
            "loud_false": float((net.votes(F.to_bits(fake, stats)).argmax(1) != NOTHING).mean()),
            "table": np.array([[int(((y == a) & (hard == b)).sum()) for b in range(5)] for a in range(5)]).tolist()}


def line(s):
    return f"commands right: soft {s['soft']:.1%} hard {s['hard']:.1%} | false triggers: quiet {s['quiet_false']:.1%}, loud non-words {s['loud_false']:.1%}"


# ---------------- the frozen circuit: plain Python, whole numbers only (same code as Phase 1) ----------------
def gate_bit(gate, a, b):
    return (gate >> (3 - 2 * a - b)) & 1


def circuit_votes(layers, bits):
    for layer in layers:
        bits = [gate_bit(g, bits[a], bits[b]) for g, a, b in layer]
    size = len(bits) // 5
    return [sum(bits[d * size:(d + 1) * size]) for d in range(5)]


def options(c):
    return (0, 1) if c is None else (c,)


def analyse(layers, n_in):
    "const[k][i]: fixed output bit or None. live[k][i]: gate must be kept."
    const = [[None] * n_in]
    for layer in layers:
        prev, row = const[-1], []
        for g, a, b in layer:
            outs = {gate_bit(g, x, y) for x in options(prev[a]) for y in options(prev[b])}
            row.append(outs.pop() if len(outs) == 1 else None)
        const.append(row)
    live = [[c is None for c in const[-1]]]
    for k in range(len(layers) - 1, 0, -1):
        inp, need = const[k], [False] * len(layers[k - 1])
        for (g, a, b), keep in zip(layers[k], live[0]):
            if keep and inp[a] is None and any(gate_bit(g, 0, y) != gate_bit(g, 1, y) for y in options(inp[b])):
                need[a] = True
            if keep and inp[b] is None and any(gate_bit(g, x, 0) != gate_bit(g, x, 1) for x in options(inp[a])):
                need[b] = True
        live.insert(0, need)
    return const[1:], live


def final(clips, words, name, epochs):
    "Train on every clip, freeze, prove the plain-Python circuit and the pruned one agree with it, save."
    net, stats = fit_net(clips, words, epochs=epochs, report=lambda n, s: "", **SETUPS[name])
    rng = np.random.default_rng(9)
    freeze(net, stats, np.concatenate([F.to_bits(F.log_mel(clips), stats), F.to_bits(F.log_mel([fake_nothing(rng, clips, words) for _ in range(50)]), stats)]), "etched_voice")


def freeze(net, stats, bits, name):
    "Turn the trained network into plain gates, check them on these sounds, and save them under this name."
    layers = [list(zip(l.logits.argmax(1).tolist(), l.a.tolist(), l.b.tolist())) for l in net.layers]
    rng = np.random.default_rng(9)
    rows = bits.astype(int).tolist()
    votes = [circuit_votes(layers, r) for r in rows]
    assert votes == net.votes(bits).tolist()
    const, live = analyse(layers, F.N_BITS)
    pruned = [[(g if keep else int(rng.integers(16)) if c is None else 15 * c, a, b) for (g, a, b), c, keep in zip(*r)] for r in zip(layers, const, live)]
    assert [circuit_votes(pruned, r) for r in rows] == votes
    total, kept = sum(map(len, layers)), sum(map(sum, live))
    wires = sum(k and g in (3, 5) for l, ks in zip(layers, live) for (g, _, _), k in zip(l, ks))
    print(f"plain-Python circuit gives the same votes as the trained network on all {len(rows)} clips, and so does the pruned one")
    print(f"gates {total:,} | constant {sum(c is not None for r in const for c in r):,} | kept {kept:,}, of which {wires:,} only pass a signal on")
    print("gate types 0-15:", np.bincount([g for l in layers for g, _, _ in l], minlength=16).tolist())
    json.dump({"input_size": F.N_BITS, "layer_sizes": [len(l) for l in layers], "group_size": len(layers[-1]) // 5, "classes": CLASSES, "tau": net.tau,
               "wiring_format": "a and b are output indexes of the layer before; for layer 0 they are input bits", "gate_id_format": "output = (gate >> (3 - 2*a - b)) & 1",
               "gates": [{"layer": k, "index": i, "gate": g, "a": a, "b": b} for k, l in enumerate(layers) for i, (g, a, b) in enumerate(l)]},
              open(HERE.parent / f"{name}_circuit.json", "w"))
    json.dump(F.settings(stats), open(HERE.parent / f"{name}_features.json", "w"), indent=1)
    np.savez_compressed(HERE.parent / f"{name}_scores.npz", **{f"logits{k}": l.logits for k, l in enumerate(net.layers)})


def test_all(name, epochs):
    "Three networks at the same time, each scored on the third of the clips it never heard."
    runs = [subprocess.Popen([sys.executable, __file__, "try", name, str(part), epochs], stdout=subprocess.PIPE, text=True) for part in range(3)]
    results = [json.loads(run.communicate()[0].split("RESULT ")[1]) for run in runs]
    table = sum(np.array(r["table"]) for r in results)
    loud = float(np.mean([r["loud_false"] for r in results]))
    print(table, f"\ncommands right: {np.trace(table[:4])} of {table[:4].sum()} | quiet clips that set off a command: {table[4, :4].sum()} of {table[4].sum()} | loud non-words: {loud:.0%}")
    json.dump({"what": "three networks, each scored on recording runs it never trained on; rows are the true word, columns the answer",
               "classes": CLASSES, "table": table.tolist(), "loud_non_words_wrong": loud}, open(HERE / "scores.json", "w"))


SETUPS = {"local": dict(), "random": dict(local=False), "tau60": dict(tau=60), "small": dict(width=4000)}
for base in ("small", "tau60"):
    SETUPS[base + "-slide30"] = SETUPS[base + "-lined"] = SETUPS[base + "-stretch-lined"] = SETUPS[base]

if __name__ == "__main__":
    if sys.argv[1] == "test":                                                     # NAME  epochs
        sys.exit(test_all(sys.argv[2], sys.argv[3]))
    clips, words, parts = load()
    if sys.argv[1] != "check" and "-" in sys.argv[2]:
        SHIFT = 480                                                               # 30 ms
        STRETCH = .12 if "stretch" in sys.argv[2] else 0
        if sys.argv[2].endswith("lined"):
            clips = np.array([line_up(c) for c in clips])
    if sys.argv[1] == "check":
        check_gradients()
        print({c: [int(((words == w) & (parts == p)).sum()) for p in range(3)] for w, c in enumerate(CLASSES)})
    if sys.argv[1] == "try":                                                      # NAME  test part  epochs  [train parts]
        name, part, epochs = sys.argv[2], int(sys.argv[3]), int(sys.argv[4])
        train = np.isin(parts, [int(c) for c in sys.argv[5]]) if len(sys.argv) > 5 else parts != part
        test = tests(clips[parts == part], words[parts == part])
        net, stats = fit_net(clips[train], words[train], epochs=epochs, report=lambda n, s: line(score(n, s, test)), **SETUPS[name])
        print("RESULT", json.dumps({"setup": name, "part": part, **score(net, stats, test)}))
    if sys.argv[1] == "final":                                                    # NAME  epochs
        final(clips, words, sys.argv[2], int(sys.argv[3]))
