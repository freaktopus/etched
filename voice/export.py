"""Turns the trained voice circuit into voice_data.js for the race page. Run again after retraining:  python3 export.py
The English circuit:  python3 export.py en"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "viewer"))
from make_data import slim

tail = "_en" if sys.argv[1:] == ["en"] else ""
circuit = json.load(open(HERE.parent / f"etched_voice{tail}_circuit.json"))
layers = slim(circuit)
data = {"classes": circuit["classes"], "groupSize": circuit["group_size"], "features": json.load(open(HERE.parent / f"etched_voice{tail}_features.json")),
        "heldOut": json.load(open(HERE / f"scores{tail}.json")), "layers": layers}
(HERE / f"voice_data{tail}.js").write_text("const VOICE = " + json.dumps(data, separators=(",", ":")) + ";\n")
print("kept gates", sum(u & 1 for l in layers for u in l["use"]), "of", sum(circuit["layer_sizes"]),
      "| every A input used once:", all(sorted(l["a"]) == list(range(len(l["a"]))) for l in layers[1:]))
