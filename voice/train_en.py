"""Trains the English circuit (left, right, speed, slow) on public recordings of many people. Same gates and voting as train.py.

python3 train_en.py try SETUP STEPS   train, save, and score on the speakers kept apart for choosing a setup (dev)
python3 train_en.py final SETUP       take that trained network, score it once on the test speakers, freeze, check, save
SETUP is any of these joined with "-": even (windows evenly spaced), near (Nepali spacing, closer at the start), tau60, tau100
The setup in use is even-tau60 with 3000 steps.
"""
import copy
import json
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor

import numpy as np

import features as F
import train as T

T.CLASSES = ["left", "right", "speed", "slow", "nothing"]
DATA, OWN = T.HERE.parent / "voice_data_en", T.DATA
NOTHING, BATCH = T.NOTHING, 128


def load(parts):
    "Commands and other words from the chosen speakers, as small whole numbers to save memory."
    files = [(f, w) for w, word in enumerate(T.CLASSES) for f in sorted((DATA / word).glob("*.wav")) if f.stem.rsplit("_", 1)[1] in parts]
    return np.array([np.round(F.read(f) * 32768).astype("i2") for f, _ in files]), np.array([w for _, w in files])


def own(part):
    "The user's recordings of the room, and of the Nepali words: none of them is an English command. Every seventh is kept for testing."
    test = lambda files: [f for i, f in enumerate(sorted(files)) if (i % 7 == 0) == (part == "test")]
    get = lambda words: np.array([F.read(f) for w in words for f in test((OWN / w).glob("*.wav"))])
    return get(["nothing"]), get(["baya", "daya", "chito", "susto"])


def cut_in(rng, clip):
    "Start somewhere inside a word: 'river' becomes 'iver'. Gives nothing-sounds that begin with every kind of sound."
    loud = np.flatnonzero(abs(clip) > .05 * abs(clip).max())
    start = loud[0] + int((loud[-1] - loud[0]) * rng.uniform(.15, .6)) if loud.size else 0
    return np.where(np.arange(F.RATE) < start, 0, clip)


def sound(rng, clips, where, room, nepali, w):
    "One clip of class w, not changed yet."
    pick = lambda c: clips[rng.choice(where[c])] / 32768
    if w != NOTHING:
        return pick(w)
    kind = rng.random()
    if kind < .45: return pick(NOTHING)
    if kind < .6: return cut_in(rng, pick(NOTHING))
    if kind < .7: return room[rng.integers(len(room))]
    if kind < .8: return nepali[rng.integers(len(nepali))]
    few = np.array([pick(c) for c in range(4)])
    return T.fake_nothing(rng, few, np.arange(4))


def change(rng, clip, room):
    "Another speed, pitch and room, and another distance from the microphone. Then line it up the way the page does, noise and all, and slide it a little."
    n = np.arange(F.RATE)
    clip = np.interp(8000 + (n - 8000) * rng.uniform(.85, 1.18), n, clip)
    level = np.sqrt((clip.reshape(50, 320) ** 2).mean(1)).max()
    clip = clip * 10 ** rng.uniform(-1.9, -.5) / max(level, .003)                     # loudest 20 ms between 0.013 and 0.3
    noise = room[rng.integers(len(room))] if rng.random() < .5 else np.convolve(rng.normal(size=F.RATE), np.ones(rng.integers(1, 9)), "same")
    clip = clip + noise / (np.sqrt((noise ** 2).mean()) + 1e-9) * 10 ** rng.uniform(-4, -2.3)
    return np.clip(np.roll(T.line_up(clip), rng.integers(-320, 321)), -1, 1)


def make(job):
    "One batch of changed clips as log-mel numbers, made in a helper process."
    seed, size = job
    rng = np.random.default_rng(seed)
    y = rng.choice(5, size, p=[.14, .14, .14, .14, .44])
    return F.log_mel(F.even_volume([change(rng, sound(rng, *DATASET, w), DATASET[2]) for w in y])).astype("f4"), y


def prepare(parts, starts):
    global DATASET
    F.STARTS = starts
    clips, words = load(parts)
    DATASET = (clips, [np.flatnonzero(words == w) for w in range(5)], *own("train"))


def test_set(parts, seed=5):
    "Clips from speakers it never heard, lined up like on the page, with quiet room noise added because a real microphone is never silent."
    rng = np.random.default_rng(seed)
    clips, words = load(parts)
    room, nepali = own("test")
    few = clips / 32768
    real = [c + room[rng.integers(len(room))] for c in few]
    extra = {"room": room, "nepali": nepali, "loud": [T.fake_nothing(rng, few, words) for _ in range(300)]}
    mel = lambda cs: F.log_mel(F.even_volume([T.line_up(np.clip(c, -1, 1)) for c in cs]))
    return mel(real), words, {k: mel(v) for k, v in extra.items()}


def score(net, stats, test):
    real, y, extra = test
    answer = net.votes(F.to_bits(real, stats)).argmax(1)
    table = [[int(((y == a) & (answer == b)).sum()) for b in range(5)] for a in range(5)]
    return {"commands": float((answer == y)[y != NOTHING].mean()), "table": table,
            **{k: float((net.votes(F.to_bits(v, stats)).argmax(1) != NOTHING).mean()) for k, v in extra.items()}}


def line(s):
    return f"commands right {s['commands']:.1%} | set off by: other words {sum(s['table'][4][:4]) / sum(s['table'][4]):.1%}, room {s['room']:.1%}, Nepali words {s['nepali']:.1%}, loud fakes {s['loud']:.1%}"


SPACING = {"even": 2560 + np.arange(32) * 330, "near": F.STARTS}


def build(setup):
    return T.Net(tau=100 if "tau100" in setup else 60 if "tau60" in setup else 30)


def train(setup, steps, parts, test, threads, helpers, lr=.02):
    starts = F.STARTS
    with ProcessPoolExecutor(helpers, initializer=prepare, initargs=(parts, starts)) as pool, ThreadPoolExecutor(threads) as crew:
        stats = F.fit(np.concatenate([m for m, _ in pool.map(make, [((1, i), 250) for i in range(8)])]).astype("f8")) | {"even_volume": F.EVEN}
        net, t0, loss = build(setup), time.time(), 0
        twins = [copy.copy(net) for _ in range(threads)]                         # each thread works on a quarter of the batch with the same scores
        for twin in twins:
            twin.layers = [copy.copy(l) for l in net.layers]
        ahead = [pool.submit(make, ((2, i), BATCH)) for i in range(12)]
        for t in range(1, steps + 1):
            mel, y = ahead.pop(0).result()
            if t + 12 <= steps: ahead.append(pool.submit(make, ((2, t + 11), BATCH)))
            bits = F.to_bits(mel, stats)
            loss += np.mean(list(crew.map(lambda i: twins[i].backprop(bits[i::threads], y[i::threads]), range(threads)))) / 250
            for k, l in enumerate(net.layers):
                l.grad = sum(twin.layers[k].grad for twin in twins) / threads
                l.step(t, lr * min(1, .05 + 1.9 * (1 - t / steps)))              # the scores change in place, so the twins see them too
            if t % 250 == 0 or t == steps:
                print(f"{setup} step {t:5d} | loss {loss:.3f} | {line(score(net, stats, test))} | {time.time() - t0:.0f}s", flush=True)
                loss = 0
    return net, stats


def saved(setup):
    return DATA / "tries" / f"{setup}.npz"


if __name__ == "__main__":
    what, setup = sys.argv[1], sys.argv[2]
    F.STARTS = SPACING["near" if "near" in setup.split("-") else "even"]
    if what == "try":
        steps, test = int(sys.argv[3]), test_set(["dev"])
        net, stats = train(setup, steps, ["train"], test, threads=2, helpers=2)      # light enough for two tries side by side
        saved(setup).parent.mkdir(exist_ok=True)
        np.savez_compressed(saved(setup), stats=json.dumps(stats), steps=steps, **{f"logits{k}": l.logits for k, l in enumerate(net.layers)})
    if what == "final":
        file = np.load(saved(setup))
        net, stats = build(setup), json.loads(str(file["stats"]))
        for k, l in enumerate(net.layers):
            l.logits = file[f"logits{k}"]
        test = test_set(["test"])
        s = score(net, stats, test)
        rng, (mel, y, extra) = np.random.default_rng(3), test
        some = np.concatenate([mel[rng.choice(len(mel), 400, replace=False)], extra["room"], extra["loud"][:50]])
        T.freeze(net, stats, F.to_bits(some, stats), "etched_voice_en")
        print(np.array(s["table"]), "\n" + line(s))
        json.dump({"what": "this exact circuit, scored on people it never trained on; rows are the true word, columns the answer",
                   "classes": T.CLASSES, "table": s["table"], "loud_non_words_wrong": s["loud"], "room_wrong": s["room"], "nepali_wrong": s["nepali"]}, open(T.HERE / "scores_en.json", "w"))
