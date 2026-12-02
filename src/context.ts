// What the parts of the app share: its state, its timers, and the few services every part uses (drawing, a word on
// the screen, sound, reporting). Each part (setup.ts, rooms.ts, commands.ts, brightness.ts, failures.ts) works on
// this one object; main.ts builds it and fills in the routes from one part to another.
import type { Config } from "./config.ts";
import { DEFAULTS } from "./config.ts";
import { frame, hintFits, type Phase } from "./frames.ts";
import { failureOf, type Home, type Room, type Scene, type SceneBook } from "./home.ts";
import type { Problem } from "./problems.ts";
import type { Screen } from "./screen.ts";
import type { Player, Sound } from "./sound.ts";
import { loadPaired, loadPlace, savePaired, savePlace, type HintSet, type Paired, type Place } from "./store.ts";
import { createTimer, type Timer } from "./timer.ts";
import type { Card, SceneList, Switching } from "./views.ts";

/** How long the app waits for the bridge's link button. */
export const PAIR_SECONDS = 60;
/** How long the wheel stays on a room or a scene before its picture calms down. */
const CALM_AFTER_MS = 4000;
/** Where the wheel was left is saved at once, then at most this often while it keeps moving. */
const SAVE_EVERY_MS = 2000;

/** Every room's scenes once they were read; or that they are being read, or could not be. */
export type Book = SceneBook | "loading" | "failed";

export interface State {
  config: Config;
  phase: Phase;
  /** Goes up whenever the app sets out on something new: an answer that comes back to an older number is dropped. */
  epoch: number;

  // Finding and pairing.
  paired: Paired | null;
  address: string;
  /** True when the person came from Set up (the search, or the demo home opened there): Back goes back there. */
  fromSetup: boolean;
  /** Where the wheel is in a choice: Set up's options, or the bridges found. */
  option: number;
  found: string[];
  pairUntil: number;
  problem: Problem | null;
  /** A problem's front display takes turns: 0 its own note, 1 what holding OK does. */
  problemPage: number;
  /** The BUSY Bar's own address, for "type it in the bar's web page"; null when the bar did not say. */
  web: string | null;
  /** What OK does about the problem showing; null when it can do nothing. */
  retry: (() => void) | null;

  // The home.
  home: Home | null;
  demo: boolean;
  rooms: Room[];
  cursor: number;
  book: Book;
  /** When the scenes were last read, in ms since 1970; and the epoch whose reading is on its way, -1 for none. */
  booked: number;
  booking: number;
  /**
   * While scenes are read anew (or after that failed), the book holds only this room's scenes, the ones on screen;
   * null when it holds every room's.
   */
  keptRoom: string | null;
  /** The scenes of the room that is open, and the wheel's place among them. */
  scenes: Scene[];
  sceneCursor: number;
  /**
   * The colours of the scenes read so far, by scene id: "#RRGGBB" joined by commas, "" for a scene that has none.
   * A scene not in it has not been read yet. Read one scene at a time (colors in home.ts), while true.
   */
  tints: Record<string, string>;
  tinting: boolean;
  /** The brightness the wheel is setting, in percent (0 is off), and the screen it was opened from. */
  dimPercent: number;
  dimFrom: "rooms" | "scenes";
  /** The meter's nudge when the wheel turns past either end: -1 left, 1 right, 0 none. */
  dimNudge: number;
  /** The lamp's switching animation and the room it plays for. */
  switching: Switching | null;
  switchedRoom: string;
  /** The wheel has stayed on the room or scene showing a few seconds: its picture moves slower and softer. */
  calm: boolean;
  /** True while one room is being read again. */
  reading: boolean;
  /** How many answers in a row failed. */
  misses: number;
  lastInput: number;
  lastCommand: number;

  // Words over the screen, and what is remembered.
  card: Card | null;
  /** The first launch's hint card that is showing, of which set; -1 when none is. */
  hintCard: number;
  hintSet: HintSet;
  place: Place;
  /** True while a change of place waits to be saved. */
  placeChanged: boolean;
  lastSave: number;
  stopped: boolean;
}

export interface Timers {
  readonly pair: Timer;
  readonly watch: Timer;
  readonly rest: Timer;
  readonly settle: Timer;
  readonly dim: Timer;
  readonly retry: Timer;
  readonly settings: Timer;
  readonly card: Timer;
  readonly hint: Timer;
  readonly switching: Timer;
  readonly tint: Timer;
  readonly save: Timer;
  readonly nudge: Timer;
  readonly page: Timer;
  readonly calm: Timer;
}

/** The ways from one part of the app to another. main.ts fills them in once every part is built. */
export interface Routes {
  begin(): void;
  toSetup(): void;
  startPairing(): void;
  watchSettings(): void;
  connectTo(key: string): void;
  startDemo(): void;
  loadHome(): void;
}

export interface App {
  readonly state: State;
  readonly timers: Timers;
  routes: Routes;
  /** Draws both displays as the state now is; with `led`, the status lights blink in that colour. */
  draw(led?: string): void;
  /** How many frames were asked for so far: a control that drew nothing by itself can be answered with one. */
  draws(): number;
  /** Shows a word for a moment, over the screen it belongs to. */
  say(card: Card, ms: number, led?: string): void;
  play(sound: Sound): void;
  report(err: unknown): void;
  /** Remembers the bridge and its key (null forgets them). */
  remember(paired: Paired | null): void;
  /** Sets out on something new: answers to anything older are dropped. Returns the new epoch. */
  renew(): number;
  /** Whether an answer that belongs to `epoch` still counts. */
  current(epoch: number): boolean;
  atHome(): boolean;
  /** The room the wheel is on. */
  room(): Room;
  /** The colours of a scene, once they were read: null until then, none when it has none. */
  tintOf(scene: string): string[] | null;
  /** The place changed: it is saved at once, or within two seconds while changes keep coming. */
  keepPlace(): void;
  /** Saves a change of place still waiting (the app is being left). */
  savePlaceNow(): void;
}

function initialState(): State {
  return {
    config: DEFAULTS,
    phase: "boot",
    epoch: 0,
    paired: loadPaired(),
    address: "",
    fromSetup: false,
    option: 0,
    found: [],
    pairUntil: 0,
    problem: null,
    problemPage: 0,
    web: null,
    retry: null,
    home: null,
    demo: false,
    rooms: [],
    cursor: 0,
    book: "loading",
    booked: 0,
    booking: -1,
    keptRoom: null,
    scenes: [],
    sceneCursor: 0,
    tints: {},
    tinting: false,
    dimPercent: 0,
    dimFrom: "rooms",
    dimNudge: 0,
    switching: null,
    switchedRoom: "",
    calm: false,
    reading: false,
    misses: 0,
    lastInput: Date.now(),
    lastCommand: 0,
    card: null,
    hintCard: -1,
    hintSet: "rooms",
    place: loadPlace(),
    placeChanged: false,
    lastSave: 0,
    stopped: false,
  };
}

const NOT_YET = (): void => {
  throw new Error("routes are filled in by main.ts");
};

export function createApp(appId: string, screen: Screen, player: Player): App {
  const state = initialState();
  const timers: Timers = {
    pair: createTimer(),
    watch: createTimer(),
    rest: createTimer(),
    settle: createTimer(),
    dim: createTimer(),
    retry: createTimer(),
    settings: createTimer(),
    card: createTimer(),
    hint: createTimer(),
    switching: createTimer(),
    tint: createTimer(),
    save: createTimer(),
    nudge: createTimer(),
    page: createTimer(),
    calm: createTimer(),
  };
  let frames = 0;
  /** What the front display was about at the last draw: when it changes, the picture moves at its full pace again. */
  let about = "";

  const report = (err: unknown): void => {
    const said = failureOf(err);
    console.error(`${appId}: ${said.trouble === "strange" ? said.detail : `${said.trouble}: ${said.detail}`}`);
  };

  const tintOf = (scene: string): string[] | null => {
    const known = state.tints[scene];
    return known === undefined ? null : known === "" ? [] : known.split(",");
  };

  const savePlaceNow = (): void => {
    timers.save.cancel();
    if (!state.placeChanged) return;
    state.placeChanged = false;
    state.lastSave = Date.now();
    try {
      savePlace(state.place);
    } catch (err) {
      report(err);
    }
  };

  /**
   * A room's or a scene's picture calms down (slower, softer) once the wheel has stayed on it for CALM_AFTER_MS with
   * nothing else on the front display; anything that changes what the front display is about starts it moving again.
   */
  const settle = (): void => {
    const room = state.rooms[state.cursor];
    const still = (state.phase === "rooms" || state.phase === "scenes") && state.card === null && state.hintCard < 0 && state.switching === null;
    const now = still ? `${state.phase}|${state.cursor}|${state.sceneCursor}|${room?.lit ?? ""}|${typeof state.book === "string" ? state.book : state.scenes.length}` : "";
    if (now === about) return;
    about = now;
    state.calm = false;
    timers.calm.cancel();
    if (still) {
      timers.calm.start(CALM_AFTER_MS, () => {
        state.calm = true;
        draw();
      });
    }
  };

  const draw = (led?: string): void => {
    if (state.stopped || state.phase === "boot") return;
    // Tips of a screen the app has left by itself (a bridge found, a failure): away, to show again next launch.
    if (state.hintCard >= 0 && !hintFits(state.hintSet, state.phase)) {
      state.hintCard = -1;
      timers.hint.cancel();
    }
    frames += 1;
    settle();
    const shown: SceneList = typeof state.book === "string" ? state.book : state.scenes;
    screen.show(
      frame({
        phase: state.phase,
        card: state.card,
        hintCard: state.hintCard,
        hintSet: state.hintSet,
        option: state.option,
        found: state.found,
        pairLeft: Math.max(0, Math.ceil((state.pairUntil - Date.now()) / 1000)),
        pairSeconds: PAIR_SECONDS,
        address: state.address,
        demo: state.demo,
        fromSetup: state.fromSetup,
        problem: state.problem,
        problemPage: state.problemPage,
        web: state.web,
        canRetry: state.retry !== null,
        rooms: state.rooms,
        cursor: state.cursor,
        scenes: shown,
        sceneCursor: state.sceneCursor,
        sceneColors: typeof state.book === "string" || state.scenes.length === 0 ? null : tintOf(state.scenes[state.sceneCursor].id),
        dimPercent: state.dimPercent,
        dimNudge: state.dimNudge,
        dimFrom: state.dimFrom,
        switching: state.switching !== null && state.rooms[state.cursor]?.id === state.switchedRoom ? state.switching : null,
        calm: state.calm,
      }),
      led,
    );
  };

  return {
    state,
    timers,
    routes: { begin: NOT_YET, toSetup: NOT_YET, startPairing: NOT_YET, watchSettings: NOT_YET, connectTo: NOT_YET, startDemo: NOT_YET, loadHome: NOT_YET },
    draw,
    draws: () => frames,
    say(card, ms, led) {
      state.card = card;
      timers.card.start(ms, () => {
        state.card = null;
        draw();
      });
      draw(led);
    },
    play: (sound) => player.play(sound),
    report,
    remember(paired) {
      state.paired = paired;
      try {
        savePaired(paired);
      } catch (err) {
        report(err);
      }
    },
    renew: () => (state.epoch += 1),
    current: (epoch) => epoch === state.epoch && !state.stopped,
    atHome: () => state.phase === "rooms" || state.phase === "scenes" || state.phase === "dim",
    room: () => state.rooms[state.cursor],
    tintOf,
    keepPlace(): void {
      // The demo home's rooms are not the real home's: its place is never saved over the real one.
      if (state.demo) return;
      state.placeChanged = true;
      if (timers.save.pending) return;
      const wait = state.lastSave + SAVE_EVERY_MS - Date.now();
      if (wait <= 0) savePlaceNow();
      else timers.save.start(wait, savePlaceNow);
    },
    savePlaceNow,
  };
}
