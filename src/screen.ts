// The app's one way to the displays. It keeps a single request in flight, sends only the elements that changed,
// and takes away the ones a new frame no longer has.
//
// One request swaps the screen: every element the new frame no longer has is moved off the display (x OFF_X) under
// its own id and type, and the new and changed elements come with it. The bar shows the whole request at once, so
// the next thing on the display is the new screen alone: never old and new together, never an empty display (which
// shows the bar's bright "Loading..."). The moved-off elements are then cleared, which shows nothing. A request
// carries at most 20 elements (a large frame in one request can run the bar's script out of memory), the moved-off
// ones first, so that a frame needing two requests still loses the old screen in the first.
//
// Firmware 1.5.1 refuses draws and clears (409) while a BUSY or custom timer runs or is paused. A refused frame is
// kept and offered again, whole, every few seconds until the bar takes it, and that refusal is not reported;
// elements whose clear was refused wait off the display and are cleared with a later frame. Firmware 1.3.1 clears the
// app's elements itself on a short Back, so after a reset the whole frame is sent again and the old ids are moved off
// and cleared without knowing which of them are still there: a clear the bar refuses then is not reported, and those
// ids are forgotten (anything left of them is off the display). A request a reset overtook is not reported either.
import type { DisplayClearParams, DisplayDrawParams } from "@busy-app/busy-lib";
import { createTimer } from "./timer.ts";

export type Element = NonNullable<DisplayDrawParams["elements"]>[number];

/** The two calls of the bar's client the screen uses (shared/device.ts; a stand-in in the tests). */
export interface DisplayClient {
  DisplayDraw(params: DisplayDrawParams): Promise<void>;
  DisplayClear(params?: DisplayClearParams): Promise<void>;
}

/** The status the bar answered with when it refused the request, as the client throws it; 0 when it is not known. */
function statusOf(err: unknown): number {
  const status = (err as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : 0;
}

/** The bar will not draw or clear now (firmware 1.5.1, while a timer runs or is paused). */
const NOT_NOW = 409;
/** The most elements one request carries. */
const PER_REQUEST = 20;
/** How long a refused or failed frame waits before it is offered again, whole, in ms. */
const RETRY_MS = 3000;

/** Where an element that is going away waits, off both displays, until it is cleared. */
export const OFF_X = -1000;

export interface Screen {
  /**
   * Shows this frame. Frames asked for while one is being sent are skipped, except the newest.
   * With `led`, the status lights blink in that color (#RRGGBBAA) as the frame goes out.
   */
  show(frame: Element[], led?: string): void;
  /** Forgets what is on the displays: the next frame is sent whole, and everything else moved off and cleared. */
  reset(): void;
  /** Stops sending. */
  close(): void;
}

export function createScreen(app: string, client: DisplayClient, report: (err: unknown) => void, retryMs = RETRY_MS): Screen {
  /** What the displays hold, as far as the app knows: element id to the JSON last sent (off the display or not). */
  let shown = new Map<string, string>();
  let wanted: Element[] | null = null;
  /** The frame last asked for, offered again after a failure. */
  let last: Element[] = [];
  let busy = false;
  /** True from a reported failure until a frame goes through: a failure is reported once, not on every try. */
  let failing = false;
  const retry = createTimer();
  let closed = false;
  /** After a reset or a failure: the next frame goes whole, and old ids that fail to clear are forgotten. */
  let unsure = false;
  /** How many resets there were: a request that fails after one came is not reported. */
  let resets = 0;
  let blink: string | undefined;

  async function send(frame: Element[]): Promise<void> {
    const whole = unsure;
    unsure = false;
    const next = new Map<string, string>();
    const changed: Element[] = [];
    for (const element of frame) {
      const json = JSON.stringify(element);
      next.set(element.id, json);
      if (whole || shown.get(element.id) !== json) changed.push(element);
    }
    // Every element the frame no longer has goes off the display in the same request, as it was last drawn.
    const gone: string[] = [];
    const away: Element[] = [];
    shown.forEach((json, id) => {
      if (next.has(id)) return;
      gone.push(id);
      const element = JSON.parse(json) as Element;
      // One already off (a clear refused before) is not sent again.
      if (element.x !== OFF_X) away.push({ ...element, x: OFF_X });
      else next.set(id, json);
    });
    for (const element of away) next.set(element.id, JSON.stringify(element));
    const elements = [...away, ...changed];
    const led = blink;
    blink = undefined;
    // The blink rides on a draw: one is sent even when no element changed.
    if (led !== undefined && elements.length === 0 && frame.length > 0) elements.push(frame[0]);
    for (let i = 0; i < elements.length; i += PER_REQUEST) {
      const part = elements.slice(i, i + PER_REQUEST);
      const blinking = i === 0 && led !== undefined ? { led_notification_color: led } : {};
      await client.DisplayDraw({ application_name: app, priority: 50, ...blinking, elements: part });
    }
    shown = next;
    if (gone.length === 0) return;
    try {
      await client.DisplayClear({ application_name: app, element_ids: gone });
      for (const id of gone) shown.delete(id);
    } catch (err) {
      // Refused for now (firmware 1.5.1): they wait off the display and go with a later frame.
      if (statusOf(err) === NOT_NOW) return;
      // After a reset some of them may be gone already (firmware 1.3.1): forget them, they are off the display.
      for (const id of gone) shown.delete(id);
      if (!whole) throw err;
    }
  }

  async function pump(): Promise<void> {
    if (busy) return;
    busy = true;
    while (wanted !== null && !closed) {
      const frame = wanted;
      wanted = null;
      last = frame;
      const before = resets;
      try {
        await send(frame);
        failing = false;
      } catch (err) {
        // The displays are in an unknown state now: the newest frame is offered again, whole, a little later. The
        // bar's "not now" is expected while a timer runs, and is not reported.
        unsure = true;
        if (statusOf(err) !== NOT_NOW && !failing && resets === before) report(err);
        if (statusOf(err) !== NOT_NOW) failing = true;
        retry.start(retryMs, () => {
          if (wanted === null) wanted = last;
          void pump();
        });
        break;
      }
    }
    busy = false;
  }

  return {
    show(frame: Element[], led?: string): void {
      if (led !== undefined) blink = led;
      wanted = frame;
      retry.cancel();
      void pump();
    },
    reset(): void {
      unsure = true;
      resets += 1;
    },
    close(): void {
      closed = true;
      retry.cancel();
    },
  };
}
