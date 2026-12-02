// Tests src/bridge.ts against tools/mock_bridge.py, outside the BUSY Bar: every request the app makes, and what
// it makes of the answers, the failures included.
//
//   <node 24> tools/test_bridge.mjs
//
// Node 24 runs the TypeScript sources as they are. BUSY Bar Emulator has its own Node:
//   "$HOME/Applications/BUSY Bar Emulator.app/Contents/Resources/node/bin/node" tools/test_bridge.mjs
//
// It starts the mock on a port of its own (8795), three times: answers that carry their length, answers that end
// when the line closes, and answers in chunks. Nothing but this computer is contacted.
//
// What this does NOT test: the BUSY Bar's own fetch. Node's fetch stands in for it here.
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanAddress, connect, discover, pair } from "../src/bridge.ts";
import { FALLBACK, bandXpm, colorOf, sceneColors, swatchesXpm } from "../src/colors.ts";
import { createBookMaker, failureOf, firstRoom, keepOnly, scenesOf } from "../src/home.ts";
import { demoHome } from "../src/demo.ts";
import { createScanner } from "../src/scan.ts";
import { OFF_X, createScreen } from "../src/screen.ts";
import { intentOf, wrap } from "../src/input.ts";
import { badAddress, bridgeProblem, noBridgeFound, searchProblem, webPage } from "../src/problems.ts";
import { everyHelpLine } from "../src/help.ts";
import { existsSync, readFileSync } from "node:fs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = 8795;
const ADDRESS = `127.0.0.1:${PORT}`;
const MOCK = `http://${ADDRESS}/mock`;

// A BUSY Bar does not follow a redirect: the app gets the 301 itself. Node would follow it, so it is told not to.
const nodeFetch = globalThis.fetch;
globalThis.fetch = (url, init) => nodeFetch(url, { ...init, redirect: "manual" });

let passed = 0;
let failed = 0;

function check(what, ok, got) {
  if (ok) {
    passed += 1;
  } else {
    failed += 1;
    console.log(`  FAILED  ${what}${got === undefined ? "" : `: got ${JSON.stringify(got)}`}`);
  }
}

async function trouble(run) {
  try {
    await run();
    return "none";
  } catch (err) {
    return failureOf(err).trouble;
  }
}

const mock = (path) => nodeFetch(`${MOCK}/${path}`).then((res) => res.text());
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function startMock(style, extra = []) {
  const child = spawn("python3", [join(HERE, "mock_bridge.py"), "--port", String(PORT), "--style", style, ...extra], { stdio: "ignore" });
  for (let tries = 0; tries < 50; tries += 1) {
    try {
      await mock("state");
      return child;
    } catch {
      await wait(100);
    }
  }
  child.kill();
  throw new Error("the mock did not start");
}

function scannerTests() {
  const text = JSON.stringify({
    a1: { name: 'He said "hi" {not a brace}', type: "Room", lights: ["1", "2"], state: { all_on: false, any_on: true }, action: { on: true, bri: 77, xy: [0.1, 0.2] } },
    b2: { name: "CafE9", deep: { deeper: { name: "}}}" } }, list: [{ name: "{" }], type: "Zone", state: { any_on: false } },
    c3: {},
    d4: { name: "a } b \\", type: "Room" },
  }).replace("CafE9", "Caf\\u00e9"); // a letter written as JSON's escape
  // Cut into pieces of every size: a piece may end anywhere, in a text, a key or a number.
  for (let size = 1; size <= text.length; size += 1) {
    const seen = [];
    const scanner = createScanner((key, value) => seen.push([key, value]));
    for (let at = 0; at < text.length; at += size) scanner.feed(text.slice(at, at + size));
    const ok =
      scanner.complete() &&
      seen.length === 4 &&
      seen[0][0] === "a1" &&
      seen[0][1].name === 'He said "hi" {not a brace}' &&
      seen[0][1].state.any_on === true &&
      seen[0][1].action.bri === 77 &&
      seen[1][1].name === "Caf\u00e9" &&
      seen[1][1].deep.deeper.name === "}}}" &&
      seen[1][1].type === "Zone" &&
      Object.keys(seen[2][1]).length === 0 &&
      seen[3][0] === "d4" &&
      seen[3][1].name === "a } b \\";
    if (!ok) {
      check(`scanner, pieces of ${size}`, false, seen);
      return;
    }
  }
  check("scanner, pieces of every size", true);
  const empty = createScanner(() => check("scanner, empty list has no entry", false));
  empty.feed(" {} ");
  check("scanner, empty list is complete", empty.complete());
  const flat = createScanner(() => undefined);
  flat.feed('{"a": 5, "b": {"x": 1}}');
  check("scanner, a list whose values are not objects is not complete", !flat.complete());
  // A very long entry with a brace in a name: counting braces alone would never find its end.
  const long = { z: { name: "{", lights: Array.from({ length: 2500 }, (_, i) => String(i)) }, y: { name: "after" } };
  const names = [];
  const careful = createScanner((key, value) => names.push(key + ":" + value.name));
  const longText = JSON.stringify(long);
  for (let at = 0; at < longText.length; at += 1400) careful.feed(longText.slice(at, at + 1400));
  check("scanner, a brace in a name of a long entry", careful.complete() && names.join(",") === "z:{,y:after", names);
}

async function bridgeTests(style) {
  console.log(`answers end by: ${style}`);
  const child = await startMock(style);
  try {
    // The search service.
    const found = await discover(`http://${ADDRESS}/discovery`);
    check("discover gives the bridge's address", found.length === 1 && found[0] === ADDRESS, found);

    // Pairing: no key until the link button is pressed.
    check("pair before the button: null", (await pair(ADDRESS)) === null);
    await mock("link");
    const key = await pair(ADDRESS);
    check("pair after the button: a key", typeof key === "string" && key.length === 40, key);
    check("pair again without the button: null", (await pair(ADDRESS)) === null);

    const home = connect(ADDRESS, key);
    const rooms = await home.rooms(true);
    check("12 rooms and zones", rooms.length === 12, rooms.length);
    check("rooms come first, by name", rooms[0].name === "Bathroom" && !rooms[0].zone && rooms[8].name === "Upstairs hallway and landing", rooms.map((room) => room.name));
    check("zones come last, by name", rooms[9].name === "Desk lamps" && rooms[9].zone && rooms[11].name === "Reading nook by the window");
    check("other kinds of groups are left out", !rooms.some((room) => room.name === "TV area" || room.name === "Custom group for app"));
    check("a marked letter becomes a plain one", rooms.some((room) => room.name === "Cafe corner"), rooms.map((room) => room.name));
    const living = rooms.find((room) => room.name === "Living room");
    check("a room that is on, with its brightness", living.lit === "on" && living.percent === 80, living);
    const bedroom = rooms.find((room) => room.name === "Bedroom");
    check("a room that is off", bedroom.lit === "off" && bedroom.percent === 20, bedroom);
    check("without zones: 9 rooms", (await home.rooms(false)).length === 9);

    // Scenes: a list of more than 70 KiB, read as it arrives.
    const book = await home.scenes();
    const total = Object.keys(book).reduce((sum, room) => sum + scenesOf(book, room).length, 0);
    check("261 scenes of rooms and zones", total === 261, total);
    const scenes = scenesOf(book, living.id);
    check("26 scenes in the living room, by name", scenes.length === 26 && scenes.every((scene, at) => at === 0 || scenes[at - 1].name.toLowerCase() <= scene.name.toLowerCase()), scenes.length);
    check("a room without scenes", scenesOf(book, rooms.find((room) => room.name === "Garage workshop").id).length === 0);
    check("scenes of no room are left out", !Object.keys(book).some((room) => scenesOf(book, room).some((scene) => scene.name === "Old all-house scene")));

    // Commands.
    await home.power(bedroom.id, true);
    check("power on", (await home.room(bedroom.id)).lit === "on");
    await home.power(bedroom.id, false);
    check("power off", (await home.room(bedroom.id)).lit === "off");
    await home.dim(bedroom.id, 50);
    const dimmed = await home.room(bedroom.id);
    check("dim turns on and sets the brightness", dimmed.lit === "on" && dimmed.percent === 50, dimmed);
    await home.dim(bedroom.id, 1);
    check("dim to 1 percent", (await home.room(bedroom.id)).percent === 1);
    await home.power(living.id, false);
    await home.recall(living.id, scenes[0].id);
    check("recall turns the room on", (await home.room(living.id)).lit === "on");
    // A scene is set exactly as saved: one that stores only "on" leaves the brightness as it was.
    await home.dim(living.id, 30);
    const bright = scenes.find((scene) => scene.name === "Bright");
    await home.recall(living.id, bright.id);
    check("an only-on scene is set as saved", (await home.room(living.id)).percent === 30, await home.room(living.id));
    // Colours: read one scene at a time, none for a scene that stores no colour.
    check("an only-on scene has no colours", (await home.colors(bright.id)).length === 0);
    const tinted = await home.colors(scenes.find((scene) => scene.name !== "Bright").id);
    check("a scene's colours", tinted.length >= 1 && tinted.length <= 4 && tinted.every((color) => /^#[0-9A-F]{6}$/.test(color)), tinted);
    let colored = 0;
    for (const scene of scenes) if ((await home.colors(scene.id)).length > 0) colored += 1;
    check("every scene but Bright has colours", colored === scenes.length - 1, colored);
    check("an unknown scene's colours: refused", (await trouble(() => home.colors("nope"))) === "refused");
    const other = scenes.find((scene) => scene.name !== "Bright");
    await home.dim(living.id, 30);
    await home.recall(living.id, other.id);
    const stored = await nodeFetch(`http://${ADDRESS}/api/${key}/scenes/${other.id}`).then((res) => res.json());
    const want = Math.round((Object.values(stored.lightstates)[0].bri * 100) / 254);
    const got = (await home.room(living.id)).percent;
    check("a scene with a brightness keeps its own", got === want, { got, want });
    check("a room that is gone: null", (await home.room("99")) === null);
    check("an unknown scene: refused", (await trouble(() => home.recall(living.id, "nope"))) === "refused");

    // Things going wrong.
    check("an unknown key: unauthorized", (await trouble(() => connect(ADDRESS, "wrongkey123").rooms(true))) === "unauthorized");
    check("an unknown key, scenes: unauthorized", (await trouble(() => connect(ADDRESS, "wrongkey123").scenes())) === "unauthorized");
    check("an unknown key, command: unauthorized", (await trouble(() => connect(ADDRESS, "wrongkey123").power("1", true))) === "unauthorized");
    await mock("mode?m=unauthorized");
    check("a key the bridge forgot: unauthorized", (await trouble(() => home.room(living.id))) === "unauthorized");
    await mock("mode?m=cmdfail");
    check("a command the bridge refuses: refused", (await trouble(() => home.power(living.id, true))) === "refused");
    await mock("mode?m=blocked");
    check("plain HTTP blocked, list: blocked", (await trouble(() => home.rooms(true))) === "blocked");
    check("plain HTTP blocked, pairing: blocked", (await trouble(() => pair(ADDRESS))) === "blocked");
    check("plain HTTP blocked, command: blocked", (await trouble(() => home.power(living.id, true))) === "blocked");
    await mock("mode?m=redirect");
    check("sent on to HTTPS: blocked", (await trouble(() => home.rooms(true))) === "blocked");
    await mock("mode?m=html");
    check("another device, list: strange", (await trouble(() => home.rooms(true))) === "strange");
    check("another device, pairing: strange", (await trouble(() => pair(ADDRESS))) === "strange");
    await mock("mode?m=down");
    check("no answer, list: unreachable", (await trouble(() => home.rooms(true))) === "unreachable");
    check("no answer, pairing: unreachable", (await trouble(() => pair(ADDRESS))) === "unreachable");
    check("no answer, command: unreachable", (await trouble(() => home.power(living.id, true))) === "unreachable");
    await mock("mode?m=ok");
    check("nothing at the address: unreachable", (await trouble(() => connect("127.0.0.1:8796", key).rooms(true))) === "unreachable");
    check("back to normal", (await home.rooms(true)).length === 12);
  } finally {
    child.kill();
    await wait(200);
  }
}

async function emptyHome() {
  const child = await startMock("length", ["--empty", "--paired"]);
  try {
    const home = connect(ADDRESS, "anykey12345");
    check("a home without rooms: none", (await home.rooms(true)).length === 0);
    check("a home without scenes: none", Object.keys(await home.scenes()).length === 0);
  } finally {
    child.kill();
    await wait(200);
  }
}

function colorTests() {
  // One light's colour: its brightest, then dimmed for a dim light, never below 40 percent.
  // The bulbs' own red is a little orange, as the bridge's colour space has it.
  const red = colorOf({ on: true, bri: 254, xy: [0.675, 0.322] });
  check("red xy is red", red.slice(1, 3) === "FF" && parseInt(red.slice(3, 5), 16) < 0x60 && red.slice(5, 7) === "00", red);
  const blue = colorOf({ on: true, bri: 254, xy: [0.167, 0.04] });
  check("blue xy is blue", blue.slice(5, 7) === "FF" && parseInt(blue.slice(1, 3), 16) < 128, blue);
  check("warm white ct", colorOf({ on: true, bri: 254, ct: 454 }).slice(1, 3) === "FF" && colorOf({ on: true, bri: 254, ct: 454 }).slice(5, 7) < "80", colorOf({ on: true, bri: 254, ct: 454 }));
  const cool = colorOf({ on: true, bri: 254, ct: 153 });
  check("cool white ct is nearly white", [1, 3, 5].every((at) => parseInt(cool.slice(at, at + 2), 16) >= 0xf0), cool);
  check("green hue", colorOf({ on: true, bri: 254, hue: 21845, sat: 254 }) === "#00FF00", colorOf({ on: true, bri: 254, hue: 21845, sat: 254 }));
  const dim = colorOf({ on: true, bri: 1, xy: [0.675, 0.322] });
  check("a dim light is drawn at 40 percent", Math.abs(parseInt(dim.slice(1, 3), 16) - 102) <= 2, dim);
  check("brightness only: warm white", /^#FF/.test(colorOf({ on: true, bri: 254 })));
  // A white light is drawn pale and barely dimmed: a dim warm white reads as white, not brown. Dim colours stay dim.
  const rgb = (c) => [1, 3, 5].map((at) => parseInt(c.slice(at, at + 2), 16));
  const dimWarm = rgb(colorOf({ on: true, bri: 76, ct: 370 }));
  check("a dim warm white is light (no channel below 0x70, red at least 0xD0)", Math.min(...dimWarm) >= 0x70 && dimWarm[0] >= 0xd0, dimWarm);
  const dimXyWhite = rgb(colorOf({ on: true, bri: 76, xy: [0.5019, 0.4152] }));
  check("a dim warm white kept as xy is light too", Math.min(...dimXyWhite) >= 0x70 && dimXyWhite[0] >= 0xd0, dimXyWhite);
  const dimOrange = rgb(colorOf({ on: true, bri: 76, xy: [0.58, 0.39] }));
  check("a dim orange stays dim (a colour, not a white)", dimOrange[0] < 0xa0, dimOrange);
  const dimPale = rgb(colorOf({ on: true, bri: 76, hue: 8000, sat: 30 }));
  check("a pale hue counts as a white", Math.min(...dimPale) >= 0xb0, dimPale);
  const dimNight = rgb(colorOf({ on: true, bri: 1, ct: 454 }));
  check("a white at the least brightness is still drawn at 80 percent", dimNight[0] === 204, dimNight);
  check("off, or only on: no colour", colorOf({ on: false, bri: 254, ct: 300 }) === null && colorOf({ on: true }) === null && colorOf(null) === null);
  // A scene's colours: by light number, alike ones once, at most four.
  const scene = { lightstates: { 12: { on: true, bri: 254, xy: [0.17, 0.7] }, 3: { on: true, bri: 254, xy: [0.675, 0.322] }, 5: { on: true, bri: 254, xy: [0.674, 0.323] }, 9: { on: false } } };
  check("scene colours: by light, alike once", sceneColors(scene).join() === `${red},${colorOf(scene.lightstates[12])}`, sceneColors(scene));
  const many = { lightstates: {} };
  [0, 9000, 18000, 27000, 36000, 45000].forEach((hue, at) => (many.lightstates[at + 1] = { on: true, bri: 254, hue, sat: 254 }));
  check("scene colours: at most four", sceneColors(many).length === 4);
  check("scene colours: none for only on", sceneColors({ lightstates: { 1: { on: true }, 2: { on: true } } }).length === 0 && sceneColors({}).length === 0 && sceneColors(null).length === 0);
  // The pictures: XPM2 that the bar takes, the size of the icon and of the display.
  const icon = swatchesXpm(["#FF0000", "#00FF00"]).split("\n");
  // Rows: the header (3 lines), the palette (2 colours x 3 tones, plus clear: 7 lines but "." is in the header), then
  // 14 rows.
  const rows = icon.slice(3 + 6);
  check("swatches: a 12x14 picture of two colours in three tones each", icon[0] === "! XPM2" && icon[1] === "12 14 7 1" && icon.length === 3 + 6 + 14 && rows.every((row) => row.length === 12), icon.slice(0, 3));
  // The first swatch (top left, from row 1) is the first colour, the second (top right) the second colour.
  check("swatches: two colours take turns diagonally", rows[3][1] === "A" && rows[3][7] === "D" && rows[9][7] === "A" && rows[9][1] === "D", rows);
  // Lit from the top right: the swatch's top right pixels are lighter (B), its bottom left ones darker (C).
  check("swatches: shaded, lit from the top right", rows[2][3] === "B" && rows[2][4] === "B" && rows[3][4] === "B" && rows[4][1] === "C" && rows[5][1] === "C" && rows[5][2] === "C" && rows[2][1] === "A", rows);
  check("swatches: one colour fills all four", !/[D-F]/.test(swatchesXpm(["#123456"]).split("\n").slice(3 + 3).join("")));
  const band = bandXpm(["#FF0000"]).split("\n");
  check("band: a 72x16 picture", band[1] === "72 16 3 1" && band.length === 3 + 3 + 16 - 1 && band.slice(-16).every((row) => row.length === 72), band[1]);
  check("band: no colours takes the fallback", bandXpm([]).split("\n")[1] === `72 16 ${FALLBACK.length * 2 + 1} 1`);
}

function bookTests() {
  const maker = createBookMaker();
  maker.add("1", "a", "Relax");
  maker.add("2", "b", "Bright");
  maker.add("1", "c", "Concentrate");
  maker.add("1", "d", "bedtime");
  const book = maker.finish();
  check("a book: a text per room, in the order added", book["1"] === "a\tRelax\nc\tConcentrate\nd\tbedtime\n" && book["2"] === "b\tBright\n", book);
  check("a book's scenes by name", scenesOf(book, "1").map((scene) => scene.name).join() === "bedtime,Concentrate,Relax");
  check("a room with no scenes: none", scenesOf(book, "9").length === 0);
  check("the maker is empty after", Object.keys(maker.finish()).length === 0);
  check("an empty book", Object.keys(createBookMaker().finish()).length === 0);
  const kept = keepOnly(book, "2");
  check("kept while reading anew: only the room on screen", Object.keys(kept).join() === "2" && kept["2"] === book["2"]);
  check("kept: a room with no scenes keeps nothing", Object.keys(keepOnly(book, "9")).length === 0);
  check("kept: no room keeps nothing", Object.keys(keepOnly(book, null)).length === 0);
}

async function screenTests() {
  // A stand-in for the bar: it keeps what is on the display (and where), and while a timer runs it refuses every clear
  // with 409, as firmware 1.5.1 does.
  const shown = new Map();
  const calls = [];
  const reports = [];
  let timer = false;
  const client = {
    async DisplayDraw(params) {
      calls.push(`draw ${params.elements.map((e) => (e.x === OFF_X ? `${e.id}(off)` : e.id)).join(",")}`);
      for (const e of params.elements) shown.set(e.id, e);
    },
    async DisplayClear(params = {}) {
      const what = params.element_ids ? params.element_ids.join(",") : "all";
      calls.push(`clear ${what}`);
      if (timer) throw Object.assign(new Error("timer is running"), { status: 409 });
      if (params.element_ids) for (const id of params.element_ids) shown.delete(id);
      else shown.clear();
    },
  };
  const screen = createScreen("test.app", client, (err) => reports.push(String(err)), 60000);
  const el = (id, text = id) => ({ id, type: "text", text, x: 0, y: 0, font: "small", color: "#FFFFFFFF" });
  const settle = () => new Promise((done) => setTimeout(done, 5));
  const ids = () => [...shown.keys()].sort().join(",");
  /** What the display shows: the elements on it, not those moved off. */
  const visible = () => [...shown.values()].filter((e) => e.x !== OFF_X).map((e) => e.id).sort().join(",");

  screen.show([el("a"), el("b")]);
  await settle();
  screen.show([el("a")]);
  await settle();
  check("screen swap: the gone element moves off in the frame's own request, then is cleared", calls.join("|") === "draw a,b|draw b(off)|clear b" && ids() === "a", calls);

  calls.length = 0;
  screen.show([el("a", "x"), el("c")]);
  await settle();
  screen.show([el("c"), el("d")]);
  await settle();
  check("screen swap: new, changed and gone in one draw, no clear before it", calls.join("|") === "draw a,c|draw a(off),d|clear a" && ids() === "c,d", calls);

  timer = true;
  calls.length = 0;
  screen.reset();
  screen.show([el("a", "x"), el("c")]);
  await settle();
  check("screen: after a reset the whole frame goes, the rest moved off, nothing cleared first", calls.join("|") === "draw d(off),a,c|clear d" && visible() === "a,c", calls);
  check("screen: a refused clear is not reported, and the element waits off the display", reports.length === 0 && shown.get("d").x === OFF_X, reports);

  calls.length = 0;
  screen.show([el("a", "y")]);
  await settle();
  check("screen: an element already off is not sent again; its clear is tried again", calls.join("|") === "draw c(off),a|clear c,d" && visible() === "a" && reports.length === 0, calls);

  timer = false;
  calls.length = 0;
  screen.show([el("a", "y")]);
  await settle();
  check("screen: the elements go once the bar takes the clear", calls.join("|") === "clear d,c" && ids() === "a", calls);

  calls.length = 0;
  screen.show([el("c"), el("a", "y")]);
  await settle();
  check("screen: an element wanted again is drawn at its own place", calls.join("|") === "draw c" && shown.get("c").x === 0, calls);

  client.DisplayClear = async () => {
    throw Object.assign(new Error("broken"), { status: 500 });
  };
  calls.length = 0;
  screen.show([el("a", "y")]);
  await settle();
  check("screen: any other failed clear is reported, and the frame was already shown", reports.length === 1 && visible() === "a", reports);

  // Firmware 1.3.1 clears the elements itself on a short Back: a clear already on its way is refused. The app resets
  // the screen on Back, so that failure is not reported; the next frame goes whole, and old ids that fail to clear
  // are forgotten without a report (they are off the display).
  let release;
  let first = true;
  client.DisplayClear = async (params = {}) => {
    calls.push(`clear ${params.element_ids ? params.element_ids.join(",") : "all"}`);
    if (first) {
      first = false;
      await new Promise((done) => (release = done));
    }
    throw Object.assign(new Error("one of element_ids is non-existent"), { status: 400 });
  };
  screen.show([el("e")]);
  await settle();
  calls.length = 0;
  screen.reset();
  release();
  await settle();
  screen.show([el("f")]);
  await settle();
  check("screen: a request a reset overtook is not reported", reports.length === 1, reports);
  check("screen: after it, the whole frame goes with the old ids moved off, and their failed clear is not reported", calls.join("|") === "draw e(off),f|clear e" && visible() === "f" && reports.length === 1, calls);
  check("screen: never a clear of everything", !calls.includes("clear all"));
  screen.close();

  // Firmware 1.5.1 refuses draws too while a timer runs: the newest frame is kept and offered again, whole, until the
  // bar takes it, and that refusal is not reported.
  const drawn = new Map();
  const tries = [];
  const refusals = [];
  let refusing = true;
  const bar = {
    async DisplayDraw(params) {
      tries.push(params.elements.length);
      if (refusing) throw Object.assign(new Error("timer is running"), { status: 409 });
      for (const e of params.elements) drawn.set(e.id, e);
    },
    async DisplayClear(params = {}) {
      for (const id of params.element_ids ?? []) drawn.delete(id);
    },
  };
  const later = createScreen("test.app", bar, (err) => refusals.push(String(err)), 20);
  later.show([el("p"), el("q")]);
  await settle();
  check("screen: a refused draw is not reported", refusals.length === 0 && drawn.size === 0, refusals);
  await new Promise((done) => setTimeout(done, 30));
  check("screen: a refused frame is offered again by itself", tries.length >= 2, tries);
  refusing = false;
  await new Promise((done) => setTimeout(done, 30));
  check("screen: once the bar takes it, the frame is on the display", [...drawn.keys()].sort().join(",") === "p,q" && refusals.length === 0, [...drawn.keys()]);
  const count = tries.length;
  await new Promise((done) => setTimeout(done, 50));
  check("screen: and nothing more is sent", tries.length === count, tries);

  // A big frame goes in requests of at most 20 elements, the moved-off ones first.
  tries.length = 0;
  const big = Array.from({ length: 26 }, (_, i) => el(`n${i}`));
  later.show(big);
  await settle();
  check("screen: 28 elements go in requests of at most 20", tries.join(",") === "20,8", tries);
  tries.length = 0;
  const order = [];
  bar.DisplayDraw = async (params) => {
    order.push(params.elements.map((e) => (e.x === OFF_X ? "off" : "on")).join(""));
    for (const e of params.elements) drawn.set(e.id, e);
  };
  later.show([el("z")]);
  await settle();
  check("screen: the elements going away come first", order.length === 2 && order[0] === "off".repeat(20) && order[1].startsWith("off"), order);
  later.close();
}

function ruleTests() {
  check("wrap goes round forward", wrap(4, 1, 5) === 0 && wrap(2, 3, 5) === 0);
  check("wrap goes round back", wrap(0, -1, 5) === 4 && wrap(1, -7, 5) === 4);
  check("wrap of an empty list", wrap(3, 1, 0) === 0);
  check("a wheel click", intentOf({ key: "encoder", action: "clockwise", delta: 1 }).clicks === 1);
  check("a short press", intentOf({ key: "ok", action: "short" }).kind === "ok");
  check("a held wheel", intentOf({ key: "ok", action: "long" }).kind === "hold");
  check("a press edge means nothing", intentOf({ key: "start", action: "press" }) === null);
  // A press held a moment too long still counts, once: its repeats count for nothing.
  check("held Start is Start", intentOf({ key: "start", action: "long" })?.kind === "start");
  check("held Back is Back", intentOf({ key: "back", action: "long" })?.kind === "back");
  check("a held press's repeats mean nothing", intentOf({ key: "ok", action: "repeat" }) === null && intentOf({ key: "start", action: "repeat" }) === null);
  const refused = bridgeProblem({ trouble: "refused", detail: "901: Internal error, 404, and a long tail of words", code: 901 }, "x", null);
  check("a long error is cut into back-display lines", refused.lines[2].length === 26 && refused.lines.length === 4);
  check("no answer retries by itself", bridgeProblem({ trouble: "unreachable", detail: "", code: 0 }, "x", null).again);
}

function addressTests() {
  check("address as typed", cleanAddress(" 192.168.1.20 ") === "192.168.1.20");
  check("address with http and a slash", cleanAddress("http://192.168.1.20/") === "192.168.1.20");
  check("address with a port and a path", cleanAddress("HTTPS://Bridge.local:8080/api/x") === "bridge.local:8080");
  check("no address", cleanAddress("my bridge") === null && cleanAddress("") === null);
}

/** The real widths of a BUSY Bar font, from busy-lib's tables: letter to advance in pixels. */
function fontWidths(font) {
  const raw = JSON.parse(readFileSync(join(HERE, `../node_modules/@busy-app/busy-lib/dist/Utils/font/maps/${font}.json`), "utf8")).fonts[font];
  const table = new Map();
  let prev = raw.firstCode;
  for (let i = 0; i < raw.runs.length; i += 5) {
    const first = prev + raw.runs[i];
    const last = first + raw.runs[i + 1];
    for (let code = first; code <= last; code += 1) table.set(String.fromCharCode(code), raw.runs[i + 2]);
    prev = last;
  }
  return (text) => (text === "" ? 0 : [...text].reduce((sum, letter) => sum + (table.get(letter) ?? raw.fallback[0]), 0) - 1);
}

function textTests() {
  // The lines that name the controls: small capitals, 140 px of the back display (x 4 to 144), the agreed format.
  const smallFont = fontWidths("small");
  for (const line of everyHelpLine()) {
    check(`help line fits: ${line}`, smallFont(line) <= 140, smallFont(line));
    check(`help line format: ${line}`, /^[A-Z/ ]+: [A-Z/ ]+( {3}[A-Z/ ]+: [A-Z/ ]+)*$/.test(line) && !/ {4}/.test(line) && line === line.toUpperCase());
  }
  // Front display texts beside an icon: 54 px (x 15 to 69) in the small font, so they need not scroll.
  const small = fontWidths("small");
  for (const note of ["OK: find bridge", "Start: demo", "OK: use it", "Hold OK: set up"]) check(`front note fits: ${note}`, small(note) <= 54, small(note));
  // The back display's lines: 128 px in the small font, so none is cut. The bar's address as long as one can be.
  const ip = "192.168.100.200";
  const said = { trouble: "busy", detail: "", code: 0 };
  const problems = [searchProblem(said, ip), searchProblem({ ...said, trouble: "unreachable" }, ip), noBridgeFound(ip), badAddress("my bridge", ip), bridgeProblem({ trouble: "strange", detail: "", code: 0 }, "192.168.100.201", ip), bridgeProblem({ trouble: "blocked", detail: "", code: 0 }, "192.168.100.201", ip), bridgeProblem({ trouble: "unreachable", detail: "", code: 0 }, "192.168.100.201", ip), noBridgeFound(null)];
  for (const problem of problems) {
    check(`problem has at most five lines: ${problem.title}`, problem.lines.length <= 5, problem.lines.length);
    for (const line of problem.lines) check(`problem line fits: ${line}`, small(line) <= 128, small(line));
    // The front display's two lines beside the warning sign, in plain words.
    check(`problem front fits: ${problem.title} / ${problem.note}`, small(problem.title) <= 54 && small(problem.note) <= 54, [small(problem.title), small(problem.note)]);
    check(`problem front has no jargon: ${problem.title}`, !/HTTPS/.test(problem.title + problem.note));
  }
  check("the web page by the bar's address", webPage(ip).join(" ") === `at ${ip} > Apps > Scene Dial.`);
  check("the web page without an address", webPage(null).join(" ") === "in the bar's web page, Apps > Scene Dial.");
}

/** Every first-launch card shows the shared picture of its button (buttons.ts) beside its two lines of words. */
async function tipTests() {
  const { HINTS, hintCount, hintFront } = await import("../src/views.ts");
  const small = fontWidths("small");
  const expected = { turn: [1, 2], ok: [1, 2], hold: [1, 2], start: [1, 5], holdStart: [1, 5], back: [3, 4] };
  for (const set of ["setup", "rooms"]) {
    for (let card = 0; card < hintCount(set); card += 1) {
      const { button, control, effect } = HINTS[set][card];
      const [picture, ...words] = hintFront(set, card);
      const [x, y] = expected[button];
      check(`tip ${set} ${card}: the ${button} picture at the left`, picture.type === "xpmbitmap" && picture.x === x && picture.y === y && /^! XPM2/.test(picture.data), [picture.x, picture.y]);
      // Beside the picture: x 15 to x 70, leaving the 1 px right margin.
      const top = words.filter((e) => e.y === -1);
      const bottom = words.filter((e) => e.y === 17);
      check(`tip ${set} ${card}: words fit beside it: ${control} / ${effect}`, top[0].x === 15 && bottom[0].x === 15 && small(control) <= 56 && small(effect) <= 56, [small(control), small(effect)]);
      check(`tip ${set} ${card}: the control's name in button blue: ${control}`, lineReads(top, control, "#FFFFFFFF"), top.map((e) => [e.text, e.color, e.x]));
    }
  }
  check("tip pictures: the wheel turning, OK pressed, Start/Pause pressed, OK held", HINTS.rooms.map((hint) => hint.button).join() === "turn,start,ok,hold" && HINTS.setup.map((hint) => hint.button).join() === "ok,start");
}

/**
 * A line drawn as parts reads as the whole line: the parts sit side by side at the font's real advances, in order,
 * each control's name in button blue and every other part in the line's own colour.
 */
function lineReads(parts, value, color) {
  const advance = fontWidths("small");
  const names = /^(Hold Start|Hold OK|Start\/Pause|Start|OK|Back|Turn)$/;
  let at = parts[0].x;
  let rebuilt = "";
  for (const part of parts) {
    const gap = part.x - at;
    if (gap < 0) return false;
    // The room between two parts is a whole number of spaces (2 px each in `small`).
    if (gap % 2 !== 0) return false;
    rebuilt += " ".repeat(gap / 2) + part.text;
    if (part.color !== (names.test(part.text) ? "#66CCFFFF" : color)) return false;
    at = part.x + advance(part.text) + 1;
  }
  return rebuilt === value;
}

/** Button words: every front line that names a control has its name in button blue. */
async function buttonWordTests() {
  const { controlParts } = await import("../src/buttons.ts");
  const { advance, textWidth } = await import("../src/widths.ts");
  const { SETUP_LINES, setupFront, sceneFront, cardFront, choiceFront } = await import("../src/views.ts");
  const { HOLD_OK_NOTE } = await import("../src/frames.ts");
  const small = fontWidths("small");
  let same = true;
  for (let code = 32; code < 127; code += 1) {
    const letter = String.fromCharCode(code);
    if (advance(letter) - 1 !== small(letter)) same = false;
  }
  check("widths: the small table matches busy-lib's small font", same);
  const normal = fontWidths("normal");
  let alike = true;
  for (let code = 32; code < 127; code += 1) {
    const letter = String.fromCharCode(code);
    if (advance(letter, "normal") - 1 !== normal(letter)) alike = false;
  }
  check("widths: the normal table matches busy-lib's normal font", alike);
  check("widths: a line's width is its advances less 1", textWidth("Living room", "normal") === normal("Living room") && textWidth("") === 0);
  check("button words: Hold OK is one name, not Hold and OK", controlParts("Hold OK: set up").map((p) => p.text).join("|") === "Hold OK|: set up");
  check("button words: a word that only holds a name is not one", controlParts("Starting OKAY").length === 1);
  const front = setupFront();
  const top = front.filter((e) => e.type === "text" && e.y === -1);
  const bottom = front.filter((e) => e.type === "text" && e.y === 17);
  check(`set up: ${SETUP_LINES[0]}`, lineReads(top, SETUP_LINES[0], "#FFFFFFFF") && top[0].x === 15, top.map((e) => [e.text, e.color, e.x]));
  check(`set up: ${SETUP_LINES[1]}`, lineReads(bottom, SETUP_LINES[1], "#FFFFFFB0") && bottom[0].x === 15, bottom.map((e) => [e.text, e.color, e.x]));
  for (const value of SETUP_LINES) check(`set up line fits beside the icon: ${value}`, small(value) <= 56, small(value));
  const room = { id: "1", name: "Den", lit: "on", percent: 50 };
  const notes = [
    [sceneFront(room, "failed", 0, null), "OK: try again", "#FFFFFFFF"],
    [cardFront({ icon: "warn", loop: true, title: "No answer", note: HOLD_OK_NOTE, color: "#FFFFFFFF" }), HOLD_OK_NOTE, "#FFFFFFFF"],
    [choiceFront("192.168.1.20", "OK: use it", 0, 2), "OK: use it", "#40E070FF"],
  ];
  for (const [frame, value, color] of notes) {
    const parts = frame.filter((e) => e.type === "text" && e.y === 17);
    check(`front note in button words: ${value}`, lineReads(parts, value, color) && small(value) <= 54, parts.map((e) => [e.text, e.color, e.x]));
  }
  const plain = cardFront({ icon: "warn", loop: true, title: "Failed", note: "No answer", color: "#FFFFFFFF" }).filter((e) => e.y === 17);
  check("a note naming no control is one scrolling line, as before", plain.length === 1 && plain[0].width === 54, plain);
}

/** The pictures of a room or a scene calm down (slower, softer) once the wheel has stayed on them. */
async function calmTests() {
  const { roomFront, sceneFront } = await import("../src/views.ts");
  const on = { id: "1", name: "Den", lit: "on", percent: 50 };
  const off = { ...on, lit: "off" };
  const path = (frame) => frame.find((e) => e.id === "icon")?.path;
  check("calm: a lit room's lamp turns to its calm loop", path(roomFront(on, 0, 3, null)) === "animations/on.anim" && path(roomFront(on, 0, 3, null, true)) === "animations/on_calm.anim");
  check("calm: a room partly on too", path(roomFront({ ...on, lit: "some" }, 0, 3, null, true)) === "animations/some_calm.anim");
  check("calm: a room that is off has nothing to calm", path(roomFront(off, 0, 3, null, true)) === "animations/off.anim");
  check("calm: a lamp being switched plays its switch", path(roomFront(on, 0, 3, "turnon", true)) === "animations/turnon.anim");
  check("calm: the scene swatches", path(sceneFront(on, [{ id: "s", name: "Relax" }], 0, null, true)) === "animations/scene_calm.anim");
  for (const name of ["on_calm", "some_calm", "scene_calm"]) check(`calm: ${name}.anim was drawn`, existsSync(join(HERE, `../src/animations/${name}.anim`)));
}

/** The line of commands waiting for the bridge: only the newest wish per room and kind, in the order last asked. */
async function lineTests() {
  const { createLine } = await import("../src/line.ts");
  const line = createLine();
  line.add("1/power", "on");
  line.add("1/power", "off");
  line.add("1/power", "on");
  check("three presses of Start while the bridge is slow: one command, the last", line.size === 1 && line.take() === "on" && line.take() === undefined);
  line.add("1/power", "off");
  line.add("1/scene", "Relax");
  line.add("1/power", "on");
  check("a newer wish moves to the back: the scene, then the room on", line.take() === "Relax" && line.take() === "on");
  line.add("1/power", "off");
  line.add("2/power", "on");
  check("rooms keep their own wishes", line.size === 2);
  check("a failure empties the line", line.clear() === 2 && line.size === 0 && line.take() === undefined);
}

/**
 * The command sender with a made-up home whose bridge answers only when told to: presses made while it is slow end
 * as one command, and after a failure nothing pressed meanwhile is sent.
 */
async function commandTests() {
  const { createCommands } = await import("../src/commands.ts");
  const timer = () => ({ pending: false, start() {}, cancel() {} });
  const sent = [];
  const answers = [];
  const home = { power: (id, on) => new Promise((resolve, reject) => { sent.push(`${id}:${on ? "on" : "off"}`); answers.push({ resolve, reject }); }) };
  const room = { id: "1", name: "Living room", lit: "off", percent: 50 };
  const state = { home, epoch: 1, stopped: false, lastCommand: 0, phase: "rooms", place: { scenes: {} } };
  const said = [];
  const app = {
    state,
    timers: { rest: timer(), settle: timer(), dim: timer(), switching: timer() },
    current: (epoch) => epoch === state.epoch,
    report() {},
    play() {},
    say: (card) => said.push(card.title),
    draw() {},
    room: () => room,
  };
  const commands = createCommands(app, () => {});
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const press = (on) => commands.send(room, "power", (h) => h.power("1", on));

  press(true);
  press(false);
  press(true);
  press(false);
  check("slow bridge: the first press goes, the rest wait", sent.join() === "1:on", sent);
  answers.shift().resolve();
  await settle();
  check("slow bridge answers: only the last press follows", sent.join() === "1:on,1:off", sent);
  answers.shift().resolve();
  await settle();
  check("and nothing more", sent.length === 2, sent);

  press(true);
  press(false);
  press(true);
  answers.shift().reject(new TypeError("Inactivity timeout"));
  await settle();
  check("a failed command: the presses made meanwhile are never sent", sent.length === 3 && said.includes("Failed"), [sent, said]);

  state.epoch = 1;
  press(true);
  press(false);
  state.epoch = 2;
  answers.shift().resolve();
  await settle();
  check("another home: commands left for the old one are dropped", sent.length === 4, sent);
}

// Where the wheel starts: the remembered room, else the first lit one, so the demo home opens on light.
async function firstRoomTests() {
  const rooms = await demoHome().rooms(true);
  check("the demo's first room by name is dark", rooms[0].lit === "off", rooms[0]);
  const start = rooms[firstRoom(rooms, "")];
  check("with no room remembered, the demo opens on a lit room", start.lit !== "off", start);
  check("a remembered room wins, lit or not", firstRoom(rooms, rooms[0].id) === 0);
  check("a remembered room that is gone: the first lit room", firstRoom(rooms, "99") === firstRoom(rooms, ""));
  check("all dark: the first room", firstRoom([{ id: "1", name: "A", zone: false, lit: "off", percent: 5 }], "") === 0);
  check("no rooms: 0", firstRoom([], "") === 0);
}

scannerTests();
addressTests();
await lineTests();
await commandTests();
textTests();
await tipTests();
await buttonWordTests();
await calmTests();
await firstRoomTests();
colorTests();
bookTests();
await screenTests();
ruleTests();
for (const style of ["length", "close", "chunked"]) await bridgeTests(style);
await emptyHome();
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
