// Schematic view: real gate symbols and right-angle wiring for any part of the circuit.
// A net is one wire: the first numbers are the circuit's inputs (64 pixels for the digits), the rest are gate outputs.

const GATE_NAMES = ["0", "A AND B", "A AND NOT B", "A", "NOT A AND B", "B", "XOR", "OR", "NOR", "XNOR", "NOT", "A OR NOT B", "NOT", "NOT A OR B", "NAND", "1"];
const SYMBOLS = { 1: ["AND"], 2: ["AND", "b"], 4: ["AND", "a"], 14: ["AND", "out"], 7: ["OR"], 8: ["OR", "out"], 11: ["OR", "b"], 13: ["OR", "a"],
                  6: ["XOR"], 9: ["XOR", "out"], 10: ["NOT", "out"], 12: ["NOT", "out"] };

// Gates that only pass a signal on become plain wires. Gates that never affect a vote are dropped.
function buildNetlist(layers, inputs = 64) {
  const gates = new Map();
  let nets = Array.from({ length: inputs }, (_, i) => i), next = inputs;
  layers.forEach(({ g, a, b, use }, k) => {
    const before = nets;
    nets = g.map((type, i) => {
      if (!(use[i] & 1)) return -1;
      if (type === 3) return before[a[i]];
      if (type === 5) return before[b[i]];
      const ins = type === 12 ? [before[a[i]]] : type === 10 ? [before[b[i]]] : [before[a[i]], before[b[i]]];
      gates.set(next + i, { k, i, type, ins });
      return next + i;
    });
    next += g.length;
  });
  return { gates, outputs: nets, inputs };
}

const GATE_W = 56, TRACK = 7, PIN_DY = 8;
const inputEnd = (type, p) => {                              // where an input wire meets the symbol
  const [shape, bubble] = SYMBOLS[type];
  return bubble === "ab"[p] ? (shape === "AND" ? 6 : 6.7) : { AND: 12, OR: 12.7, XOR: 7.7, NOT: 12 }[shape];
};

// Places the gates behind `outs` in columns by layer and routes every wire.
function layoutSheet({ gates, inputs }, outs, pinWidth = 58, track = TRACK) {
  const columnOf = net => net < inputs ? 0 : gates.get(net).k + 1;
  const used = new Set(), stack = outs.map(o => o.net);
  while (stack.length) {
    const n = stack.pop();
    if (used.has(n)) continue;
    used.add(n);
    if (n >= inputs) stack.push(...gates.get(n).ins);
  }
  const end = Math.max(...[...used].map(columnOf)) + 1;
  const reach = new Map([...used].map(n => [n, columnOf(n)]));
  for (const n of used) if (n >= inputs) for (const m of gates.get(n).ins) reach.set(m, Math.max(reach.get(m), columnOf(n)));
  for (const o of outs) reach.set(o.net, end);

  // a wire that crosses a column gets its own slot there, so it never runs through a symbol
  const cols = Array.from({ length: end + 1 }, () => []), carrier = cols.map(() => new Map());
  for (const net of used) {
    const c = columnOf(net);
    const item = net < inputs ? { kind: "pixel", net, ins: [], h: 18 } : { kind: "gate", net, ins: gates.get(net).ins, h: 44, ...gates.get(net) };
    cols[c].push(item); carrier[c].set(net, item);
    for (let j = c + 1; j < reach.get(net); j++) {
      const wire = { kind: "wire", net, ins: [net], h: 10 };
      cols[j].push(wire); carrier[j].set(net, wire);
    }
  }
  cols[end] = outs.map(o => ({ kind: "pin", ins: [o.net], h: 12, ...o }));
  cols.forEach((items, c) => items.forEach(it => { it.prev = it.ins.map(n => carrier[c - 1].get(n)); it.next = []; it.y = 0; }));
  cols.forEach(items => items.forEach(it => it.prev.forEach(p => p.next.push(it))));

  // order and position: pull every item towards its neighbours, then space them out (isotonic regression)
  const gap = (p, q) => (p.h + q.h) / 2 + (p.digit !== q.digit ? 70 : 0);
  const settle = items => {
    items.sort((p, q) => (p.digit ?? 0) - (q.digit ?? 0) || p.want - q.want);
    const blocks = [];
    let offset = 0;
    items.forEach((it, i) => {
      offset += i ? gap(items[i - 1], it) : 0;
      it.offset = offset;
      blocks.push({ sum: it.want - offset, n: 1 });
      while (blocks.length > 1 && blocks.at(-2).sum / blocks.at(-2).n > blocks.at(-1).sum / blocks.at(-1).n) {
        const last = blocks.pop();
        blocks.at(-1).sum += last.sum; blocks.at(-1).n += last.n;
      }
    });
    let i = 0;
    for (const b of blocks) for (let j = 0; j < b.n; j++, i++) items[i].y = b.sum / b.n + items[i].offset;
  };
  const pull = (items, side) => {
    items.forEach(it => { const near = it[side]; it.want = near.length ? near.reduce((s, q) => s + q.y, 0) / near.length : it.y; });
    settle(items);
  };
  cols[end].forEach((it, i) => it.want = i * 12);
  settle(cols[end]);
  for (let sweep = 0; sweep < 8; sweep++) {
    for (let c = end - 1; c >= 0; c--) pull(cols[c], "next");
    for (let c = 1; c <= end; c++) pull(cols[c], "prev");
  }

  // final positions on a 2-unit grid: no two different wires may share a height in the same channel
  const even = v => 2 * Math.round(v / 2);
  cols.forEach((items, c) => {
    const taken = new Map(c ? cols[c - 1].map(p => [p.y, p.net]) : []);
    items.forEach((it, i) => {
      const min = i ? items[i - 1].y + gap(items[i - 1], it) : -Infinity;
      it.dy = it.prev.length < 2 ? [0] : it.prev[0].y <= it.prev[1].y ? [-PIN_DY, PIN_DY] : [PIN_DY, -PIN_DY];
      let y = Math.max(even(it.y), min);
      const straight = it.prev.map((p, j) => p.y - it.dy[j]).find(t => t >= min && Math.abs(t - y) <= 12);
      if (straight !== undefined) y = straight;
      while (it.ins.some((n, j) => taken.has(y + it.dy[j]) && taken.get(y + it.dy[j]) !== n)) y += 2;
      it.y = y;
    });
  });

  // routing: in each channel every wire gets one vertical track, shared only when the spans don't touch
  const L = [-pinWidth - 12], R = [0], segs = [], dots = [];
  for (let c = 1; c <= end; c++) {
    const spans = cols[c - 1].filter(p => p.next.length).map(p => {
      const targets = p.next.flatMap(q => q.ins.flatMap((n, j) => n === p.net ? [q.y + q.dy[j]] : []));
      return { net: p.net, from: p.y, targets: [...new Set(targets)], lo: Math.min(p.y, ...targets), hi: Math.max(p.y, ...targets) };
    });
    const bottoms = [], left = R[c - 1];
    for (const s of spans.filter(s => s.lo < s.hi).sort((p, q) => p.lo - q.lo)) {
      let t = bottoms.findIndex(b => b + 6 <= s.lo);
      if (t < 0) t = bottoms.length;
      bottoms[t] = s.hi;
      s.x = left + 14 + t * track;
    }
    const right = L[c] = left + 24 + bottoms.length * track;
    R[c] = right + GATE_W;
    for (const s of spans) {
      if (s.x === undefined) { segs.push([s.net, left, s.from, right, s.from]); continue; }
      segs.push([s.net, left, s.from, s.x, s.from], [s.net, s.x, s.lo, s.x, s.hi]);
      for (const y of s.targets) segs.push([s.net, s.x, y, right, y]);
      for (const y of new Set([s.from, ...s.targets]))
        if ((y === s.from) + s.targets.includes(y) + (y > s.lo) + (y < s.hi) > 2) dots.push([s.net, s.x, y]);
    }
    for (const it of cols[c]) {
      if (it.kind === "wire") segs.push([it.net, right, it.y, R[c], it.y]);
      if (it.kind === "pin") segs.push([it.net, right, it.y, right + 12, it.y]);
      if (it.kind === "gate") {
        it.ins.forEach((n, j) => segs.push([n, right, it.y + it.dy[j], right + inputEnd(it.type, j), it.y + it.dy[j]]));
        segs.push([it.net, right + (SYMBOLS[it.type][1] === "out" ? (SYMBOLS[it.type][0] === "NOT" ? 42 : 48) : 42), it.y, R[c], it.y]);
      }
    }
  }
  const ys = cols.flat().map(it => it.y);
  return { cols, L, R, segs, dots, end, top: Math.min(...ys) - 40, bottom: Math.max(...ys) + 40,
           gateCount: [...used].filter(n => n >= inputs).length, pixelCount: [...used].filter(n => n < inputs).length, pinWidth };
}

// on and fillOn may be lists of colours: signals then change colour from the first layer to the last.
const PAPER = { paper: "#f2f3ea", wire: "#3f7d5c", on: "#d9480f", outline: "#6b1d12", fill: "#fff9c9", fillOn: "#ffb45c", text: "#34443b", textOn: "#d9480f", font: "Saira" };

function addSymbol(body, marks, it, x) {
  const { type, y, dy } = it, [shape, bubble] = SYMBOLS[type], circle = (cx, cy) => { body.moveTo(cx + 3, cy); body.arc(cx, cy, 3, 0, 7); };
  if (shape === "AND") {
    body.moveTo(x + 12, y - 14); body.lineTo(x + 28, y - 14); body.arc(x + 28, y, 14, -Math.PI / 2, Math.PI / 2); body.lineTo(x + 12, y + 14); body.closePath();
  } else if (shape === "NOT") {
    body.moveTo(x + 12, y - 11); body.lineTo(x + 36, y); body.lineTo(x + 12, y + 11); body.closePath();
  } else {
    body.moveTo(x + 10, y - 14); body.quadraticCurveTo(x + 30, y - 14, x + 42, y); body.quadraticCurveTo(x + 30, y + 14, x + 10, y + 14);
    body.quadraticCurveTo(x + 18, y, x + 10, y - 14); body.closePath();
    if (shape === "XOR") { marks.moveTo(x + 5, y - 14); marks.quadraticCurveTo(x + 13, y, x + 5, y + 14); }
  }
  if (bubble === "out") circle(x + (shape === "NOT" ? 39 : 45), y);
  else if (bubble) circle(x + (shape === "AND" ? 9 : 9.7), y + dy["ab".indexOf(bubble)]);
}

// Draws one sheet on a canvas with pan and zoom. onPick(item) fires on a click, onHover(item or null) on a move.
function createSchematic(canvas, { gates, inputs }, { onPick, onHover, inputLabel = n => `r${(n >> 3) + 1} c${n % 8 + 1}`, inputName = "Pixels", groupName = d => d, ink = {} }) {
  const ctx = canvas.getContext("2d"), INK = { ...PAPER, ...ink };
  let sheet = null, values = null, time = 0, z = 1, x = 0, y = 0, moved = false, startWhole = false, W = 0, H = 0;
  const sheets = [0, 1].map(() => document.createElement("canvas").getContext("2d"));      // the wires drawn once: without signals, and with all of them
  let drawn = "";
  const valueOf = net => net < inputs ? values[0][net] : values[gates.get(net).k + 1]?.[gates.get(net).i];

  function paths(include) {                                  // only what is in view: a sheet can be many screens tall
    const top = -y / z - 30, low = (H - y) / z + 30;
    const p = { wires: new Path2D(), body: new Path2D(), marks: new Path2D(), dots: new Path2D() };
    for (const [net, x1, y1, x2, y2] of sheet.segs) if (Math.max(y1, y2) > top && Math.min(y1, y2) < low && include(net)) { p.wires.moveTo(x1, y1); p.wires.lineTo(x2, y2); }
    for (const [net, dx, dy] of sheet.dots) if (dy > top && dy < low && include(net)) { p.dots.moveTo(dx + 2.6, dy); p.dots.arc(dx, dy, 2.6, 0, 7); }
    sheet.cols.forEach((items, c) => items.forEach(it => {
      if (it.y < top || it.y > low) return;
      if (it.kind === "gate" && include(it.net)) addSymbol(p.body, p.marks, it, sheet.L[c]);
      if (it.kind === "pixel" && include(it.net)) {
        const back = -sheet.pinWidth - 10;
        p.body.moveTo(back, it.y - 8); p.body.lineTo(-10, it.y - 8); p.body.lineTo(0, it.y); p.body.lineTo(-10, it.y + 8); p.body.lineTo(back, it.y + 8); p.body.closePath();
      }
    }));
    return p;
  }
  function paint(ctx, p, wire, fill, width) {
    ctx.globalAlpha = Math.min(1, Math.max(.16, z * 6));      // far out, thousands of wires would merge into one block
    ctx.strokeStyle = wire; ctx.lineWidth = width; ctx.stroke(p.wires);
    ctx.globalAlpha = 1;
    if (z > .1) { ctx.fillStyle = wire; ctx.fill(p.dots); }
    ctx.fillStyle = fill; ctx.fill(p.body);
    ctx.strokeStyle = INK.outline; ctx.lineWidth = Math.max(1.4, .6 / z); ctx.stroke(p.body); ctx.stroke(p.marks);
  }
  function across(colors) {
    if (typeof colors === "string") return colors;
    const blend = ctx.createLinearGradient(0, 0, sheet.L[sheet.end], 0);
    colors.forEach((c, i) => blend.addColorStop(i / (colors.length - 1), c));
    return blend;
  }
  function front() {                                           // signals sweep one column per layer
    const c = Math.floor(time);
    return c >= sheet.end ? 1e6 : sheet.R[c] + (sheet.R[c + 1] - sheet.R[c]) * (time - c) + (time ? 0 : .1);
  }
  function text(str, tx, ty, size, align = "left", color = INK.text, weight = 400) {
    ctx.font = `${weight} ${size}px ${INK.font}, system-ui, sans-serif`; ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(str, tx, ty);
  }

  function draw() {
    if (!sheet || !W) return;
    const dpr = canvas.width / W, seen = (sx, sy, m = 80) => sx * z + x > -m * z && sx * z + x < W + m * z && sy * z + y > -20 * z && sy * z + y < H + 20 * z;
    const onSheet = ctx => ctx.setTransform(dpr * z, 0, 0, dpr * z, dpr * x, dpr * y);
    const now = [x, y, z, canvas.width, canvas.height].join();
    if (drawn !== now) {                                        // thousands of wires: draw them again only after a move, a zoom, a new sheet or a new word
      drawn = now;
      const [bare, full] = sheets;
      for (const s of sheets) { s.canvas.width = canvas.width; s.canvas.height = canvas.height; }
      bare.fillStyle = INK.paper; bare.fillRect(0, 0, canvas.width, canvas.height);
      onSheet(bare); paint(bare, paths(() => true), INK.wire, INK.fill, Math.max(1.2, .45 / z));
      if (values) { full.drawImage(bare.canvas, 0, 0); onSheet(full); paint(full, paths(valueOf), across(INK.on), across(INK.fillOn), Math.max(2, .9 / z)); }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(sheets[0].canvas, 0, 0);
    if (values) {                                                // the signals have come this far
      ctx.save(); onSheet(ctx);
      ctx.beginPath(); ctx.rect(-1e5, -1e6, 1e5 + front(), 2e6); ctx.clip();
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(sheets[1].canvas, 0, 0);
      ctx.restore();
    }
    onSheet(ctx);
    ctx.textBaseline = "middle";
    const { cols, L, R, end } = sheet;
    if (z > .42) cols[0].forEach(it => seen(-35, it.y) && text(inputLabel(it.net), -sheet.pinWidth / 2 - 9, it.y + .8, 11, "center"));
    if (z > .8) cols.forEach((items, c) => items.forEach(it => {
      if (it.kind === "gate" && seen(L[c], it.y)) text(`${it.k}.${it.i}`, L[c] + 26, it.y - 18.5, 7.5, "center");
      if (it.kind === "pin" && it.pin !== undefined && seen(L[end], it.y)) text(it.pin, L[end] + 15, it.y + .6, 7.5);
    }));
    // the vote counters (or a plain output label when only one gate is shown)
    const digits = new Map();
    cols[end].forEach(it => { const d = digits.get(it.digit) ?? { lo: it.y, hi: it.y, on: 0, n: 0 }; d.lo = Math.min(d.lo, it.y); d.hi = Math.max(d.hi, it.y); d.n++;
      d.on += values && time >= end ? valueOf(it.net) : 0; digits.set(it.digit, d); });
    for (const [digit, { lo, hi, on, n }] of digits) {
      const bx = L[end] + 12, single = n === 1, height = single ? 34 : hi - lo + 24;
      ctx.beginPath(); ctx.rect(bx, (lo + hi - height) / 2, 170, height);
      ctx.fillStyle = INK.fill; ctx.globalAlpha = single ? 1 : .55; ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = INK.outline; ctx.lineWidth = Math.max(1.4, .6 / z); ctx.stroke();
      const middle = Math.min(Math.max((H / 2 - y) / z, lo + 30), hi - 30), ready = values && time >= end;
      if (single) text(digit < 0 ? `Output${ready ? `: ${on}` : ""}` : `Vote for ${groupName(digit)}${ready ? `: ${on ? "yes" : "no"}` : ""}`, bx + 85, lo + 1, 16, "center", INK.text, 600);
      else {
        const big = Math.min(80, Math.max(42, 17 / z)), small = z < .5 ? big : 19;       // stay readable when zoomed out
        const name = z < .5 ? String(groupName(digit)) : `Votes for ${groupName(digit)}`;
        text(name, bx + 92, middle - big * .55, Math.min(small, 250 / name.length), "center", INK.text, 600);
        text(ready ? on : "–", bx + 92, middle + big * .5, big, "center", ready ? INK.textOn : INK.text, 600);
      }
    }
    // column names stay at the top edge
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    let free = 0;
    if (z * (R[1] - R[0]) > 64) for (let c = 0; c < end; c++) {
      let sx = (c ? L[c] + 28 : -sheet.pinWidth / 2 - 6) * z + x, label = c ? `Layer ${c - 1}` : inputName;
      ctx.font = `600 13px ${INK.font}, system-ui, sans-serif`;
      const w = ctx.measureText(label).width + 12;
      if (!c) sx = Math.max(sx, Math.min(w / 2, x));            // the first name stays on the sheet
      if (sx - w / 2 < free - 6) continue;                       // no room next to the last name (their margins may overlap)
      free = sx + w / 2;
      ctx.fillStyle = INK.paper; ctx.fillRect(sx - w / 2, 4, w, 20);
      text(label, sx, 14, 13, "center", INK.text, 600);
    }
  }

  const size = () => ({ w: sheet.L[sheet.end] + 190 + sheet.pinWidth + 22, h: sheet.bottom - sheet.top });
  const whole = () => Math.min(W / (size().w + 20), (H - 26) / size().h, 2.4);
  function place(scale) {
    z = scale;
    x = (W - size().w * z) / 2 + (sheet.pinWidth + 22) * z;
    y = 13 + H / 2 - (sheet.top + sheet.bottom) / 2 * z;
    draw();
  }
  const home = () => place(startWhole ? whole() : Math.max(whole(), Math.min(W / (size().w + 20), 2.4)));
  function zoom(f, cx = W / 2, cy = H / 2) {
    const to = Math.min(5, Math.max(whole() * .9, z * f));
    x = cx - (cx - x) * to / z; y = cy - (cy - y) * to / z; z = to;
    moved = true; draw();
  }
  function hit(e) {
    const r = canvas.getBoundingClientRect(), px = (e.clientX - r.left - x) / z, py = (e.clientY - r.top - y) / z;
    const c = sheet.cols.findIndex((_, i) => px >= sheet.L[i] && px <= (i === sheet.end ? sheet.L[i] + 12 : sheet.R[i]));
    return c < 0 ? null : sheet.cols[c].find(it => it.kind !== "wire" && Math.abs(it.y - py) < { gate: 18, pixel: 9, pin: 6 }[it.kind]) ?? null;
  }

  let grab = null;
  canvas.addEventListener("pointerdown", e => { canvas.setPointerCapture(e.pointerId); grab = { px: e.clientX, py: e.clientY, x, y, drag: false }; });
  canvas.addEventListener("pointermove", e => {
    if (!sheet) return;
    if (!grab) { const it = hit(e); canvas.style.cursor = it && it.kind !== "pixel" ? "pointer" : "grab"; onHover(it); return; }
    const dx = e.clientX - grab.px, dy = e.clientY - grab.py;
    if (!grab.drag && Math.hypot(dx, dy) < 5) return;
    grab.drag = moved = true; canvas.style.cursor = "grabbing";
    x = grab.x + dx; y = grab.y + dy; draw();
  });
  canvas.addEventListener("pointerup", e => { const it = grab && !grab.drag ? hit(e) : null; grab = null; if (it && it.kind !== "pixel") onPick(it); });
  canvas.addEventListener("pointercancel", () => grab = null);
  canvas.addEventListener("pointerleave", () => onHover(null));
  canvas.addEventListener("wheel", e => { e.preventDefault(); const r = canvas.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * .0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  new ResizeObserver(() => {
    W = canvas.clientWidth; H = canvas.clientHeight;
    const dpr = Math.min(2, devicePixelRatio);
    canvas.width = W * dpr; canvas.height = H * dpr;
    if (sheet && W) moved ? draw() : home();
  }).observe(canvas);

  return {
    open(next, fitWhole) { sheet = next; moved = false; startWhole = fitWhole; drawn = ""; if (W) home(); },
    setValues(v) { values = v; drawn = ""; },
    draw(t) { time = t; draw(); },
    valueOf: net => values ? valueOf(net) : undefined,
    zoom, fit() { moved = true; place(whole()); },
    get sheet() { return sheet; },
  };
}

if (typeof module !== "undefined") module.exports = { buildNetlist, layoutSheet, GATE_NAMES, SYMBOLS };
