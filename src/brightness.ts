// The brightness screen: the wheel sets the room's brightness in steps, down to off. The display follows every
// click; the bridge is sent the latest one at most once a second, its maker's limit for commands to a room. A turn
// past off or full nudges the meter a pixel and back, with a soft low note: it shows with sounds off too.
import type { App } from "./context.ts";
import type { Commands } from "./commands.ts";

/** A bridge wants no more than one command to a room per second. */
const COMMAND_EVERY_MS = 1000;
/** How long the meter stays nudged at either end. */
const NUDGE_MS = 180;

export interface Brightness {
  open(): void;
  /** Back to the screen brightness was opened from. */
  close(): void;
  turn(clicks: number): void;
  /** Sends at once a brightness still waiting for its turn (the app is being left). */
  flush(): void;
}

export function createBrightness(app: App, commands: Commands, openScenes: (keep?: string) => void): Brightness {
  const { state, timers } = app;

  const send = (): void => {
    const target = app.room();
    // The home was left while a brightness waited (another home is being read): it is not sent.
    if (target === undefined) return;
    const percent = state.dimPercent;
    commands.send(target, "level", (home) => (percent === 0 ? home.power(target.id, false) : home.dim(target.id, percent)));
  };

  return {
    open(): void {
      state.dimFrom = state.phase === "scenes" ? "scenes" : "rooms";
      state.dimPercent = app.room().lit === "off" ? 0 : app.room().percent;
      state.phase = "dim";
      app.draw();
    },
    close(): void {
      state.phase = state.dimFrom;
      // Scenes that arrived while brightness was showing.
      if (state.phase === "scenes") openScenes(state.scenes[state.sceneCursor]?.id);
      app.draw();
    },
    turn(clicks: number): void {
      const step = state.config.step;
      const next = clicks > 0 ? Math.floor(state.dimPercent / step) * step + step : Math.ceil(state.dimPercent / step) * step - step;
      const percent = Math.max(0, Math.min(100, next));
      if (percent === state.dimPercent) {
        // At the end already: nudge, and the note once per nudge (one turn sends several clicks).
        if (!timers.nudge.pending) app.play("edge");
        state.dimNudge = clicks > 0 ? 1 : -1;
        app.draw();
        timers.nudge.start(NUDGE_MS, () => {
          state.dimNudge = 0;
          app.draw();
        });
        return;
      }
      state.dimPercent = percent;
      const target = app.room();
      target.lit = percent === 0 ? "off" : "on";
      if (percent > 0) target.percent = percent;
      app.draw();
      // The last place the wheel came to is what is sent.
      if (!timers.dim.pending) timers.dim.start(Math.max(0, state.lastCommand + COMMAND_EVERY_MS - Date.now()), send);
    },
    flush(): void {
      if (!timers.dim.pending) return;
      timers.dim.cancel();
      send();
    },
  };
}
