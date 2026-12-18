// The 3D view of a gate circuit: inputs on the left, one sheet of gates per layer, the groups that vote on the right.
// inputs.pads: positions of the squares to draw. inputs.at(i): position of input bit i. inputs.color(bits, pad): its colour.
function createNetwork3D(THREE, OrbitControls, box, { layers, groupSize, names, inputs, cols = 40, step = .25, labelSize = 1.7, side = -.85, look = {} }) {
  // look: colours and font. lit signals go from gold through mid to end as they cross the layers; by default all three are the same.
  const { back = "#0a3327", name: nameColor = "#a9c4b4", win: winColor = "#ff5b3a", font: face = "Saira", gap = 1.6, spread = 1 } = look;      // spread: above 1 pulls the layers apart to fill a wide panel
  const DEPTH = layers.length, GROUPS = names.length;
  // Layout: the last layer is one band per group, the first at the top. Every gate's A input is used exactly once (except in layer 0),
  // so placing each gate behind the one it feeds makes all A wires straight; B wires cross between bands.
  const bandRows = groupSize / cols, pitch = (bandRows + 1.8) * step, middle = (GROUPS - 1) / 2;
  const X = k => (11 + k * 6.6) * spread, n = layers[0].g.length;
  const place = Array(DEPTH);
  place[DEPTH - 1] = Array.from({ length: n }, (_, i) => {
    const j = i % groupSize;
    return [(middle - Math.floor(i / groupSize)) * pitch - (Math.floor(j / cols) - (bandRows - 1) / 2) * step, (j % cols - (cols - 1) / 2) * step];
  });
  for (let k = DEPTH - 1; k > 0; k--) {
    place[k - 1] = [];
    layers[k].a.forEach((src, i) => place[k - 1][src] = place[k][i]);
  }
  const gateAt = (k, i) => k < 0 ? inputs.at(i) : [X(k), ...place[k][i]];

  const wires = [], gates = [];
  layers.forEach(({ g, a, b, use }, k) => g.forEach((gate, i) => {
    if (use[i] & 1) gates.push({ k, i, big: gate === 3 || gate === 5 ? 0 : 1 });
    if (use[i] & 2) wires.push({ k, i, src: a[i] });
    if (use[i] & 4) wires.push({ k, i, src: b[i] });
  }));

  const css = name => new THREE.Vector3(...(look[name] ?? getComputedStyle(document.documentElement).getPropertyValue("--" + name)).trim().match(/\w\w/g).map(h => parseInt(h, 16) / 255));
  const uniforms = { T: { value: 0 }, win: { value: -1 }, scale: { value: 1 }, size: { value: step * 4 }, faint: { value: Math.max(.2, Math.min(1, 12000 / wires.length)) }, trace: { value: css("trace") }, gold: { value: css("gold") }, hot: { value: css("hot") }, mid: { value: css(look.mid ? "mid" : "gold") }, end: { value: css(look.end ? "end" : "gold") } };
  const material = (vertexShader, fragmentShader, blending = THREE.NormalBlending) => new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, depthTest: false, blending,
    vertexShader: "uniform float T, win, scale, size;\n" + vertexShader, fragmentShader: `uniform float T, faint; uniform vec3 trace, gold, mid, end, hot;
    vec3 live(float k) { k /= ${DEPTH.toFixed(1)}; return k < .5 ? mix(gold, mid, k * 2.) : mix(mid, end, k * 2. - 1.); }\n` + fragmentShader });
  const geometry = attributes => {
    const geo = new THREE.BufferGeometry();
    for (const [name, size, data] of attributes) geo.setAttribute(name, new THREE.BufferAttribute(new Float32Array(data), size));
    return geo;
  };

  const lines = new THREE.LineSegments(geometry([
    ["position", 3, wires.flatMap(w => [...gateAt(w.k - 1, w.src), ...gateAt(w.k, w.i)])],
    ["stage", 1, wires.flatMap(w => [w.k, w.k])], ["end", 1, wires.flatMap(() => [0, 1])], ["on", 1, wires.flatMap(() => [0, 0])],
  ]), material(`
    attribute float stage, end, on; varying float vEnd, vHead, vOn, vAt;
    void main() { vEnd = end; vHead = T - stage; vOn = on; vAt = stage + end; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `
    varying float vEnd, vHead, vOn, vAt;
    void main() { float lit = vOn * step(vEnd, vHead); gl_FragColor = vec4(mix(trace, live(vAt), lit), mix(.1, .2, lit) * faint); }`));

  const dots = new THREE.Points(geometry([
    ["position", 3, gates.flatMap(d => gateAt(d.k, d.i))], ["arrive", 1, gates.map(d => d.k + 1)], ["big", 1, gates.map(d => d.big)],
    ["band", 1, gates.map(d => d.k === DEPTH - 1 ? Math.floor(d.i / groupSize) : -9)], ["on", 1, gates.map(() => 0)],
  ]), material(`
    attribute float arrive, big, band, on; varying float lit, flash, vAt;
    void main() {
      vAt = arrive;
      float age = T - arrive;
      lit = on * step(0., age);
      flash = lit * max(exp(-4. * age), band == win ? .8 : 0.);
      vec4 p = modelViewMatrix * vec4(position, 1.);
      gl_Position = projectionMatrix * p;
      gl_PointSize = max(1.5, (big > .5 ? .3 : .15) * size * (1. + .5 * lit + flash) * scale / -p.z);
    }`, `
    varying float lit, flash, vAt;
    void main() {
      float r = length(gl_PointCoord - .5) * 2.;
      vec3 c = mix(mix(trace * 1.25, live(vAt), lit), hot, min(1., flash));
      gl_FragColor = vec4(c, smoothstep(1., .55, r) * mix(.75, 1., lit));
    }`));

  const pulses = new THREE.Points(geometry([
    ["position", 3, wires.flatMap(w => gateAt(w.k - 1, w.src))], ["target", 3, wires.flatMap(w => gateAt(w.k, w.i))],
    ["stage", 1, wires.map(w => w.k)], ["delay", 1, wires.map(() => Math.random())], ["on", 1, wires.map(() => 0)],
  ]), material(`
    attribute vec3 target; attribute float stage, delay, on; varying float vAt;
    void main() {
      float p = (T - stage - delay * .35) / .65; vAt = stage + clamp(p, 0., 1.);
      vec4 m = modelViewMatrix * vec4(mix(position, target, clamp(p, 0., 1.)), 1.);
      gl_Position = on > .5 && p > 0. && p < 1. ? projectionMatrix * m : vec4(2., 2., 2., 1.);
      gl_PointSize = .75 * size * scale / -m.z;
    }`, `
    varying float vAt;
    void main() {
      float r = length(gl_PointCoord - .5) * 2.;
      float core = exp(-r * r * 26.), halo = exp(-r * r * 5.) * max(0., 1. - r);
      gl_FragColor = vec4(hot * core * .9 + live(vAt) * halo * .5, 1.);
    }`, THREE.AdditiveBlending));

  const pads = new THREE.InstancedMesh(new THREE.PlaneGeometry(inputs.size, inputs.size).rotateY(-Math.PI / 2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }), inputs.pads.length);
  inputs.pads.forEach((at, i) => pads.setMatrixAt(i, new THREE.Matrix4().setPosition(...at)));
  const colors = new Map(), color = hex => colors.get(hex) ?? colors.set(hex, new THREE.Color(hex)).get(hex);

  const labels = names.map((name, d) => {
    const c = document.createElement("canvas"), g = c.getContext("2d"), font = `600 100px ${face}, system-ui, sans-serif`;
    g.font = font; c.width = Math.max(128, Math.ceil(g.measureText(name).width) + 24); c.height = 128;
    g.font = font; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#fff";
    g.fillText(name, c.width / 2, 70);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
    const wide = labelSize * c.width / 128;
    sprite.center.x = 64 / c.width;                          // long names grow to the right
    sprite.position.set(X(DEPTH - 1) + gap, (middle - d) * pitch, cols * step / 2);
    sprite.scale.set(wide, labelSize, 1);
    return sprite;
  });
  const dim = new THREE.Color(nameColor), led = new THREE.Color(winColor);

  const scene = new THREE.Scene().add(pads, lines, dots, pulses, ...labels);
  for (const o of [pads, lines, dots, pulses]) o.frustumCulled = false;
  const camera = new THREE.PerspectiveCamera(24, 1, 1, 400);
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setClearColor(back);
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  box.prepend(renderer.domElement);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enablePan = false;
  controls.target.set((X(DEPTH - 1) + 1) / 2, 0, 0);
  camera.position.copy(controls.target).add(new THREE.Vector3(box.clientWidth < box.clientHeight ? -1.3 : side, .22, 1));
  const paintFrame = () => renderer.render(scene, camera);
  controls.addEventListener("change", paintFrame);

  function resize() {                                        // back the camera off until the whole circuit fits
    const { clientWidth: w, clientHeight: h } = box;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    uniforms.scale.value = h * renderer.getPixelRatio() / (2 * Math.tan(camera.fov * Math.PI / 360));
    const away = camera.position.clone().sub(controls.target).normalize(), top = GROUPS / 2 * pitch, wide = cols * step / 2, [, y0, z0] = inputs.pads[0], half = inputs.size / 2;
    const corners = [-1, 1].flatMap(y => [-1, 1].flatMap(z => [[0, y * (Math.abs(y0) + half), z * (Math.abs(z0) + half)], [X(0), y * top, z * wide], [X(DEPTH - 1) + 2.6, y * top, z * wide]]));
    for (let d = 20; d < 300; d += 1) {
      camera.position.copy(controls.target).addScaledVector(away, d);
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
      const inside = c => { const p = new THREE.Vector3(...c).project(camera); return Math.abs(p.x) < .96 && Math.abs(p.y) < .94; };
      const named = s => s.position.clone().project(camera).x + (1 - s.center.x) * s.scale.x / (camera.position.distanceTo(s.position) * Math.tan(camera.fov * Math.PI / 360) * camera.aspect) < 1;
      if (corners.every(inside) && labels.every(named)) break;
    }
    controls.update();
    paintFrame();
  }

  const view = {
    setInputs(bits) {
      inputs.pads.forEach((_, i) => pads.setColorAt(i, color(inputs.color(bits, i))));
      pads.instanceColor.needsUpdate = true;
    },
    setRun(values) {
      const on = object => { const at = object.geometry.attributes.on; at.needsUpdate = true; return at.array; };
      const l = on(lines), p = on(pulses), d = on(dots);
      wires.forEach((w, i) => l[2 * i] = l[2 * i + 1] = p[i] = values[w.k][w.src]);
      gates.forEach((g, i) => d[i] = values[g.k + 1][g.i]);
    },
    draw(t, winner) {
      uniforms.T.value = t;
      uniforms.win.value = winner;
      labels.forEach((s, d) => s.material.color.copy(d === winner ? led : dim));
      paintFrame();
    },
  };
  new ResizeObserver(resize).observe(box);
  resize();
  return view;
}
