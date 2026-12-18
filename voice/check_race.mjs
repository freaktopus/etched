// The rules, without graphics: is every race winnable by voice?  node check_race.mjs
import { createRequire } from "module";
const { createRace, GEARS } = createRequire(import.meta.url)("./race.js");
const assert = (ok, what) => { if (!ok) { console.log("FAIL", what); process.exit(1); } };
const dice = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;

// limits
const r = createRace(dice(1));
assert(r.command("left") === "moved left" && r.lane === 0 && r.command("left") === "already in the left lane" && r.lane === 0, "left edge");
for (let i = 0; i < 4; i++) r.command("right");
assert(r.lane === 2, "right edge");
for (let i = 0; i < 9; i++) r.command("faster");
assert(r.gear === 5, "top speed");
for (let i = 0; i < 9; i++) r.command("slower");
assert(r.gear === 1 && r.command("nothing") === "ignored" && r.gear === 1 && r.lane === 2, "slowest, and nothing does nothing");

// a careful player whose every command arrives 1.3 s late, 30 tracks of 4 minutes at each speed
for (let gear = 1; gear < GEARS.length; gear++) {
  let crashes = 0, laps = 0;
  for (let seed = 1; seed <= 30; seed++) {
    const race = createRace(dice(seed * 7919)); race.gear = gear; race.speed = GEARS[gear];
    let due = null;
    for (let t = 0; t < 240; t += 1 / 60) {
      const next = race.traffic.filter(c => !c.hit && c.at > race.distance - 4.4).sort((a, b) => a.at - b.at)[0];
      if (!due && next && next.free !== race.lane) due = { word: next.free < race.lane ? "left" : "right", t: t + 1.3 };
      if (due && t >= due.t) { race.command(due.word); due = null; }
      const event = race.update(1 / 60);
      if (event === "crash") { crashes++; race.gear = gear; }
      laps += event === "lap";
      assert(race.lane >= 0 && race.lane < 3 && race.traffic.length < 14, "lanes and traffic stay in range");
    }
  }
  console.log(`speed ${gear}: ${crashes} crashes in 2 hours, ${laps} laps`);
  assert(crashes === 0, "a careful player must never be forced to crash");
}
// nobody steering: must crash, and a crash must slow the car to speed 1
const lazy = createRace(dice(5)); lazy.gear = 4; let seen = false;
for (let i = 0; i < 60 * 60 && !seen; i++) if (lazy.update(1 / 60) === "crash") { seen = true; assert(lazy.gear === 1 && lazy.speed < GEARS[1], "a crash slows the car"); }
assert(seen, "driving straight must hit something");
console.log("race rules ok");
