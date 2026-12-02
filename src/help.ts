// The lines at the bottom of the back display that name the controls, in one format on every screen: capitals, each
// pair "CONTROL: WHAT IT DOES", three spaces between pairs; Start/Pause, then OK, then the wheel on the first line;
// holds, then Back, on the last. Every control that does something on the screen is named, and Back always. They are in
// the small font, which reads well on the back display. Pure: tools/test_bridge.mjs checks every line against the small
// font's real widths (140 px at most).
//
// Where the first line would be too long its wheel pair moves down: on the brightness screen to the second line, and
// on the rooms screen, whose five controls two lines of 140 px cannot hold at three spaces apart, to a line of its own
// between the two.

const GAP = "   ";
const pairs = (...items: string[]): string => items.filter((item) => item !== "").join(GAP);

/**
 * What Back does: leave the app, stop what is going on, or go up one level, named by the screen it goes to in the
 * words the app already uses ("BACK: BACK" would read like a mistake on the bar).
 */
export type BackWord = "LEAVE" | "CANCEL" | "ROOMS" | "SCENES" | "SET UP";

export const HELP = {
  setup: ["START: DEMO HOME   OK: FIND BRIDGE", "BACK: LEAVE"],
  choose: ["OK: USE   TURN: PICK", "BACK: CANCEL"],
} as const;

/** The rooms: Back leaves the app, or goes back to Set up from a demo home opened there. */
export function roomsHelp(back: "LEAVE" | "SET UP"): string[] {
  return ["START: ON/OFF   OK: SCENES", "TURN: ROOM", `HOLD OK: BRIGHTNESS   BACK: ${back}`];
}

/** Brightness: OK and Back both go back to the screen it was opened from. */
export function dimHelp(from: "rooms" | "scenes"): string[] {
  return ["START: ON/OFF   OK: DONE", `TURN: BRIGHTNESS   BACK: ${from === "rooms" ? "ROOMS" : "SCENES"}`];
}

/** A room's scenes: OK sets one, or reads them again after a failure; nothing to set while they load. */
export function scenesHelp(scenes: "loading" | "failed" | "none" | "some"): string[] {
  const ok = scenes === "some" ? "OK: SET" : scenes === "failed" ? "OK: TRY AGAIN" : "";
  return [pairs("START: ON/OFF", ok, scenes === "some" ? "TURN: PICK" : ""), "HOLD OK: BRIGHTNESS   BACK: ROOMS"];
}

/** A screen where only Back does something: searching, pairing, connecting. */
export function backOnly(back: BackWord): string[] {
  return [`BACK: ${back}`];
}

/** A problem: OK tries again where it can; holding OK always goes back to Set up. */
export function problemHelp(canRetry: boolean, back: BackWord): string[] {
  return [...(canRetry ? ["OK: TRY AGAIN"] : []), `HOLD OK: SET UP   BACK: ${back}`];
}

/** Every line the app can show, for the width test. */
export function everyHelpLine(): string[] {
  const lines: string[] = [...roomsHelp("LEAVE"), ...roomsHelp("SET UP"), ...dimHelp("rooms"), ...dimHelp("scenes"), ...HELP.setup, ...HELP.choose];
  for (const kind of ["loading", "failed", "none", "some"] as const) lines.push(...scenesHelp(kind));
  for (const back of ["LEAVE", "CANCEL", "ROOMS", "SCENES", "SET UP"] as const) lines.push(...backOnly(back), ...problemHelp(true, back), ...problemHelp(false, back));
  return lines;
}
