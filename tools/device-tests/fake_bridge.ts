// A test of the whole app on the BUSY Bar's own JavaScript engine, with the network replaced by a small made-up
// bridge that lives in the app: pairing, rooms, scenes, commands and failures, with the real screens. For when the
// emulated BUSY Bar may not reach tools/mock_bridge.py (the emulator asks the person before it opens a port of
// this computer). Not part of the app.
//
// To run it: copy this file to src/fake.ts (the name the line below imports), add `import { installFakeBridge } from "./fake.ts";` to src/main.ts
// and call `installFakeBridge();` as the first line of main(). Then set the app's "Bridge address" to one of:
//   fake-ok        the link button is "pressed" after the app asked three times; then everything works
//   fake-never     the link button is never pressed (pairing times out after a minute)
//   fake-blocked   answers HTTP 403 "HTTP access is blocked", as bridge firmware that only takes HTTPS does
//   fake-cmdfail   pairs and lists, but refuses every command
//   fake-forget    forgets the app's key once after the rooms were read (the app must pair again)
//   fake-empty     a bridge with no rooms
//   fake-big       fake-ok with a large home: 40 more scenes in every room and zone (about 80 KiB of scenes)
// Take all three changes out again afterwards. Requests to any other address go to the real fetch.

interface FakeRoom {
  name: string;
  type: string;
  on: boolean;
  bri: number;
  scenes: [string, number][];
}

const ROOMS: Record<string, FakeRoom> = {
  "1": { name: "Living room", type: "Room", on: true, bri: 203, scenes: [["Bright", 254], ["Movie night", 51], ["Reading corner", 153], ["Guests are coming over", 229], ["Thunderstorm watching from the sofa", 40]] },
  "2": { name: "Kitchen & dining", type: "Room", on: true, bri: 254, scenes: [["Bright", 254], ["Dinner for two", 90], ["Sunday pancakes", 216]] },
  "3": { name: "Study", type: "Room", on: false, bri: 127, scenes: [["Deep focus", 178], ["Video call", 229], ["Late night coding session", 64]] },
  "4": { name: "Upstairs hallway and landing", type: "Room", on: false, bri: 76, scenes: [] },
  // "CafÃ©" on purpose: a bridge sends UTF-8, which arrives one letter per byte, as on the BUSY Bar.
  "5": { name: "CafÃ© corner", type: "Room", on: true, bri: 90, scenes: [["Candle glow", 30]] },
  "7": { name: "TV area", type: "Entertainment", on: false, bri: 254, scenes: [] },
  "9": { name: "Downstairs", type: "Zone", on: true, bri: 180, scenes: [["Everything bright", 254], ["Evening", 100]] },
};

const KEY = "fakekey1234567890abcdef";

function groupOf(room: FakeRoom): unknown {
  return {
    name: room.name,
    lights: ["1", "2", "3"],
    sensors: [],
    type: room.type,
    state: { all_on: room.on, any_on: room.on },
    recycle: false,
    action: { on: room.on, bri: room.bri, hue: 44590, sat: 136, effect: "none", xy: [0.4276, 0.3141], ct: 452, alert: "select", colormode: "xy" },
  };
}

/** How many scenes each room has in the answer: its own, plus 40 more in a large home. */
const EXTRA_SCENES = 40;

/**
 * The scenes list as the text of one scene after another, made as it is read: a real answer reaches an app in small
 * pieces, so the test must not hold the whole list in the app's memory either.
 */
function sceneEntries(big: boolean): () => string | null {
  const rooms = Object.keys(ROOMS);
  let room = 0;
  let at = 0;
  let oldDone = false;
  return () => {
    while (room < rooms.length) {
      const id = rooms[room];
      const own = ROOMS[id].scenes;
      const count = own.length + (big ? EXTRA_SCENES : 0);
      if (at < count) {
        const name = at < own.length ? own[at][0] : `Evening scene number ${at - own.length + 1} for a long name`;
        const entry = { name, type: "GroupScene", group: id, lights: ["1", "2", "3"], owner: "a4c123b1612dd272d1371c17149d439536b3216f", recycle: false, locked: false, appdata: { version: 1, data: "1eccc_r01_d13" }, picture: "", image: "3fc1626e-53a1-3043-b026-c48bbf33feff", lastupdated: "2026-05-03T04:06:47", version: 2 };
        const text = `"scene${id}x${at}":${JSON.stringify(entry)}`;
        at += 1;
        return text;
      }
      room += 1;
      at = 0;
    }
    if (oldDone) return null;
    oldDone = true;
    return `"oldscene":${JSON.stringify({ name: "Old all-house scene", type: "LightScene", lights: ["1"], owner: "x", recycle: true, locked: false, appdata: {}, picture: "", lastupdated: "2019-03-01T08:00:00", version: 2 })}`;
  };
}

/** The scenes list, handed over in pieces of about 1400 bytes as they are made. */
function scenesAnswer(big: boolean): Promise<unknown> {
  const next = sceneEntries(big);
  let pending = "{";
  let first = true;
  let ended = false;
  const response = {
    ok: true,
    status: 200,
    body: {
      getReader: () => ({
        read: (): Promise<{ done: boolean; value?: Uint8Array }> => {
          while (!ended && pending.length < 1400) {
            const entry = next();
            if (entry === null) {
              pending += "}";
              ended = true;
            } else {
              pending += `${first ? "" : ","}${entry}`;
              first = false;
            }
          }
          if (pending.length === 0) return Promise.resolve({ done: true });
          const piece = pending.slice(0, 1400);
          pending = pending.slice(1400);
          const bytes = new Uint8Array(piece.length);
          for (let i = 0; i < piece.length; i += 1) bytes[i] = piece.charCodeAt(i) & 0xff;
          return soon({ done: false, value: bytes });
        },
      }),
    },
  };
  return new Promise((resolve) => {
    setTimeout(() => resolve(response), 40);
  });
}

/**
 * A piece of an answer, handed over as a real fetch hands one over: later, as an event of its own. Handed over at once
 * (Promise.resolve), every piece would follow the last without a break, and no button or display answer would get
 * through until the whole list was read.
 */
function soon<T>(value: T): Promise<T> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(value), 0);
  });
}

function failed(type: number, address: string, description: string): unknown {
  return [{ error: { type, address, description } }];
}

/** An answer as the BUSY Bar's fetch gives it: a status, and a body that is read in pieces of bytes. */
function answer(value: unknown, status = 200): Promise<unknown> {
  const text = JSON.stringify(value);
  let at = 0;
  const response = {
    ok: status >= 200 && status < 300,
    status,
    body: {
      getReader: () => ({
        read: (): Promise<{ done: boolean; value?: Uint8Array }> => {
          if (at >= text.length) return Promise.resolve({ done: true });
          const piece = text.slice(at, at + 1400);
          at += 1400;
          const bytes = new Uint8Array(piece.length);
          for (let i = 0; i < piece.length; i += 1) bytes[i] = piece.charCodeAt(i) & 0xff;
          return soon({ done: false, value: bytes });
        },
      }),
    },
  };
  return new Promise((resolve) => {
    setTimeout(() => resolve(response), 40);
  });
}

export function installFakeBridge(): void {
  const real = globalThis.fetch;
  let asked = 0;
  let pairs = 0;
  let listed = false;
  (globalThis as { fetch: unknown }).fetch = (url: string, init?: { method?: string; body?: string }): Promise<unknown> => {
    const match = /^http:\/\/(fake-[a-z]+)(\/.*)$/.exec(String(url));
    if (match === null) return (real as (...args: unknown[]) => Promise<unknown>)(url, init);
    const mode = match[1];
    const parts = match[2].split("/").filter((part) => part !== "");
    const method = init?.method ?? "GET";
    console.log(`fake bridge: ${method} ${match[2]}${init?.body === undefined ? "" : ` ${init.body}`}`);
    if (mode === "fake-blocked") return answer(failed(1, "/", "unauthorized user - HTTP access is blocked"), 403);
    if (parts.length === 1) {
      asked += 1;
      if (mode === "fake-never" || asked < 4) return answer(failed(101, "", "link button not pressed"));
      pairs += 1;
      asked = 0;
      return answer([{ success: { username: KEY } }]);
    }
    const rest = parts.slice(2);
    if (parts[1] !== KEY || (mode === "fake-forget" && pairs === 1 && listed && rest.length === 2)) return answer(failed(1, `/${rest.join("/")}`, "unauthorized user"));
    if (rest.length === 1 && rest[0] === "groups") {
      listed = true;
      const all: Record<string, unknown> = {};
      if (mode !== "fake-empty") for (const id of Object.keys(ROOMS)) all[id] = groupOf(ROOMS[id]);
      return answer(all);
    }
    if (rest.length === 1 && rest[0] === "scenes") return mode === "fake-empty" ? answer({}) : scenesAnswer(mode === "fake-big");
    if (rest.length === 2 && rest[0] === "scenes") {
      // One scene with its lights' colours: the Living room's Bright stores only "on" (no colours, the swatches keep
      // their own); every other scene one to three colours of its own, from its number.
      const [, roomId, at] = /^scene([0-9]+)x([0-9]+)$/.exec(rest[1]) ?? [];
      if (roomId === undefined || ROOMS[roomId] === undefined) return answer(failed(3, `/scenes/${rest[1]}`, "resource not available"));
      const n = Number(at) * 7 + Number(roomId) * 3;
      const xy = [[0.675, 0.322], [0.58, 0.39], [0.4573, 0.41], [0.17, 0.7], [0.2, 0.36], [0.167, 0.04], [0.27, 0.13], [0.45, 0.24]];
      const states: Record<string, unknown> = {};
      ["1", "2", "3"].forEach((light, i) => {
        states[light] = roomId === "1" && at === "0" ? { on: true } : { on: true, bri: 60 + (n % 190), xy: xy[(n + (i % (1 + (n % 3)))) % xy.length] };
      });
      return answer({ name: "Scene", type: "GroupScene", group: roomId, lights: ["1", "2", "3"], lightstates: states, version: 2 });
    }
    const room = ROOMS[rest[1]];
    if (room === undefined) return answer(failed(3, `/groups/${rest[1]}`, "resource not available"));
    if (rest.length === 2) return answer(groupOf(room));
    if (mode === "fake-cmdfail") return answer(failed(901, `/groups/${rest[1]}/action`, "Internal error, 404"));
    const body = JSON.parse(init?.body ?? "{}") as { on?: boolean; bri?: number; scene?: string };
    const done: unknown[] = [];
    if (body.on !== undefined) {
      room.on = body.on;
      done.push({ success: { [`/groups/${rest[1]}/action/on`]: body.on } });
    }
    if (body.bri !== undefined) {
      room.bri = body.bri;
      done.push({ success: { [`/groups/${rest[1]}/action/bri`]: body.bri } });
    }
    if (body.scene !== undefined) {
      const scene = room.scenes[Number(body.scene.slice(body.scene.indexOf("x") + 1))];
      if (scene === undefined) return answer(failed(7, `/groups/${rest[1]}/action/scene`, "invalid value"));
      room.on = true;
      room.bri = scene[1];
      done.push({ success: { [`/groups/${rest[1]}/action/scene`]: body.scene } });
    }
    return answer(done);
  };
}
