// The app's sounds, made by tools/make_sounds.py.
import { device } from "@shared/device";

/**
 * tick: a room was switched or a scene set; edge: the wheel turned past either end of brightness; paired: the bridge
 * gave the app its key; nope: something failed.
 */
export type Sound = "tick" | "edge" | "paired" | "nope";

/** How long each sound lasts, in ms: the lengths tools/make_sounds.py prints. */
const LASTS: Record<Sound, number> = { tick: 90, edge: 80, paired: 520, nope: 260 };
/** A sound this close to its end is left to end: a stop that comes too late is refused. */
const NEARLY_OVER_MS = 80;

export interface Player {
  play(sound: Sound): void;
  /** Stops the sound, if one is still playing. */
  stop(): void;
}

export function createPlayer(app: string, enabled: () => boolean, report: (err: unknown) => void): Player {
  /** When the sound that plays now ends, in ms since 1970. */
  let until = 0;
  return {
    play(sound: Sound): void {
      if (!enabled()) return;
      until = Date.now() + LASTS[sound];
      void device.AudioPlay({ application_name: app, path: `sounds/${sound}.snd` }).catch(report);
    },
    stop(): void {
      // The BUSY Bar refuses a stop when no sound plays: ask only while one does.
      if (Date.now() >= until - NEARLY_OVER_MS) return;
      until = 0;
      void device.AudioStop().catch(() => undefined);
    },
  };
}
