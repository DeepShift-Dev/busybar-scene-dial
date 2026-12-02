// Commands to the lights: a room on or off, a scene set, a brightness. The display shows what a command should do at
// once; the command then goes to the bridge, one at a time, and the room is read back a moment later, so the display
// ends up showing what the lights really did.
//
// While one command is on its way, newer presses wait in a line that keeps only the newest wish for each room and
// kind (line.ts). If a command fails, the line is emptied: the display is read back from the bridge, and nothing
// pressed while the bridge was not answering reaches the lights later on (on a slow bridge, a queue of switches once
// came through all at once and flashed the lights). Commands for a home the app has since left are dropped.
import { FALLBACK } from "./colors.ts";
import type { App } from "./context.ts";
import { homeFailed } from "./failures.ts";
import { failureOf, type Home, type Room } from "./home.ts";
import { createLine } from "./line.ts";
import { GREEN, RED, WHITE } from "./views.ts";

/** A room that was given a command is read back after this long: a scene sets its own brightness. */
const SETTLE_MS = 1200;
/** The lamp's switching animation: 18 frames at 25 a second. */
const SWITCH_MS = 760;
const CARD_MS = 1600;
const FAILED_MS = 2200;

/** What a command does, for the line: a newer command of the same kind for the same room takes its place. */
export type CommandKind = "power" | "scene" | "level";

interface Job {
  readonly target: Room;
  readonly home: Home;
  readonly run: (home: Home) => Promise<void>;
  /** The home it was for (the app's epoch then). */
  readonly epoch: number;
}

export interface Commands {
  /** Sends a command for a room: at once, or when the one on its way is done, unless a newer one of its kind comes. */
  send(target: Room, kind: CommandKind, run: (home: Home) => Promise<void>): void;
  /** Start: the room goes off if any of it is on, and on if it is off. */
  toggle(): void;
  /** OK on a scene: the room is set to it. */
  recall(): void;
}

export function createCommands(app: App, read: (id: string) => void): Commands {
  const { state, timers } = app;
  const line = createLine<Job>();
  /** Whether a command is on its way to the bridge. */
  let busy = false;
  /** How many scenes were set: the band's two element ids take turns by it. */
  let sweeps = 0;

  function send(target: Room, kind: CommandKind, run: (home: Home) => Promise<void>): void {
    const home = state.home;
    if (home === null) return;
    state.lastCommand = Date.now();
    // What the bridge says before the command arrives is of no use any more.
    timers.rest.cancel();
    line.add(`${target.id}/${kind}`, { target, home, run, epoch: state.epoch });
    next();
  }

  /** Sends the command at the front of the line, unless one is on its way. */
  function next(): void {
    if (busy) return;
    let job = line.take();
    while (job !== undefined && !app.current(job.epoch)) job = line.take();
    if (job === undefined) return;
    busy = true;
    const { target, home, run, epoch: mine } = job;
    const done = (): void => {
      busy = false;
      next();
    };
    run(home)
      .then(
        () => {
          if (!app.current(mine)) return;
          timers.settle.start(SETTLE_MS, () => read(target.id));
        },
        (err: unknown) => {
          // Nothing asked for while the bridge failed is sent later: the display is read back instead.
          line.clear();
          if (!app.current(mine)) return;
          const said = failureOf(err);
          if (said.trouble === "unauthorized" || said.trouble === "blocked") {
            homeFailed(app, said);
            return;
          }
          app.report(said);
          app.play("nope");
          app.say({ icon: "warn", loop: true, title: "Failed", note: said.trouble === "unreachable" ? "No answer" : "Bridge said no", color: WHITE }, FAILED_MS, RED);
          // The display showed what the command should have done: read what is true.
          state.lastCommand = 0;
          read(target.id);
        },
      )
      // Whatever goes wrong above, the next command still goes out.
      .catch(app.report)
      .then(done, done);
  }

  return {
    send,
    toggle(): void {
      const target = app.room();
      const on = target.lit === "off";
      target.lit = on ? "on" : "off";
      if (state.phase === "dim") state.dimPercent = on ? target.percent : 0;
      timers.dim.cancel();
      state.switching = on ? "turnon" : "turnoff";
      state.switchedRoom = target.id;
      timers.switching.start(SWITCH_MS, () => {
        state.switching = null;
        app.draw();
      });
      app.play("tick");
      app.draw();
      send(target, "power", (home) => home.power(target.id, on));
    },
    recall(): void {
      const target = app.room();
      const scene = state.scenes[state.sceneCursor];
      if (scene === undefined) {
        // A room with no scenes: say so, rather than doing nothing.
        app.play("nope");
        app.say({ icon: target.lit, loop: true, title: "No scenes", note: "Add one in app", color: WHITE }, CARD_MS);
        return;
      }
      target.lit = "on";
      if (state.place.scenes[target.id] !== scene.id) {
        state.place.scenes[target.id] = scene.id;
        app.keepPlace();
      }
      app.play("tick");
      // The band crosses in the scene's own colours, or in the swatches' own when they are not known.
      const colors = app.tintOf(scene.id);
      sweeps += 1;
      const sweep = { colors: colors !== null && colors.length > 0 ? colors : FALLBACK, turn: sweeps };
      app.say({ icon: "ok", loop: false, title: scene.name, note: "Scene set", color: GREEN, sweep }, CARD_MS);
      send(target, "scene", (home) => home.recall(target.id, scene.id));
    },
  };
}
