// The race. createRace holds the rules and knows nothing about graphics; createRaceView draws it with Three.js.
const LAP = 1000, AHEAD = 170, CAR = 4.3;                     // metres
const GEARS = [0, 9, 13, 18, 24, 30], TRAFFIC = 5;            // metres per second

function createRace(random = Math.random) {
  const race = { lane: 1, x: 1, gear: 2, speed: GEARS[2], distance: 0, time: 0, lap: 1, lapStart: 0, crashes: 0, safeUntil: 0, traffic: [] };
  let nextRow = 80, free = 1, id = 0;
  // Returns what happened, or why nothing did.
  race.command = move => {
    const { lane, gear } = race;
    if (move === "left") { race.lane = Math.max(0, lane - 1); return lane ? "moved left" : "already in the left lane"; }
    if (move === "right") { race.lane = Math.min(2, lane + 1); return lane < 2 ? "moved right" : "already in the right lane"; }
    if (move === "faster") { race.gear = Math.min(5, gear + 1); return gear < 5 ? "faster" : "already at top speed"; }
    if (move === "slower") { race.gear = Math.max(1, gear - 1); return gear > 1 ? "slower" : "already at the slowest speed"; }
    return "ignored";
  };
  // Moves everything on by dt seconds. Returns "crash", "lap" or nothing.
  race.update = dt => {
    race.time += dt;
    race.speed += (GEARS[race.gear] - race.speed) * Math.min(1, dt * 2.2);
    race.distance += race.speed * dt;
    const turn = race.lane - race.x;
    race.x += Math.sign(turn) * Math.min(Math.abs(turn), dt / .4);
    nextRow += TRAFFIC * dt;
    for (const car of race.traffic) car.at += TRAFFIC * dt;
    while (nextRow < race.distance + AHEAD) {                  // a row of one or two cars; the free lane is never more than one lane from the last free one
      const choices = [free - 1, free, free + 1].filter(l => l >= 0 && l < 3);
      free = choices[Math.floor(random() * choices.length)];
      const others = [0, 1, 2].filter(l => l !== free), alone = random() < .3 ? others[Math.floor(random() * 2)] : -1;
      for (const lane of others) if (alone < 0 || lane === alone) race.traffic.push({ id: id++, lane, at: nextRow + random() * 3, free, look: Math.floor(random() * 4) });
      nextRow += 52 + random() * 16;
    }
    race.traffic = race.traffic.filter(car => car.at > race.distance - 25);
    const hit = race.time > race.safeUntil && race.traffic.find(car => !car.hit && Math.abs(car.at - race.distance) < CAR && Math.abs(car.lane - race.x) < .55);
    if (hit) {
      hit.hit = race.time; race.crashes++; race.gear = 1; race.speed = 4; race.safeUntil = race.time + 2;
      return "crash";
    }
    if (race.distance >= race.lap * LAP) { race.lastLap = race.time - race.lapStart; race.lapStart = race.time; race.lap++; return "lap"; }
  };
  return race;
}

// The track is a circuit board: gold-edged road, chips and capacitors beside it.
function createRaceView(THREE, box, race, calm) {
  const LANE = 3.2, WIDE = 3 * LANE + 1.4, laneX = lane => (lane - 1) * LANE;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(52, 1, .5, 260);
  const canvas = (w, h, paint) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }); paint(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const horizon = "#14513d";
  scene.background = canvas(4, 256, (g, w, h) => { const s = g.createLinearGradient(0, 0, 0, h); s.addColorStop(0, "#04130d"); s.addColorStop(.52, horizon); s.addColorStop(1, horizon); g.fillStyle = s; g.fillRect(0, 0, w, h); });
  scene.fog = new THREE.Fog(horizon, 70, 165);
  scene.add(new THREE.HemisphereLight("#dff5e6", "#0a3327", 1.5));
  const sun = new THREE.DirectionalLight("#fff1d0", 2.6);
  sun.position.set(-14, 24, 10); sun.target.position.set(0, 0, -22); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 40, bottom: -30, near: 1, far: 90 });
  scene.add(sun, sun.target);

  const mat = (color, more) => new THREE.MeshStandardMaterial({ color, roughness: .55, ...more });
  const mesh = (geometry, material, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geometry, material); m.position.set(x, y, z); m.castShadow = true; return m; };
  const boxOf = (w, h, d, material, x, y, z) => mesh(new THREE.BoxGeometry(w, h, d), material, x, y, z);

  // ground: a board covered in traces that bend at 45 degrees
  const board = canvas(1024, 1024, (g, w) => {
    g.fillStyle = "#0a3327"; g.fillRect(0, 0, w, w);
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 70; i++) {
      let x = Math.round(rnd() * 32) * 32, y = Math.round(rnd() * 32) * 32, way = Math.floor(rnd() * 4) * 2;
      const path = [[x, y]];
      for (let s = 0; s < 5; s++) { const len = 32 * (1 + Math.floor(rnd() * 5)), a = way * Math.PI / 4; x += Math.round(Math.cos(a)) * len; y += Math.round(Math.sin(a)) * len; path.push([x, y]); way += rnd() < .5 ? 1 : -1; }
      for (const ox of [-w, 0, w]) for (const oy of [-w, 0, w]) {           // repeated so the edges meet
        g.strokeStyle = "#1f6650"; g.lineWidth = 7; g.lineJoin = "round"; g.beginPath(); path.forEach(([px, py], k) => g[k ? "lineTo" : "moveTo"](px + ox, py + oy)); g.stroke();
        for (const [px, py] of [path[0], path.at(-1)]) { g.fillStyle = "#c9973c"; g.beginPath(); g.arc(px + ox, py + oy, 11, 0, 7); g.fill(); g.fillStyle = "#072419"; g.beginPath(); g.arc(px + ox, py + oy, 4.5, 0, 7); g.fill(); }
      }
    }
  });
  board.wrapS = board.wrapT = THREE.RepeatWrapping; board.repeat.set(5, 6);
  const road = canvas(512, 256, (g, w, h) => {
    const m = w / WIDE;
    g.fillStyle = "#0b1d17"; g.fillRect(0, 0, w, h);
    g.fillStyle = "#e7b04b"; g.fillRect(.18 * m, 0, .26 * m, h); g.fillRect(w - .44 * m, 0, .26 * m, h);
    g.fillStyle = "#f1f4ea"; for (const x of [-.5, .5]) g.fillRect(w / 2 + x * LANE * m - .08 * m, 0, .16 * m, h * .42);
  });
  road.wrapT = THREE.RepeatWrapping; road.repeat.set(1, 30);
  const flat = (w, d, map, y) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map, roughness: .9 })); p.position.set(0, y, -d / 2 + 30); p.receiveShadow = true; scene.add(p); return p; };
  flat(200, 240, board, 0); flat(WIDE, 240, road, .03);       // one board tile is 40 m, one road tile is 8 m

  // parts beside the road
  const black = mat("#1b1917"), silver = mat("#c9ced0", { metalness: .7, roughness: .35 }), leg = new THREE.BoxGeometry(.5, .12, .22);
  const label = text => canvas(256, 128, (g, w, h) => { g.fillStyle = "#1b1917"; g.fillRect(0, 0, w, h); g.fillStyle = "#d8ddd2"; g.font = "600 62px Saira, system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, w / 2, h / 2 + 4); g.beginPath(); g.arc(22, h - 22, 8, 0, 7); g.fill(); });
  const PARTS = [
    i => { const g = new THREE.Group(); g.add(boxOf(4.4, 1, 2.6, black, 0, .75, 0));
      const top = mesh(new THREE.PlaneGeometry(4, 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: label(["NAND", "XOR", "AND", "NOR", "XNOR", "OR"][i % 6]), roughness: .8 }), 0, 1.26, 0); top.castShadow = false; g.add(top);
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) g.add(mesh(leg, silver, s * 2.4, .3, -.95 + k * .63)); return g; },
    () => { const g = new THREE.Group(); g.add(mesh(new THREE.CylinderGeometry(1, 1, 2.7, 24), mat("#27406b"), 0, 1.4, 0), mesh(new THREE.CylinderGeometry(.86, .86, .08, 24), silver, 0, 2.78, 0), boxOf(.5, 2.5, .1, mat("#c6d2de"), 0, 1.4, .98)); return g; },
    () => { const g = new THREE.Group(), bar = (r, l, c, x) => { const m = mesh(new THREE.CylinderGeometry(r, r, l, 18).rotateZ(Math.PI / 2), mat(c), x, .95, 0); g.add(m); }; bar(.5, 2.6, "#d9bd8b", 0); bar(.08, 4.6, "#c9ced0", 0); [["#8a3b1c", -.8], ["#1b1917", -.35], ["#d9480f", .1], ["#e7b04b", .85]].forEach(([c, x]) => bar(.52, .2, c, x)); return g; },
    i => { const g = new THREE.Group(), c = i % 2 ? "#ff5b3a" : "#7be08a", m = mat(c, { emissive: c, emissiveIntensity: .75, roughness: .25 }); g.add(mesh(new THREE.CylinderGeometry(.6, .6, 1.1, 20), m, 0, .9, 0), mesh(new THREE.SphereGeometry(.6, 20, 12, 0, 7, 0, Math.PI / 2), m, 0, 1.45, 0), mesh(new THREE.CylinderGeometry(.74, .74, .16, 20), m, 0, .4, 0)); return g; },
  ];
  const ROUND = 180, parts = [];
  for (let i = 0; i < 30; i++) {
    const part = PARTS[[0, 1, 0, 2, 3][i % 5]](i), side = i % 2 ? 1 : -1;
    part.position.x = side * (WIDE / 2 + 3.4 + (i * 7 % 5) * 1.9);
    part.rotation.y = i % 5 === 3 ? Math.PI / 2 * (i % 2) : 0;
    parts.push({ part, at: i * ROUND / 30 }); scene.add(part);
  }

  // cars: a side outline pulled out to the width of the car, nose towards -z
  const outline = (points, width, bevel) => { const s = new THREE.Shape(points.map(p => new THREE.Vector2(...p))); const g = new THREE.ExtrudeGeometry(s, { depth: width - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3 }); return g.translate(0, 0, -(width - 2 * bevel) / 2).rotateY(Math.PI / 2); };
  const body = outline([[-2, .42], [-2.02, .86], [-1.75, 1.0], [.75, .96], [1.75, .78], [2, .58], [1.98, .42]], 1.86, .1);
  const glass = outline([[-1.62, 1], [-1.2, 1.46], [0, 1.46], [.72, 1]], 1.52, .06), roof = outline([[-1.24, 1.47], [-1.16, 1.55], [-.04, 1.55], [.06, 1.47]], 1.46, .04);
  const tyre = new THREE.CylinderGeometry(.38, .38, .3, 20).rotateZ(Math.PI / 2), hub = new THREE.CylinderGeometry(.2, .2, .32, 12).rotateZ(Math.PI / 2), rubber = mat("#14110f", { roughness: .9 }), window_ = mat("#0d1f1b", { roughness: .15 });
  const tail = mat("#ff3b1e", { emissive: "#ff3b1e", emissiveIntensity: 1.1 });
  function car(color, stripe) {
    const g = new THREE.Group(), paint = mat(color, { roughness: .32, metalness: .1 });
    g.add(mesh(body, paint), mesh(glass, window_), mesh(roof, paint), boxOf(1.7, .1, .1, rubber, 0, .5, 2.08), boxOf(1.66, .26, .06, rubber, 0, .84, 2.08));
    for (const s of [-1, 1]) { g.add(boxOf(.4, .14, .08, tail, s * .58, .84, 2.12)); for (const z of [-1.25, 1.25]) g.add(mesh(tyre, rubber, s * .86, .38, z), mesh(hub, silver, s * .87, .38, z)); }
    if (stripe) { const white = mat("#f1f4ea"); g.add(boxOf(.34, .03, 1.1, white, 0, 1.6, .6), boxOf(1.5, .07, .34, paint, 0, 1.42, 1.82), boxOf(.08, .4, .08, rubber, -.6, 1.2, 1.82), boxOf(.08, .4, .08, rubber, .6, 1.2, 1.82)); }
    scene.add(g);
    return g;
  }
  const me = car("#ff5b3a", true), LOOKS = ["#e7b04b", "#e6ebe0", "#4b8fc9", "#8fbf6a"], pool = LOOKS.map(() => []), shown = new Map();
  const line = mesh(new THREE.PlaneGeometry(WIDE - .9, 2.4).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: canvas(512, 64, (g, w, h) => { for (let x = 0; x < 16; x++) for (let y = 0; y < 2; y++) { g.fillStyle = (x + y) % 2 ? "#f1f4ea" : "#0b1d17"; g.fillRect(x * 32, y * 32, 32, 32); } }) }), 0, .05, 0);
  line.castShadow = false; line.receiveShadow = true; scene.add(line);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(1.5, devicePixelRatio)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  box.prepend(renderer.domElement);
  let lean = 0, lastX = race.x, shake = 0, crashes = 0;

  function draw(dt) {
    const d = race.distance, x = laneX(race.x);
    board.offset.y = d / 40 % 1; road.offset.y = d / 8 % 1;
    for (const { part, at } of parts) part.position.z = 14 - ((at - d) % ROUND + ROUND) % ROUND;
    line.position.z = -(race.lap * LAP - d); line.visible = line.position.z > -170;
    if (dt) { lean += ((race.x - lastX) / dt * .16 - lean) * Math.min(1, dt * 12); lastX = race.x; }
    if (race.crashes > crashes) { crashes = race.crashes; shake = calm ? 0 : 1; }
    shake = Math.max(0, shake - dt * 2.2);
    me.position.x = x; me.rotation.set(0, -lean + Math.sin(shake * 9) * shake * .35, -lean * .35);
    me.visible = race.time > race.safeUntil || calm || Math.floor(race.time * 9) % 2 === 0;   // blinks while it can't be hit again

    const alive = new Set();
    for (const c of race.traffic) {
      alive.add(c.id);
      let m = shown.get(c.id);
      if (!m) { m = pool[c.look].pop() ?? car(LOOKS[c.look]); m.visible = true; m.rotation.set(0, 0, 0); m.look = c.look; shown.set(c.id, m); }
      const t = c.hit ? race.time - c.hit : 0, away = c.lane === 2 || (c.lane === 1 && race.x <= 1) ? 1 : -1;   // a car that was hit flies off the board
      m.position.set(laneX(c.lane) + away * t * 11, Math.max(0, t * 9 - t * t * 8), -(c.at - d) - t * 16);
      m.rotation.set(t * 3, t * 4 * away, t * 5);
    }
    for (const [id, m] of shown) if (!alive.has(id)) { m.visible = false; pool[m.look].push(m); shown.delete(id); }

    const pace = race.speed / GEARS[5];
    camera.position.set(x * .55 + Math.sin(shake * 40) * shake * .3, 4.5 + Math.cos(shake * 33) * shake * .2, 9.2 + pace * .8);
    camera.lookAt(x * .62, .2, -13);
    const fov = 46 + (calm ? 0 : pace * 14);
    if (Math.abs(fov - camera.fov) > .05) { camera.fov = fov; camera.updateProjectionMatrix(); }
    renderer.render(scene, camera);
  }
  new ResizeObserver(() => { const { clientWidth: w, clientHeight: h } = box; if (!w || !h) return; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); draw(0); }).observe(box);
  return { draw };
}

if (typeof module !== "undefined") module.exports = { createRace, GEARS, LAP };
