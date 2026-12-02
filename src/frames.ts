// What the displays show in each phase of the app, worked out from a read-only view of its state. Nothing here
// changes anything: main.ts keeps the state and calls frame() whenever it changes.
import { HELP, backOnly, problemHelp } from "./help.ts";
import type { Room } from "./home.ts";
import { webPage, type Problem } from "./problems.ts";
import type { Element } from "./screen.ts";
import type { HintSet } from "./store.ts";
import {
  WHITE,
  cardFront,
  choiceFront,
  dimBack,
  dimFront,
  hintFront,
  pairFront,
  roomFront,
  roomsBack,
  sceneFront,
  scenesBack,
  setupFront,
  wordsBack,
  type Card,
  type SceneList,
  type Switching,
} from "./views.ts";

/**
 * Where the app is. boot: reading the settings. setup: no bridge known, OK looks for it (or Start/Pause opens the
 * demo). searching: asking the search service. choose: several bridges were found. pairing: waiting for the link
 * button. connecting: reading the rooms. problem: something is wrong, and the screen says what. rooms, scenes, dim: the
 * remote itself.
 */
export type Phase = "boot" | "setup" | "searching" | "choose" | "pairing" | "connecting" | "problem" | "rooms" | "scenes" | "dim";

/** On a problem, the front display's second line takes turns with this: what holding OK does there. */
export const HOLD_OK_NOTE = "Hold OK: set up";

/** Whether a set of tips belongs on the screen of this phase: Set up's on Set up, the remote's on the remote. */
export function hintFits(set: HintSet, phase: Phase): boolean {
  return set === "setup" ? phase === "setup" : phase === "rooms" || phase === "scenes" || phase === "dim";
}

export interface View {
  readonly phase: Phase;
  /** A word shown for a moment over the phase's own screen. */
  readonly card: Card | null;
  /** The first launch's hint card that is showing, of which set; -1 when none is. */
  readonly hintCard: number;
  readonly hintSet: HintSet;
  /** Where the wheel is in a choice: Set up's options, or the bridges found. */
  readonly option: number;
  readonly found: readonly string[];
  /** Pairing: seconds left of how many. */
  readonly pairLeft: number;
  readonly pairSeconds: number;
  readonly address: string;
  readonly demo: boolean;
  /** True when the person came here from Set up: Back goes back there instead of leaving. */
  readonly fromSetup: boolean;
  readonly problem: Problem | null;
  /** 0: the problem's own note on the front display; 1: what holding OK does. */
  readonly problemPage: number;
  /** The BUSY Bar's own address, for its web page; null when not known. */
  readonly web: string | null;
  /** Whether OK does something about the problem. */
  readonly canRetry: boolean;
  readonly rooms: readonly Room[];
  readonly cursor: number;
  readonly scenes: SceneList;
  readonly sceneCursor: number;
  /** The colours of the scene the wheel is on: null until they are known, none when it has none. */
  readonly sceneColors: readonly string[] | null;
  readonly dimPercent: number;
  /** The meter's nudge past either end: -1, 0 or 1. */
  readonly dimNudge: number;
  /** The screen brightness was opened from, where OK and Back go back to. */
  readonly dimFrom: "rooms" | "scenes";
  /** The lamp's switching animation, while it plays on the room showing. */
  readonly switching: Switching | null;
  /** The wheel has stayed on this room or scene a few seconds: its picture moves slower and softer. */
  readonly calm: boolean;
}

function front(view: View): Element[] {
  if (view.card !== null) return cardFront(view.card);
  if (view.hintCard >= 0) return hintFront(view.hintSet, view.hintCard);
  const room = view.rooms[view.cursor];
  switch (view.phase) {
    case "setup":
      return setupFront();
    case "searching":
      return cardFront({ icon: "search", loop: true, title: "Searching", note: "for a bridge", color: WHITE });
    case "choose":
      return choiceFront(view.found[view.option], "OK: use it", view.option, view.found.length);
    case "pairing":
      return pairFront(view.pairLeft, view.pairSeconds);
    case "connecting":
      return cardFront({ icon: "search", loop: true, title: "Connecting", note: view.demo ? "demo home" : view.address, color: WHITE });
    case "problem":
      return view.problem === null ? [] : cardFront({ icon: "warn", loop: true, title: view.problem.title, note: view.problemPage === 1 ? HOLD_OK_NOTE : view.problem.note, color: WHITE });
    case "rooms":
      return roomFront(room, view.cursor, view.rooms.length, view.switching, view.calm);
    case "scenes":
      return sceneFront(room, view.scenes, view.sceneCursor, view.sceneColors, view.calm);
    case "dim":
      return dimFront(view.dimPercent, view.dimNudge);
    default:
      return [];
  }
}

function back(view: View): Element[] {
  const room = view.rooms[view.cursor];
  switch (view.phase) {
    case "setup":
      return wordsBack("No bridge set up yet", ["Find bridge asks the", "maker's online search.", "Or type its address", ...webPage(view.web)], HELP.setup);
    case "searching":
      return wordsBack("Scene Dial", ["Asking the bridge maker's", "online search which", "bridges are on this", "network."], backOnly("CANCEL"));
    case "choose":
      return wordsBack("Scene Dial", ["More than one bridge", "was found. Pick yours", "by its address."], HELP.choose);
    case "pairing":
      return wordsBack("Pair with bridge", ["Press the large button", "on the bridge now.", "Bridge address:", view.address], backOnly(view.fromSetup ? "CANCEL" : "LEAVE"));
    case "connecting":
      return wordsBack("Scene Dial", ["Reading the rooms of", view.demo ? "the demo home." : view.address], backOnly("LEAVE"));
    case "problem":
      return view.problem === null ? [] : wordsBack("Scene Dial", view.problem.lines, problemHelp(view.canRetry, view.fromSetup ? "SET UP" : "LEAVE"));
    case "rooms":
      return roomsBack(view.demo ? "Demo home" : "Rooms", view.rooms, view.cursor, view.demo && view.fromSetup ? "SET UP" : "LEAVE");
    case "scenes":
      return scenesBack(room, view.scenes, view.sceneCursor);
    case "dim":
      return dimBack(room, view.dimPercent, view.dimFrom);
    default:
      return [];
  }
}

/** Both displays for this view. */
export function frame(view: View): Element[] {
  return view.phase === "boot" ? [] : [...front(view), ...back(view)];
}
