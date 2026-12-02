// The app's settings. They are read when the app starts and again every few seconds on every screen (setup.ts), so a
// change made in the BUSY Bar's web page shows within five seconds.
import { loadValues } from "@shared/settings";

export interface Config {
  /** The "Bridge address" field as typed; "" to search for the bridge. */
  readonly bridge: string;
  /** "Demo home": the made-up home at every launch, the bridge never contacted (the pairing is kept). */
  readonly demo: boolean;
  /** Whether zones are listed after the rooms. */
  readonly zones: boolean;
  /** The percent of brightness a click of the wheel adds or takes. */
  readonly step: number;
  readonly sounds: boolean;
  /** "Show tips": the first-launch tips once, or at every launch. */
  readonly tips: "once" | "always";
}

/** Also what the app goes by when the settings cannot be read: tips then show only once. */
export const DEFAULTS: Config = { bridge: "", demo: false, zones: true, step: 10, sounds: true, tips: "once" };

/** The settings as saved; null when the BUSY Bar did not answer. */
export async function loadConfig(): Promise<Config | null> {
  const values = await loadValues();
  if (values === null) return null;
  const step = Number(values.step);
  return {
    bridge: typeof values.bridge === "string" ? values.bridge.trim() : "",
    demo: values.demo === true,
    zones: values.zones !== false,
    step: Number.isFinite(step) ? Math.min(25, Math.max(5, Math.round(step))) : DEFAULTS.step,
    sounds: values.sounds !== false,
    tips: values.tips === "always" ? "always" : "once",
  };
}
