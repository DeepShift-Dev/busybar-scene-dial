// Everything the app says to a lights bridge, and to the service that finds one. Nothing else in the app makes a
// network request, and this file uses nothing of the BUSY Bar but fetch.
//
// The bridge is spoken to over its local API, version 1, in plain HTTP on the home network:
//
//   POST /api  {"devicetype": "..."}               a key for the app, once the bridge's link button was pressed
//   GET  /api/<key>/groups                         rooms and zones, with whether they are on and how bright
//   GET  /api/<key>/groups/<id>                    one of them
//   GET  /api/<key>/scenes                         every scene, with the room it belongs to
//   PUT  /api/<key>/groups/<id>/action             {"on": true}, {"on": true, "bri": 127}, {"scene": "<id>"}
//   GET  /api/<key>/scenes/<id>                    one scene, with what it stores for each light: its colours
//
// Plain HTTP, because a BUSY Bar accepts only certificates signed by a public authority, and a bridge's own is not.
// A bridge that refuses plain HTTP is told apart from one that is not there ("blocked").
//
// The lists of groups and scenes are read as they arrive (scan.ts) and never held whole: a large home's scenes are
// more than an app can take in one piece.
import { sceneColors } from "./colors.ts";
import { byName, createBookMaker, failure, failureOf, plain, type Home, type Lit, type Room, type SceneBook } from "./home.ts";
import { createScanner } from "./scan.ts";

/** The bridge maker's public service that tells which bridges are on the network the request comes from. */
const DISCOVERY = "https://discovery.meethue.com/";
/** What the app calls itself to the bridge: "<app>#<device>", at most 20 and 19 letters. */
const DEVICE_TYPE = "scene_dial#busy_bar";

/** The bridge's brightness runs from 1 to 254. */
const BRI_MAX = 254;
/** A bridge fades to a new state over this many tenths of a second: short, so the wheel feels direct. */
const FADE = 4;
/** No more of an answer that is not a list of rooms or scenes is kept than this: such answers are short. */
const SMALL = 4000;
/** The bridge's error number for "no such room, scene or light". */
const NOT_AVAILABLE = 3;
/** One scene with its lights' states: about 60 bytes a light. */
const SCENE_MOST = 16000;

// ------------------------------------------------------------------ requests and answers

function textOf(err: unknown): string {
  return String((err as { message?: unknown } | null)?.message ?? err);
}

/** How many bytes are turned into letters in one call: few enough for the engine's limit on a call's arguments. */
const LETTERS_AT_ONCE = 256;

/**
 * Bytes as text, one letter per byte. JSON's own signs are ASCII, so the text can be scanned as it is. A call that
 * takes a run of bytes at once is several times faster on the BUSY Bar than one call per byte.
 */
function letters(bytes: Uint8Array): string {
  let out = "";
  for (let at = 0; at < bytes.length; at += LETTERS_AT_ONCE) {
    // Function.prototype.apply takes any array-like, a run of bytes included, without copying it into an array.
    const run: string = Function.prototype.apply.call(String.fromCharCode, null, bytes.subarray(at, at + LETTERS_AT_ONCE));
    out += run;
  }
  return out;
}

/** A text that was read one letter per byte, as the UTF-8 it is: "CafÃ©" becomes "Café". */
function utf8(raw: string): string {
  // Most names are plain ASCII, and the BUSY Bar's own search tells that far faster than a loop over the letters.
  if (!/[\x80-\xff]/.test(raw)) return raw;
  let out = "";
  for (let at = 0; at < raw.length; at += 1) {
    const a = raw.charCodeAt(at);
    const b = raw.charCodeAt(at + 1);
    const c = raw.charCodeAt(at + 2);
    const follows = (code: number): boolean => code >= 0x80 && code <= 0xbf;
    if (a >= 0xc2 && a <= 0xdf && follows(b)) {
      out += String.fromCharCode(((a & 0x1f) << 6) | (b & 0x3f));
      at += 1;
    } else if (a >= 0xe0 && a <= 0xef && follows(b) && follows(c)) {
      out += String.fromCharCode(((a & 0x0f) << 12) | ((b & 0x3f) << 6) | (c & 0x3f));
      at += 2;
    } else {
      out += raw[at];
    }
  }
  return out;
}

async function request(method: string, url: string, body?: unknown): Promise<Response> {
  try {
    if (body === undefined) return await fetch(url, { method });
    return await fetch(url, { method, body: JSON.stringify(body), headers: { "Content-Type": "application/json" } });
  } catch (err) {
    throw failure("unreachable", textOf(err));
  }
}

/** Hands over an answer's body piece by piece, as text of one letter per byte. */
async function pieces(res: Response, take: (text: string) => void): Promise<void> {
  // A runtime without streamed bodies has no getReader: the whole body is taken at once there.
  const body: ReadableStream<Uint8Array> | null = res.body;
  if (body === null || typeof body.getReader !== "function") {
    let whole: string;
    try {
      whole = await res.text();
    } catch (err) {
      throw failure("unreachable", textOf(err));
    }
    take(whole);
    return;
  }
  const reader = body.getReader();
  for (;;) {
    let step: ReadableStreamReadResult<Uint8Array>;
    try {
      step = await reader.read();
    } catch (err) {
      throw failure("unreachable", textOf(err));
    }
    if (step.done) {
      // A BUSY Bar ends an answer that broke off with the reason in place of a piece.
      const reason: unknown = step.value;
      if (typeof reason === "string") throw failure("unreachable", reason);
      return;
    }
    take(letters(step.value));
  }
}

/** The start of an answer's body: all of a short one, up to `most` letters. */
async function start(res: Response, most = SMALL): Promise<string> {
  let text = "";
  await pieces(res, (piece) => {
    if (text.length < most) text += piece;
  });
  return text;
}

interface BridgeError {
  readonly type?: unknown;
  readonly description?: unknown;
}

/** A bridge's answer when it is not a list of rooms or scenes: an array of {"success": ...} and {"error": ...}. */
function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Throws what an answer that holds an error stands for; returns when it holds none. */
function raise(answer: unknown): void {
  if (!Array.isArray(answer)) return;
  const items: readonly unknown[] = answer;
  for (const item of items) {
    const error = (item as { error?: BridgeError } | null)?.error;
    if (error === undefined || error === null) continue;
    const said = String(error.description ?? "error");
    if (said.indexOf("HTTP access is blocked") >= 0) throw failure("blocked", said);
    if (error.type === 1) throw failure("unauthorized", said);
    if (error.type === 101) throw failure("link", said);
    throw failure("refused", `${String(error.type)}: ${said}`, typeof error.type === "number" ? error.type : 0);
  }
}

/**
 * Throws for an answer whose status says the request did not get through. A bridge answers 200 even for an error
 * of its own; anything else is the web server in front of it, or another device altogether.
 */
function refuse(res: Response, text: string): void {
  if (res.ok) return;
  const status = res.status;
  if (status === 301 || status === 302 || status === 307 || status === 308) {
    throw failure("blocked", `HTTP ${status}: sent on to another address`);
  }
  raise(parsed(text));
  if (status === 429) throw failure("busy", "HTTP 429");
  throw failure(status === 403 ? "blocked" : "strange", `HTTP ${status}`);
}

/** A short answer, whole: a new key, one scene, or what became of a command. */
async function answer(method: string, url: string, body?: unknown, most = SMALL): Promise<unknown> {
  const res = await request(method, url, body);
  const text = await start(res, most);
  refuse(res, text);
  const value = parsed(text);
  if (value === undefined) throw failure("strange", "not JSON");
  raise(value);
  return value;
}

/**
 * Reads a list (an object with an entry per room or scene) as it arrives, calling `entry` for each one with its
 * key and what it holds. With `single`, the answer is one entry by itself.
 */
async function listing(url: string, single: boolean, entry: (key: string, value: unknown) => void): Promise<void> {
  const res = await request("GET", url);
  if (!res.ok) refuse(res, await start(res));
  const scanner = createScanner(entry);
  /** What arrived before it was clear what kind of answer this is; then, an answer that is no list. */
  let head = "";
  let scanning = false;
  await pieces(res, (piece) => {
    if (scanning) {
      scanner.feed(piece);
      return;
    }
    if (head.length < SMALL) head += piece;
    const first = head.trim()[0];
    if (first !== "{") return;
    scanning = true;
    // One entry by itself is read as a list of one.
    scanner.feed(single ? `{"":${head}` : head);
    head = "";
  });
  if (!scanning) {
    raise(parsed(head));
    throw failure("strange", head.trim() === "" ? "empty answer" : "not a list");
  }
  if (single) scanner.feed("}");
  if (scanner.garbled()) throw failure("strange", "not a list of rooms or scenes");
  if (!scanner.complete()) throw failure("unreachable", "answer cut short");
}

// ------------------------------------------------------------------ the address

/**
 * A bridge's address as typed, without what a person may have typed around it: "http://192.168.1.20/" gives
 * "192.168.1.20". A port may follow ("192.168.1.20:8080"). Null when it cannot be an address.
 */
export function cleanAddress(typed: string): string | null {
  let address = typed.trim().toLowerCase();
  const scheme = address.indexOf("://");
  if (scheme >= 0) address = address.slice(scheme + 3);
  const slash = address.indexOf("/");
  if (slash >= 0) address = address.slice(0, slash);
  return /^[a-z0-9][a-z0-9.-]*(:[0-9]{1,5})?$/.test(address) ? address : null;
}

/**
 * Asks the bridge maker's search service for the bridges on this network: their addresses, none when it knows of
 * none. The request carries nothing of the app's; the service goes by the network address the request comes from.
 */
export async function discover(service: string = DISCOVERY): Promise<string[]> {
  const res = await request("GET", service);
  const text = await start(res);
  refuse(res, text);
  const found = parsed(text);
  if (!Array.isArray(found)) throw failure("strange", "not a list of bridges");
  const addresses: string[] = [];
  const bridges: readonly unknown[] = found;
  for (const bridge of bridges) {
    const typed = (bridge as { internalipaddress?: unknown } | null)?.internalipaddress;
    const address = typeof typed === "string" ? cleanAddress(typed) : null;
    // The port the service names is the bridge's HTTPS one; plain HTTP is on the usual port.
    if (address !== null && addresses.indexOf(address) < 0) addresses.push(address);
  }
  return addresses;
}

/**
 * Asks the bridge for a key for the app. The bridge gives one only for half a minute after its link button was
 * pressed: null until then.
 */
export async function pair(address: string): Promise<string | null> {
  let reply: unknown;
  try {
    reply = await answer("POST", `http://${address}/api`, { devicetype: DEVICE_TYPE });
  } catch (err) {
    if ((err as { trouble?: unknown } | null)?.trouble === "link") return null;
    throw err;
  }
  const first: unknown = Array.isArray(reply) ? reply[0] : undefined;
  const key = (first as { success?: { username?: unknown } } | undefined)?.success?.username;
  if (typeof key !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(key)) throw failure("strange", "no key in the answer");
  return key;
}

// ------------------------------------------------------------------ the home

/** The bridge's brightness (1 to 254) in percent (1 to 100). */
function percentOf(bri: number): number {
  return Math.max(1, Math.min(100, Math.round((bri * 100) / BRI_MAX)));
}

function briOf(percent: number): number {
  return Math.max(1, Math.min(BRI_MAX, Math.round((percent * BRI_MAX) / 100)));
}

/** A room or zone as the bridge lists it: only what the app reads of it. */
interface Group {
  readonly name?: unknown;
  readonly type?: unknown;
  readonly state?: { readonly all_on?: unknown; readonly any_on?: unknown } | null;
  readonly action?: { readonly on?: unknown; readonly bri?: unknown } | null;
}

/** A scene as the bridge lists it: only what the app reads of it. */
interface Listed {
  readonly name?: unknown;
  readonly type?: unknown;
  readonly group?: unknown;
}

function nameOf(value: unknown, fallback: string): string {
  const name = typeof value === "string" ? plain(utf8(value)) : "";
  return name === "" ? fallback : name;
}

function roomOf(id: string, group: Group): Room {
  const state = group.state;
  // The lights' own state when the bridge tells it; else what the room was last told.
  const lit: Lit =
    state?.all_on === true ? "on" : state?.any_on === true ? "some" : state?.any_on === false ? "off" : group.action?.on === true ? "on" : "off";
  const bri = group.action?.bri;
  return {
    id,
    name: nameOf(group.name, `Room ${id}`),
    zone: group.type === "Zone",
    lit,
    percent: typeof bri === "number" ? percentOf(bri) : 100,
  };
}

/** The home behind a bridge at this address that knows this key. */
export function connect(address: string, key: string): Home {
  const base = `http://${address}/api/${key}`;

  const command = async (id: string, body: unknown): Promise<void> => {
    await answer("PUT", `${base}/groups/${id}/action`, body);
  };

  return {
    async rooms(zones: boolean): Promise<Room[]> {
      const rooms: Room[] = [];
      const others: Room[] = [];
      await listing(`${base}/groups`, false, (id, value) => {
        const group = (value ?? {}) as Group;
        // Rooms and zones only: a bridge also keeps groups for other uses, which are not places in the home.
        if (group.type === "Room") rooms.push(roomOf(id, group));
        else if (group.type === "Zone" && zones) others.push(roomOf(id, group));
      });
      return [...rooms.sort(byName), ...others.sort(byName)];
    },

    async room(id: string): Promise<Room | null> {
      let room: Room | null = null;
      try {
        await listing(`${base}/groups/${id}`, true, (_key, value) => {
          room = roomOf(id, (value ?? {}) as Group);
        });
      } catch (err) {
        // Error 3: the bridge has no such group (any more).
        const said = failureOf(err);
        if (said.trouble === "refused" && said.code === NOT_AVAILABLE) return null;
        throw err;
      }
      return room;
    },

    async scenes(): Promise<SceneBook> {
      const maker = createBookMaker();
      await listing(`${base}/scenes`, false, (id, value) => {
        const scene = (value ?? {}) as Listed;
        // A scene of a room or zone names it; older kinds of scenes belong to no room and are left out.
        const room = scene.group;
        if (typeof room !== "string" || room === "" || scene.type === "LightScene") return;
        maker.add(room, id, nameOf(scene.name, "Scene"));
      });
      return maker.finish();
    },

    power(id: string, on: boolean): Promise<void> {
      return command(id, { on });
    },

    dim(id: string, percent: number): Promise<void> {
      return command(id, { on: true, bri: briOf(percent), transitiontime: FADE });
    },

    recall(room: string, scene: string): Promise<void> {
      // Exactly as the scene is saved: the bridge sets each light to what the scene stores for it.
      return command(room, { scene });
    },

    async colors(scene: string): Promise<string[]> {
      // Only reads: one scene's answer at a time, a few hundred bytes a light, let go once its colours are taken.
      return sceneColors(await answer("GET", `${base}/scenes/${scene}`, undefined, SCENE_MOST));
    },
  };
}
