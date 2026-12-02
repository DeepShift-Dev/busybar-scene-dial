// A made-up home that lives in the app: a way to try every screen without a bridge. It answers as a bridge's home
// does (home.ts), a moment late like a network would, and changes nothing anywhere.
import { byName, createBookMaker, type Home, type Room, type SceneBook } from "./home.ts";

/** How long the demo home takes to answer, in ms. */
const DELAY_MS = 120;

interface DemoRoom {
  readonly name: string;
  readonly zone: boolean;
  on: boolean;
  percent: number;
  /** Each scene's name, the brightness it sets in percent, and its colours as the display shows them. */
  readonly scenes: readonly DemoScene[];
}

type DemoScene = readonly [string, number, readonly string[]];

// The whites as src/colors.ts draws a bridge's: warm white (370 mireds) at full and 30%, a 2200 K night light at 5%.
const EVERYDAY: readonly DemoScene[] = [
  ["Bright", 100, ["#FFC28C"]],
  ["Dimmed", 30, ["#DBA677"]],
  ["Night light", 5, ["#CF9257"]],
];

function rooms(): DemoRoom[] {
  return [
    {
      name: "Living room",
      zone: false,
      on: true,
      percent: 80,
      scenes: [
        ...EVERYDAY,
        ["Movie night", 20, ["#2838C0", "#7030B0"]],
        ["Reading corner", 60, ["#FFC878", "#D09050"]],
        ["Warm evening", 45, ["#E06828", "#C84060", "#E0A040"]],
        ["Guests are coming over", 90, ["#FF6090", "#FFB040", "#60F0C0", "#40A0FF"]],
      ],
    },
    {
      name: "Kitchen",
      zone: false,
      on: true,
      percent: 100,
      scenes: [...EVERYDAY, ["Dinner for two", 35, ["#D05020", "#902848"]], ["Sunday pancakes", 85, ["#FFD060", "#FFEEC0"]], ["Cleaning up", 100, ["#E8F0FF"]]],
    },
    {
      name: "Office",
      zone: false,
      on: true,
      percent: 50,
      scenes: [...EVERYDAY, ["Deep focus", 70, ["#C8E0FF"]], ["Video call", 90, ["#FFF0DC"]], ["Late night coding", 25, ["#3048D0", "#18A090"]]],
    },
    {
      name: "Bedroom",
      zone: false,
      on: false,
      percent: 20,
      scenes: [...EVERYDAY, ["Slow morning", 40, ["#FFB070", "#F08860"]], ["Bedtime story", 15, ["#B05018"]], ["Wind down", 10, ["#903828", "#602060"]]],
    },
    { name: "Upstairs hallway", zone: false, on: false, percent: 30, scenes: EVERYDAY },
    { name: "Garage", zone: false, on: false, percent: 100, scenes: [] },
    { name: "Downstairs", zone: true, on: true, percent: 70, scenes: [["Everything bright", 100, ["#FFE8C8"]], ["Evening", 40, ["#E07030", "#9050D0"]]] },
  ];
}

function answerLater<T>(value: () => T): Promise<T> {
  return new Promise((resolve) => {
    setTimeout(() => resolve(value()), DELAY_MS);
  });
}

export function demoHome(): Home {
  const home = rooms();
  const view = (at: number): Room => {
    const room = home[at];
    return { id: String(at + 1), name: room.name, zone: room.zone, lit: room.on ? "on" : "off", percent: room.percent };
  };
  const find = (id: string): DemoRoom | undefined => home[Number(id) - 1];
  /** A scene by its id, "<room>-<scene>". */
  const sceneBy = (id: string): DemoScene | undefined => find(id.slice(0, id.indexOf("-")))?.scenes[Number(id.slice(id.indexOf("-") + 1))];

  return {
    rooms(zones: boolean): Promise<Room[]> {
      return answerLater(() => {
        const all = home.map((_room, at) => view(at));
        const places = all.filter((room) => !room.zone).sort(byName);
        return zones ? [...places, ...all.filter((room) => room.zone).sort(byName)] : places;
      });
    },
    room(id: string): Promise<Room | null> {
      return answerLater(() => (find(id) === undefined ? null : view(Number(id) - 1)));
    },
    scenes(): Promise<SceneBook> {
      return answerLater(() => {
        const maker = createBookMaker();
        home.forEach((room, at) => {
          room.scenes.forEach(([name], scene) => maker.add(String(at + 1), `${at + 1}-${scene}`, name));
        });
        return maker.finish();
      });
    },
    power(id: string, on: boolean): Promise<void> {
      return answerLater(() => {
        const room = find(id);
        if (room !== undefined) room.on = on;
      });
    },
    dim(id: string, percent: number): Promise<void> {
      return answerLater(() => {
        const room = find(id);
        if (room === undefined) return;
        room.on = true;
        room.percent = percent;
      });
    },
    recall(id: string, scene: string): Promise<void> {
      return answerLater(() => {
        const room = find(id);
        const chosen = sceneBy(scene);
        if (room === undefined || chosen === undefined) return;
        room.on = true;
        room.percent = chosen[1];
      });
    },
    colors(scene: string): Promise<string[]> {
      return answerLater(() => [...(sceneBy(scene)?.[2] ?? [])]);
    },
  };
}
