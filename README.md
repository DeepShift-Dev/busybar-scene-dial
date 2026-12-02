# Scene Dial

A wheel remote for Philips Hue lights, on the BUSY Bar. Turn the wheel to a room, press Start/Pause to switch
it on or off, press OK to pick one of the room's scenes, hold OK to dim. The front display shows the room and its
state in words ("On 80%", "Some on", "Off"); the back display shows the whole list.

Each scene shows its own colours, read from the bridge, so you see what a scene looks like before you set it; when
you set it, a band of those colours sweeps across the display.

It talks straight to a Philips Hue bridge on your home network: no account, no cloud service, no hub in between,
no phone, no relay computer. Pairing is a press of the bridge's button.

<img src="screenshots/front-1@8x.png" width="576" alt="The rooms: Kitchen, On 100%, beside a lit bulb">
<img src="screenshots/front-2@8x.png" width="576" alt="A room's scenes: Movie night, shown in its own blue and purple">
<img src="screenshots/front-3@8x.png" width="576" alt="Scene set: a band of the scene's colours sweeps across the display">
<img src="screenshots/front-4@8x.png" width="576" alt="Brightness: a meter at 20%">
<img src="screenshots/front-5@8x.png" width="576" alt="A first-launch tip: the wheel pressed, Press OK to see scenes">
<img src="screenshots/back-1@8x.png" width="480" alt="Back display: every room of the home with its state, and the controls at the foot">
<img src="screenshots/back-2@8x.png" width="480" alt="Back display: the scenes of the living room">
<img src="screenshots/back-3@8x.png" width="480" alt="Back display: the brightness of the living room">

## Controls

| Where | Turn the wheel | OK | Hold OK | Start/Pause | Back |
|---|---|---|---|---|---|
| Rooms | pick a room | the room's scenes | brightness | room on or off | leave (in a demo home opened from Set up: back to Set up) |
| Scenes | pick a scene | set it | brightness | room on or off | back to rooms |
| Brightness | brighter or dimmer, down to off | done | done | room on or off | done |
| Set up | | find the bridge | find the bridge | demo home | leave |
| Something wrong | | try again | set up again | | leave |

A press held a moment too long still counts. Where holding OK has no job of its own, it does what OK does.

The first launch shows short cards, one control each, beside a picture of that button as the real one looks (the
wheel's ring lit for turning, its centre lit for OK, amber for a held OK, the Start/Pause plate): two on Set up, four
when the rooms first show. While a card shows, any control moves on to the next card and does nothing else; Back puts
the cards away and stays in the app. Cards not seen to the end show again at the next launch, and the **Show tips**
setting can show them every time. On the front display, wherever words name a control (a tip card, "OK: find
bridge", "OK: try again", "Hold OK: set up"), the control's name is drawn in blue.

The back display's bottom lines always name every control of the screen that is showing, Back included. At either
end of brightness a turn further nudges the meter and plays a soft low note. A few seconds after the wheel stops on a
room or a scene, its picture keeps moving but slower and softer, so the bar stays calm on a desk.

The room the wheel is on, and the scene last set in each room, are kept at once (at most every two seconds while the
wheel keeps turning), so the next launch opens where you left off even if another app was started. With no room
remembered (the first launch, or the demo home), it opens on the first room that is lit.

## Setting up

1. Open the app: Set up asks you to pair with your bridge. Press **OK** to find it. (Or press **Start/Pause** to try every
   screen with a made-up demo home; Back there brings you back to Set up. Once the bar is paired, the **Demo home**
   setting opens the demo instead; the bridge stays paired.)
2. Press the large button on the bridge when the bar asks for it. The bar keeps the key the bridge gives it.

If the search does not find the bridge, type its address into the **Bridge address** setting in the BUSY Bar's web
page (the app shows the bar's own address, such as "192.168.1.20 > Apps > Scene Dial"). Every setting changed
there shows within five seconds, on every screen, without a restart.

| Setting | Default | |
|---|---|---|
| Bridge address | empty | Only needed when the search does not find the bridge. |
| Demo home | off | On: a made-up home to try the app, and nothing is sent to the bridge. The pairing is kept. |
| Show zones | on | Zones (groups of lights made in the lights' own app) are listed after the rooms. |
| Wheel step | 10 | Percent of brightness per click of the wheel, 5 to 25. |
| Sounds | on | A soft tick, a soft low note at either end of brightness, three notes when paired, a low note when a command fails. Every sound also shows on the display. |
| Show tips | Once | Once: the tips show the first time the app opens. Always: they show every time it opens. |

**Privacy.** Finding the bridge asks the bridge maker's public search service (discovery.meethue.com) which bridges
are on your network. The request carries no data from the app, though like any request on the internet it shows
the service your network's public address; it is sent only when you press OK on Set up. Everything else
stays on your home network. The key the bridge gives the app is kept in the app's own storage on the bar, not in
its settings, because an app cannot write its settings (and the settings page would show it); it is sent only to
the bridge. The full policy is in [PRIVACY.md](PRIVACY.md).

## How it is built

Everything runs on the bar, in its small JavaScript engine (192 KiB of memory, a slow processor, no
background running). The app is a handful of modules with one job each:

| Module | Its job |
|---|---|
| `main.ts` | Wires the parts together and says what each control does in each phase (about 160 lines). |
| `context.ts` | The state the parts share, the timers, and the services they all use: drawing, a word on screen, sound, reporting. |
| `setup.ts` | Finding the bridge (the setting, the remembered bridge, the search) and pairing with its link button. |
| `rooms.ts` | The room and scene screens: reading the home, keeping the room on the display true to the lights. |
| `commands.ts` | On, off, scenes and brightness: shown at once, sent one at a time, read back a moment later. |
| `line.ts` | The commands waiting for the bridge: only the newest press for each room and kind waits, and a failure empties the line, so presses made while the bridge is slow never arrive later as a burst. |
| `brightness.ts` | The brightness screen, sent to the bridge at most once a second. |
| `failures.ts` | Showing what is wrong and what OK does about it; pairing again when the bridge forgot the app. |
| `hints.ts` | The first-launch tips: Set up's and the remote's cards, moved on by any control, put away by Back. |
| `buttons.ts` | The pictures of the bar's buttons on the tip cards, and the controls' names in blue on the front display. |
| `widths.ts` | How wide a text is in the bar's `small` and `normal` fonts, from tables of their letters' real widths. |
| `help.ts` | The back display's lines that name the controls, in one format on every screen. |
| `bridge.ts` | Everything said to the bridge and to the search service, and nothing else: the only file that uses the network. |
| `scan.ts` | Reads the bridge's long lists as they arrive, one room or scene at a time, so a home with hundreds of scenes fits in memory. |
| `home.ts` | What a home is (rooms, scenes, what went wrong), shared by the bridge and the demo home. |
| `demo.ts` | A made-up home that lives in the app, to try every screen without a bridge. |
| `frames.ts` | What both displays show in each phase, worked out from a read-only view of the state. |
| `views.ts` | The screens themselves: elements, fonts, colours, the back display's lists. |
| `colors.ts` | A scene's own colours: what the bridge stores for each light turned into colours the display shows well, and the pictures of them (the swatches, the band). |
| `problems.ts` | The words for everything that can go wrong, and what to do about it. |
| `input.ts` | Button events turned into what a person means: turn, press, hold, Start/Pause, Back. |
| `screen.ts` | One drawing request at a time, only the elements that changed, at most 20 per request; a new screen replaces the old one at once (what goes away is moved off the display first, then cleared), so old and new never show together. A frame the bar refuses (firmware 1.5.1 does while a timer runs) is kept and sent again until it is taken. |
| `timer.ts` | `createTimer()`, the one place that knows a timer that already fired must not be cleared. |
| `store.ts`, `config.ts`, `sound.ts` | What is remembered, the settings, the sounds. |
| `shared/device.ts` | The app's own client for the bar it runs on: the six calls it makes (draw, clear, play, stop, read the settings, read its own address). |

`main.ts` builds `context.ts` first and hands it to each part; the parts reach each other through a small table
of routes in the context (pair again, read the home), which `main.ts` fills in once they are all built.

Some choices worth knowing:

- **Plain HTTP on the home network.** The bridge's own HTTPS certificate is signed by its maker, not by an
  authority the bar trusts, so the app uses the bridge's local plain-HTTP interface. If a bridge refuses plain
  HTTP, the app says so ("Bridge refuses / Secure only").
- **A slow bridge never gets a burst of presses.** One command goes at a time. Presses made meanwhile keep only the
  newest for each room, and if the bridge does not answer (a BUSY Bar gives up after 5 seconds), the bar says so,
  reads back what is true, and forgets the presses made in the meantime rather than sending them later.
- **Lists are read as a stream.** A large home's scenes list is bigger than the bar can parse in one piece; the
  reader cuts it into entries with the engine's fast text search and parses one entry at a time. Reading 300
  scenes (104 KiB) takes about 3 seconds in BUSY Bar Emulator.
- **Memory.** The scenes are kept as one short text per room, built from a list joined once, not added to scene by
  scene. While they are read anew, only the open room's scenes are kept, so two copies of the list are never held.
  The app talks to the bar through its own small client (`shared/device.ts`) instead of the device library's,
  which loads all of the bar's calls and took about 45 KiB of memory the whole time; the library is still used
  for its types. A scene's colours are read one scene at a time, never while a scenes list streams in, and kept
  once read. A home of about 260 scenes peaks near 145 KiB in BUSY Bar Emulator (with a test build's stand-in
  bridge compiled in), so the manifest asks for 192 KiB.
- **The display shows a change at once,** then reads the room back from the bridge a moment later, so what you
  see is what the lights really did. Brightness goes to the bridge at most once a second, the bridge maker's limit.
- **Scenes are set exactly as saved.** The bridge sets each light to what the scene stores; the app adds nothing.
- **Scene colours.** The colours come from what each scene stores for its lights (a colour, or a white's
  temperature), brightened so they read on the LEDs and dimmed a little for a dim scene. Whites (a temperature, or
  a colour close to one) are drawn paler and barely dimmed, because a dim warm white darkened like a colour reads
  as brown on the LEDs. A scene that stores no
  colour keeps swatches that go through colours of their own. The band is a still picture of the scene's colours
  with an animation laid over it that is black but for a band crossing once (`sweep.anim`), because the colours are
  known only while the app runs.

## Tests

`tools/test_bridge.mjs` runs `src/bridge.ts` against `tools/mock_bridge.py`, a stand-in bridge with a made-up home
of nine rooms and 263 scenes (an 89 KiB scenes list), and its failures: no answer, slow answers, an unknown key,
refused commands, a bridge that refuses plain HTTP, a redirect, another device at the address. It also checks how
scenes are kept, how a scene's stored light states become colours and pictures, that the screen helper keeps a
refused frame and sends it again, how held presses count, and that every help line, card and note fits its room in
the bar's own font widths. It needs Node 24 (which runs the TypeScript sources as they are) and Python 3, and installs
nothing:

```sh
npm test        # the typecheck, then node tools/test_bridge.mjs
```

To use the mock bridge with the app in BUSY Bar Emulator: `python3 tools/mock_bridge.py`, allow its port with
`busy-emulator allow-local 8791`, and set **Bridge address** to `127.0.0.1:8791`. Open
`http://127.0.0.1:8791/mock/link` to press its link button; the top of the file lists the failures it can play.

Emulator-tested on firmware 1.5.1 and 1.4.1, with the stand-in bridge and the demo home, and with a real bridge.

The two files in `tools/device-tests/` are test builds for the bar itself: one replaces the network with a small
made-up bridge (pairing, failures, a scene renamed while the app runs), one measures how fast a large list is read.
Each file says how to drop it in and take it out again.

## Art and sound

Every animation and both app icons (a lit light bulb) are drawn pixel by pixel in `tools/make_art.py`. The filled
pictures (the lamp, the swatches, the sun) are shaded in three tones, lit from the top right. The animations
are packed with the BUSY Bar firmware's own encoder. The four sounds are computed in `tools/make_sounds.py`.

Letter widths are measured from the BUSY Bar's built-in fonts (SIL Open Font License 1.1, based on Ark Pixel Font,
© 2021 TakWolf, © 2024-2026 Flipper FZCO).

```sh
python3 tools/make_art.py --sheets /tmp/sheets   # needs Pillow and the firmware's scripts (see the file)
python3 tools/make_art.py --icons                # the two app icons, into src/appmeta (Pillow only)
python3 tools/make_sounds.py
```

## Building

```sh
npm install
npm run typecheck
npm run build      # dist/io.github.deepshift-dev.scenes.tgz
```

## Support

Questions, bugs and ideas are welcome: open an issue in this repository on GitHub.

## Licence

MIT: see [LICENSE](LICENSE). Philips Hue is a trademark of Signify; this app is not made or endorsed by Signify.
