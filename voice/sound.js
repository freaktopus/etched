// All sounds are made here, live, from plain waves and noise: there are no audio files.
// The gates play what they really did: one note per layer, higher when more of its gates are on, with a crackle of switching around it.
// The microphone must not hear the game and take it for a word. So the page first checks whether it does (see "quiet"):
//   headphones: everything plays.   speakers: only ticks too short to count as a word, and "busy" while a longer sound plays.
// On speakers the music loses its drums, its steady notes stay as quiet as the room itself (see "bed"), and its rhythm moves above 9 kHz:
// people hear that, but the circuit does not, because the microphone sound is cut off at 8 kHz.
const SCALE = [0, 2, 4, 7, 9];                                 // five notes that always sound good together

function createSound(makeContext = () => new AudioContext({ latencyHint: "interactive" })) {
  const VOLUME = .85;
  let ctx = null, master = null, hum = null, hiss = null, busyUntil = 0, on = true;
  const sound = {
    quiet: true,                                              // until the page knows that the microphone cannot hear us
    bed: 0,                                                   // how loud the music may be, 0 to 1: the page sets it after the speaker check
    get busy() { return sound.quiet && Boolean(ctx) && ctx.currentTime < busyUntil; },
    get on() { return on; },
    set on(value) { on = value; master?.gain.setTargetAtTime(on ? VOLUME : 0, ctx.currentTime, .02); },   // off also silences what is already playing
  };

  // Browsers allow sound only after a click or a key, so every sound starts here.
  function ready() {
    if (!sound.on) return false;
    if (!ctx) {
      ctx = makeContext();
      master = ctx.createGain(); master.gain.value = VOLUME;
      const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -8; limit.ratio.value = 8;
      master.connect(limit).connect(ctx.destination);
      hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = hiss.getChannelData(0); for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") ctx.resume();
    return true;
  }
  sound.wake = ready;
  // volume: up to `level` in `rise` seconds, then fading out until `long`
  function shape(at, long, level, rise, pan) {
    const gain = ctx.createGain(), side = ctx.createStereoPanner();
    gain.gain.setValueAtTime(.0001, at); gain.gain.exponentialRampToValueAtTime(level, at + rise); gain.gain.exponentialRampToValueAtTime(.0001, at + long);
    side.pan.value = Math.max(-1, Math.min(1, pan)); gain.connect(side).connect(master);
    return gain;
  }
  function tone({ at, from, to = from, long = .2, level = .2, type = "sine", pan = 0, rise = .003, metal = 0 }) {
    const osc = ctx.createOscillator(), end = at + long + .02;
    osc.type = type; osc.frequency.setValueAtTime(from, at); osc.frequency.exponentialRampToValueAtTime(to, at + long);
    if (metal) {                                               // a second wave bends the first: bell-like
      const bend = ctx.createOscillator(), depth = ctx.createGain();
      bend.frequency.value = from * 2.76; depth.gain.setValueAtTime(from * metal, at); depth.gain.exponentialRampToValueAtTime(.001, at + long * .6);
      bend.connect(depth).connect(osc.frequency); bend.start(at); bend.stop(end);
    }
    osc.connect(shape(at, long, level, rise, pan)); osc.start(at); osc.stop(end);
  }
  function noise({ at, from, to = from, long = .1, level = .2, Q = 1, pan = 0, rise = .002, type = "bandpass" }) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = shape(at, long, level, rise, pan);
    source.buffer = hiss; filter.type = type; filter.Q.value = Q;
    filter.frequency.setValueAtTime(from, at); filter.frequency.exponentialRampToValueAtTime(to, at + long);
    source.connect(filter).connect(gain); source.start(at, Math.random() * .5, long + .02);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
  }
  const note = n => 220 * 2 ** (Math.floor(n / 5) + SCALE[((n % 5) + 5) % 5] / 12);
  // The detector starts a word after three loud 20 ms blocks in a row. Longer sounds make the page stop listening until they have died away.
  const cover = long => { busyUntil = Math.max(busyUntil, ctx.currentTime + long + .2 + (ctx.outputLatency || 0)); };

  // A word runs through the gates. layers: the bits after each layer, side: -1 left to 1 right, lift: -1 slower to 1 faster.
  sound.word = (layers, secondsPerLayer, { command, side, lift }) => {
    if (!ready()) return;
    const now = ctx.currentTime + .01;
    layers.forEach((bits, k) => {
      const share = bits.reduce((s, v) => s + v, 0) / bits.length, at = now + k * secondsPerLayer, pan = (k / (layers.length - 1) - .5) * 1.5;
      const pitch = note(Math.round((share - .25) / .35 * 8) + k);
      if (sound.quiet) return tone({ at, from: pitch * 2, long: .016, level: .065, type: "triangle", rise: .002 });
      tone({ at, from: pitch, long: .34, level: .13, pan, metal: 1.6 });
      for (let i = 0; i < 4 + share * 26; i++) noise({ at: at + Math.random() * secondsPerLayer, from: 2500 + Math.random() * 6500, long: .006 + Math.random() * .012, level: .03 + Math.random() * .07, Q: 6, pan: pan + (Math.random() - .5) * .5 });
    });
    const end = now + layers.length * secondsPerLayer;
    if (sound.quiet) return tone({ at: end, from: command ? 1760 : 330, long: .03, level: .09, type: "triangle", rise: .002 });
    if (!command) return tone({ at: end, from: 130, to: 78, long: .3, level: .22, type: "triangle" });
    [0, 4, 7].forEach((n, i) => tone({ at: end + i * .035 , from: 440 * 2 ** ((lift < 0 ? 7 - n : n) / 12), long: .5, level: .12, pan: side * .8, metal: .8 }));
  };
  // The car obeys.
  sound.move = ({ side, lift }) => {
    if (!ready() || sound.quiet) return;
    const at = ctx.currentTime;
    if (side) { noise({ at, from: 700, to: 3800, long: .26, level: .22, Q: 1.4, pan: side * .7, rise: .07 }); tone({ at, from: 95, to: 60, long: .2, level: .2, type: "triangle" }); }
    else tone({ at, from: lift > 0 ? 180 : 420, to: lift > 0 ? 620 : 140, long: .32, level: .12, type: "sawtooth", rise: .03 });
  };
  sound.crash = () => {
    if (!ready()) return;
    const at = ctx.currentTime;
    cover(.75);
    noise({ at, from: 5200, to: 160, long: .6, level: .6, Q: .6, type: "lowpass" }); tone({ at, from: 150, to: 34, long: .6, level: .5, type: "sawtooth" });
    for (let i = 0; i < 16; i++) noise({ at: at + .04 + Math.random() ** 1.6 * .6, from: 3000 + Math.random() * 5000, long: .02, level: .3, Q: 3, pan: Math.random() * 1.6 - .8 });
  };
  sound.lap = () => { if (!ready()) return; const at = ctx.currentTime; cover(.75); [0, 2, 3, 5, 7].forEach((n, i) => tone({ at: at + i * .075, from: note(n + 5), long: .42, level: .16, pan: i / 2 - 1, metal: 1 })); };
  sound.power = () => { if (!ready()) return; const at = ctx.currentTime; cover(.6); tone({ at, from: 70, to: 440, long: .5, level: .22, type: "sawtooth", rise: .2 }); [0, 3, 5].forEach((n, i) => tone({ at: at + .18 + i * .06, from: note(n + 5), long: .3, level: .2, metal: 1 })); };
  sound.click = () => { if (ready() && !sound.quiet) noise({ at: ctx.currentTime, from: 3500, long: .025, level: .2, Q: 6 }); };

  // Music while the car drives: a low drone, a chord over it, and a beat that follows the speed. speed 0 turns it off.
  const ROOTS = [55, 43.65, 65.41, 49], CHORDS = [[2, 2.4, 3], [2, 2.5, 3], [2, 2.5, 3], [2, 2.5, 3]], BASS = [1, 0, 0, 1, 0, 0, 2, 0, 1, 0, 0, 1, 0, 2, 0, 1.5], TUNE = [0, 2, 1, 2, 0, 2, 1, 0];      // four bars: A minor, F, C, G
  function hat(at, level, long) {
    const source = ctx.createBufferSource(), gain = shape(at, long, level, .001, Math.random() * .8 - .4); source.buffer = hiss;
    const filters = [0, 1, 2, 3].map(() => Object.assign(ctx.createBiquadFilter(), { type: "highpass" })); filters.forEach(f => f.frequency.value = 9800);
    [source, ...filters, gain].reduce((a, b) => a.connect(b)); source.start(at, Math.random() * .5, long + .02);
    source.onended = () => [source, ...filters, gain].forEach(n => n.disconnect());
  }
  function play(step, at, long) {                              // one sixteenth note
    const bar = (step >> 4) % 4, n = step % 16, root = ROOTS[bar];
    hat(at, n % 4 === 2 ? .34 : n % 2 ? .07 : .15, n % 4 === 2 ? .09 : .03);
    if (n === 0) hum.chord.forEach((o, i) => o.frequency.setTargetAtTime(root * CHORDS[bar][i] * 2, at, .03));
    if (sound.quiet) return;
    if (n % 4 === 0) tone({ at, from: 150, to: 44, long: .17, level: .42 });
    if (n % 8 === 4) noise({ at, from: 2100, to: 1300, long: .13, level: .26, Q: .7 });
    if (BASS[n]) tone({ at, from: root * BASS[n], long: long * 1.7, level: .17, type: "sawtooth" });
    if (n % 2 === 0) tone({ at, from: root * CHORDS[bar][TUNE[n / 2]] * (step % 64 > 31 ? 8 : 4), long: .22, level: .055, pan: n % 4 ? .6 : -.6, metal: .9 });
  }
  sound.engine = speed => {
    const want = sound.on && sound.bed > 0 && speed > 0;
    if (!want) { if (hum) { const { gain, parts } = hum, now = ctx.currentTime; hum = null; gain.gain.cancelScheduledValues(now); gain.gain.setTargetAtTime(0, now, .05); parts.forEach(p => p.stop(now + .4)); } return; }
    if (!ready()) return;
    if (!hum) {
      const gain = ctx.createGain(), filter = ctx.createBiquadFilter(); gain.gain.value = 0; filter.type = "lowpass"; filter.Q.value = 3; filter.connect(gain).connect(master);
      const parts = [["square", 1], ["sawtooth", 1.006], ["square", .5]].map(([type, times]) => Object.assign(ctx.createOscillator(), { type, times })); parts.forEach(p => { p.connect(filter); p.start(); });
      const soft = ctx.createBiquadFilter(), low = ctx.createGain(); soft.type = "lowpass"; soft.frequency.value = 900; low.gain.value = .55; soft.connect(low).connect(gain);
      const chord = [0, 1, 2].map(i => Object.assign(ctx.createOscillator(), { type: "sawtooth" })); chord.forEach((o, i) => { o.detune.value = (i - 1) * 7; o.frequency.value = ROOTS[0] * CHORDS[0][i] * 2; o.connect(soft); o.start(); });
      hum = { gain, filter, parts: [...parts, ...chord], engine: parts, chord, step: 0, next: ctx.currentTime + .08 };
    }
    const now = ctx.currentTime, hz = 34 + speed * 3.6;
    hum.engine.forEach(p => p.frequency.setTargetAtTime(hz * p.times, now, .06));
    hum.filter.frequency.setTargetAtTime(160 + speed * 22, now, .08); hum.gain.gain.setTargetAtTime(.075 * sound.bed, now, sound.quiet ? 4 : .3);                   // on speakers it creeps in, so that the word detector can get used to it
    const long = 15 / (92 + speed * 1.4);                                                       // a sixteenth note: 110 beats a minute at speed 1
    if (hum.next < now) hum.next = now + .02;                                                  // the page was asleep
    for (; hum.next < now + .14; hum.next += long) play(hum.step++, hum.next, long);
  };
  return sound;
}

if (typeof module !== "undefined") module.exports = { createSound };
