// The room and scene screens: reading the home (rooms first, then every room's scenes), keeping the room on the
// display true to the lights (they are switched at the wall and from phones too), and moving the wheel among them.
import { connect } from "./bridge.ts";
import type { App } from "./context.ts";
import { demoHome } from "./demo.ts";
import { homeFailed, showProblem } from "./failures.ts";
import type { Hints } from "./hints.ts";
import { failureOf, firstRoom, keepOnly, scenesOf, type Home } from "./home.ts";
import { wrap } from "./input.ts";
import { noRooms } from "./problems.ts";

/** How often the room on the display is read again; less often when nobody is at the wheel. */
const WATCH_MS = 8000;
const WATCH_IDLE_MS = 30000;
const IDLE_AFTER_MS = 120000;
/** A room the wheel rests on is read after this long. */
const REST_MS = 600;
/** What the bridge says about a room this soon after a command may be from before it: it is not shown. */
const COMMAND_IN_FLIGHT_MS = 1100;
/** How many answers in a row may fail before the app says the bridge does not answer. */
const MISSES = 3;
/**
 * Opening a room reads its scenes anew, for scenes made in the lights app since, unless they were read this
 * recently: turning in and out of rooms does not ask the bridge each time.
 */
const SCENES_FRESH_MS = 10000;
/** How long "Paired" shows, which the first hint card waits for. */
const PAIRED_CARD_MS = 1600;
/**
 * A scene's colours are read once the wheel has rested on it this long: turning past scenes asks the bridge nothing.
 */
const TINT_REST_MS = 250;
/** No more scenes' colours are kept than this; past it the app starts over (a scene is read again when shown). */
const TINTS_KEPT = 120;

export interface Rooms {
  connectTo(key: string): void;
  startDemo(): void;
  loadHome(): void;
  /** Reads every room's scenes; with scenes already read, they stay on screen until the new ones are in. */
  loadScenes(): void;
  /** Opens the room the wheel is on: its scenes, read anew unless they were read a moment ago. */
  enterScenes(): void;
  /** Shows the open room's scenes from those read, keeping the wheel on `keep` when it is among them. */
  openScenes(keep?: string): void;
  /** Reads one room again, and shows it if it changed. */
  read(id: string): void;
  turnRooms(clicks: number): void;
  turnScenes(clicks: number): void;
}

export function createRooms(app: App, hints: Hints): Rooms {
  const { state, timers } = app;

  const forgetHome = (): void => {
    state.rooms = [];
    state.cursor = 0;
    state.book = "loading";
    state.booked = 0;
    state.booking = -1;
    state.keptRoom = null;
    state.scenes = [];
    state.tints = {};
    state.tinting = false;
    timers.tint.cancel();
    state.reading = false;
    state.misses = 0;
  };

  const startHome = (home: Home, demo: boolean): void => {
    app.renew();
    // Another home (the demo home switched, or a new bridge): its rooms are read with "Connecting" showing, never
    // under the last home's screen.
    state.phase = "connecting";
    state.demo = demo;
    state.home = home;
    forgetHome();
    loadHome();
  };

  function openScenes(keep?: string): void {
    if (typeof state.book === "string") return;
    const room = app.room();
    if (state.keptRoom !== null && state.keptRoom !== room.id) {
      // The book holds only the room that was on screen when the scenes were read anew: this room's come with the
      // new book (read again if that reading failed).
      state.keptRoom = null;
      state.book = "loading";
      state.scenes = [];
      state.sceneCursor = 0;
      loadScenes();
      return;
    }
    state.scenes = scenesOf(state.book, room.id);
    const wanted = keep ?? state.place.scenes[room.id];
    state.sceneCursor = Math.max(0, state.scenes.findIndex((scene) => scene.id === wanted));
    tint();
  }

  /**
   * Reads the colours of the scene the wheel is on, then of its neighbours, so the next turn shows them at once:
   * one scene at a time, and none twice. Stops when the scene screen closes or the wheel moves on (tint() again).
   */
  function readTints(): void {
    const from = state.home;
    // Not while a list of scenes streams in: that answer takes the most memory the app ever uses.
    if (from === null || state.tinting || state.booking !== -1 || state.phase !== "scenes" || typeof state.book === "string") return;
    const count = state.scenes.length;
    if (count === 0) return;
    const at = state.sceneCursor;
    const wanted = [at, (at + 1) % count, (at + count - 1) % count].map((place) => state.scenes[place].id).find((id) => state.tints[id] === undefined);
    if (wanted === undefined) return;
    const mine = state.epoch;
    state.tinting = true;
    from.colors(wanted).then(
      (colors) => {
        state.tinting = false;
        if (!app.current(mine)) return;
        if (Object.keys(state.tints).length >= TINTS_KEPT) state.tints = {};
        state.tints[wanted] = colors.join(",");
        if (state.phase === "scenes" && state.scenes[state.sceneCursor]?.id === wanted) app.draw();
        readTints();
      },
      (err: unknown) => {
        state.tinting = false;
        if (!app.current(mine)) return;
        // The swatches keep their own colours; the scene is read again when the wheel next rests on it. A key the
        // bridge no longer knows shows with the next command or reading of the room.
        app.report(err);
      },
    );
  }

  /** Reads the colours of the scene the wheel is on, once it rests there. */
  function tint(): void {
    timers.tint.start(TINT_REST_MS, readTints);
  }

  function loadScenes(): void {
    const mine = state.epoch;
    const from = state.home;
    if (from === null || state.booking === mine) return;
    state.booking = mine;
    if (typeof state.book === "string") {
      state.book = "loading";
    } else {
      // Only the scenes of the room the wheel is on are kept while the new book is read: two books are never held.
      const room = state.rooms[state.cursor]?.id ?? null;
      state.book = keepOnly(state.book, room);
      state.keptRoom = room;
    }
    from.scenes().then(
      (read) => {
        if (state.booking === mine) state.booking = -1;
        if (!app.current(mine)) return;
        state.booked = Date.now();
        const showing = state.phase === "scenes" && typeof state.book !== "string" ? state.scenes[state.sceneCursor]?.id : undefined;
        state.keptRoom = null;
        state.book = read;
        if (state.phase === "scenes") openScenes(showing);
        app.draw();
      },
      (err: unknown) => {
        if (state.booking === mine) state.booking = -1;
        if (!app.current(mine)) return;
        const said = failureOf(err);
        if (said.trouble === "unauthorized" || said.trouble === "blocked") {
          homeFailed(app, said);
          return;
        }
        // The rooms still work without their scenes: OK in a room tries again. Kept scenes stay on screen; another
        // room's are read again when it is opened.
        app.report(said);
        if (typeof state.book === "string") state.book = "failed";
        app.draw();
      },
    );
  }

  function read(id: string): void {
    const from = state.home;
    if (from === null || state.reading || !app.atHome()) return;
    const mine = state.epoch;
    state.reading = true;
    from.room(id).then(
      (fresh) => {
        state.reading = false;
        if (!app.current(mine)) return;
        state.misses = 0;
        if (fresh === null) {
          // The room is gone from the home: read the home anew.
          loadHome();
          return;
        }
        if (Date.now() - state.lastCommand < COMMAND_IN_FLIGHT_MS || timers.dim.pending) return;
        const known = state.rooms.find((each) => each.id === id);
        if (known === undefined || (known.lit === fresh.lit && known.percent === fresh.percent)) return;
        known.lit = fresh.lit;
        known.percent = fresh.percent;
        if (state.phase === "dim" && known === app.room()) state.dimPercent = fresh.lit === "off" ? 0 : fresh.percent;
        app.draw();
      },
      (err: unknown) => {
        state.reading = false;
        if (!app.current(mine)) return;
        const said = failureOf(err);
        state.misses += 1;
        if (said.trouble === "unauthorized" || said.trouble === "blocked" || state.misses >= MISSES) homeFailed(app, said);
      },
    );
  }

  const watch = (): void => {
    if (state.stopped || !app.atHome()) return;
    timers.watch.start(Date.now() - state.lastInput > IDLE_AFTER_MS ? WATCH_IDLE_MS : WATCH_MS, () => {
      if (!app.atHome()) return;
      read(app.room().id);
      watch();
    });
  };

  function loadHome(): void {
    const mine = app.renew();
    const from = state.home;
    if (from === null) return;
    if (!app.atHome()) {
      state.phase = "connecting";
      state.problem = null;
      app.draw();
    }
    from.rooms(state.config.zones).then(
      (list) => {
        if (!app.current(mine)) return;
        if (list.length === 0) {
          showProblem(app, noRooms(), loadHome);
          return;
        }
        state.rooms = list;
        state.cursor = firstRoom(list, state.place.room);
        state.phase = "rooms";
        state.problem = null;
        state.misses = 0;
        timers.retry.cancel();
        // The first hint card waits for a word that is showing ("Paired") to go.
        hints.start("rooms", state.card !== null ? PAIRED_CARD_MS : 0);
        app.draw();
        watch();
        loadScenes();
      },
      (err: unknown) => {
        if (!app.current(mine)) return;
        homeFailed(app, failureOf(err));
      },
    );
  }

  return {
    connectTo: (key) => startHome(connect(state.address, key), false),
    startDemo: () => startHome(demoHome(), true),
    loadHome,
    loadScenes,
    enterScenes(): void {
      state.phase = "scenes";
      openScenes();
      app.draw();
      if (typeof state.book !== "string" && Date.now() - state.booked > SCENES_FRESH_MS) loadScenes();
    },
    openScenes,
    read,
    turnRooms(clicks: number): void {
      state.cursor = wrap(state.cursor, clicks, state.rooms.length);
      const id = app.room().id;
      if (state.place.room !== id) {
        state.place.room = id;
        app.keepPlace();
      }
      app.draw();
      // A room the wheel rests on is read anew: it may have been switched since the app last looked.
      timers.rest.start(REST_MS, () => read(app.room().id));
    },
    turnScenes(clicks: number): void {
      if (typeof state.book !== "string") state.sceneCursor = wrap(state.sceneCursor, clicks, state.scenes.length);
      app.draw();
      tint();
    },
  };
}
