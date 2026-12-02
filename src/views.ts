// What the app puts on the displays. The front one (72x16) shows one thing at a time: a room and whether it is on,
// a scene, the brightness, or what the app is waiting for. The back one (160x80) shows the list around it.
import { bandXpm, swatchesXpm } from "./colors.ts";
import { buttonLine, buttonPicture, controlParts, type Button } from "./buttons.ts";
import { dimHelp, roomsHelp, scenesHelp } from "./help.ts";
import { animation } from "./icons.ts";
import type { Lit, Room, Scene } from "./home.ts";
import type { Element } from "./screen.ts";
import type { HintSet } from "./store.ts";
import { textWidth } from "./widths.ts";

export const WHITE = "#FFFFFFFF";
const SOFT = "#FFFFFFB0";
const DIM = "#FFFFFF70";
const FAINT = "#FFFFFF38";
export const GREEN = "#40E070FF";
export const AMBER = "#FFB020FF";
export const RED = "#FF5050FF";
/** The color of light that is on. */
const WARM = "#FFD060FF";

const WIDTH = 72;
const TEXT_X = 15;
const TOP_Y = -1;
const BOTTOM_Y = 17;
/** The room a line has beside the icon, with the list's marker at the right edge left free. */
const LINE_ROOM = WIDTH - TEXT_X - 3;

type Font = "small" | "normal";
type Align = "top_left" | "top_right" | "bottom_left" | "bottom_right";

function text(id: string, value: string, font: Font, color: string, x: number, y: number, align: Align = "top_left"): Element {
  return { id, type: "text", text: value, font, color, x, y, align };
}

/** A text that may be longer than its room: the BUSY Bar scrolls it by itself when it is. */
function line(id: string, value: string, font: Font, color: string, x: number, y: number, align: Align, room: number): Element {
  return {
    id,
    type: "text",
    text: value,
    font,
    color,
    x,
    y,
    align,
    width: room,
    scroll_rate: 900,
    scroll_start_delay: 900,
    scroll_repeat_delay: 1500,
  };
}

function bar(id: string, x: number, y: number, width: number, height: number, color: string): Element {
  return { id, type: "rectangle", x, y, width, height, fill: "solid", fill_colors: [color], border_width: 0, align: "top_left" };
}

/** The pictures that move on a room or a scene, and so have a calm version: slower and softer (tools/make_art.py). */
const CALMS = ["on", "some", "scene"];

/** A room's or a scene's picture, calm (slower and softer) a few seconds after the wheel stopped on it. */
function settled(name: string, calm: boolean): Element {
  return icon(calm && CALMS.indexOf(name) >= 0 ? `${name}_calm` : name);
}

function icon(name: string, loop = true): Element {
  return { id: "icon", type: "animation", path: animation(name), loop, section: "default", x: 1, y: 1, align: "top_left" };
}

/**
 * The scene screen's icon in the scene's own colours: one picture in place of the cycling swatches. An id of its
 * own, because the BUSY Bar refuses a draw that turns an element of one type into another under the same id.
 */
function swatches(colors: readonly string[]): Element {
  return { id: "swatches", type: "xpmbitmap", data: swatchesXpm(colors), x: 1, y: 1, align: "top_left" };
}

/** The same element, drawn above the band that crosses the display when a scene is set. */
function above(element: Element): Element {
  return { ...element, z_index: 3 };
}

/**
 * The band that crosses the display once when a scene is set, in the scene's colours: the colours as a still
 * picture of stripes, and over it sweep.anim, black but for the band. Two ids take turns, so a scene set again
 * while the band is still showing starts it anew (an animation that played once does not play again).
 */
function band(sweep: Sweep): Element[] {
  const id = sweep.turn % 2 === 0 ? "a" : "b";
  return [
    { id: `band_${id}`, type: "xpmbitmap", data: bandXpm(sweep.colors), x: 0, y: 0, align: "top_left", z_index: 1 },
    { id: `sweep_${id}`, type: "animation", path: animation("sweep"), loop: false, section: "default", x: 0, y: 0, align: "top_left", z_index: 2 },
  ];
}

/**
 * The upper line: large when the words fit that way, small when they only fit small, and large and scrolling (the
 * BUSY Bar scrolls it by itself) when they fit neither way.
 */
function title(value: string, color = WHITE): Element {
  if (textWidth(value, "normal") > LINE_ROOM && textWidth(value) <= LINE_ROOM) {
    return line("title_s", value, "small", color, TEXT_X, TOP_Y, "top_left", LINE_ROOM);
  }
  return line("title", value, "normal", color, TEXT_X, TOP_Y - 1, "top_left", LINE_ROOM);
}

/**
 * The lower line. One that names a control ("OK: try again", "Hold OK: set up") has the control's name in button blue
 * (buttons.ts) and fits without scrolling; any other scrolls by itself when it is too long.
 */
function note(value: string, color = SOFT): Element[] {
  if (controlParts(value).some((part) => part.control)) return buttonLine("note", value, color, TEXT_X, BOTTOM_Y, "bottom_left");
  return [line("note", value, "small", color, TEXT_X, BOTTOM_Y, "bottom_left", LINE_ROOM)];
}

/** Where the wheel is in a list: a mark at the display's right edge, as high up as the place in the list. */
function marker(place: number, count: number): Element[] {
  if (count < 2) return [];
  const track = 14;
  const size = Math.max(2, Math.round(track / count));
  const y = 1 + Math.round(((track - size) * place) / (count - 1));
  return [bar("track", WIDTH - 1, 1, 1, track, FAINT), bar("mark", WIDTH - 1, y, 1, size, WHITE)];
}

/** A room's state in words: "On 80%", "Some on", "Off". */
export function stateText(room: Room): string {
  return room.lit === "on" ? `On ${room.percent}%` : room.lit === "some" ? "Some on" : "Off";
}

function stateColor(lit: Lit): string {
  return lit === "on" ? WARM : lit === "some" ? AMBER : DIM;
}

/** The lamp lighting up or going dark, played once when Start switches a room. */
export type Switching = "turnon" | "turnoff";

/**
 * A room: its name, a lamp that is lit or not (or is being switched), and its state in words. `calm`: the wheel has
 * stayed on it a few seconds, and the lamp moves slower and softer.
 */
export function roomFront(room: Room, place: number, count: number, switching: Switching | null, calm = false): Element[] {
  const lamp = switching === null ? settled(room.lit, calm) : icon(switching, false);
  return [lamp, title(room.name), ...note(stateText(room), stateColor(room.lit)), ...marker(place, count)];
}

/** What the scenes of a room are, for the screen: still on their way, not to be had, or these. */
export type SceneList = "loading" | "failed" | readonly Scene[];

/**
 * A scene of the room that is open, with the room's state under it. The icon shows the scene's own colours once
 * they are known (`colors`), and swatches that go through colours of their own until then or when it has none.
 */
export function sceneFront(room: Room, scenes: SceneList, place: number, colors: readonly string[] | null, calm = false): Element[] {
  if (scenes === "loading") return [icon("search"), title("Scenes"), ...note("Loading")];
  if (scenes === "failed") return [icon("warn"), title("No scenes"), ...note("OK: try again", WHITE)];
  if (scenes.length === 0) return [settled(room.lit, calm), title("No scenes"), ...note(stateText(room), stateColor(room.lit))];
  const look = colors !== null && colors.length > 0 ? swatches(colors) : settled("scene", calm);
  return [look, title(scenes[place].name), ...note(stateText(room), stateColor(room.lit)), ...marker(place, scenes.length)];
}

const METER_W = 32;

/**
 * The brightness the wheel is setting: a meter and the percent, or "Off". At either end a turn further nudges the
 * meter one pixel that way and back (`nudge`: -1, 0 or 1), so the turn shows even with sounds off.
 */
export function dimFront(percent: number, nudge = 0): Element[] {
  const filled = Math.round((METER_W * percent) / 100);
  const x = TEXT_X + nudge;
  const frame: Element[] = [
    icon("sun"),
    text("d_label", "Brightness", "small", WHITE, TEXT_X, TOP_Y),
    bar("d_track", x, 10, METER_W, 4, FAINT),
    text("d_pct", percent === 0 ? "Off" : `${percent}%`, "small", percent === 0 ? DIM : WARM, WIDTH - 1, BOTTOM_Y, "bottom_right"),
  ];
  if (filled > 0) frame.push(bar("d_fill", x, 10, filled, 4, WARM));
  return frame;
}

/** The band that crosses the display when a scene is set: its colours, and the how-manyth scene set this is. */
export interface Sweep {
  readonly colors: readonly string[];
  readonly turn: number;
}

/** A word shown for a moment over the screen it belongs to. */
export interface Card {
  readonly icon: string;
  /** Whether the icon's animation goes round or plays once. */
  readonly loop: boolean;
  readonly title: string;
  readonly note: string;
  readonly color: string;
  /** A band of colours that crosses the display once, under the words. */
  readonly sweep?: Sweep;
}

export function cardFront(card: Card): Element[] {
  const frame = [icon(card.icon, card.loop), title(card.title), ...note(card.note, card.color)];
  return card.sweep === undefined ? frame : [...band(card.sweep), ...frame.map(above)];
}

/** A choice made with the wheel: the heading, the control that takes it ("OK: use it"), and where in the list it is. */
export function choiceFront(heading: string, choice: string, place: number, count: number): Element[] {
  return [icon("search", false), title(heading), ...note(choice, GREEN), ...marker(place, count)];
}

/** Set up's two lines, each a control and what it does: pairing with a bridge first, the demo home beside it. */
export const SETUP_LINES = ["OK: find bridge", "Start: demo"] as const;

/** Set up, when no bridge is known yet: OK looks for the bridge, Start/Pause opens the demo home. */
export function setupFront(): Element[] {
  return [icon("search", false), ...buttonLine("s0", SETUP_LINES[0], WHITE, TEXT_X, TOP_Y, "top_left"), ...buttonLine("s1", SETUP_LINES[1], SOFT, TEXT_X, BOTTOM_Y, "bottom_left")];
}

/** Waiting for the bridge's link button: `left` of `total` seconds remain, shown as a bar that runs down. */
export function pairFront(left: number, total: number): Element[] {
  const height = Math.max(1, Math.round((14 * left) / total));
  return [
    icon("link"),
    text("p0", "Press button", "small", WHITE, TEXT_X, TOP_Y),
    text("p1", "on bridge", "small", SOFT, TEXT_X, BOTTOM_Y, "bottom_left"),
    bar("p_left", WIDTH - 2, 15 - height, 2, height, AMBER),
  ];
}

/**
 * The first-launch cards, one control each and what it does, beside a picture of that button as the real one looks
 * (buttons.ts): Set up's, and the remote's.
 */
export const HINTS: Record<HintSet, readonly { readonly button: Button; readonly control: string; readonly effect: string }[]> = {
  setup: [
    { button: "ok", control: "Press OK", effect: "find bridge" },
    { button: "start", control: "Press Start", effect: "demo home" },
  ],
  rooms: [
    { button: "turn", control: "Turn wheel", effect: "pick a room" },
    { button: "start", control: "Press Start", effect: "on or off" },
    { button: "ok", control: "Press OK", effect: "see scenes" },
    { button: "hold", control: "Hold OK", effect: "brightness" },
  ],
};

export function hintCount(set: HintSet): number {
  return HINTS[set].length;
}

export function hintFront(set: HintSet, card: number): Element[] {
  const { button, control, effect } = HINTS[set][card] ?? HINTS[set][0];
  // The control's name in button blue, the rest of its line white (buttons.ts).
  return [buttonPicture(button), ...buttonLine("h0", control, WHITE, TEXT_X, TOP_Y, "top_left"), text("h1", effect, "small", SOFT, TEXT_X, BOTTOM_Y, "bottom_left")];
}

// ---------------------------------------------------------------- the back display

/** The back display is 160x80; its right 12 px are the BUSY Bar's own status bar. */
const BACK_RIGHT = 144;
const ROW_Y = 17;
const ROW_H = 9;
/** How many rows of a list fit between the heading and the lines that name the controls: one less above three. */
const ROWS = 5;
/**
 * The lines that name the controls (help.ts): small capitals 7 px apart, the last one's capitals on rows 74 to 78,
 * just above the display's bottom edge (`small` capitals start 2 px below a top-aligned text's y).
 */
const HELP_LINE_H = 7;
const LAST_HELP_Y = 72;

type BackAlign = "top_left" | "top_right" | "bottom_left";

function backText(id: string, value: string, font: Font, color: string, x: number, y: number, align: BackAlign = "top_left"): Element {
  return { id, type: "text", display: "back", text: value, font, color, x, y, align };
}

/** A text cut to fit so many pixels, with two dots where it was cut. */
function fit(value: string, room: number): string {
  if (textWidth(value) <= room) return value;
  let cut = value;
  while (cut.length > 1 && textWidth(`${cut}..`) > room) cut = cut.slice(0, -1);
  return `${cut.trim()}..`;
}

function heading(left: string, right: string): Element[] {
  return [
    backText("b_title", fit(left, right === "" ? 138 : 92), "small", WHITE, 4, 3),
    backText("b_state", right, "small", SOFT, BACK_RIGHT, 3, "top_right"),
    {
      id: "b_rule",
      type: "rectangle",
      display: "back",
      x: 4,
      y: 14,
      width: BACK_RIGHT - 4,
      height: 1,
      fill: "solid",
      fill_colors: [FAINT],
      border_width: 0,
      align: "top_left",
    },
  ];
}

function help(lines: readonly string[]): Element[] {
  return lines.map((value, at) => backText(`b_help${at}`, value, "small", DIM, 4, LAST_HELP_Y - HELP_LINE_H * (lines.length - 1 - at)));
}

/** A list with the wheel's place marked: the page of it that holds that place. `count` rows fit. */
function rows(names: readonly string[], states: readonly string[], place: number, count = ROWS): Element[] {
  const frame: Element[] = [];
  const first = place < 0 ? 0 : Math.floor(place / count) * count;
  for (let row = 0; row < ROWS; row += 1) {
    if (row >= count) {
      // A row the help lines need: emptied, so nothing is left there from a screen with more rows.
      frame.push(backText(`b_k${row}`, "", "small", WHITE, 4, ROW_Y + row * ROW_H), backText(`b_n${row}`, "", "small", SOFT, 14, ROW_Y + row * ROW_H), backText(`b_s${row}`, "", "small", DIM, BACK_RIGHT, ROW_Y + row * ROW_H, "top_right"));
      continue;
    }
    const at = first + row;
    const y = ROW_Y + row * ROW_H;
    const there = at < names.length;
    const state = there ? (states[at] ?? "") : "";
    frame.push(
      backText(`b_k${row}`, at === place ? ">" : "", "small", WHITE, 4, y),
      backText(`b_n${row}`, there ? fit(names[at], state === "" ? 128 : 84) : "", "small", at === place ? WHITE : SOFT, 14, y),
      backText(`b_s${row}`, state, "small", at === place ? WHITE : DIM, BACK_RIGHT, y, "top_right"),
    );
  }
  return frame;
}

/**
 * The home: every room with its state. Its help takes three lines, so four rooms show at a time. `back`: where Back
 * goes, out of the app or (the demo home opened from Set up) back to Set up.
 */
export function roomsBack(name: string, rooms: readonly Room[], place: number, back: "LEAVE" | "SET UP" = "LEAVE"): Element[] {
  return [
    ...heading(name, `${place + 1} of ${rooms.length}`),
    ...rows(rooms.map((room) => room.name), rooms.map(stateText), place, ROWS - 1),
    ...help(roomsHelp(back)),
  ];
}

/** A room: its scenes. */
export function scenesBack(room: Room, scenes: SceneList, place: number): Element[] {
  const list = typeof scenes === "string" ? [scenes === "loading" ? "Loading scenes" : "Scenes could not be read"] : scenes.length === 0 ? ["This room has no scenes"] : scenes.map((scene) => scene.name);
  const marked = typeof scenes === "string" || scenes.length === 0 ? -1 : place;
  const kind = typeof scenes === "string" ? scenes : scenes.length === 0 ? "none" : "some";
  return [...heading(room.name, stateText(room)), ...rows(list, [], marked), ...help(scenesHelp(kind))];
}

/** The brightness of a room, large; `from` is the screen OK and Back go back to. */
export function dimBack(room: Room, percent: number, from: "rooms" | "scenes"): Element[] {
  return [...heading(room.name, "Brightness"), ...rows([percent === 0 ? "Off" : `${percent} percent`], [], -1), ...help(dimHelp(from))];
}

/** A few lines of words: what the app is waiting for, or what went wrong and what to do. */
export function wordsBack(title: string, lines: readonly string[], controls: readonly string[]): Element[] {
  return [...heading(title, ""), ...rows(lines, [], -1), ...help(controls)];
}
