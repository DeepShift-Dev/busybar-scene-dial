// The BUSY Bar's button events, as the few things a person can mean by them. A press arrives as "press", then
// "short" or "long", then "release": only the middle one is a control used. A press held a moment too long sends
// "long" in place of "short": it still counts, once (the "repeat"s that follow count for nothing). OK held is its own
// control, "hold"; a screen with nothing for it treats it as OK (main.ts).

export type Intent =
  /** The wheel turned this many clicks: positive clockwise. */
  | { readonly kind: "turn"; readonly clicks: number }
  /** The wheel was pressed. */
  | { readonly kind: "ok" }
  /** The wheel was held down. */
  | { readonly kind: "hold" }
  | { readonly kind: "start" }
  | { readonly kind: "back" };

/** The part of a BUSY Bar input event the app reads. */
export interface InputEvent {
  readonly key: string;
  readonly action: string;
  readonly delta?: number;
}

export function intentOf(event: InputEvent): Intent | null {
  if (event.key === "encoder") return { kind: "turn", clicks: event.delta ?? 0 };
  if (event.action !== "short" && event.action !== "long") return null;
  if (event.key === "ok") return event.action === "long" ? { kind: "hold" } : { kind: "ok" };
  if (event.key === "start") return { kind: "start" };
  if (event.key === "back") return { kind: "back" };
  return null;
}

/** A place in a list of `count` moved by `clicks`, going round at either end. */
export function wrap(place: number, clicks: number, count: number): number {
  return count <= 0 ? 0 : (((place + clicks) % count) + count) % count;
}
