// Scene Dial: a wheel remote for the lights of a home, through the home's lights bridge.
//
//   Rooms        wheel: pick a room            Start: the room on or off
//                OK: the room's scenes         hold OK: brightness            Back: leave
//   Scenes       wheel: pick a scene           OK: set it                     Start: the room on or off
//                hold OK: brightness           Back: back to the rooms
//   Brightness   wheel: brighter or dimmer, down to off                      OK or Back: done
//
// Before that, once: the app finds the bridge (the "Bridge address" setting, or a search the person starts with OK on
// Set up), asks for the bridge's link button to be pressed, and keeps the key the bridge gives it. A demo home that
// lives in the app shows every screen without a bridge: Start/Pause on Set up, or the "Demo home" setting. On a
// problem, OK tries again and holding OK goes back to Set up. A press held a moment too long still counts (input.ts):
// where holding OK has no job, it does what OK does.
//
// This file only wires the parts together and says what each control does where:
//   context.ts     the state the parts share, drawing, sound, reporting
//   setup.ts       finding the bridge and pairing          rooms.ts       the room and scene screens
//   commands.ts    on, off, scenes                         brightness.ts  the brightness screen
//   failures.ts    what is wrong and what OK does          hints.ts       the first launch's cards
//   bridge.ts      all talk with the bridge                frames.ts      what each screen draws
import { device } from "@shared/device";
import manifest from "./appmeta/manifest.json";
import { createBrightness } from "./brightness.ts";
import { createCommands } from "./commands.ts";
import { DEFAULTS, loadConfig } from "./config.ts";
import { createApp } from "./context.ts";
import { createHints } from "./hints.ts";
import { intentOf, wrap, type Intent } from "./input.ts";
import { createRooms } from "./rooms.ts";
import { createScreen } from "./screen.ts";
import { createSetup } from "./setup.ts";
import { createPlayer } from "./sound.ts";

const APP = manifest.id;

function main(): void {
  // The screen and the player report through the app, which is built from them: the arrows run only later.
  const screen = createScreen(APP, device, (err) => app.report(err));
  const player = createPlayer(APP, () => app.state.config.sounds, (err) => app.report(err));
  const app = createApp(APP, screen, player);
  const { state, timers } = app;

  const hints = createHints(app);
  const setup = createSetup(app, hints);
  const rooms = createRooms(app, hints);
  const commands = createCommands(app, rooms.read);
  const brightness = createBrightness(app, commands, rooms.openScenes);
  app.routes = {
    begin: setup.begin,
    toSetup: setup.toSetup,
    startPairing: setup.startPairing,
    watchSettings: setup.watchSettings,
    connectTo: rooms.connectTo,
    startDemo: rooms.startDemo,
    loadHome: rooms.loadHome,
  };

  const leave = (): void => {
    // A brightness the wheel came to in the last second still goes out.
    brightness.flush();
    state.stopped = true;
    // Tips not yet seen to the end show again next time.
    hints.drop();
    app.savePlaceNow();
    for (const timer of Object.values(timers)) timer.cancel();
    player.stop();
    screen.close();
    // Not from inside the handler: with nothing else left, the unbind ends the app while this still runs.
    setTimeout(unbind, 0);
  };

  /** What each control does, in each phase. */
  const act = (intent: Intent): void => {
    const kind = intent.kind;
    const clicks = intent.kind === "turn" ? intent.clicks : 0;
    switch (state.phase) {
      case "rooms":
        if (kind === "turn") rooms.turnRooms(clicks);
        else if (kind === "start") commands.toggle();
        else if (kind === "ok") rooms.enterScenes();
        else if (kind === "hold") brightness.open();
        // A demo home opened from Set up goes back there; otherwise Back leaves.
        else if (kind === "back") (state.demo && state.fromSetup ? setup.toSetup : leave)();
        return;
      case "scenes":
        if (kind === "turn") rooms.turnScenes(clicks);
        else if (kind === "start") commands.toggle();
        else if (kind === "ok") {
          if (state.book === "failed") rooms.loadScenes();
          else if (state.book !== "loading") commands.recall();
        } else if (kind === "hold") brightness.open();
        else if (kind === "back") state.phase = "rooms";
        return;
      // No job for holding OK on these three: it does what OK does.
      case "dim":
        if (kind === "turn") brightness.turn(clicks);
        else if (kind === "start") commands.toggle();
        else if (kind === "ok" || kind === "hold" || kind === "back") brightness.close();
        return;
      // Pairing with a bridge first: OK looks for it. Start/Pause opens the demo home, and Back there comes back here.
      case "setup":
        if (kind === "ok" || kind === "hold") setup.search();
        else if (kind === "start") {
          state.fromSetup = true;
          rooms.startDemo();
        } else if (kind === "back") leave();
        return;
      case "choose":
        if (kind === "turn") state.option = wrap(state.option, clicks, state.found.length);
        else if (kind === "ok" || kind === "hold") setup.useBridge(state.found[state.option]);
        else if (kind === "back") setup.toSetup();
        return;
      case "problem":
        if (kind === "ok" && state.retry !== null) {
          timers.retry.cancel();
          state.retry();
        } else if (kind === "hold") {
          timers.retry.cancel();
          setup.toSetup();
        } else if (kind === "back") (state.fromSetup ? setup.toSetup : leave)();
        return;
      default:
        // Reading the settings, searching, pairing, connecting: only Back does something.
        if (kind === "back") (state.fromSetup && (state.phase === "searching" || state.phase === "pairing") ? setup.toSetup : leave)();
    }
  };

  const unbind = listen("input", (event) => {
    if (state.stopped) return;
    const intent = intentOf(event);
    if (intent === null) return;
    // Firmware 1.3.1 clears the app's elements on a short Back: start from a clean display.
    if (intent.kind === "back") screen.reset();
    state.lastInput = Date.now();
    const before = app.draws();
    // While a tip shows, a control moves the tips on and does nothing else; Back puts them away and stays.
    if (hints.showing()) {
      if (intent.kind === "back") hints.dismiss();
      else hints.step(intent.kind === "turn");
      if (app.draws() === before) app.draw();
      return;
    }
    // A word that is showing is put away; then the control does what it always does.
    if (state.card !== null) {
      state.card = null;
      timers.card.cancel();
    }
    act(intent);
    // Every control answers at once, even one that changes nothing on its own.
    if (app.draws() === before) app.draw();
  });

  // The bar's own address, for "type it in the bar's web page": asked once, alongside the settings.
  const web = device.WifiStatusGet().then(
    (wifi) => (typeof wifi.ip_config?.address === "string" && wifi.ip_config.address !== "" ? wifi.ip_config.address : null),
    () => null,
  );
  void Promise.all([
    loadConfig().catch((err: unknown) => {
      app.report(err);
      return null;
    }),
    web,
  ])
    .then(([loaded, address]) => {
      if (state.stopped) return;
      state.config = loaded ?? DEFAULTS;
      state.web = address;
      setup.watchSettings();
      setup.begin();
    })
    .catch(app.report);
}

main();
