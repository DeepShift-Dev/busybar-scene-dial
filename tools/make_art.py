#!/usr/bin/env python3
"""
Draws Scene Dial's animations: every .anim under src/animations.

    python3 tools/make_art.py [--sheets <folder>]
    python3 tools/make_art.py --icons        the two app icons only (needs only Pillow)

Every picture is drawn by this code, pixel by pixel, and loops without a seam. The frames are packed with the BUSY
Bar firmware's own encoder (scripts/seq2anim.py of github.com/busy-app/busybar-firmware), so the script needs those
scripts and Pillow:

    BUSY_FIRMWARE_SCRIPTS=<path to busybar-firmware/scripts> python3 tools/make_art.py

--sheets also writes each animation as one enlarged picture, a frame after another, to look at without a bar.

The icons are 12x14 and sit left of the words: a lamp that is on, partly on or off, and that lights up or
goes dark once when Start switches a room; four swatches of color for a
scene whose own colors are not known (the app draws a scene's real colors itself); a sun for brightness; a bridge
whose button is pressed; a sweep for searching; a warning; a tick. (The first-launch tips' button pictures are drawn by the
app itself, src/buttons.ts.) One animation is as large as the display: a mask,
black but for a band that crosses once when a scene is set, laid over the scene's colors.

The pictures that are filled in (the lamp, the swatches, the sun) are shaded in three tones, lit from the top right,
as BUSY's design guidelines ask.

The lamp that is on or partly on and the swatches each have a calm version too (on_calm, some_calm, scene_calm): the
same loop three times slower and softer, which the app switches to a few seconds after the wheel stops on a room or
a scene.

The app icons (src/appmeta) are a lit light bulb: on the front, 8x8, warm glass over a grey screw base, each in three
tones lit from the top right; on the back, 11x11, the same bulb in one gray, its base ring and contact set apart by
gaps.
"""

import json
import math
import os
import sys
import tempfile
import types
from pathlib import Path

from PIL import Image

HERE = Path(__file__).resolve().parent
APP = HERE.parent
# The firmware's encoder scripts: BUSY_FIRMWARE_SCRIPTS, or a busybar-firmware checkout beside this folder.
ENCODER = Path(os.environ.get("BUSY_FIRMWARE_SCRIPTS", APP.parent / "busybar-firmware/scripts"))
OUT = APP / "src/animations"

FPS = 25
WIDTH, HEIGHT = 12, 14
SCREEN = (72, 16)

CLEAR = (0, 0, 0, 0)
COLORS = {
    "W": "#FFFFFF", "L": "#FFF6C0", "Y": "#FFD860", "y": "#E0A020", "o": "#8A6410",
    "S": "#A0B0C0", "s": "#607080", "d": "#38424C",
    "B": "#40A0FF", "b": "#2060C0", "C": "#A0E0FF",
    "G": "#40E070", "g": "#209040",
    "O": "#FFB020", "R": "#FF5050", "K": "#201400",
    "H": "#FFD0A0", "h": "#D09868",
}
# The colors the swatches go through when a scene's own are not known (FALLBACK in src/colors.ts).
HUES = ["#FF6090", "#FFB040", "#FFE060", "#60F0C0", "#40A0FF", "#B080FF"]


def rgb(value):
    h = value.lstrip("#")
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 255)


def blend(a, b, t):
    """The color a part t of the way from a to b."""
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3)) + (255,)


def dimmed(color, part):
    return tuple(round(c * part) for c in color[:3]) + (255,)


class Frame:
    """One frame: a small grid of colors, None for nothing."""

    def __init__(self, width=WIDTH, height=HEIGHT):
        self.width, self.height = width, height
        self.cells = [[None] * width for _ in range(height)]

    def dot(self, x, y, color):
        """Paints a pixel: a letter of COLORS, or a color itself."""
        if 0 <= x < self.width and 0 <= y < self.height:
            self.cells[y][x] = rgb(COLORS[color]) if isinstance(color, str) else color
        return self

    def rows(self, text, dx=0, dy=0, swap=None):
        """Paints a picture written as rows of letters; '.' leaves what is there. `swap` replaces letters."""
        for y, row in enumerate(text.strip("\n").split("\n")):
            for x, letter in enumerate(row):
                if letter != ".":
                    self.dot(x + dx, y + dy, (swap or {}).get(letter, letter))
        return self

    def image(self):
        im = Image.new("RGBA", (self.width, self.height), CLEAR)
        for y, row in enumerate(self.cells):
            for x, color in enumerate(row):
                if color is not None:
                    im.putpixel((x, y), color)
        return im


# ---------------------------------------------------------------- the lamp
#
# A room is a lamp: lit with rays that come and go when the room is on, lit on one side when only some of its
# lights are on, an outline when it is off.

BULB = """
...YYLL...
..YYYYLL..
.YYYYYYLL.
.YYYYYYYL.
.yYYYYYYY.
.yyYYYYYY.
..yyYYYY..
...yyYY...
...sSSS...
...dsss...
....sS....
"""
# The glass's letters: lit (L), the glass (Y), in shadow (y).
GLASS = "LYy"
BULB_OUTLINE = """
...ssSS...
..s....S..
.s......S.
.s......s.
.s......s.
.s......s.
..s....s..
...s..s...
...sSSS...
...dsss...
....sS....
"""
# Rays around the lamp, in the two sets that take turns: (x, y) in the icon.
RAYS = [
    [(0, 5), (11, 5), (1, 1), (10, 1), (5, 0), (6, 0)],
    [(0, 3), (11, 3), (0, 7), (11, 7), (2, 0), (9, 0)],
]


# A few seconds after the wheel lands on a room or a scene, its picture calms down, so the bar stays calm on a desk:
# the same loop three times slower, its light rising and falling less. CALM is how much slower.
CALM = 3


def lamp_on(slow=1):
    """The lit lamp: its rays take turns, brightening and fading. Slowed (calm), with no glint and softer rays."""
    frames = []
    for i in range(50 * slow):
        t = i / slow
        f = Frame()
        f.rows(BULB, 1, 2)
        # A glint that runs down the lit side now and then.
        if slow == 1 and t < 12:
            f.dot(8 - (int(t) // 4) % 2, 3 + int(t) // 3, "W")
        phase = (int(t) // 25) % 2
        strength = math.sin(math.pi * (t % 25) / 25)
        for x, y in RAYS[phase]:
            if strength > 0.25:
                part = 0.35 + 0.65 * strength if slow == 1 else 0.4 + 0.35 * strength
                f.dot(x, y, dimmed(rgb(COLORS["Y"]), part))
        frames.append(f)
    return frames, []


def lamp_some(slow=1):
    frames = []
    for t in range(50 * slow):
        f = Frame()
        f.rows(BULB_OUTLINE, 1, 2)
        # The left half is lit, in its three tones; the light breathes a little (less, and slower, when calm).
        depth = 0.25 if slow == 1 else 0.1
        glow = 1.0 - depth + depth * math.sin(2 * math.pi * t / (50 * slow))
        for y, row in enumerate(BULB.strip("\n").split("\n")):
            for x, letter in enumerate(row):
                if letter in GLASS and x < 5:
                    f.dot(x + 1, y + 2, dimmed(rgb(COLORS[letter]), glow))
        frames.append(f)
    return frames, []


def lamp_off():
    f = Frame()
    f.rows(BULB_OUTLINE, 1, 2)
    f.rows("d.d\n.d.", 4, 5)
    return [f, f], []



def bulb_cells():
    """The lit bulb's pixels, as (x, y, tone) in the icon, from the bottom row up."""
    cells = []
    for y, row in enumerate(BULB.strip("\n").split("\n")):
        for x, letter in enumerate(row):
            if letter in GLASS:
                cells.append((x + 1, y + 2, letter))
    return sorted(cells, key=lambda c: -c[1])


def turn_on():
    """Start switched a room on: the light rises up the bulb from its base, then the rays flash out once."""
    frames = []
    cells = bulb_cells()
    rows = sorted({y for _, y, _ in cells}, reverse=True)
    for t in range(18):
        f = Frame()
        f.rows(BULB_OUTLINE, 1, 2)
        lit = rows[: min(len(rows), t + 1)]
        for x, y, tone in cells:
            if y in lit:
                f.dot(x, y, tone)
        if t >= len(rows):
            reach = t - len(rows)
            if reach < 6:
                for x, y in RAYS[0] + RAYS[1]:
                    f.dot(x, y, dimmed(rgb(COLORS["L"]), 1.0 - reach / 6))
        frames.append(f)
    return frames, []


def turn_off():
    """Start switched a room off: the light sinks down the bulb and is gone, leaving the outline."""
    frames = []
    cells = bulb_cells()
    rows = sorted({y for _, y, _ in cells})
    for t in range(14):
        f = Frame()
        f.rows(BULB_OUTLINE, 1, 2)
        gone = rows[: min(len(rows), t + 1)]
        fade = max(0.0, 1.0 - t / 12)
        for x, y, tone in cells:
            if y not in gone:
                f.dot(x, y, dimmed(rgb(COLORS[tone]), 0.5 + 0.5 * fade))
        if t >= len(rows):
            f.rows("d.d\n.d.", 4, 5)
        frames.append(f)
    return frames, []

# ---------------------------------------------------------------- a scene


# Each swatch's lit pixels (top right) and those in shadow (bottom left), in the swatch (SHADE in src/colors.ts).
SWATCH_LIT = ((3, 1), (4, 1), (4, 2))
SWATCH_SHADOW = ((1, 3), (1, 4), (2, 4))
SWATCH_LIGHTER, SWATCH_DARKER = 0.45, 0.65


def scene(slow=1):
    """Four swatches of color that pass their colors on, one to the next, round and round (slower when calm)."""
    places = [(0, 1), (6, 1), (6, 7), (0, 7)]
    hold, fade = 14 * slow, 6 * slow
    frames = []
    for t in range(len(HUES) * (hold + fade)):
        step, into = divmod(t, hold + fade)
        part = max(0.0, (into - hold) / fade)
        f = Frame()
        for i, (x0, y0) in enumerate(places):
            a = rgb(HUES[(step + i) % len(HUES)])
            b = rgb(HUES[(step + i + 1) % len(HUES)])
            color = blend(a, b, part)
            for y in range(6):
                for x in range(6):
                    if (x, y) in ((0, 0), (5, 0), (0, 5), (5, 5)):
                        continue
                    if (x, y) in SWATCH_LIT:
                        tone = blend(color, (255, 255, 255, 255), SWATCH_LIGHTER)
                    elif (x, y) in SWATCH_SHADOW:
                        tone = dimmed(color, SWATCH_DARKER)
                    else:
                        tone = color
                    f.dot(x0 + x, y0 + y, tone)
        frames.append(f)
    return frames, []


# ---------------------------------------------------------------- brightness


def sun():
    """A sun whose rays take turns: the straight ones reach out, then the slanted ones."""
    frames = []
    # Where each ray starts, and the way it goes; a straight ray is two pixels thick.
    straight = [((9, 6), (1, 0), (0, 1)), ((2, 6), (-1, 0), (0, 1)), ((5, 3), (0, -1), (1, 0)), ((5, 10), (0, 1), (1, 0))]
    slanted = [((9, 10), (1, 1)), ((2, 10), (-1, 1)), ((9, 3), (1, -1)), ((2, 3), (-1, -1))]
    for t in range(40):
        f = Frame()
        f.rows(".YL.\nYYYL\nyYYY\n.yY.", 4, 5)
        turn = (t // 20) % 2
        grow = math.sin(math.pi * (t % 20) / 20)
        reach = 1 + round(2 * grow)
        for (x, y), (dx, dy), (wx, wy) in straight:
            length = reach if turn == 0 else 1
            for k in range(length):
                tone = "y" if k == length - 1 and length > 1 else "Y"
                f.dot(x + dx * k, y + dy * k, tone).dot(x + dx * k + wx, y + dy * k + wy, tone)
        for (x, y), (dx, dy) in slanted:
            length = min(2, reach) if turn == 1 else 1
            for k in range(length):
                f.dot(x + dx * k, y + dy * k, "y" if k == length - 1 and length > 1 else "Y")
        frames.append(f)
    return frames, []


# ---------------------------------------------------------------- the bridge's button

PUCK = """
.ssssssssss.
sSSSSSSSSSSs
sSSSSSSSSSSs
sSSS....SSSs
sSS.dddd.SSs
sSS.dddd.SSs
sSS.dddd.SSs
sSS.dddd.SSs
sSSS....SSSs
sSSSSSSSSSSs
sSSSSSSSSSSs
.ssssssssss.
"""
RING = [(4, 3), (5, 3), (6, 3), (7, 3), (8, 4), (8, 5), (8, 6), (8, 7), (7, 8), (6, 8), (5, 8), (4, 8), (3, 7), (3, 6), (3, 5), (3, 4)]
FINGER = """
hHH
hHH
hHH
hHH
.H.
"""


def link():
    """A bridge seen from above. A finger comes down on its large button, the ring around the button lights, the finger lifts."""
    frames = []
    total = 45
    for t in range(total):
        f = Frame()
        f.rows(PUCK, 0, 2)
        # Where the finger's tip is: above the icon, down on the button, held, and up again.
        if t < 10:
            tip = -6 + round(t * 1.3)
        elif t < 24:
            tip = 7
        elif t < 34:
            tip = 7 - round((t - 24) * 1.3)
        else:
            tip = -6
        pressed = 10 <= t < 24
        lit = 0.0
        if pressed:
            lit = 1.0
        elif 24 <= t < 40:
            lit = 1.0 - (t - 24) / 16
        ring = blend(rgb(COLORS["b"]), rgb(COLORS["C"]), lit)
        for x, y in RING:
            f.dot(x, y + 2, ring)
        if pressed:
            for x in range(4, 8):
                for y in range(4, 8):
                    f.dot(x, y + 2, "b")
        f.rows(FINGER, 5, tip + 2 - 4)
        frames.append(f)
    return frames, []


# ---------------------------------------------------------------- searching


def search():
    """A sweep that goes round, and something it finds for a moment."""
    frames = []
    cx, cy = 5.5, 6.5
    total = 48
    for t in range(total):
        f = Frame()
        angle = 2 * math.pi * t / total
        for y in range(HEIGHT):
            for x in range(WIDTH):
                dx, dy = x - cx, y - cy
                r = math.hypot(dx, dy)
                if r > 5.6:
                    continue
                if r > 4.7:
                    f.dot(x, y, "b")
                    continue
                # How far behind the sweep's leading edge this pixel is, as a part of a turn.
                behind = ((angle - math.atan2(dy, dx)) % (2 * math.pi)) / (2 * math.pi)
                if behind < 0.22 and r > 0.8:
                    f.dot(x, y, blend(rgb(COLORS["C"]), rgb(COLORS["d"]), behind / 0.22))
        f.dot(5, 6, "C").dot(6, 6, "C").dot(5, 7, "C").dot(6, 7, "C")
        # What the sweep passes over lights up and fades.
        since = (t - 6) % total
        if since < 14:
            f.dot(8, 4, blend(rgb(COLORS["W"]), rgb(COLORS["d"]), since / 14))
        frames.append(f)
    return frames, []


# ---------------------------------------------------------------- a warning, a tick

TRIANGLE = """
.....OO.....
.....OO.....
....OOOO....
....OKKO....
...OOKKOO...
...OOKKOO...
..OOOKKOOO..
..OOOKKOOO..
.OOOOOOOOOO.
.OOOOKKOOOO.
OOOOOOOOOOOO
OOOOOOOOOOOO
"""


def warn():
    frames = []
    for t in range(50):
        f = Frame()
        part = 0.8 + 0.2 * math.cos(2 * math.pi * t / 50)
        f.rows(TRIANGLE, 0, 1, {"O": dimmed(rgb(COLORS["O"]), part)})
        frames.append(f)
    return frames, []


# The tick's pixels in the order they are drawn: down the short stroke, up the long one.
TICK = [(1, 7), (2, 8), (3, 9), (4, 10), (5, 9), (6, 8), (7, 7), (8, 6), (9, 5), (10, 4)]


def ok():
    """A tick that is drawn stroke by stroke, with a glint at its end."""
    frames = []
    for t in range(40):
        f = Frame()
        drawn = min(len(TICK), t + 1)
        for x, y in TICK[:drawn]:
            f.dot(x, y, "G").dot(x, y + 1, "G").dot(x, y + 2, "g")
        if 10 <= t < 18:
            size = [1, 2, 2, 1][(t - 10) // 2]
            f.dot(10, 3, "W")
            if size == 2:
                f.dot(9, 3, "L").dot(11, 3, "L").dot(10, 2, "L").dot(10, 4, "L")
        frames.append(f)
    return frames, []


# ---------------------------------------------------------------- a scene is set
#
# A band of the scene's own colours crosses the display once, as if the room's light changed. The colours are known
# only while the app runs, so they cannot be in an animation: the app draws them as a still picture of slanted
# stripes (bandXpm in src/colors.ts), and this animation, laid over it, is black everywhere but a slanted band that
# crosses once, so the stripes show only there. It starts and ends all black; the scene's name and the icon are
# drawn above it.


def sweep():
    width, height = SCREEN
    frames = []
    band = 30
    total = 18
    speed = (width + band + 10) / (total - 2)
    black = (0, 0, 0, 255)
    for t in range(total):
        f = Frame(width, height)
        lead = -4 + t * speed
        for y in range(height):
            for x in range(width):
                behind = lead - (x - (height - 1 - y) // 2)
                if t == 0 or t == total - 1 or not 0 <= behind < band:
                    f.dot(x, y, black)
        frames.append(f)
    return frames, []


ICONS = {"on": lamp_on, "on_calm": lambda: lamp_on(CALM), "some": lamp_some, "some_calm": lambda: lamp_some(CALM), "off": lamp_off, "turnon": turn_on, "turnoff": turn_off, "scene": scene, "scene_calm": lambda: scene(CALM), "sun": sun, "link": link, "search": search, "warn": warn, "ok": ok}
WIDE = {"sweep": sweep}

# ---------------------------------------------------------------- packing


def encoder():
    """The firmware's converter. Its command line part wants colorlog, which the converter itself does not use."""
    sys.modules.setdefault("colorlog", types.ModuleType("colorlog"))
    sys.path.insert(0, str(ENCODER))
    try:
        from seq2anim import BSBAnimConverter
    except ImportError as e:
        raise SystemExit(f"The firmware's encoder was not found in {ENCODER} ({e}). Set BUSY_FIRMWARE_SCRIPTS.")
    return BSBAnimConverter()


def save_anim(convert, name, frames, sections):
    OUT.mkdir(parents=True, exist_ok=True)
    path = OUT / f"{name}.anim"
    with tempfile.TemporaryDirectory(prefix="scene-dial-art-") as tmp:
        folder = Path(tmp)
        for i, frame in enumerate(frames):
            frame.image().save(folder / f"frame_{i}.png")
        meta = {"fps": FPS, "color_mode": "argb8888", "sections": [{"name": n, "start": a, "end": b} for n, a, b in sections]}
        (folder / "meta.json").write_text(json.dumps(meta))
        convert.convert_dir(folder, path)
    print(f"  {path.relative_to(APP)}: {len(frames)} frames, {path.stat().st_size} bytes")


def save_overview(folder, drawn, scale=6, shown=10):
    """Every icon on one sheet: a row each, `shown` frames spread over its loop."""
    sheet = Image.new("RGBA", (shown * (WIDTH + 1) * scale, len(drawn) * (HEIGHT + 1) * scale), (0, 0, 0, 255))
    for row, frames in enumerate(drawn.values()):
        for i in range(shown):
            im = frames[i * len(frames) // shown].image().resize((WIDTH * scale, HEIGHT * scale), Image.NEAREST)
            sheet.alpha_composite(im, (i * (WIDTH + 1) * scale, row * (HEIGHT + 1) * scale))
    folder.mkdir(parents=True, exist_ok=True)
    sheet.save(folder / "overview.png")


def save_strip(folder, name, frames, scale=4, step=2):
    """Every `step`-th frame of an animation as large as the display, one under another, enlarged."""
    shown = frames[::step]
    width, height = shown[0].width, shown[0].height
    sheet = Image.new("RGBA", (width * scale, len(shown) * (height + 1) * scale), (40, 40, 40, 255))
    for i, frame in enumerate(shown):
        im = Image.new("RGBA", (width, height), (0, 0, 0, 255))
        im.alpha_composite(frame.image())
        sheet.paste(im.resize((width * scale, height * scale), Image.NEAREST), (0, i * (height + 1) * scale))
    folder.mkdir(parents=True, exist_ok=True)
    sheet.save(folder / f"{name}.png")


# ------------------------------------------------------------------ the app icons

# Three tones per material, lit from the top right: highlight, base, shadow.
ICON_COLORS = {
    "A": (0xFF, 0xF4, 0xB0),  # the glass, lit
    "a": (0xFF, 0xC8, 0x40),  # the glass
    "q": (0xC0, 0x80, 0x10),  # the glass, in shadow
    "M": (0xE0, 0xE6, 0xEC),  # the screw base, lit
    "m": (0x9A, 0xA4, 0xB0),  # the screw base
    "n": (0x5A, 0x64, 0x70),  # the screw base, in shadow
    "t": (0x30, 0x36, 0x3E),  # the dark thread between the base's rings
}

# A lit bulb, which reads at a glance as lights: warm glass over a grey screw base with its contact below.
ICON_FRONT = (
    "..aaAA..",
    ".aaaaAA.",
    ".qaaaaA.",
    ".qaaaaa.",
    "..qqaa..",
    "..nmMM..",
    "..tttt..",
    "...nm...",
)

# One gray, no shading: the glass and its neck, then a gap, the base's ring, a gap, the contact.
ICON_BACK = (
    "...#####...",
    "..#######..",
    ".#########.",
    ".#########.",
    ".#########.",
    "..#######..",
    "...#####...",
    "....###....",
    "...#####...",
    "...........",
    "....###....",
)
ICON_GRAY = 0x88


def icon_front():
    im = Image.new("RGBA", (8, 8), (0, 0, 0, 0))
    for y, row in enumerate(ICON_FRONT):
        for x, mark in enumerate(row):
            if mark in ICON_COLORS:
                im.putpixel((x, y), (*ICON_COLORS[mark], 255))
    return im


def icon_back():
    im = Image.new("LA", (11, 11), (0, 0))
    for y, row in enumerate(ICON_BACK):
        for x, mark in enumerate(row):
            if mark == "#":
                im.putpixel((x, y), (ICON_GRAY, 255))
    return im


def save_icons():
    folder = APP / "src/appmeta"
    icon_front().save(folder / "icon_front_8x8.png")
    icon_back().save(folder / "icon_back_11x11.png")


def main():
    args = sys.argv[1:]
    if "--icons" in args:
        save_icons()
        return
    sheets = Path(args[args.index("--sheets") + 1]) if "--sheets" in args else None
    convert = encoder()
    drawn = {}
    for name, draw in ICONS.items():
        frames, sections = draw()
        drawn[name] = frames
        save_anim(convert, name, frames, sections)
    if sheets:
        save_overview(sheets, drawn)
    for name, draw in WIDE.items():
        frames, sections = draw()
        save_anim(convert, name, frames, sections)
        if sheets:
            save_strip(sheets, name, frames)


if __name__ == "__main__":
    main()
