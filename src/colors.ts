// A scene's own colours: read from what the bridge stores for each of its lights, turned into colours the BUSY Bar's
// display shows well, and drawn as the scene screen's swatches and the band that crosses the display when a scene is
// set. Pure: nothing here talks to the bridge or the bar, so tools/test_bridge.mjs checks it as it is.

/** No more colours than this are taken from a scene: the scene screen shows four swatches. */
export const MOST_COLORS = 4;

/**
 * The colours the swatches and the band go through when a scene's own are not known: the scene stores none (only
 * "on"), or they could not be read. The same as tools/make_art.py's HUES.
 */
export const FALLBACK: readonly string[] = ["#FF6090", "#FFB040", "#FFE060", "#60F0C0", "#40A0FF", "#B080FF"];

/** A bridge's brightness runs from 1 to 254. */
const BRI_MAX = 254;
/** A white light at full brightness and one at the least: how bright its colour is drawn, 0 to 1. */
const LEVEL_TOP = 1;
const LEVEL_LOW = 0.4;
/**
 * A white light is drawn lighter: a dim warm white darkened as a colour is would read as brown on the LEDs. Its
 * colour is taken this part of the way to white, and drawn no darker than WHITE_LOW.
 */
const WHITE_TINT = 0.3;
const WHITE_LOW = 0.8;
/** An xy colour this close to the colour of a glowing body (in CIE x, y) is a white, as are pale hues. */
const NEAR_WHITE = 0.02;
const PALE_SAT = 64;
/** Two colours this close in every channel (0 to 255) count as one. */
const SAME = 28;
/** A light that stores a brightness and nothing else is a white one: about 2700 K, the usual warm white. */
const WARM_WHITE_CT = 370;

type Rgb = [number, number, number];

function clamp01(value: number): number {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** Linear light to the display's sRGB curve. */
function gamma(value: number): number {
  return value <= 0.0031308 ? 12.92 * value : 1.055 * Math.pow(value, 1 / 2.4) - 0.055;
}

/** A colour of the bridge's colour space (CIE x, y) in linear RGB, the brightest it can be. */
function fromXy(x: number, y: number): Rgb {
  if (!(y > 0)) return [1, 1, 1];
  const bigX = x / y;
  const bigZ = (1 - x - y) / y;
  const r = bigX * 1.656492 - 0.354851 - bigZ * 0.255038;
  const g = -bigX * 0.707196 + 1.655397 + bigZ * 0.036152;
  const b = bigX * 0.051713 - 0.121364 + bigZ * 1.01153;
  const rgb: Rgb = [Math.max(0, r), Math.max(0, g), Math.max(0, b)];
  const top = Math.max(rgb[0], rgb[1], rgb[2]);
  if (top <= 0) return [1, 1, 1];
  return [gamma(rgb[0] / top), gamma(rgb[1] / top), gamma(rgb[2] / top)];
}

/** A white of this colour temperature (in mireds, as the bridge keeps it) in RGB, 0 to 1. */
function fromCt(ct: number): Rgb {
  const t = 10000 / Math.max(100, ct);
  const r = t <= 66 ? 255 : 329.698727446 * Math.pow(t - 60, -0.1332047592);
  const g = t <= 66 ? 99.4708025861 * Math.log(t) - 161.1195681661 : 288.1221695283 * Math.pow(t - 60, -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  return [clamp01(r / 255), clamp01(g / 255), clamp01(b / 255)];
}

/** A hue (0 to 65535) and saturation (0 to 254), as the bridge keeps them, in RGB at full value. */
function fromHs(hue: number, sat: number): Rgb {
  const h = (((hue / 65536) * 6) % 6 + 6) % 6;
  const s = clamp01(sat / BRI_MAX);
  const part = h - Math.floor(h);
  const p = 1 - s;
  const q = 1 - s * part;
  const t = 1 - s * (1 - part);
  switch (Math.floor(h)) {
    case 0:
      return [1, t, p];
    case 1:
      return [q, 1, p];
    case 2:
      return [p, 1, t];
    case 3:
      return [p, q, 1];
    case 4:
      return [t, p, 1];
    default:
      return [1, p, q];
  }
}

/**
 * Whether an xy colour is a white: close to the line of whites from candle light to daylight (about 1700 K to
 * 12000 K). The colour temperature by McCamy's formula, then that white's x, y by Kim and others' fit.
 */
function whiteXy(x: number, y: number): boolean {
  if (!(Math.abs(0.1858 - y) > 1e-6)) return false;
  const n = (x - 0.332) / (0.1858 - y);
  const kelvin = 449 * n * n * n + 3525 * n * n + 6823.3 * n + 5520.33;
  if (!(kelvin >= 1667 && kelvin <= 12000)) return false;
  const t = 1000 / kelvin;
  const cx =
    kelvin <= 4000
      ? -0.2661239 * t * t * t - 0.234358 * t * t + 0.8776956 * t + 0.17991
      : -3.0258469 * t * t * t + 2.1070379 * t * t + 0.2226347 * t + 0.24039;
  const cy =
    kelvin <= 2222
      ? -1.1063814 * cx * cx * cx - 1.3481102 * cx * cx + 2.18555832 * cx - 0.20219683
      : kelvin <= 4000
        ? -0.9549476 * cx * cx * cx - 1.37418593 * cx * cx + 2.09137015 * cx - 0.16748867
        : 3.081758 * cx * cx * cx - 5.8733867 * cx * cx + 3.75112997 * cx - 0.37001483;
  return Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy)) <= NEAR_WHITE;
}

function hex(value: number): string {
  const byte = Math.max(0, Math.min(255, Math.round(value)));
  return (byte < 16 ? "0" : "") + byte.toString(16).toUpperCase();
}

function num(value: unknown): number | null {
  return typeof value === "number" && isFinite(value) ? value : null;
}

/**
 * The colour one light is set to, as the display shows it well: the colour at its brightest, then dimmed for a
 * light that is dim (never below LEVEL_LOW, or a night light would be drawn black). A white light is drawn paler and
 * barely dimmed, so a dim warm white still reads as white. Null for a light that is off or stores nothing that says
 * a colour.
 */
export function colorOf(state: unknown): string | null {
  const s = state as Record<string, unknown> | null;
  if (s === null || typeof s !== "object" || s.on === false) return null;
  const bri = num(s.bri);
  const xy = s.xy;
  const ct = num(s.ct);
  const hue = num(s.hue);
  const sat = num(s.sat);
  let rgb: Rgb;
  let white: boolean;
  if (Array.isArray(xy) && num(xy[0]) !== null && num(xy[1]) !== null) {
    rgb = fromXy(xy[0] as number, xy[1] as number);
    white = whiteXy(xy[0] as number, xy[1] as number);
  } else if (ct !== null) {
    rgb = fromCt(ct);
    white = true;
  } else if (hue !== null && sat !== null) {
    rgb = fromHs(hue, sat);
    white = sat < PALE_SAT;
  } else if (bri !== null) {
    rgb = fromCt(WARM_WHITE_CT);
    white = true;
  } else return null;
  // At its brightest: the largest channel full, so a colour reads as itself on the LEDs.
  const top = Math.max(rgb[0], rgb[1], rgb[2]);
  if (top <= 0) return null;
  let full: Rgb = [rgb[0] / top, rgb[1] / top, rgb[2] / top];
  if (white) full = [full[0] + (1 - full[0]) * WHITE_TINT, full[1] + (1 - full[1]) * WHITE_TINT, full[2] + (1 - full[2]) * WHITE_TINT];
  const low = white ? WHITE_LOW : LEVEL_LOW;
  const level = low + (LEVEL_TOP - low) * clamp01((bri ?? BRI_MAX) / BRI_MAX);
  return `#${hex(full[0] * 255 * level)}${hex(full[1] * 255 * level)}${hex(full[2] * 255 * level)}`;
}

function channels(color: string): Rgb {
  return [parseInt(color.slice(1, 3), 16), parseInt(color.slice(3, 5), 16), parseInt(color.slice(5, 7), 16)];
}

function near(a: string, b: string): boolean {
  const x = channels(a);
  const y = channels(b);
  return Math.abs(x[0] - y[0]) <= SAME && Math.abs(x[1] - y[1]) <= SAME && Math.abs(x[2] - y[2]) <= SAME;
}

/**
 * A scene's colours, as the bridge answers GET /scenes/<id>: one per light that is on, in the order of the lights'
 * numbers, colours that look the same counted once, at most MOST_COLORS. None when the scene stores no colour
 * (only "on"), turns every light off, or the answer is not a scene.
 */
export function sceneColors(scene: unknown): string[] {
  const states = (scene as { lightstates?: unknown } | null)?.lightstates;
  if (states === null || typeof states !== "object") return [];
  const lights = Object.keys(states).sort((a, b) => Number(a) - Number(b));
  const colors: string[] = [];
  for (const light of lights) {
    const color = colorOf((states as Record<string, unknown>)[light]);
    if (color === null || colors.some((known) => near(known, color))) continue;
    colors.push(color);
    if (colors.length >= MOST_COLORS) break;
  }
  return colors;
}

/** A colour a part of the way to white (part 0 to 1), or to black with a negative part. */
function toward(color: string, part: number): string {
  const [r, g, b] = channels(color);
  const end = part >= 0 ? 255 : 0;
  const p = Math.abs(part);
  return `#${hex(r + (end - r) * p)}${hex(g + (end - g) * p)}${hex(b + (end - b) * p)}`;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Rows of letters as XPM2 text, "." for clear, each letter one of `colors` in order. */
function xpm(rows: readonly string[], colors: readonly string[]): string {
  const lines = ["! XPM2", `${rows[0].length} ${rows.length} ${colors.length + 1} 1`, ". c none"];
  colors.forEach((color, at) => lines.push(`${LETTERS[at]} c ${color}`));
  for (const row of rows) lines.push(row);
  return lines.join("\n");
}

/** The scene screen's icon is 12x14 like its other icons: four swatches of 6x6 with their corners cut. */
const ICON_W = 12;
const ICON_H = 14;
/** Where each swatch's top left corner is, clockwise from the top left (as in make_art.py's scene()). */
const SWATCHES: readonly (readonly [number, number])[] = [
  [0, 1],
  [6, 1],
  [6, 7],
  [0, 7],
];

/**
 * Each swatch is shaded in three tones, lit from the top right as BUSY's guidelines ask (and as make_art.py's
 * cycling swatches are): these pixels of a swatch are lighter, and these darker.
 */
const LIT = ["3,1", "4,1", "4,2"];
const SHADOW = ["1,3", "1,4", "2,4"];

/**
 * The scene screen's icon in a scene's own colours: four swatches, each a colour of the scene in turn (one colour
 * fills all four; two take turns, diagonally), each shaded as the cycling swatches are.
 */
export function swatchesXpm(colors: readonly string[]): string {
  const key = colors.join();
  if (key !== lastSwatches[0]) lastSwatches = [key, makeSwatches(colors)];
  return lastSwatches[1];
}

/** The last pictures made, by their colours: every redraw asks again, and the BUSY Bar's engine is slow at loops. */
let lastSwatches: [string, string] = ["", ""];
let lastBand: [string, string] = ["", ""];

function makeSwatches(colors: readonly string[]): string {
  const used = colors.slice(0, MOST_COLORS);
  // Each colour, its lit side and its shadow: letters A, B, C for the first colour, D, E, F for the second, and so on.
  const palette: string[] = [];
  for (const color of used) palette.push(color, toward(color, 0.45), toward(color, -0.35));
  const cells: string[][] = [];
  for (let y = 0; y < ICON_H; y += 1) {
    const row: string[] = [];
    for (let x = 0; x < ICON_W; x += 1) row.push(".");
    cells.push(row);
  }
  SWATCHES.forEach(([x0, y0], at) => {
    const which = at % used.length;
    for (let y = 0; y < 6; y += 1) {
      for (let x = 0; x < 6; x += 1) {
        if ((x === 0 || x === 5) && (y === 0 || y === 5)) continue;
        const at = `${x},${y}`;
        cells[y0 + y][x0 + x] = LETTERS[which * 3 + (LIT.indexOf(at) >= 0 ? 1 : SHADOW.indexOf(at) >= 0 ? 2 : 0)];
      }
    }
  });
  return xpm(
    cells.map((row) => row.join("")),
    palette,
  );
}

/** The band's stripes are this wide, each with its last column darker, as in make_art.py's band. */
const STRIPE = 5;

/**
 * The colours the band shows as it crosses the display, as a picture as large as the display: slanted stripes of
 * the scene's colours, one after another, over and over. tools/make_art.py's sweep.anim covers all of it but a
 * band that crosses once, so the stripes show only where the band is.
 */
export function bandXpm(colors: readonly string[], width = 72, height = 16): string {
  const key = `${colors.join()}/${width}x${height}`;
  if (key !== lastBand[0]) lastBand = [key, makeBand(colors, width, height)];
  return lastBand[1];
}

function makeBand(colors: readonly string[], width: number, height: number): string {
  const used = colors.length > 0 ? colors.slice(0, FALLBACK.length) : FALLBACK;
  const palette: string[] = [];
  for (const color of used) palette.push(color, toward(color, -0.4));
  // One run of stripes, a period longer than a row: every row is a piece of it, a little further along.
  const period = STRIPE * used.length;
  const run: string[] = [];
  for (let at = 0; at < width + period; at += 1) {
    const along = at % period;
    run.push(LETTERS[Math.floor(along / STRIPE) * 2 + (along % STRIPE === STRIPE - 1 ? 1 : 0)]);
  }
  const strip = run.join("");
  const rows: string[] = [];
  for (let y = 0; y < height; y += 1) {
    // The same slant as the band: a stripe leans one pixel to the right for every two rows up.
    const lean = Math.floor((height - 1 - y) / 2) % period;
    const start = (period - lean) % period;
    rows.push(strip.slice(start, start + width));
  }
  return xpm(rows, palette);
}
