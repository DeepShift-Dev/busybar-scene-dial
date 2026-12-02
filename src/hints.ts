// The first-launch tips: short cards, one control each, that follow each other by themselves. Set up has its own two
// (the first launch may stop there, waiting for a bridge); the remote's four start when the rooms are first shown.
//
// While a card shows, any control moves on to the next card and does nothing else, so no card is skipped and nothing
// happens by accident; a turn of the wheel counts once (one turn sends several clicks). Back puts the cards away and
// stays in the app. A set counts as seen once its last card has shown, or Back put it away: closed before that, it
// shows again at the next launch. With "Show tips: Always" each set shows at every launch.
import type { App } from "./context.ts";
import { hintSeen, markHintSeen, type HintSet } from "./store.ts";
import { hintCount } from "./views.ts";

/** How long each card stays when no control moves it on. */
const HINT_CARD_MS = 2600;
/**
 * A wheel turn this soon after a card came up does not move it on: one turn of the wheel sends several clicks, and
 * the rest of a turn that moved on one card must not skip the next.
 */
const TURN_GUARD_MS = 600;

export interface Hints {
  /** Starts a set's cards after `delayMs`, unless it was seen (or shown already since the app opened). */
  start(set: HintSet, delayMs: number): void;
  /** Whether a card shows: then a control only moves the cards on. */
  showing(): boolean;
  /**
   * A control used while a card shows: the next card, or the end after the last. A turn too soon counts for nothing.
   */
  step(turn: boolean): void;
  /** Back while a card shows: the cards go, for good. */
  dismiss(): void;
  /** Takes the cards away without counting them seen: the app is closing, or its screen changed by itself. */
  drop(): void;
}

export function createHints(app: App): Hints {
  const { state, timers } = app;
  /** The sets started since the app opened: each shows at most once a launch. */
  const started: Record<HintSet, boolean> = { setup: false, rooms: false };
  let shownAt = 0;

  const seen = (): void => {
    try {
      markHintSeen(state.hintSet);
    } catch (err) {
      app.report(err);
    }
  };

  const finish = (): void => {
    state.hintCard = -1;
    timers.hint.cancel();
  };

  const show = (card: number): void => {
    state.hintCard = card;
    shownAt = Date.now();
    if (card === hintCount(state.hintSet) - 1) seen();
    timers.hint.start(HINT_CARD_MS, next);
  };

  function next(): void {
    if (state.hintCard < 0) return;
    if (state.hintCard + 1 < hintCount(state.hintSet)) show(state.hintCard + 1);
    else finish();
    app.draw();
  }

  return {
    start(set: HintSet, delayMs: number): void {
      if (started[set] || (state.config.tips !== "always" && hintSeen(set))) return;
      started[set] = true;
      const begin = (): void => {
        if (state.stopped) return;
        state.hintSet = set;
        show(0);
        app.draw();
      };
      if (delayMs > 0) timers.hint.start(delayMs, begin);
      else begin();
    },
    showing: () => state.hintCard >= 0,
    step(turn: boolean): void {
      if (state.hintCard < 0 || (turn && Date.now() - shownAt < TURN_GUARD_MS)) return;
      next();
    },
    dismiss(): void {
      if (state.hintCard < 0) return;
      seen();
      finish();
      app.draw();
    },
    drop: finish,
  };
}
