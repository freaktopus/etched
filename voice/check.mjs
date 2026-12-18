// Runs every recording through the page's own code and compares bits and votes with Python.  node check.mjs
// The English circuit, on the speakers it never trained on:  node check.mjs en
import { execFileSync } from "child_process";
import { createRequire } from "module";
import fs from "fs";
import path from "path";
const here = path.dirname(new URL(import.meta.url).pathname), root = path.join(here, "..");
const { lineUp, createEar, evaluate } = createRequire(import.meta.url)("./circuit.js");
const tail = process.argv[2] === "en" ? "_en" : "";
const python = `
import json, sys; sys.path.insert(0, ${JSON.stringify(here)})
import numpy as np, features as F, train as T
english = ${tail ? "True" : "False"}
if english: import train_en as E
files = [str(f) for w in T.CLASSES for f in sorted(((E.DATA if english else T.DATA) / w).glob("*_test.wav" if english else "*.wav"))]
settings = json.load(open(${JSON.stringify(path.join(root, `etched_voice${tail}_features.json`))}))
F.STARTS = np.array(settings["frame_starts"])
clips = np.array([T.line_up(F.read(f)) for f in files])
if english: clips = F.even_volume(clips)
bits = F.to_bits(F.log_mel(clips), settings)
c = json.load(open(${JSON.stringify(path.join(root, `etched_voice${tail}_circuit.json`))}))
L = [np.array([(g["gate"], g["a"], g["b"]) for g in c["gates"] if g["layer"] == k]) for k in range(len(c["layer_sizes"]))]
x = bits.T.astype(int)
for l in L: x = (l[:, :1] >> (3 - 2 * x[l[:, 1]] - x[l[:, 2]])) & 1
votes = x.reshape(len(c["classes"]), -1, len(files)).sum(1).T
print(json.dumps([[f, "".join(map(str, b.astype(int))), v] for f, b, v in zip(files, bits, votes.tolist())]))`;
const rows = JSON.parse(execFileSync("python3", ["-B", "-c", python], { maxBuffer: 1 << 28 }));
const VOICE = new Function(fs.readFileSync(path.join(here, `voice_data${tail}.js`), "utf8") + "; return VOICE;")();
const ear = createEar(VOICE.features);
let wrongBits = 0, wrongVotes = 0, ms = 0;
for (const [file, bits, votes] of rows) {
  const b = fs.readFileSync(file), clip = Float64Array.from(new Int16Array(b.buffer.slice(b.byteOffset + 44, b.byteOffset + 32044)), v => v / 32768), t = performance.now();
  const mine = ear.bits(lineUp(clip)), run = evaluate(VOICE.layers, VOICE.groupSize, mine);
  ms += performance.now() - t;
  wrongBits += mine.join("") !== bits;
  wrongVotes += run.votes.join() !== votes.join();
}
console.log(`${rows.length} clips | different bits: ${wrongBits} | different votes: ${wrongVotes} | ${(ms / rows.length).toFixed(1)} ms per word`);
process.exit(wrongBits + wrongVotes ? 1 : 0);
