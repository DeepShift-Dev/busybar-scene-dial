#!/usr/bin/env python3
"""
A stand-in for a lights bridge, for testing Scene Dial without touching real lights.

    python3 tools/mock_bridge.py [--port 8791] [--paired] [--small] [--empty] [--style length|close|chunked]

It answers the parts of the bridge's local version 1 API that Scene Dial (src/bridge.ts) uses, with a made-up home:
9 rooms, 3 zones, two groups an app must leave out, and about 260 scenes, so the scenes list is larger than the
70 KiB an app on a BUSY Bar can read in one piece. Python's standard library only; nothing is installed and nothing
outside this computer is contacted.

Point the app at it: allow the port (`busy-emulator allow-local 8791`), then set the app's "Bridge address" to
`127.0.0.1:8791`.

What the app asks                              What this answers
  GET  /discovery                              [{"id": ..., "internalipaddress": "127.0.0.1:8791", "port": 443}]
  POST /api  {"devicetype": "..."}             error 101 until the link button is pressed, then a new username
  GET  /api/<username>/groups                  every group, keyed by id
  GET  /api/<username>/groups/<id>             one group
  GET  /api/<username>/scenes                  every scene, keyed by id
  GET  /api/<username>/scenes/<id>             one scene, with "lightstates": a colour per light (xy, ct or hue/sat)
  PUT  /api/<username>/groups/<id>/action      {"on": ...}, {"bri": ...}, {"scene": "<id>"}: changes the room
  GET  /api/config, /api/<username>/config     the bridge's name and versions
An unknown username gets error 1 ("unauthorized user"), as on a bridge.

The link button, and things going wrong, are worked from a browser or curl (all plain GET):
  /mock/link               press the link button (open for 30 s)
  /mock/link?after=8       press it 8 seconds from now
  /mock/mode?m=ok          answer normally (the default)
  /mock/mode?m=unauthorized   treat every username as unknown
  /mock/mode?m=down        take the request and close the line without answering (bridge unreachable)
  /mock/mode?m=slow&s=7    wait 7 seconds before every answer (a BUSY Bar gives up after 5)
  /mock/mode?m=cmdfail     refuse every command (PUT) with error 901
  /mock/mode?m=off201      answer a brightness command for a room that is off with error 201, as bridges do
  /mock/mode?m=blocked     answer everything under /api with HTTP 403 "HTTP access is blocked", as bridge firmware
                           that only takes HTTPS is reported to do
  /mock/mode?m=redirect    answer everything under /api with a 301 to https://, as the newest bridge model is
                           reported to do
  /mock/mode?m=html        answer with a web page, as some other device at that address would
  /mock/forget             forget every username (the app has to pair again)
  /mock/state              the rooms as they stand, and the usernames
  /mock/log                the last requests

Flags: --paired accepts any username from the start. --small serves a small home (3 rooms, 9 scenes). --empty serves
a home with no rooms. --style says how a body's end is marked: with its length (default), by closing the line, or
in chunks.
"""

import argparse
import json
import random
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

LINK_WINDOW = 30

# name, class, how many lights, on, brightness (1-254)
ROOMS = [
    ("Living room", "Living room", 6, True, 203),
    ("Kitchen & dining", "Kitchen", 5, True, 254),
    ("Study", "Office", 4, True, 127),
    ("Upstairs hallway and landing", "Hallway", 3, False, 76),
    ("Bedroom", "Bedroom", 4, False, 51),
    ("Kids' room", "Kids bedroom", 3, False, 140),
    ("Bathroom", "Bathroom", 2, False, 254),
    ("Garage workshop", "Garage", 2, False, 254),
    ("Café corner", "Lounge", 2, True, 90),
]
ZONES = [
    ("Downstairs", [0, 1, 8], True, 180),
    ("Desk lamps", [2], True, 127),
    ("Reading nook by the window", [0], False, 100),
]
SCENE_NAMES = [
    "Bright", "Dimmed", "Night light", "Slow morning", "Movie night", "Reading corner", "Dinner for two",
    "Deep focus", "Video call", "Warm evening", "Cool daylight", "Candle glow", "Rainy afternoon",
    "Sunday pancakes", "Bedtime story", "First coffee of the day", "Late night coding session",
    "Guests are coming over", "Soft landing", "Game time", "Sunrise wake-up", "Wind down", "Cleaning up",
    "Blue hour", "Ember", "Forest walk", "Northern sky", "Paper lantern", "Thunderstorm watching from the sofa",
]


def hexid(rng, n):
    return "".join(rng.choice("0123456789abcdef") for _ in range(n))


# Colours a scene may store, as the bridge keeps them (CIE x, y): red, orange, warm white, green, teal, blue, purple,
# pink.
XY_COLORS = [[0.675, 0.322], [0.58, 0.39], [0.4573, 0.41], [0.17, 0.7], [0.2, 0.36], [0.167, 0.04], [0.27, 0.13], [0.45, 0.24]]


def scene_id(rng):
    return "".join(rng.choice("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-") for _ in range(15))


class Home:
    """The made-up home: groups and scenes in the shapes the bridge's API gives them."""

    def __init__(self, small=False, empty=False):
        rng = random.Random(7)
        self.lock = threading.Lock()
        self.groups = {}
        self.scenes = {}
        self.scene_bri = {}
        # What each scene stores for its lights' colours, from a random stream of its own so the rest of the home stays
        # as it was: ("xy", [[x, y], ...]), ("ct", [mireds]) or ("hs", [[hue, sat], ...]), a value per light in turn.
        self.scene_look = {}
        looks = random.Random(11)
        owner = hexid(rng, 40)
        rooms = [] if empty else (ROOMS[:3] if small else ROOMS)
        zones = [] if empty or small else ZONES
        light = 1
        room_lights = []
        gid = 1
        for name, cls, count, on, bri in rooms:
            lights = [str(light + i) for i in range(count)]
            light += count
            room_lights.append(lights)
            self.groups[str(gid)] = self.group(name, "Room", cls, lights, on, bri, rng)
            gid += 1
        if not empty:
            # Groups an app must leave out: an entertainment area and an old-style light group.
            gid += 1
            self.groups[str(gid)] = self.group("TV area", "Entertainment", "TV", room_lights[0][:3], False, 254, rng)
            gid += 1
            self.groups[str(gid)] = self.group("Custom group for app", "LightGroup", None, room_lights[0][:2], False, 254, rng)
            gid += 1
        for name, of, on, bri in zones:
            lights = [l for i in of for l in room_lights[i][:2]]
            self.groups[str(gid)] = self.group(name, "Zone", "Downstairs", lights, on, bri, rng)
            gid += 1
        per_room = 3 if small else 26
        for g, group in self.groups.items():
            if group["type"] not in ("Room", "Zone"):
                continue
            names = SCENE_NAMES[:]
            rng.shuffle(names)
            # One room has no scenes at all, one zone has a single scene.
            count = 0 if group["name"] == "Garage workshop" else 1 if group["name"] == "Desk lamps" else per_room
            for name in names[:count]:
                sid = scene_id(rng)
                self.scenes[sid] = {
                    "name": name,
                    "type": "GroupScene",
                    "group": g,
                    "lights": group["lights"],
                    "owner": owner,
                    "recycle": False,
                    "locked": name in ("Bright", "Dimmed"),
                    "appdata": {"version": 1, "data": "%s_r%02d_d%02d" % (hexid(rng, 5), int(g), rng.randrange(1, 30))},
                    "picture": "",
                    "image": "%s-%s-%s-%s-%s" % (hexid(rng, 8), hexid(rng, 4), hexid(rng, 4), hexid(rng, 4), hexid(rng, 12)),
                    "lastupdated": "2026-%02d-%02dT%02d:%02d:%02d" % (rng.randrange(1, 12), rng.randrange(1, 28), rng.randrange(24), rng.randrange(60), rng.randrange(60)),
                    "version": 2,
                }
                # The living room's "Bright" stores only "on" for its lights, as some lights apps save scenes.
                only_on = group["name"] == "Living room" and name == "Bright"
                self.scene_bri[sid] = None if only_on else rng.choice([25, 76, 127, 178, 229, 254])
                kind = looks.choice(["xy", "xy", "ct", "hs"])
                if kind == "xy":
                    self.scene_look[sid] = ("xy", looks.sample(XY_COLORS, looks.randrange(1, 4)))
                elif kind == "ct":
                    self.scene_look[sid] = ("ct", [looks.choice([153, 233, 366, 454])])
                else:
                    self.scene_look[sid] = ("hs", [[looks.randrange(65536), looks.randrange(120, 255)] for _ in range(2)])
        if not empty:
            # Old-style scenes that belong to no room: an app that lists scenes by room must leave them out.
            for name in ("Old all-house scene", "Imported from v1 app"):
                sid = scene_id(rng)
                self.scenes[sid] = {
                    "name": name, "type": "LightScene", "lights": ["1", "2", "3"], "owner": owner, "recycle": True,
                    "locked": False, "appdata": {}, "picture": "", "lastupdated": "2019-03-01T08:00:00", "version": 2,
                }

    @staticmethod
    def group(name, kind, cls, lights, on, bri, rng):
        g = {
            "name": name,
            "lights": lights,
            "sensors": [],
            "type": kind,
            "state": {"all_on": on, "any_on": on},
            "recycle": False,
            "action": {
                "on": on, "bri": bri, "hue": rng.randrange(65535), "sat": rng.randrange(254), "effect": "none",
                "xy": [round(rng.random(), 4), round(rng.random(), 4)], "ct": rng.randrange(153, 500),
                "alert": "select", "colormode": "xy",
            },
        }
        if cls is not None:
            g["class"] = cls
        if kind == "Entertainment":
            g["stream"] = {"proxymode": "auto", "proxynode": "/lights/1", "active": False, "owner": None}
            g["locations"] = {l: [0.1, 0.2, 0.0] for l in lights}
        return g


class State:
    def __init__(self, args):
        self.home = Home(args.small, args.empty)
        self.users = set()
        self.any_user = args.paired
        self.link_until = 0.0
        self.link_at = 0.0
        self.mode = "ok"
        self.slow = 0.0
        self.style = args.style
        self.port = args.port
        self.log = []

    def note(self, line):
        stamp = time.strftime("%H:%M:%S")
        self.log.append("%s %s" % (stamp, line))
        del self.log[:-200]
        print("%s %s" % (stamp, line), flush=True)

    def link_open(self):
        now = time.time()
        if self.link_at and now >= self.link_at:
            self.link_until = self.link_at + LINK_WINDOW
            self.link_at = 0.0
        return now < self.link_until


STATE = None


def error(kind, address, text):
    return [{"error": {"type": kind, "address": address, "description": text}}]


class Bridge(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "nginx"
    sys_version = ""

    def log_message(self, *_):
        pass

    # ------------------------------------------------------------ answering

    def answer(self, body, status=200):
        # Names go out as they are (UTF-8), not as \\u escapes: so does a bridge.
        data = json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        style = STATE.style
        if style == "chunked":
            self.send_header("Transfer-Encoding", "chunked")
            self.send_header("Connection", "close")
            self.end_headers()
            for at in range(0, len(data), 1400):
                piece = data[at:at + 1400]
                self.wfile.write(b"%x\r\n%s\r\n" % (len(piece), piece))
            self.wfile.write(b"0\r\n\r\n")
        elif style == "close":
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(data)
        else:
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Connection", "close")
            self.end_headers()
            self.wfile.write(data)
        self.close_connection = True
        return len(data)

    def page(self, text):
        data = (text + "\n").encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)
        self.close_connection = True

    def body(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        try:
            return json.loads(raw.decode("utf-8")) if raw else None
        except ValueError:
            return ValueError

    # ------------------------------------------------------------ the mock's own controls

    def control(self, url):
        query = parse_qs(url.query)
        what = url.path[len("/mock/"):]
        if what == "link":
            after = float(query.get("after", ["0"])[0])
            if after > 0:
                STATE.link_at = time.time() + after
                return self.page("The link button will be pressed in %g s." % after)
            STATE.link_until = time.time() + LINK_WINDOW
            return self.page("Link button pressed: open for %d s." % LINK_WINDOW)
        if what == "mode":
            STATE.mode = query.get("m", ["ok"])[0]
            STATE.slow = float(query.get("s", ["7"])[0]) if STATE.mode == "slow" else 0.0
            return self.page("Mode: %s%s" % (STATE.mode, " (%g s)" % STATE.slow if STATE.slow else ""))
        if what == "forget":
            STATE.users.clear()
            STATE.any_user = False
            return self.page("Every username is forgotten.")
        if what == "state":
            rooms = {
                g: "%-30s %-13s %s bri %d" % (v["name"], v["type"], "on " if v["state"]["any_on"] else "off", v["action"]["bri"])
                for g, v in STATE.home.groups.items()
            }
            return self.page(json.dumps({"mode": STATE.mode, "users": sorted(STATE.users), "any_user": STATE.any_user,
                                         "link_open": STATE.link_open(), "rooms": rooms}, indent=1))
        if what == "log":
            return self.page("\n".join(STATE.log[-80:]))
        return self.page("Unknown: see the top of tools/mock_bridge.py.")

    # ------------------------------------------------------------ the bridge

    def handle_bridge(self, method):
        url = urlparse(self.path)
        if url.path.startswith("/mock/"):
            return self.control(url)
        payload = self.body() if method in ("POST", "PUT") else None
        if STATE.mode == "down":
            STATE.note("%s %s -> (no answer: down)" % (method, url.path))
            self.close_connection = True
            return
        if STATE.mode == "slow":
            time.sleep(STATE.slow)
        if STATE.mode in ("blocked", "redirect", "html") and url.path.startswith("/api"):
            return self.refuse(method, url.path)
        with STATE.home.lock:
            answer = self.route(method, url.path, payload)
        try:
            size = self.answer(answer)
        except (BrokenPipeError, ConnectionResetError):
            STATE.note("%s %s -> the app hung up first" % (method, url.path))
            return
        brief = json.dumps(answer, separators=(",", ":"))
        STATE.note("%s %s%s -> %d bytes%s" % (
            method, url.path, " " + json.dumps(payload) if payload not in (None, ValueError) else "", size,
            " " + brief if len(brief) < 160 else ""))

    def refuse(self, method, path):
        """The answers of something that will not talk the plain local API."""
        if STATE.mode == "blocked":
            status, kind = 403, "application/json"
            data = json.dumps(error(1, "/", "unauthorized user - HTTP access is blocked")).encode()
        elif STATE.mode == "redirect":
            status, kind, data = 301, "text/html", b"<html><body>Moved</body></html>"
        else:
            status, kind, data = 200, "text/html", b"<!DOCTYPE html><html><body><h1>Printer status</h1></body></html>"
        self.send_response(status)
        if STATE.mode == "redirect":
            self.send_header("Location", "https://127.0.0.1" + path)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)
        self.close_connection = True
        STATE.note("%s %s -> HTTP %d (%s)" % (method, path, status, STATE.mode))

    def route(self, method, path, payload):
        parts = [p for p in path.split("/") if p]
        if path in ("/", "/discovery"):
            return [{"id": "001788fffe2a5c61", "internalipaddress": "127.0.0.1:%d" % STATE.port, "port": 443}]
        if not parts or parts[0] != "api":
            return error(4, path, "method, %s, not available for resource, %s" % (method, path))
        if len(parts) == 1:
            if method != "POST":
                return error(4, "/", "method, %s, not available for resource, /" % method)
            if payload is ValueError:
                return error(2, "/", "body contains invalid json")
            if not isinstance(payload, dict) or "devicetype" not in payload:
                return error(5, "/", "invalid/missing parameters in body")
            if not STATE.link_open():
                return error(101, "", "link button not pressed")
            user = hexid(random.Random(), 40)
            STATE.users.add(user)
            STATE.link_until = 0.0
            return [{"success": {"username": user}}]
        user, rest = parts[1], parts[2:]
        config = {"name": "Mock bridge", "datastoreversion": "172", "swversion": "1968096020", "apiversion": "1.68.0",
                  "mac": "00:17:88:2a:5c:61", "bridgeid": "001788FFFE2A5C61", "factorynew": False,
                  "replacesbridgeid": None, "modelid": "BSB002", "starterkitid": ""}
        if rest == ["config"] or (user == "config" and not rest):
            return config
        known = STATE.mode != "unauthorized" and (STATE.any_user or user in STATE.users)
        if not known:
            return error(1, "/" + "/".join(rest), "unauthorized user")
        home = STATE.home
        if rest == ["groups"] and method == "GET":
            return home.groups
        if rest == ["scenes"] and method == "GET":
            return home.scenes
        if len(rest) == 2 and rest[0] == "scenes" and method == "GET":
            scene = home.scenes.get(rest[1])
            if scene is None:
                return error(3, "/scenes/" + rest[1], "resource, /scenes/%s, not available" % rest[1])
            bri = home.scene_bri.get(rest[1], 254)
            kind, values = home.scene_look.get(rest[1], ("ct", [366]))
            states = {}
            for at, light in enumerate(scene["lights"]):
                if bri is None:
                    states[light] = {"on": True}
                    continue
                value = values[at % len(values)]
                key = {"xy": "xy", "ct": "ct"}.get(kind)
                states[light] = {"on": True, "bri": bri, key: value} if key else {"on": True, "bri": bri, "hue": value[0], "sat": value[1]}
            return dict(scene, lightstates=states)
        if len(rest) == 2 and rest[0] == "groups" and method == "GET":
            group = home.groups.get(rest[1])
            return group if group is not None else error(3, "/groups/" + rest[1], "resource, /groups/%s, not available" % rest[1])
        if len(rest) == 3 and rest[0] == "groups" and rest[2] == "action" and method == "PUT":
            return self.act(rest[1], payload)
        return error(4, "/" + "/".join(rest), "method, %s, not available for resource, /%s" % (method, "/".join(rest)))

    def act(self, gid, payload):
        home = STATE.home
        address = "/groups/%s/action" % gid
        group = home.groups.get(gid)
        if group is None:
            return error(3, "/groups/" + gid, "resource, /groups/%s, not available" % gid)
        if payload is ValueError:
            return error(2, address, "body contains invalid json")
        if not isinstance(payload, dict) or not payload:
            return error(5, address, "invalid/missing parameters in body")
        if STATE.mode == "cmdfail":
            return error(901, address, "Internal error, 404")
        out = []
        will_be_on = payload.get("on", group["state"]["any_on"])
        for key, value in payload.items():
            if key == "on":
                if not isinstance(value, bool):
                    out += error(7, address + "/on", "invalid value, %s, for parameter, on" % json.dumps(value))
                    continue
                group["action"]["on"] = value
                group["state"]["all_on"] = group["state"]["any_on"] = value
            elif key == "bri":
                if not isinstance(value, int) or isinstance(value, bool) or not 1 <= value <= 254:
                    out += error(7, address + "/bri", "invalid value, %s, for parameter, bri" % json.dumps(value))
                    continue
                if STATE.mode == "off201" and not will_be_on:
                    out += error(201, address + "/bri", "parameter, bri, is not modifiable. Device is set to off.")
                    continue
                group["action"]["bri"] = value
            elif key == "scene":
                scene = home.scenes.get(value)
                if scene is None:
                    out += error(7, address + "/scene", "invalid value, %s, for parameter, scene" % json.dumps(value))
                    continue
                group["action"]["on"] = True
                group["state"]["all_on"] = group["state"]["any_on"] = True
                bri = home.scene_bri.get(value, 254)
                if bri is not None:
                    group["action"]["bri"] = bri
            elif key == "transitiontime":
                pass
            else:
                out += error(6, address + "/" + key, "parameter, %s, not available" % key)
                continue
            out.append({"success": {address + "/" + key: value}})
        return out

    def do_GET(self):
        self.handle_bridge("GET")

    def do_POST(self):
        self.handle_bridge("POST")

    def do_PUT(self):
        self.handle_bridge("PUT")


def main():
    global STATE
    parser = argparse.ArgumentParser(description="A stand-in lights bridge for testing Scene Dial.")
    parser.add_argument("--port", type=int, default=8791)
    parser.add_argument("--paired", action="store_true", help="accept any username from the start")
    parser.add_argument("--small", action="store_true", help="a small home: 3 rooms, 9 scenes")
    parser.add_argument("--empty", action="store_true", help="a home with no rooms")
    parser.add_argument("--style", choices=["length", "close", "chunked"], default="length")
    args = parser.parse_args()
    STATE = State(args)
    scenes = len(json.dumps(STATE.home.scenes, separators=(",", ":")))
    groups = len(json.dumps(STATE.home.groups, separators=(",", ":")))
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Bridge)
    server.daemon_threads = True
    print("Mock bridge on http://127.0.0.1:%d : %d groups (%d bytes), %d scenes (%d bytes)." % (
        args.port, len(STATE.home.groups), groups, len(STATE.home.scenes), scenes), flush=True)
    print("Press the link button: http://127.0.0.1:%d/mock/link   More: /mock/state, /mock/mode?m=down" % args.port, flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
