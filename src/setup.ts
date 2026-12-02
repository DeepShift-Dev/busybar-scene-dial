// Finding the bridge and pairing with it: the demo home when the "Demo home" setting is on, else the "Bridge address"
// setting or the remembered bridge, else Set up (the search, or the demo home); then the link button, asked about until
// the bridge gives the app its key. Also the settings, read again every few seconds on every screen: a change made in
// the BUSY Bar's web page shows within five seconds (a new bridge address or Demo home switched is taken up at once,
// zones shown or not re-read the rooms; the rest is read where used).
import { cleanAddress, discover, pair } from "./bridge.ts";
import { loadConfig } from "./config.ts";
import { PAIR_SECONDS, type App } from "./context.ts";
import { showProblem } from "./failures.ts";
import type { Hints } from "./hints.ts";
import { failureOf } from "./home.ts";
import { badAddress, bridgeProblem, noBridgeFound, pairingTimedOut, searchProblem } from "./problems.ts";
import { GREEN } from "./views.ts";

/** How often the bridge is asked for a key while the app waits for its link button. */
const PAIR_EVERY_MS = 2000;
/** The settings are read again this often, on every screen. */
const SETTINGS_EVERY_MS = 4000;
/** How many answers in a row may fail before the app says the bridge does not answer. */
const MISSES = 3;
/** How long "Paired" shows. */
const PAIRED_MS = 1600;

export interface Setup {
  /**
   * Sets out from what is known: the demo home when the setting asks for it, else the address in the settings, else
   * the bridge that is remembered, else Set up.
   */
  begin(): void;
  toSetup(): void;
  search(): void;
  /** Talks to the bridge at this address: with the key the app has, else by pairing. */
  useBridge(address: string): void;
  startPairing(): void;
  /** Reads the settings again every few seconds, from now on: changes are taken up at once. */
  watchSettings(): void;
}

export function createSetup(app: App, hints: Hints): Setup {
  const { state, timers } = app;

  function watchSettings(): void {
    if (state.stopped || timers.settings.pending) return;
    timers.settings.start(SETTINGS_EVERY_MS, () => {
      void loadConfig()
        .then((loaded) => {
          if (state.stopped) return;
          const was = state.config;
          if (loaded !== null) state.config = loaded;
          watchSettings();
          if (loaded === null) return;
          if (loaded.bridge !== was.bridge || loaded.demo !== was.demo) begin();
          else if (loaded.zones !== was.zones && app.atHome()) app.routes.loadHome();
        })
        .catch((err: unknown) => {
          app.report(err);
          watchSettings();
        });
    });
  }

  function startPairing(): void {
    const mine = app.renew();
    state.phase = "pairing";
    state.problem = null;
    timers.retry.cancel();
    state.pairUntil = Date.now() + PAIR_SECONDS * 1000;
    state.misses = 0;
    const ask = (): void => {
      if (!app.current(mine)) return;
      if (Date.now() >= state.pairUntil) {
        showProblem(app, pairingTimedOut(), startPairing);
        return;
      }
      pair(state.address).then(
        (key) => {
          if (!app.current(mine)) return;
          if (key === null) {
            state.misses = 0;
            app.draw();
            timers.pair.start(PAIR_EVERY_MS, ask);
            return;
          }
          app.remember({ address: state.address, key });
          app.play("paired");
          app.say({ icon: "ok", loop: false, title: "Paired", note: "Reading rooms", color: GREEN }, PAIRED_MS, GREEN);
          app.routes.connectTo(key);
        },
        (err: unknown) => {
          if (!app.current(mine)) return;
          const said = failureOf(err);
          state.misses += 1;
          // The first request after launch sometimes finds the line not ready: a missed answer or two is asked again.
          if (said.trouble === "unreachable" && state.misses < MISSES) {
            timers.pair.start(PAIR_EVERY_MS, ask);
            return;
          }
          app.report(said);
          showProblem(app, bridgeProblem(said, state.address, state.web), startPairing);
        },
      );
    };
    watchSettings();
    app.draw();
    ask();
  }

  function useBridge(address: string): void {
    app.renew();
    for (const timer of [timers.pair, timers.retry, timers.watch]) timer.cancel();
    state.address = address;
    // The key is tried at a new address too: a bridge keeps its keys when its address changes.
    const key = state.paired?.key ?? "";
    if (state.paired?.address !== address) app.remember({ address, key });
    if (key !== "") app.routes.connectTo(key);
    else startPairing();
  }

  function search(): void {
    const mine = app.renew();
    state.phase = "searching";
    state.fromSetup = true;
    state.problem = null;
    app.draw();
    discover().then(
      (bridges) => {
        if (!app.current(mine)) return;
        if (bridges.length === 1) {
          useBridge(bridges[0]);
        } else if (bridges.length > 1) {
          state.found = bridges;
          state.option = 0;
          state.phase = "choose";
          app.draw();
        } else {
          showProblem(app, noBridgeFound(state.web), search);
        }
      },
      (err: unknown) => {
        if (!app.current(mine)) return;
        app.report(err);
        showProblem(app, searchProblem(failureOf(err), state.web), search);
      },
    );
  }

  function toSetup(): void {
    app.renew();
    state.phase = "setup";
    state.fromSetup = false;
    state.problem = null;
    state.option = 0;
    for (const timer of [timers.pair, timers.retry, timers.watch]) timer.cancel();
    watchSettings();
    hints.start("setup", 0);
    app.draw();
  }

  function begin(): void {
    state.fromSetup = false;
    state.home = null;
    if (state.config.demo) {
      // Nothing goes to the bridge: whatever was under way with it stops, and the pairing is kept for later.
      state.problem = null;
      for (const timer of [timers.pair, timers.retry, timers.watch]) timer.cancel();
      app.routes.startDemo();
      return;
    }
    const typed = state.config.bridge;
    if (typed !== "") {
      const address = cleanAddress(typed);
      if (address === null) {
        state.address = typed;
        showProblem(app, badAddress(typed, state.web), null);
      } else {
        useBridge(address);
      }
    } else if (state.paired !== null) {
      useBridge(state.paired.address);
    } else {
      toSetup();
    }
  }

  return { begin, toSetup, search, useBridge, startPairing, watchSettings };
}
