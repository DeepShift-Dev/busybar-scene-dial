// What the app remembers between launches: the bridge and the key it gave the app, where the wheel was left, and
// whether each set of first-launch tips was shown. It is written when one of those changes, never while the app
// merely runs; where the wheel was left at most every two seconds (context.ts).

const BRIDGE = "bridge";
const PLACE = "place";
const HINT = "hint";

/**
 * The bridge the app is paired with. The key is kept here and not in the settings, where the Setup screen would show
 * it.
 */
export interface Paired {
  readonly address: string;
  /** The key the bridge gave the app; "" when the address is known but the app is not paired yet. */
  readonly key: string;
}

export function loadPaired(): Paired | null {
  try {
    const saved = JSON.parse(localStorage.getItem(BRIDGE) ?? "null") as { a?: unknown; k?: unknown } | null;
    if (saved === null || typeof saved.a !== "string" || saved.a === "") return null;
    return { address: saved.a, key: typeof saved.k === "string" ? saved.k : "" };
  } catch {
    return null;
  }
}

/** Remembers the bridge; null forgets it. */
export function savePaired(paired: Paired | null): void {
  localStorage.setItem(BRIDGE, paired === null ? "null" : JSON.stringify({ a: paired.address, k: paired.key }));
}

/** Where the wheel was left: the room, and in each room the scene last set. */
export interface Place {
  room: string;
  scenes: Record<string, string>;
}

/** No more rooms' last scenes are remembered than this. */
const MAX_ROOMS = 24;

export function loadPlace(): Place {
  try {
    const saved = JSON.parse(localStorage.getItem(PLACE) ?? "null") as { r?: unknown; s?: unknown } | null;
    const place: Place = { room: typeof saved?.r === "string" ? saved.r : "", scenes: {} };
    const scenes = saved?.s;
    if (scenes !== null && typeof scenes === "object") {
      for (const room of Object.keys(scenes).slice(0, MAX_ROOMS)) {
        const scene = (scenes as Record<string, unknown>)[room];
        if (typeof scene === "string") place.scenes[room] = scene;
      }
    }
    return place;
  } catch {
    return { room: "", scenes: {} };
  }
}

export function savePlace(place: Place): void {
  localStorage.setItem(PLACE, JSON.stringify({ r: place.room, s: place.scenes }));
}

/** The two sets of first-launch tips: Set up's, and the remote's (rooms, scenes, brightness). */
export type HintSet = "setup" | "rooms";

const HINT_KEYS: Record<HintSet, string> = { setup: "hint_setup", rooms: HINT };

export function hintSeen(set: HintSet): boolean {
  try {
    return localStorage.getItem(HINT_KEYS[set]) !== null;
  } catch {
    return true;
  }
}

export function markHintSeen(set: HintSet): void {
  localStorage.setItem(HINT_KEYS[set], "1");
}
