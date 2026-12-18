"""Turns etched_digits_circuit.json into circuit_data.js for the viewer. Needs scikit-learn (for the test digits).
Run again after retraining:  python make_data.py ../etched_digits_circuit.json"""
import json, os, sys

def gate_bit(gate, a, b):
    return (gate >> (3 - 2 * a - b)) & 1

def options(c):
    return (0, 1) if c is None else (c,)

def slim(circuit):
    "Same pruning as the notebook: find constant gates, then walk back from the votes. Marks what each gate really uses."
    layers = [[] for _ in circuit["layer_sizes"]]
    for g in circuit["gates"]:
        layers[g["layer"]].append((g["gate"], g["a"], g["b"]))
    const = [[None] * circuit["input_size"]]
    for layer in layers:
        prev, row = const[-1], []
        for g, a, b in layer:
            outs = {gate_bit(g, x, y) for x in options(prev[a]) for y in options(prev[b])}
            row.append(outs.pop() if len(outs) == 1 else None)
        const.append(row)
    keep, out = [c is None for c in const[-1]], []
    for k in range(len(layers) - 1, -1, -1):
        inp, need, use, types = const[k], [False] * len(const[k]), [], []
        for (g, a, b), kept in zip(layers[k], keep):
            ua = kept and inp[a] is None and any(gate_bit(g, 0, y) != gate_bit(g, 1, y) for y in options(inp[b]))
            ub = kept and inp[b] is None and any(gate_bit(g, x, 0) != gate_bit(g, x, 1) for x in options(inp[a]))
            need[a] |= ua
            need[b] |= ub
            use.append(kept + 2 * ua + 4 * ub)        # bit 0: gate matters, bit 1: needs a, bit 2: needs b
            if ua and not ub:                         # the other input is constant or ignored: really a wire or a NOT
                g = 3 if gate_bit(g, 1, options(inp[b])[0]) else 12
            elif ub and not ua:
                g = 5 if gate_bit(g, options(inp[a])[0], 1) else 10
            types.append(g)
        _, a, b = map(list, zip(*layers[k]))
        out.insert(0, {"g": types, "a": a, "b": b, "use": use})
        keep = need
    return out

if __name__ == "__main__":
    from sklearn.datasets import load_digits
    from sklearn.model_selection import train_test_split

    circuit = json.load(open(sys.argv[1]))
    out = slim(circuit)
    digits = load_digits()
    X = digits.data > 4
    _, X_test, _, y_test = train_test_split(X, digits.target, test_size=0.2, stratify=digits.target, random_state=0)
    tests = [["".join("01"[v] for v in row.astype(int)), int(y)] for row, y in zip(X_test, y_test)]

    data = {"groupSize": circuit["group_size"], "averagePixels": round(float(X.sum(1).mean())), "layers": out, "tests": tests}
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "circuit_data.js")
    with open(path, "w") as f:
        f.write("const ETCHED = " + json.dumps(data, separators=(",", ":")) + ";\n")
    print("kept gates", sum(u & 1 for l in out for u in l["use"]), "| wires", sum((u >> 1 & 1) + (u >> 2) for l in out for u in l["use"]),
          "| every A input used once:", all(sorted(l["a"]) == list(range(len(l["a"]))) for l in out[1:]))
