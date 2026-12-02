// A home as the app sees it: rooms that are on or off at some brightness, and the scenes of each room. The bridge
// (bridge.ts) and the built-in demo home (demo.ts) both answer to this, so the rest of the app does not know which
// one it talks to.

/** Whether a room's lights are on: all of them, some of them, or none. */
export type Lit = "on" | "some" | "off";

export interface Room {
  readonly id: string;
  /** The room's name, in letters the BUSY Bar can draw. */
  readonly name: string;
  /** True for a zone: a set of lights that is not a room. */
  readonly zone: boolean;
  lit: Lit;
  /** Brightness in percent, 1 to 100: what the room was last set to, also while it is off. */
  percent: number;
}

export interface Scene {
  readonly id: string;
  readonly name: string;
}

/**
 * Every room's scenes, kept small: per room id one text, a line per scene, "id<tab>name". A large home has
 * hundreds of scenes, and as objects they would take a good part of the app's memory; scenesOf() makes objects of
 * one room's scenes when that room is opened.
 */
export type SceneBook = Record<string, string>;

export interface Home {
  /** Every room, and every zone if asked for: rooms first, each kind by name. */
  rooms(zones: boolean): Promise<Room[]>;
  /** One room as it is now; null when the home no longer has it. */
  room(id: string): Promise<Room | null>;
  scenes(): Promise<SceneBook>;
  /** Turns a room on or off. */
  power(id: string, on: boolean): Promise<void>;
  /** Sets a room's brightness, 1 to 100 percent, and turns it on. */
  dim(id: string, percent: number): Promise<void>;
  /** Sets a room to one of its scenes. */
  recall(room: string, scene: string): Promise<void>;
  /** A scene's colours, as the display shows them ("#RRGGBB", at most four; colors.ts): none when it stores none. */
  colors(scene: string): Promise<string[]>;
}

/**
 * What went wrong, in the terms the app's screens are in:
 *   unreachable   nothing answered at the address, or the answer broke off
 *   blocked       something answered that will not talk the plain local API (it wants HTTPS)
 *   unauthorized  the bridge does not know the app's key (any more)
 *   link          the bridge's link button was not pressed
 *   refused       the bridge answered a request with an error
 *   busy          the search service asks to wait
 *   strange       the answer was not what a bridge gives
 */
export type Trouble = "unreachable" | "blocked" | "unauthorized" | "link" | "refused" | "busy" | "strange";

export interface Failure {
  readonly trouble: Trouble;
  readonly detail: string;
  /** For "refused": the bridge's own error number (3: no such thing, 7: a value it does not take); else 0. */
  readonly code: number;
}

export function failure(trouble: Trouble, detail: string, code = 0): Failure {
  return { trouble, detail, code };
}

/** Whatever was thrown, as a failure: one of ours as it is, anything else as an answer that made no sense. */
export function failureOf(err: unknown): Failure {
  const known = err as Partial<Failure> | null;
  if (known !== null && typeof known === "object" && typeof known.trouble === "string" && typeof known.detail === "string") {
    return { trouble: known.trouble, detail: known.detail, code: typeof known.code === "number" ? known.code : 0 };
  }
  const message = (err as { message?: unknown } | null)?.message;
  return { trouble: "strange", detail: String(message ?? err), code: 0 };
}

const MAX_NAME = 40;

// Letters with marks, by their plain letter: a name keeps its shape where the display has only ASCII.
const MARKED: readonly (readonly [string, string])[] = [
  ["a", "àáâãäåāăą"],
  ["A", "ÀÁÂÃÄÅĀĂĄ"],
  ["c", "çćč"],
  ["C", "ÇĆČ"],
  ["e", "èéêëēėęě"],
  ["E", "ÈÉÊËĒĖĘĚ"],
  ["i", "ìíîïīı"],
  ["I", "ÌÍÎÏĪİ"],
  ["n", "ñńň"],
  ["N", "ÑŃŇ"],
  ["o", "òóôõöøōő"],
  ["O", "ÒÓÔÕÖØŌŐ"],
  ["u", "ùúûüūůű"],
  ["U", "ÙÚÛÜŪŮŰ"],
  ["y", "ýÿ"],
  ["Y", "Ý"],
  ["s", "śš"],
  ["S", "ŚŠ"],
  ["z", "źżž"],
  ["Z", "ŹŻŽ"],
  ["l", "ł"],
  ["L", "Ł"],
  ["ss", "ß"],
  ["ae", "æ"],
  ["AE", "Æ"],
  ["'", "‘’´"],
  ['"', "“”"],
  ["-", "–—"],
];

/**
 * A name in letters the BUSY Bar can draw: printable ASCII, a marked letter as its plain one, no longer than fits a
 * line or two.
 */
export function plain(name: string): string {
  // The usual name needs nothing done to it; telling so is far faster than going through its letters.
  if (name.length <= MAX_NAME && !/[^\x20-\x7e]|^ | $| {2}/.test(name)) return name;
  let out = "";
  for (let at = 0; at < name.length && out.length < MAX_NAME; at += 1) {
    const letter = name[at];
    const code = name.charCodeAt(at);
    if (code >= 32 && code <= 126) {
      out += letter;
    } else if (code > 126) {
      for (const [to, from] of MARKED) {
        if (from.indexOf(letter) >= 0) {
          out += to;
          break;
        }
      }
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

/** By name, as a person reads a list: capitals and small letters together. */
export function byName(a: { readonly name: string }, b: { readonly name: string }): number {
  const x = a.name.toLowerCase();
  const y = b.name.toLowerCase();
  return x < y ? -1 : x > y ? 1 : 0;
}

export interface BookMaker {
  /** Adds a scene to its room. */
  add(room: string, id: string, name: string): void;
  /** The book of every scene added; the maker is empty after it. */
  finish(): SceneBook;
}

/**
 * Makes a book a scene at a time. Each room's lines are gathered in a list and joined once at the end: adding to a
 * room's text over and over would make a new, longer text for every scene and leave the old ones behind as garbage.
 */
export function createBookMaker(): BookMaker {
  let lines: Record<string, string[]> = {};
  return {
    add(room: string, id: string, name: string): void {
      const list = lines[room];
      if (list === undefined) lines[room] = [id, "\t", name, "\n"];
      else list.push(id, "\t", name, "\n");
    },
    finish(): SceneBook {
      const book: SceneBook = {};
      // Each room's list goes as soon as its text is made, so the book and the lists are never held whole together.
      for (const room of Object.keys(lines)) {
        book[room] = lines[room].join("");
        delete lines[room];
      }
      lines = {};
      return book;
    },
  };
}

/**
 * The part of a book still needed while a new one is read: the text of the room whose scenes are on screen, or
 * nothing. The rest is let go at once, so the old book and the new one are not both held while it is read.
 */
export function keepOnly(book: SceneBook, room: string | null): SceneBook {
  const kept: SceneBook = {};
  if (room !== null && book[room] !== undefined) kept[room] = book[room];
  return kept;
}

/** One room's scenes, by name. */
export function scenesOf(book: SceneBook, room: string): Scene[] {
  const scenes: Scene[] = [];
  for (const line of (book[room] ?? "").split("\n")) {
    const tab = line.indexOf("\t");
    if (tab > 0) scenes.push({ id: line.slice(0, tab), name: line.slice(tab + 1) });
  }
  return scenes.sort(byName);
}

/**
 * Where the wheel starts among the rooms: the room it was last on, or with none remembered the first room that is lit,
 * so that a first look (the demo home above all) opens on light rather than a dark lamp.
 */
export function firstRoom(list: readonly Room[], remembered: string): number {
  const kept = list.findIndex((each) => each.id === remembered);
  if (kept >= 0) return kept;
  return Math.max(0, list.findIndex((each) => each.lit !== "off"));
}
