// What the app says when something is wrong: a title and a short note for the front display, a few lines for the
// back display, in words a person can act on. The app decides what OK does about each one.
import type { Failure } from "./home.ts";

export interface Problem {
  readonly title: string;
  readonly note: string;
  /** The back display's lines: at most five, of about 26 letters. */
  readonly lines: readonly string[];
  /** True when the app tries again by itself now and then. */
  readonly again: boolean;
}

/** About how many letters fit on a line of the back display. */
const LINE_LETTERS = 26;

function problem(title: string, note: string, lines: readonly string[], again = false): Problem {
  return { title, note, lines, again };
}

/**
 * Where an address is typed: the BUSY Bar's own web page, by its address when the bar gave it (`ip`), as two lines
 * that follow "Or type its address".
 */
export function webPage(ip: string | null): string[] {
  return ip === null ? ["in the bar's web page,", "Apps > Scene Dial."] : [`at ${ip} > Apps`, "> Scene Dial."];
}

/** The bridge maker's search service did not help. `web`: the BUSY Bar's address, where the bridge's is typed. */
export function searchProblem(said: Failure, web: string | null): Problem {
  if (said.trouble === "busy") {
    return problem("Try later", "Search is busy", ["The online search asks", "to wait a few minutes.", "Or type its address", ...webPage(web)]);
  }
  return problem("No search", "OK: try again", ["The online search did not", "answer. Is the bar online?", "Or type its address", ...webPage(web)]);
}

export function noBridgeFound(web: string | null): Problem {
  return problem("No bridge", "was found", ["The search knows of no", "bridge on this network.", "Type its address", ...webPage(web)]);
}

/** The bridge at `address` would not do what was asked. */
export function bridgeProblem(said: Failure, address: string, web: string | null): Problem {
  switch (said.trouble) {
    case "unreachable":
      return problem("No answer", "OK: try again", ["The bridge did not", "answer at", address, "Is it on, and on this", "network?"], true);
    case "blocked":
      return problem("Bridge refuses", "Secure only", ["The bridge takes only", "secure links (HTTPS),", "which a BUSY Bar cannot", "make to a bridge."]);
    case "refused":
      return problem("Bridge error", "OK: try again", [
        "The bridge answered",
        "with an error:",
        said.detail.slice(0, LINE_LETTERS),
        said.detail.slice(LINE_LETTERS, 2 * LINE_LETTERS),
      ]);
    default:
      return problem("Not a bridge", "Check address", ["Not a lights bridge at", address.slice(0, LINE_LETTERS), "Fix its address", ...webPage(web)]);
  }
}

export function badAddress(typed: string, web: string | null): Problem {
  return problem("Bad address", "Check settings", ["Not an address:", typed.slice(0, LINE_LETTERS), "Fix the bridge address", ...webPage(web)]);
}

export function pairingTimedOut(): Problem {
  return problem("Timed out", "OK: try again", ["The bridge's button was", "not pressed in time.", "Press OK here, then the", "large button on the", "bridge."]);
}

export function noRooms(): Problem {
  return problem("No rooms", "OK: look again", ["The bridge has no rooms.", "Make rooms in your", "lights app, then press", "OK here."]);
}
