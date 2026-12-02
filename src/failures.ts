// The failure screens: showing what is wrong, what OK does about it, and the one failure that needs no screen at
// all (a bridge that forgot the app's key is simply paired with again). The front display's second line takes turns
// between the problem's note and "Hold OK: set up", the one place where holding OK does that.
import type { App } from "./context.ts";
import type { Failure } from "./home.ts";
import { bridgeProblem, type Problem } from "./problems.ts";
import { RED } from "./views.ts";

/** With no answer from the bridge, the app tries again by itself this often. */
const RETRY_MS = 15000;
/** The front display's note and "Hold OK: set up" take turns this often. */
const PAGE_MS = 3000;

/** Shows what is wrong. `again` is what OK does about it (and what the app tries by itself, for some). */
export function showProblem(app: App, problem: Problem, again: (() => void) | null): void {
  const { state, timers } = app;
  app.renew();
  state.phase = "problem";
  state.problem = problem;
  state.retry = again;
  state.card = null;
  state.problemPage = 0;
  const turnPage = (): void => {
    if (state.stopped || state.phase !== "problem") return;
    state.problemPage = 1 - state.problemPage;
    app.draw();
    timers.page.start(PAGE_MS, turnPage);
  };
  timers.page.start(PAGE_MS, turnPage);
  for (const timer of [timers.pair, timers.watch, timers.rest, timers.settle, timers.dim, timers.card]) timer.cancel();
  if (problem.again && again !== null) timers.retry.start(RETRY_MS, again);
  app.routes.watchSettings();
  app.draw(RED);
}

/** The bridge would not serve the home: it wants pairing anew, or the screen says what is wrong. */
export function homeFailed(app: App, said: Failure): void {
  const { state, routes } = app;
  if (said.trouble === "unauthorized" && !state.demo) {
    // The bridge no longer knows the key (the app was removed from it): pair again.
    app.remember({ address: state.address, key: "" });
    routes.startPairing();
    return;
  }
  app.report(said);
  const key = state.paired?.key ?? "";
  const again = state.demo ? routes.startDemo : () => (key === "" ? routes.startPairing() : routes.connectTo(key));
  showProblem(app, bridgeProblem(said, state.address, state.web), again);
}
