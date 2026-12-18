// The microphone, the word detector and the live view. Shared by the recorder and the voice race,
// so the circuit hears words cut out exactly the way its training clips were.
const RATE = 16000, BLOCK = 320;                              // 20 ms blocks

// Hears every 20 ms block, always, and keeps the last 4 seconds. A word starts when the sound rises above the trigger line.
// Because of the buffer, the clip can reach back and include the quiet beginning of the word.
function createDetector() {
  const KEEP = 200, blocks = [], levels = [];
  let first = 0, start = -1, lastLoud = -1, loud = 0, cut = null;
  const slice = from => {                                                     // one second of sound, starting at sample "from"
    const clip = new Float32Array(RATE);
    blocks.forEach((b, i) => { const at = (first + i) * BLOCK - from; if (at > -BLOCK && at < RATE) b.forEach((v, j) => { if (at + j >= 0 && at + j < RATE) clip[at + j] = v; }); });
    return clip;
  };
  return {
    times: 3.5, room: 0, trigger: 0,
    get ready() { return levels.length >= 25; },
    get heard() { return first + blocks.length; },
    reset() { start = -1; loud = 0; cut = null; },
    lastSecond() { return slice((first + blocks.length) * BLOCK - RATE); },
    push(block) {
      blocks.push(block);
      const level = Math.sqrt(block.reduce((s, v) => s + v * v, 0) / block.length), now = first + blocks.length - 1;
      levels.push(level);
      if (blocks.length > KEEP) { blocks.shift(); levels.shift(); first++; }
      this.room = [...levels].sort((p, q) => p - q)[Math.floor(levels.length * .2)];   // quietest fifth of the last 4 seconds
      this.trigger = Math.max(this.room * this.times, .0012);
      const low = Math.max(this.room * 1.6, this.trigger * .4);
      if (!this.ready) return null;
      if (start < 0) {
        loud = level > this.trigger ? loud + 1 : 0;
        if (loud === 3) {
          start = now - 2; lastLoud = now; loud = 0;
          for (let i = start - 1, quiet = 0; i >= Math.max(first, now - 18) && quiet < 3; i--) {   // walk back to where the word really began
            if (levels[i - first] > low) { start = i; quiet = 0; } else quiet++;
          }
        }
      } else {
        if (level > low) lastLoud = now;
        if (now - lastLoud >= 13 || now - start > 75) {                       // 260 ms of quiet ends the word
          const from = start, length = (lastLoud - start + 1) * BLOCK / RATE;
          start = -1;
          if (length > .98) return { problem: "That was longer than a second. Say just the word, then pause. If you were silent, raise the trigger line." };
          if (length >= .12) cut = Math.round((from + lastLoud + 1) / 2 * BLOCK) - RATE / 2;
        }
      }
      if (cut === null || (now + 1) * BLOCK < cut + RATE) return null;
      const clip = slice(cut), at = cut / BLOCK;
      cut = null;
      const peak = clip.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      return peak > .985 ? { problem: "Too loud, it distorted. Move back a little." } : { clip, at, peak };
    },
  };
}

// Asks for the microphone and calls onBlock with every 20 ms of sound. Returns the audio context.
async function openMic(onBlock) {
  // no automatic clean-up, so the circuit trains on what the microphone really hears
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  const context = new AudioContext({ sampleRate: RATE });
  const code = `registerProcessor("tap", class extends AudioWorkletProcessor {
    constructor() { super(); this.block = new Float32Array(${BLOCK}); this.n = 0; }
    process([input]) { for (const v of input[0] ?? []) { this.block[this.n++] = v; if (this.n === ${BLOCK}) { this.port.postMessage(this.block.slice()); this.n = 0; } } return true; }
  });`;
  await context.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
  const tap = new AudioWorkletNode(context, "tap", { numberOfOutputs: 0 });
  context.createMediaStreamSource(stream).connect(tap);
  tap.port.onmessage = e => onBlock(e.data);
  return context;
}
const micProblem = error => error.name === "NotAllowedError" ? "The microphone is blocked. Click the icon next to the address bar, allow the microphone, then try again." : `No microphone found (${error.message}).`;

// Loudness over the last 6 seconds, the trigger line, and a box around each clip that was cut out.
function createScope(canvas, detector, { box = "#1f665088", boxEdge = "#a9c4b4", old = "#3d8a70", loud = "#e7b04b", soft = "#8a7a45", line = "#ff5b3a" } = {}) {
  const trail = [], marks = [];
  const height = level => Math.min(1, Math.max(.01, (20 * Math.log10(level + 1e-6) + 72) / 66));
  return {
    add(block, live) { trail.push({ level: Math.sqrt(block.reduce((s, v) => s + v * v, 0) / block.length), live }); if (trail.length > 300) trail.shift(); },
    mark(at) { marks.push(at); },
    draw(showTrigger = true) {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = devicePixelRatio;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      const g = canvas.getContext("2d"), step = w / 300, x = block => (block - detector.heard + 300) * step;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      while (marks.length && x(marks[0]) < -60 * step) marks.shift();
      for (const at of marks) { g.fillStyle = box; g.fillRect(x(at), 0, 50 * step, h); g.strokeStyle = boxEdge; g.strokeRect(x(at) + .5, .5, 50 * step - 1, h - 1); }
      trail.forEach(({ level, live }, i) => { g.fillStyle = !live ? old : !showTrigger || level > detector.trigger ? loud : soft; const y = height(level) * h; g.fillRect((300 - trail.length + i) * step, h - y, Math.max(1, step - .6), y); });
      if (showTrigger) { const y = h - height(detector.trigger) * h; g.strokeStyle = line; g.lineWidth = 2; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); g.lineWidth = 1; }
    },
  };
}
