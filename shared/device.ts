// The app's client for the BUSY Bar it runs on: the six calls the app makes, under the device library's names.
//
// It stands in for the library's client (`new BusyBar()` from @busy-app/busy-lib), which loads all 52 of the bar's
// API calls and a general request layer: about 27 KiB of code, which took about 45 KiB of the app's memory the whole
// time it ran (measured in BUSY Bar Emulator). Memory is the reason: Scene Dial also reads a home's long lists from
// the bridge, and every KiB of code is a KiB less for them. The requests are the ones the library sends: POST and
// DELETE /api/display/draw, POST and DELETE /api/audio/play, GET /api/apps/settings, and GET /api/wifi/status (the
// bar's own address, for "type it in the bar's web page"). The library also asks the bar for its API version first
// and sends it back in an X-API-Sem-Ver header; the bar takes requests without it, so it is left out.
//
// Firmware 1.5.1 refuses to clear the display (409) while a BUSY or custom timer runs; a refusal carries its status
// so the screen helper can tell that from a real failure.
//
// The library's types still describe the requests, so the elements are checked as before. No timeout is set here:
// the runtime's fetch gives up by itself after 5 seconds without an answer.
import type {
  AppSettingsDocument,
  AppsSettingsGetParams,
  AudioPlayParams,
  DisplayClearParams,
  DisplayDrawParams,
} from "@busy-app/busy-lib";

/** The bar's HTTP API: the bar the app runs on, unless the app was built for another (`busy-cli build --addr`). */
const API = `${/^https?:\/\//i.test(__BUSY_ADDR__) ? "" : "http://"}${__BUSY_ADDR__.trim().replace(/\/+$/, "")}/api`;

/** What the bar said was wrong, from an answer like {"error":"..."}; null when it said nothing readable. */
function complaint(text: string): string | null {
  try {
    const said: unknown = JSON.parse(text);
    if (said !== null && typeof said === "object") {
      const { error, message } = said as { error?: unknown; message?: unknown };
      if (typeof error === "string") return error;
      if (typeof message === "string") return message;
    }
    return null;
  } catch {
    return text === "" ? null : text;
  }
}

/** An answer other than 2xx, as thrown: the bar's words, and the HTTP status (409: the bar will not take it now). */
export type Refusal = Error & { readonly status: number };

/** Sends one request and gives the answer's text; an answer other than 2xx is thrown as a Refusal. */
async function send(method: "GET" | "POST" | "DELETE", path: string, body?: object): Promise<string> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch(`${API}${path}`, init);
  const text = await res.text();
  if (!res.ok) {
    const refusal: Refusal = Object.assign(new Error(complaint(text) ?? `HTTP ${res.status}`), { status: res.status });
    throw refusal;
  }
  return text;
}

export const device = {
  /** Draws elements (an element drawn again under its id replaces it). Priority 50 unless given, as in the library. */
  async DisplayDraw(params: DisplayDrawParams): Promise<void> {
    await send("POST", "/display/draw", { ...params, priority: params.priority ?? 50 });
  },

  /** Takes away the app's elements: the ones named, or all of them. */
  async DisplayClear(params: DisplayClearParams = {}): Promise<void> {
    await send("DELETE", "/display/draw", params);
  },

  /** Plays one of the app's sounds (or one of the bar's own). */
  async AudioPlay(params: AudioPlayParams): Promise<void> {
    await send("POST", "/audio/play", params);
  },

  /** Stops the sound that plays. The bar refuses this when none does. */
  async AudioStop(): Promise<void> {
    await send("DELETE", "/audio/play");
  },

  /** The bar's Wi-Fi: only its address is read (`ip_config.address`), which is where its web page is. */
  async WifiStatusGet(): Promise<{ ip_config?: { address?: string } }> {
    return JSON.parse(await send("GET", "/wifi/status")) as { ip_config?: { address?: string } };
  },

  /** The app's settings: every field's saved value, or its default while nothing is saved. */
  async AppsSettingsGet(params: AppsSettingsGetParams): Promise<AppSettingsDocument> {
    return JSON.parse(await send("GET", `/apps/settings?app_id=${encodeURIComponent(params.app_id)}`)) as AppSettingsDocument;
  },
};
