// The look of the race: a chip with its lid off, rolled up like a tunnel. The road crosses the bare silicon, which folds up on both
// sides and closes over the car. When a word is heard, its signal runs ahead through the tunnel: every tile that lights up is a real gate that gave a 1. The rules of the race are in race.js; nothing here changes them.

// What you see in any direction. The sky, the polished road and every metal part use the same function, so reflections are true.
const SKY = `
  uniform float uT, uShift; uniform vec3 uNear, uDeep, uGlow, uAccent;
  vec3 oxide(float h) { return vec3(.50, .42, .56) + vec3(.48, .40, .40) * cos(6.2832 * (h + vec3(.02, .40, .64))); }   // thin glass on silicon: the colour depends on the angle
  vec3 plainSky(vec3 d) { return mix(uNear, uDeep, smoothstep(0., .46, abs(d.y))) + uGlow * exp(-abs(d.y) * 12.) * .48; }
  vec3 skyColor(vec3 d) {
    vec3 c = plainSky(d);
    if (d.z < 0.) {
      vec2 p = (d.xy / -d.z - vec2(0., .055)) / .262;
      float r = length(p);
      if (r < 1.) {
        vec2 die = p * 9., cell = abs(fract(die) - .5), v = p - vec2(uShift * .5, .55);
        float id = fract(sin(dot(floor(die), vec2(12.99, 78.23))) * 43758.5), a = atan(v.y, v.x), l = length(v);
        float streak = pow(.5 + .5 * cos(a * 8. + l * 2.5), 2.5), street = smoothstep(.43, .47, max(cell.x, cell.y));
        vec3 shine = oxide(l * 1.15 + a * .30 + id * .05 + uT * .02) * (.30 + .95 * streak);
        float inner = step(.12, cell.x) * .16 + step(.28, cell.y) * .12;
        vec3 w = shine * (.92 - inner) * (1. - street * .62) + vec3(.06);
        w += vec3(1., .97, .94) * exp(-l * 5.) * .55;
        w *= 1. - smoothstep(.955, .965, r) * .5;
        c = mix(c, w, smoothstep(1., .992, r));
      }
      c += uGlow * .6 * exp(-max(0., r - 1.) * 5.5) * .20 * smoothstep(-.02, .1, d.y + .04);
    }
    return c;
  }`;

// The place looks different in each language. near, deep, glow, haze: the air. tip: the billboard that teaches a word.
const PLACES = {
  nepali: { near: [.030, .050, .075], deep: [.006, .010, .022], glow: [1.05, .10, .22], haze: [.130, .030, .060], paint: "#d0021f", accent: "#ff3040", read: "#17f0b5", other: "#00a98f", lit: ["#17f0b5", "#1fa2ff", "#ff2f92", "#ff3040"], tip: ["छिटो", "say chito, go faster"] },
  english: { near: [.020, .060, .090], deep: [.004, .012, .030], glow: [.08, .42, 1.15], haze: [.025, .075, .180], paint: "#0a35e0", accent: "#3d7bff", read: "#b8ff3a", other: "#ff4a1f", lit: ["#b8ff3a", "#17f0b5", "#1fb4ff", "#3d7bff"], tip: ["speed", "say speed, go faster"] },
};

// The fold. Everything is laid out on a flat chip and then rolled up: flat under the road, and beyond it the ground climbs round a circle
// that is tight near the car and wide far away, so the city closes over you as you drive. uBend adds the curves and hills of the road.
const FOLD = `
  uniform vec2 uBend;
  float foldRadius(vec3 p) { return 13. + .30 * max(0., -p.z); }
  float foldAngle(vec3 p) { return sign(p.x) * min(2.6, max(0., abs(p.x) - 7.5) / foldRadius(p)); }
  vec3 fold(vec3 p) {
    float R = foldRadius(p), a = foldAngle(p), far = max(0., -p.z - 4.);
    if (a != 0.) p.xy = vec2(sign(p.x) * 7.5 + (R - p.y) * sin(a), R - (R - p.y) * cos(a));
    p.xy += uBend * far * far;
    return p;
  }`;

function createTrackView(THREE, box, race, calm, place = PLACES.nepali) {
  const LANE = 3.2, WIDE = 3 * LANE + 1.4, laneX = lane => (lane - 1) * LANE, ROUND = 180, HAZE = place.haze;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(48, 1, .5, 420);
  const canvas = (w, h, paint) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }); paint(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 4; return t; };
  const shared = { uT: { value: 0 }, uShift: { value: 0 }, uD: { value: 0 }, uPace: { value: 0 }, uNear: { value: new THREE.Vector3(...place.near) }, uDeep: { value: new THREE.Vector3(...place.deep) }, uGlow: { value: new THREE.Vector3(...place.glow) }, uAccent: { value: new THREE.Vector3(...new THREE.Color(place.accent).toArray()) },
    uBend: { value: new THREE.Vector2() }, uFront: { value: -1 }, uFrom: { value: 0 }, uFade: { value: 0 }, uLit: { value: place.lit.map(c => new THREE.Vector3(...c.match(/\w\w/g).map(v => parseInt(v, 16) / 255))) } };
  // the values of all 48,000 gates, 160 wide, 50 rows for each of the 6 layers
  const gates = new THREE.DataTexture(new Uint8Array(160 * 300), 160, 300, THREE.RedFormat); shared.uGates = { value: gates };
  const shader = (uniforms, vertexShader, fragmentShader, more) => new THREE.ShaderMaterial({ uniforms: { ...shared, uHaze: { value: new THREE.Vector3(...HAZE) }, ...uniforms }, vertexShader, fragmentShader, ...more });
  const FOG = "uniform vec3 uHaze; vec3 haze(vec3 c, float far) { return mix(c, uHaze, smoothstep(45., 165., far)); }";
  let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, pick = list => list[Math.floor(rnd() * list.length)];

  // ---- sky ----
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 32), shader({}, `
    varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    varying vec3 vDir; ${SKY} void main() { gl_FragColor = vec4(skyColor(normalize(vDir)), 1.); }`, { side: THREE.BackSide, depthWrite: false }));
  dome.renderOrder = 1;                                         // last of the solid things, so only the sky you really see is worked out

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  let sharp = Math.min(1.5, devicePixelRatio), late = 1 / 60, since = 0;
  renderer.setPixelRatio(sharp);
  box.prepend(renderer.domElement);
  {                                                            // what the metal parts mirror: the sky plus two soft lamps, like a microscope
    const studio = new THREE.Scene(), lamp = (x, y, z, w, h, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); studio.add(m); };
    studio.add(dome); lamp(0, 60, 25, 90, 34, [6.4, 6.4, 6.4]); lamp(-70, 26, 10, 26, 60, [2.6, 3, 3.4]); lamp(70, 26, 10, 26, 60, [3.2, 3, 2.8]); lamp(0, 34, 80, 110, 18, [4.2, 4.2, 4.2]); lamp(0, 6, 90, 140, 3, [5, 5, 5]);
    scene.environment = new THREE.PMREMGenerator(renderer).fromScene(studio, .02).texture;
  }
  scene.add(dome);
  scene.fog = new THREE.Fog(new THREE.Color().setRGB(...HAZE, THREE.SRGBColorSpace), 45, 165);
  const key = new THREE.DirectionalLight("#ffffff", 2.6); key.position.set(-8, 18, 12); scene.add(key, new THREE.HemisphereLight("#ffffff", "#3a3d42", .9));
  scene.environmentIntensity = 1.35;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;

  // ---- the silicon: a floor plan of memory, logic, buses and coils. Red: metal, green: oxide thickness, blue: wires that carry signals. ----
  const plan = canvas(1024, 1024, (g, S) => {
    const rgb = (r, gr, b = 0) => `rgb(${r | 0},${gr | 0},${b | 0})`;
    g.fillStyle = rgb(16, 90); g.fillRect(0, 0, S, S);
    const fill = (x, y, w, h, deep) => {
      if (deep && (w > 250 || h > 250 || (w > 130 && h > 130 && rnd() < .72))) {
        const cut = .32 + rnd() * .36, a = Math.round((w > h ? w : h) * cut / 8) * 8;
        return w > h ? (fill(x, y, a, h, deep - 1), fill(x + a, y, w - a, h, deep - 1)) : (fill(x, y, w, a, deep - 1), fill(x, y + a, w, h - a, deep - 1));
      }
      x += 5; y += 5; w -= 10; h -= 10;
      const hue = 20 + rnd() * 215, kind = pick(["memory", "memory", "logic", "logic", "logic", "bus", "bus", w > 60 && h > 60 && w / h < 2 && h / w < 2 ? "coil" : "bus"]);
      g.fillStyle = rgb(34, hue); g.fillRect(x, y, w, h);
      if (kind === "memory") {
        for (let i = 0; i < w - 5; i += 7) for (let j = 0; j < h - 5; j += 7) if ((i / 7 | 0) % 9 && (j / 7 | 0) % 12) { g.fillStyle = rgb(95 + rnd() * 95, hue); g.fillRect(x + i + 1, y + j + 1, 4.5, 4.5); }
      } else if (kind === "logic") {
        for (let j = 2; j < h - 6; j += 9) {
          g.fillStyle = rgb(70, hue); g.fillRect(x, y + j, w, 1.5);
          for (let i = rnd() * 6; i < w - 4;) { const l = Math.min(w - i, 3 + rnd() * 20); g.fillStyle = rgb(90 + rnd() * 150, hue + rnd() * 16); g.fillRect(x + i, y + j + 3, l, 4); i += l + 2 + rnd() * 5; }
        }
      } else if (kind === "bus") {
        const across = w > h;
        for (let k = 3; k < (across ? h : w) - 4; k += 8) { const live = rnd() < .45; g.fillStyle = rgb(live ? 190 : 115 + rnd() * 40, hue, live ? 60 + rnd() * 190 : 0); across ? g.fillRect(x, y + k, w, 3.5) : g.fillRect(x + k, y, 3.5, h); }
      } else {
        const m = Math.min(w, h) / 2 - 4, cx = x + w / 2, cy = y + h / 2;
        g.lineWidth = 5; for (let q = m; q > 10; q -= 10) { g.strokeStyle = rgb(215, hue, q % 20 < 10 ? 150 : 0); g.strokeRect(cx - q, cy - q, 2 * q, 2 * q); }
      }
    };
    fill(0, 0, S, S, 9);
  });
  plan.wrapS = plan.wrapT = THREE.RepeatWrapping; plan.colorSpace = THREE.NoColorSpace;
  const flat = (w, d, y, material, across = 1) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d, across, 90).rotateX(-Math.PI / 2), material); p.position.set(0, y, -d / 2 + 30); p.frustumCulled = false; scene.add(p); return p; };
  const WORLD = `varying vec3 vAt, vPos, vUp; ${FOLD} void main() { vAt = (modelMatrix * vec4(position, 1.)).xyz; vPos = fold(vAt); float a = foldAngle(vAt); vUp = vec3(-sin(a), cos(a), 0.); gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.); }`;   // vAt: the place on the flat chip, vPos: where the fold puts it
  flat(230, 230, 0, shader({ uPlan: { value: plan } }, WORLD, `
    varying vec3 vAt, vPos, vUp; uniform sampler2D uPlan, uGates; uniform float uD, uFront, uFrom, uFade; uniform vec3 uLit[4]; ${SKY} ${FOG}
    vec3 lit(float t) { t = clamp(t, 0., 1.) * 3.; return t < 1. ? mix(uLit[0], uLit[1], t) : t < 2. ? mix(uLit[1], uLit[2], t - 1.) : mix(uLit[2], uLit[3], t - 2.); }
    void main() {
      vec2 at = vec2(vAt.x, uD - vAt.z);
      vec3 m = texture2D(uPlan, at / 46.).rgb, toEye = cameraPosition - vPos, up = normalize(vUp); float far = length(toEye); toEye /= far;
      float facing = abs(dot(toEye, up));
      vec3 film = oxide(m.g * 1.5 + facing * 1.4 + at.x * .006 + at.y * .002);
      film = max(vec3(0.), mix(vec3(dot(film, vec3(.333))), film, 1.25));
      vec3 c = film * (.06 + m.r * m.r * 1.5);
      float run = smoothstep(.90, 1., fract((at.x + at.y) * .022 - uT * .55 + m.b * 5.)) * step(.1, m.b) * m.r;
      c += uAccent * 1.6 * run;
      c = c * .85 + plainSky(reflect(-toEye, up)) * (.16 + .75 * pow(1. - facing, 4.)) * (.45 + .6 * m.r);   // glossy: glass over everything
      c *= 1. - .55 * smoothstep(4., 0., abs(vAt.x) - ${(WIDE / 2).toFixed(2)});
      // the word on its way: 24 m of tunnel for each layer, one tile for each gate
      float ahead = at.y - uFrom, layer = clamp(floor(ahead / 24.), 0., 5.), behind = uFront - ahead;
      vec2 cell = vec2(vAt.x / 1.2 + 80., at.y / 1.2), id = floor(cell), f = abs(fract(cell) - .5); float small = max(fwidth(cell.x), fwidth(cell.y));
      float on = texture2D(uGates, vec2((id.x + .5) / 160., (layer * 50. + mod(id.y, 50.) + .5) / 300.)).r;
      float tile = mix(on * smoothstep(.44, .36, max(f.x, f.y)), .34, smoothstep(.5, 1.6, small));
      if (behind > 0.) c = c * (1. - .75 * uFade * exp(-behind * .02)) + lit(ahead / 140.) * tile * (.34 + 1.5 * exp(-behind * .06)) * uFade;
      c += lit(ahead / 140.) * exp(-abs(behind) * .55) * 1.3 * uFade * step(0., uFront);
      gl_FragColor = vec4(haze(c, far), 1.);
    }`), 150);
  // ---- the road: black glass between two silver rails. The lane lines are streams of bits. ----
  const road = flat(WIDE, 230, .05, shader({}, WORLD, `
    varying vec3 vAt, vPos; uniform float uD, uPace; ${SKY} ${FOG}
    float band(float x, float at, float w) { return smoothstep(w + .03, w - .03, abs(x - at)); }
    void main() {
      float z = uD - vAt.z, x = vAt.x; vec3 toEye = cameraPosition - vPos; float far = length(toEye); toEye /= far;
      vec3 bump = normalize(vec3(sin(x * 41.) * .010 + sin(x * 97.) * .006, 1., 0.));
      vec3 c = vec3(.018, .019, .021) + skyColor(reflect(-toEye, bump)) * (.16 + .78 * pow(1. - max(toEye.y, 0.), 3.));
      float edge = ${(WIDE / 2 - .22).toFixed(2)}, rail = band(abs(x), edge, .15);
      c = mix(c, mix(vec3(.30, .33, .36), uAccent * 1.5, smoothstep(.55, 1., fract(z * .05 - uT * .8 - uPace)) ) * (.8 + .2 * sin(z * 1.6)), rail);   // light runs along the rails
      float line = band(abs(x), ${(LANE / 2).toFixed(2)}, .085), slot = z / 4., bit = fract(sin(floor(slot) * 91.7 + sign(x) * 13.) * 4375.5);
      float dash = smoothstep(.0, .03, fract(slot)) * smoothstep(.56, .53, fract(slot));
      float wave = smoothstep(.80, 1., fract(z * .013 - uT * (.45 + uPace * .5)));
      c = mix(c, mix(vec3(.30, .32, .33), vec3(.70, .73, .74), step(.45, bit)) + vec3(.5) * wave, line * dash);
      gl_FragColor = vec4(haze(c, far), 1.);
    }`));

  // ---- solid parts, laid out once for 180 m and shown twice so the track never ends ----
  const metal = (color, rough = .28, more) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: rough, ...more });
  const silver = metal("#8f999e", .24), ceramic = metal("#3a4246", .38);
  const strip = [], put = (geometry, material, list) => {        // list: [x, y, at, sx, sy, sz, colour]
    const m = new THREE.InstancedMesh(geometry, material, list.length), o = new THREE.Object3D();
    list.forEach(([x, y, at, sx = 1, sy = sx, sz = sx, c], i) => { o.position.set(x, y, -at); o.scale.set(sx, sy, sz); o.updateMatrix(); m.setMatrixAt(i, o.matrix); if (c) m.setColorAt(i, new THREE.Color(c)); });
    m.frustumCulled = false; strip.push(m);
  };
  const SIGNS = [["logo", 1, 33], ["binary", -1, 70], ["faster", 1, 118], ["gates", -1, 146]];   // which billboard, side of the road, metres along
  const beams = [], LAYERS = ["#2b6f93", "#5b6fb8", "#8f3d74", "#2f8f7d", "#8c99a8"];
  for (let i = 0; i < 120; i++) {                               // towers of metal layers: each layer runs across the one below, joined by posts
    const side = i % 2 ? 1 : -1, at = i * 1.5 + rnd() * 4, wide = 4 + rnd() * 3.5, out = WIDE / 2 + 6.5 + wide / 2 + rnd() ** .8 * 64, x = side * out, floors = 3 + Math.floor(rnd() * 6), tall = 1.15;
    if (out < 26 && SIGNS.some(([, s, there]) => s === side && at - there > -9 && at - there < 5)) continue;   // no tower through or in front of a billboard
    for (let f = 0; f < floors; f++) {
      const y = .7 + f * tall, n = Math.round(wide / (1.1 + f * .12)), colour = LAYERS[f % 5], along = f % 2;
      for (let k = 0; k < n; k++) {
        const p = -wide / 2 + (k + .5) * wide / n, cut = wide * (.55 + rnd() * .45), off = (wide - cut) / 2 * (rnd() < .5 ? -1 : 1);
        beams.push(along ? [x + p, y, at + off, .42, .36, cut, colour] : [x + off, y, at + p, cut, .36, .42, colour]);
        if (rnd() < .6) beams.push([x + p * .9, y - tall / 2, at + (rnd() - .5) * wide * .8, .24, tall, .24, "#6b767b"]);
      }
    }
  }
  put(new THREE.BoxGeometry(1, 1, 1), metal("#ffffff", .24), beams);
  // bond wires: silver thread from one side of the chip to the other
  const arch = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[-15, .2], [-14.7, 4.6], [-9.5, 9.6], [0, 10.6], [10, 8.6], [16.6, 3], [18, .2]].map(([x, y]) => new THREE.Vector3(x, y, 0))), 40, .13, 6);
  const wires = [], balls = [];
  for (const at of [38, 98, 158]) for (let k = 0; k < 4; k++) { const s = k % 2 ? -1 : 1, z = at + k * 1.7; wires.push([0, 0, z, s, .92 + k * .05, 1]); balls.push([-15 * s, .25, z, .75, .4, .75], [18 * s, .2, z, .9, .16, .5]); }
  put(arch, metal("#a3adb2", .2, { side: THREE.DoubleSide }), wires); put(new THREE.SphereGeometry(1, 14, 6, 0, 7, 0, Math.PI / 2), silver, balls);

  // Billboards: chips standing beside the road. Chip designers sign their work, so the first one carries the logo.
  // All are black packages, and their marks are lit. paint(g, text, w) draws one; text gets smaller if it would run off the lid.
  const lid = (marks, paint, shades) => {
    const t = canvas(1024, 640, (g, w, h) => {
      const s = g.createLinearGradient(0, 0, w, h); shades.forEach((c, i) => s.addColorStop([0, .45, .55, 1][i], c)); g.fillStyle = s; g.fillRect(0, 0, w, h);
      g.globalAlpha = .05; for (let y = 0; y < h; y += 3) { g.fillStyle = y % 2 ? "#000" : "#fff"; g.fillRect(0, y, w, 1); } g.globalAlpha = 1;
      g.fillStyle = g.strokeStyle = marks;
      paint(g, (words, size, x, y, wide) => { g.font = `condensed 700 ${size}px "Anek Devanagari", sans-serif`; g.font = `condensed 700 ${size * Math.min(1, wide / g.measureText(words).width)}px "Anek Devanagari", sans-serif`; g.fillText(words, x, y); }, w);
    });
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const LID = ["#1d2325", "#101415", "#202729", "#0b0e0f"];
  const GATES = ["M0 0H40A40 40 0 0 1 40 80H0Z M-30 20H0 M-30 60H0 M80 40H110", "M0 0Q50 0 85 40Q50 80 0 80Q24 40 0 0Z M-30 20H9 M-30 60H9 M85 40H110", "M0 0Q50 0 85 40Q50 80 0 80Q24 40 0 0Z M-16 0Q8 40 -16 80 M-36 20H-7 M-36 60H-7 M85 40H110", "M0 0L70 40L0 80Z M70 40a8 8 0 1 0 16 0a8 8 0 1 0 -16 0 M-30 40H0 M86 40H110"];
  const LIDS = {
    logo: lid(place.accent, (g, text, w) => {
      g.save(); g.translate(w / 2 - 5.5 * 28, 22); g.scale(28, 28); g.fill(new Path2D(document.querySelector("#octopus path").getAttribute("d"))); g.restore();   // the logo in the page
      text("FREAKTOPUS", 260, 72, 572, w - 144);
    }, LID),
    binary: lid("#c9d3d5", (g, text, w) => { text("1 + 1 = 10", 400, 72, 350, w - 144); text("true in binary", 200, 72, 545, w - 144); }, LID),
    faster: lid(place.read, (g, text, w) => { text(place.tip[0], 350, 72, 372, w - 144); text(place.tip[1], 200, 72, 545, w - 144); }, LID),
    gates: lid("#c9d3d5", (g, text, w) => {
      GATES.forEach((shape, i) => { g.save(); g.translate(120 + i * 226, 130); g.scale(1.45, 1.45); g.lineWidth = 8; g.lineJoin = "round"; g.stroke(new Path2D(shape)); g.restore(); g.textAlign = "center"; text(["AND", "OR", "XOR", "NOT"][i], 110, 180 + i * 226, 350, 190); });
      g.textAlign = "left";
      text("no multiplying, just gates", 200, 72, 545, w - 144);
    }, LID),
  };
  const poses = SIGNS.map(([, side, at]) => { const o = new THREE.Object3D(); o.position.set(side * 13.5, 5, -at); o.rotation.set(-.12, side * -.42, 0); o.updateMatrix(); return o; });
  const parts = (w, h, d, material, spots) => {                 // the same part on every billboard, drawn in one go
    const m = new THREE.InstancedMesh(new THREE.BoxGeometry(w, h, d, Math.ceil(w), Math.ceil(h)), material, poses.length * spots.length);      // cut into pieces, so that the fold can bend it
    poses.forEach((p, i) => spots.forEach((spot, k) => m.setMatrixAt(i * spots.length + k, new THREE.Matrix4().makeTranslation(...spot).premultiply(p.matrix))));
    strip.push(m);
  };
  parts(10.4, 6.9, .7, ceramic, [[0, 0, 0]]); parts(8.8, 5.6, .16, silver, [[0, 0, .4]]);
  parts(.34, 1.1, .14, silver, Array.from({ length: 24 }, (_, k) => [-4.6 + (k >> 1) * .836, k % 2 ? 3.9 : -3.9, -.1]));
  const signs = SIGNS.map(([name], i) => {
    const map = LIDS[name], face = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 5.375, 18, 12).translate(0, 0, .56), new THREE.MeshStandardMaterial({ map, metalness: .55, roughness: .38, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: .95 }));
    face.position.copy(poses[i].position); face.rotation.copy(poses[i].rotation);
    return face;
  });
  const laps = [0, 1].map(() => {
    const group = new THREE.Group(); scene.add(group);
    strip.forEach(m => { const c = new THREE.InstancedMesh(m.geometry, m.material, m.count); c.instanceMatrix = m.instanceMatrix; c.instanceColor = m.instanceColor; c.frustumCulled = false; group.add(c); });
    group.add(...signs.map(s => s.clone()));
    return group;
  });
  // ---- cars: a side outline pulled out to the width of the car, nose towards -z ----
  const outline = (points, width, bevel) => { const s = new THREE.Shape(points.map(p => new THREE.Vector2(...p))); const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4 }); return g.translate(0, 0, -(width - 2 * bevel) / 2).rotateY(Math.PI / 2); };
  const hull = outline([[-2.0, .42], [-2.12, .80], [-1.8, .95], [-.9, .99], [.5, .86], [1.6, .62], [2.15, .42], [2.1, .32], [-1.7, .30]], 1.72, .1);
  const hips = outline([[-2.0, .36], [-2.02, .78], [-1.5, .90], [-.7, .74], [-.5, .36]], 2.04, .08), nose = outline([[.6, .34], [.75, .72], [1.35, .72], [1.95, .48], [2.0, .34]], 2.0, .07);
  const glass = outline([[-1.45, .98], [-.75, 1.33], [.02, 1.35], [1.05, .80]], 1.34, .09), spine = outline([[-1.7, .98], [-.8, 1.36], [-.1, 1.39], [-.1, 1.33], [-1.1, .98]], .34, .04);
  const tyre = new THREE.CylinderGeometry(.42, .42, .34, 28).rotateZ(Math.PI / 2), hub = new THREE.CylinderGeometry(.25, .25, .36, 5).rotateZ(Math.PI / 2);
  const rubber = new THREE.MeshStandardMaterial({ color: "#0c0d0f", roughness: .75 }), smoke = new THREE.MeshStandardMaterial({ color: "#08090a", roughness: .06, metalness: .6 });
  const glow = (color, strength) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), toneMapped: false, fog: false });
  const soft = paint => canvas(128, 128, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); for (let i = 0; i <= 12; i++) r.addColorStop(i / 12, paint((1 - i / 12) ** 2)); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  const shade = new THREE.MeshBasicMaterial({ map: soft(k => `rgba(0,0,0,${Math.min(1, k * 2.2)})`), transparent: true, depthWrite: false, fog: false });
  const halo = (...rgb) => new THREE.MeshBasicMaterial({ map: soft(k => `rgb(${rgb.map(v => v * k)})`), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false });
  const red = glow("#ff2a1c", 1.1), hot = glow("#ff5a36", 1.25), trim = glow(place.accent, 1), redHalo = halo(88, 10, 8);
  const decal = (w, d, m, y, z, parent) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), m); p.position.set(0, y, z); p.renderOrder = 1; parent.add(p); return p; };
  const PIPE = new THREE.TorusGeometry(.10, .035, 10, 24), under = new THREE.Group(); scene.add(under);   // under: light that stays flat on the road when the car leans
  // All parts of a car with the same material become one shape, so a car is a handful of things to draw instead of thirty.
  const shapes = new Map();
  function shapeOf(name, list) {
    if (!shapes.has(name)) {
      const flat = list.map(([g, x = 0, y = 0, z = 0]) => (g.index ? g.toNonIndexed() : g.clone()).translate(x, y, z)), all = new THREE.BufferGeometry();
      for (const key of ["position", "normal"]) all.setAttribute(key, new THREE.Float32BufferAttribute(flat.flatMap(g => Array.from(g.attributes[key].array)), 3));
      shapes.set(name, all);
    }
    return shapes.get(name);
  }
  // Glossy paint. The panels are flat and a flat mirror shows one colour, so the normals are bent a little, as if each panel were slightly domed.
  function lacquer(color) {
    const m = new THREE.MeshPhysicalMaterial({ color, metalness: .45, roughness: .36, clearcoat: 1, clearcoatRoughness: .02, envMapIntensity: 1.5 });
    m.onBeforeCompile = s => {
      s.vertexShader = s.vertexShader.replace("void main() {", "varying vec3 vBend;\nvoid main() {\n  vBend = normalMatrix * vec3(position.x * .55, 0., sin(position.z * 1.5) * .34);");
      s.fragmentShader = s.fragmentShader.replace("void main() {", "varying vec3 vBend;\nvoid main() {").replace("#include <clearcoat_normal_fragment_begin>", "normal = normalize(normal + vBend);\n#include <clearcoat_normal_fragment_begin>\nclearcoatNormal = normal;");
    };
    return m;
  }
  function car(paint, mine) {
    const g = new THREE.Group(), parts = { paint: [[hull], [hips], [nose], [spine]], glass: [[glass]], black: [], silver: [], tail: [], glow: [] }, both = [-1, 1];
    const slab = (part, w, h, d, x, y, z) => parts[part].push([new THREE.BoxGeometry(w, h, d), x, y, z]);
    slab("black", 1.60, .26, .12, 0, .44, 2.12); slab("tail", 1.66, .075, .06, 0, .735, 2.235);
    for (const s of both) {
      for (const z of [-1.3, 1.28]) { parts.black.push([tyre, s * .92, .42, z]); parts.silver.push([hub, s * .93, .42, z]); }
      slab("black", .05, .24, .34, s * .62, .34, 2.10); parts.silver.push([PIPE, s * .26, .45, 2.16]);
    }
    if (mine) {
      slab("black", 2.0, .06, .42, 0, 1.32, 1.86); slab("glow", .5, .05, .05, 0, 1.36, 1.64);
      for (const s of both) { slab("black", .06, .42, .3, s * .7, 1.1, 1.86); slab("glow", .05, .05, 3.0, s * 1.0, .30, 0); }
    }
    const material = { paint, glass: smoke, black: rubber, silver, tail: mine ? hot : red, glow: trim };
    for (const [part, list] of Object.entries(parts)) if (list.length) g.add(new THREE.Mesh(shapeOf(part + Boolean(mine), list), material[part]));
    const floor = mine ? under : g; decal(3.4, 6, shade, .07, 0, floor); decal(2.8, 1.7, redHalo, .09, 2.7, floor);
    if (mine) { decal(5.4, 13, halo(96, 104, 108), .08, -8, under); }
    scene.add(g);
    return g;
  }
  const me = car(lacquer(place.paint), true);
  const LOOKS = ["#5d696e", "#8d989d", "#1a2022", place.other].map(color => lacquer(color)), pool = LOOKS.map(() => []), shown = new Map();

  // the finish line: a laser drawn across the road
  const line = new THREE.Group(); scene.add(line);
  decal(WIDE - .6, 1.1, glow("#f4f5f6", 1), .07, 0, line); decal(WIDE + 4, 5, halo(110, 114, 120), .08, 0, line);

  // sparks: a crash is a short circuit
  const SPARKS = 90, flying = Array.from({ length: SPARKS }, () => ({ life: 0 })), sparkAt = new Float32Array(SPARKS * 6), sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute("position", new THREE.BufferAttribute(sparkAt, 3));
  const sparks = new THREE.LineSegments(sparkGeo, new THREE.LineBasicMaterial({ color: "#ffffff", blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false, toneMapped: false }));
  sparks.frustumCulled = false; sparks.visible = false; scene.add(sparks);
  function burst(x) { for (const p of flying) Object.assign(p, { life: .35 + Math.random() * .7, x, y: .7, z: -1.8, vx: (Math.random() - .5) * 22, vy: 3 + Math.random() * 11, vz: -Math.random() * 16 + 5 }); sparks.visible = true; }
  function fly(dt) {
    if (!sparks.visible) return;
    let alive = false;
    flying.forEach((p, i) => {
      if (p.life > 0) { p.life -= dt; p.vy -= 26 * dt; p.x += p.vx * dt; p.y = Math.abs(p.y + p.vy * dt); p.z += p.vz * dt; alive = true; }
      const k = p.life > 0 ? .045 : 0;
      sparkAt.set([p.x, p.y, p.z, p.x - p.vx * k, p.y - p.vy * k, p.z - p.vz * k], i * 6);
    });
    sparkGeo.attributes.position.needsUpdate = true; sparks.visible = alive;
  }

  // Roll up everything that is made of ordinary materials too.
  const rolled = new Set();
  function roll(m) {
    if (rolled.has(m) || m.isShaderMaterial || m.userData.flat) return; rolled.add(m);
    const own = m.onBeforeCompile, kind = `rolled ${own === THREE.Material.prototype.onBeforeCompile ? "" : "lacquer"}`;
    m.customProgramCacheKey = () => kind;
    m.onBeforeCompile = (s, r) => {
      own.call(m, s, r); s.uniforms.uBend = shared.uBend;
      s.vertexShader = s.vertexShader.replace("void main() {", FOLD + "\nvoid main() {").replace("#include <project_vertex>", `#include <project_vertex>
        vec4 laid = vec4(transformed, 1.);
        #ifdef USE_INSTANCING
          laid = instanceMatrix * laid;
        #endif
        laid = modelMatrix * laid;
        #if !defined(FLAT_SHADED) && (defined(STANDARD) || defined(PHYSICAL))
          float tilt = foldAngle(laid.xyz); vec3 outward = inverseTransformDirection(vNormal, viewMatrix);
          vNormal = normalize((viewMatrix * vec4(outward.x * cos(tilt) - outward.y * sin(tilt), outward.x * sin(tilt) + outward.y * cos(tilt), outward.z, 0.)).xyz);
        #endif
        mvPosition = viewMatrix * vec4(fold(laid.xyz), 1.); gl_Position = projectionMatrix * mvPosition;`);
    };
  }
  scene.traverse(o => { if (o.material) { [o.material].flat().forEach(roll); o.frustumCulled = false; } }); [...LOOKS, red].forEach(roll);

  // The lens: takes the finished picture and lets bright things glow a little.
  const lens = new THREE.ShaderMaterial({ uniforms: { uFrame: { value: null }, uSize: { value: new THREE.Vector2() } }, depthTest: false, depthWrite: false,
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }", fragmentShader: `
    varying vec2 vUv; uniform sampler2D uFrame; uniform vec2 uSize;
    void main() {
      vec3 glow = vec3(0.);
      for (int l = 2; l < 7; l++) { vec2 s = exp2(float(l)) / uSize * .7; for (int k = 0; k < 4; k++) { vec3 b = textureLod(uFrame, vUv + s * vec2(k < 2 ? -1. : 1., k == 0 || k == 2 ? -1. : 1.), float(l)).rgb; glow += b * b; } }
      gl_FragColor = vec4(textureLod(uFrame, vUv, 0.).rgb + glow * .045, 1.);
    }` });
  const finish = new THREE.Scene(); finish.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), lens)); finish.children[0].frustumCulled = false;
  function show() {
    renderer.render(scene, camera);
    const size = renderer.getDrawingBufferSize(lens.uniforms.uSize.value), old = lens.uniforms.uFrame.value;
    if (old?.image.width !== size.x || old.image.height !== size.y) { old?.dispose(); const f = lens.uniforms.uFrame.value = new THREE.FramebufferTexture(size.x, size.y); f.generateMipmaps = true; f.minFilter = THREE.LinearMipmapLinearFilter; f.magFilter = THREE.LinearFilter; }
    renderer.copyFramebufferToTexture(lens.uniforms.uFrame.value);
    renderer.render(finish, camera);
  }

  let lean = 0, lastX = race.x, crashes = 0, clock = 0;
  // waiting: true on the start screen, where the camera stands beside the parked car
  function draw(dt, waiting = false, layer = -1) {                // layer: how far the last word has come through the circuit
    const d = race.distance, x = laneX(race.x), pace = race.speed / GEARS[5];
    clock += dt;
    shared.uT.value = calm ? 0 : clock; shared.uD.value = d; shared.uPace.value = pace; shared.uShift.value = race.x - 1;
    const n = Math.floor((d - 20) / ROUND); laps.forEach((g, i) => g.position.z = d - (n + i) * ROUND);
    const going = layer >= 0 && layer < 7.2; shared.uFrom.value = d; shared.uFront.value = layer < 0 ? -1 : layer * 24; shared.uFade.value += going ? 1 - shared.uFade.value : -shared.uFade.value * Math.min(1, dt * .9);
    line.position.z = -(race.lap * LAP - d); line.visible = line.position.z > -165;
    if (dt) { lean += ((race.x - lastX) / dt * .16 - lean) * Math.min(1, dt * 12); lastX = race.x; }
    if (race.crashes > crashes) { crashes = race.crashes; if (!calm) burst(x); }
    fly(dt);
    me.position.x = x; me.rotation.set(0, -lean, 0);
    under.position.x = x; under.rotation.y = me.rotation.y;
    me.visible = race.time > race.safeUntil || calm || Math.floor(race.time * 9) % 2 === 0;   // blinks while it can't be hit again

    const alive = new Set();
    for (const c of race.traffic) {
      alive.add(c.id);
      let m = shown.get(c.id);
      if (!m) { m = pool[c.look].pop() ?? car(LOOKS[c.look]); m.visible = true; m.rotation.set(0, 0, 0); m.look = c.look; shown.set(c.id, m); }
      const t = c.hit ? race.time - c.hit : 0, away = c.lane === 2 || (c.lane === 1 && race.x <= 1) ? 1 : -1;   // a car that was hit flies off the chip
      m.position.set(laneX(c.lane) + away * t * 11, Math.max(0, t * 9 - t * t * 8), -(c.at - d) - t * 16);
      m.rotation.set(t * 3, t * 4 * away, t * 5);
    }
    for (const [id, m] of shown) if (!alive.has(id)) { m.visible = false; pool[m.look].push(m); shown.delete(id); }

    shared.uBend.value.set(calm || waiting ? 0 : .0013 * Math.sin(d * .0115), calm || waiting ? 0 : .0007 * Math.sin(d * .019));
    if (waiting) { camera.position.set(4.6, 1.9, 6.6); camera.lookAt(.7, 1.75, -8); } else { camera.position.set(x * .55, 4.3, 9); camera.lookAt(x * .62, .75, -13); }
    dome.position.copy(camera.position);
    show();
    slowDown(dt);
  }
  function slowDown(dt) {                                        // too slow for this computer (or its battery)? Draw fewer pixels.
    if (!dt || ++since <= 90) return;
    late += (dt - late) * .04;
    if (late > 1 / 34 && sharp > .6) { sharp = Math.max(.6, sharp * .85); renderer.setPixelRatio(sharp); late = 1 / 60; since = 0; }
  }
  new ResizeObserver(() => { const { clientWidth: w, clientHeight: h } = box; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); draw(0, !race.time); }).observe(box);
  function setRun(values) {                                      // values[0]: the input bits, values[1] to [6]: the layers
    for (let k = 0; k < 6; k++) {
      const layer = values[k + 1], w = Math.sqrt(8000 / layer.length);          // a layer has 8,000 tiles: one for each gate here, a block of 2 by 2 in the smaller digit circuit
      for (let i = 0; i < 8000; i++) gates.image.data[k * 8000 + i] = layer[Math.floor(Math.floor(i / 160) / w) * 160 / w + Math.floor(i % 160 / w)] ? 255 : 0;
    }
    gates.needsUpdate = true;
  }
  return { draw, setRun };
}
