// A test of src/bridge.ts on the BUSY Bar's own JavaScript engine, with the network replaced by made-up answers in
// the bridge's shapes, handed over in pieces of bytes as the BUSY Bar's fetch gives them. It tells how long a large
// home's lists take to read and whether they fit the app's memory. Not part of the app.
//
// To run it: copy this file to src/selftest.ts (the name the line below imports), add `import { selfTest } from "./selftest.ts";` to src/main.ts and
// call `void selfTest();` in place of `setup.begin();` at the end of main(). Start the app, wait half a minute, stop it,
// and read `busy-emulator logs --since-run`: the lines that begin "selftest:" and the "heap peak" of the exit line.
// Then take all three changes out again. Making the answers costs about 50 ms per KiB by itself (the "make only"
// line); take that off the other times.
import { connect } from "./bridge.ts";
import { scenesOf } from "./home.ts";
import { createScanner } from "./scan.ts";

function bytes(text: string): Uint8Array {
  const out = new Uint8Array(text.length);
  for (let at = 0; at < text.length; at += 1) out[at] = text.charCodeAt(at) & 0xff;
  return out;
}

/** A made-up answer: `count` entries made by `entry`, handed out in pieces of about 1400 bytes. */
function fake(count: number, entry: (at: number) => string): unknown {
  let at = 0;
  let pending = "{";
  let ended = false;
  let total = 0;
  return {
    ok: true,
    status: 200,
    total: (): number => total,
    body: {
      getReader: () => ({
        read: (): Promise<{ done: boolean; value?: Uint8Array }> => {
          while (pending.length < 1400 && at < count) {
            pending += `${at > 0 ? "," : ""}${entry(at)}`;
            at += 1;
          }
          if (at >= count && !ended) {
            pending += "}";
            ended = true;
          }
          if (pending.length === 0) return Promise.resolve({ done: true });
          const piece = pending.slice(0, 1400);
          pending = pending.slice(1400);
          total += piece.length;
          return Promise.resolve({ done: false, value: bytes(piece) });
        },
      }),
    },
  };
}

// "CafÃ©" on purpose: UTF-8 as it arrives one letter per byte, which bridge.ts turns back into "Café".
const NAMES = ["Bright", "Dimmed", "Night light", "Slow morning", "Movie night", "Reading corner", "CafÃ© lights", "Thunderstorm watching from the sofa"];

function scene(at: number): string {
  const id = `Scn${at}xxxxxxxxxxxxxxx`.slice(0, 15);
  return `"${id}":{"name":"${NAMES[at % NAMES.length]}","type":"GroupScene","group":"${1 + (at % 12)}","lights":["1","2","3","4","5","6"],"owner":"a4c123b1612dd272d1371c17149d439536b3216f","recycle":false,"locked":false,"appdata":{"version":1,"data":"1eccc_r01_d13"},"picture":"","image":"3fc1626e-53a1-3043-b026-c48bbf33feff","lastupdated":"2026-05-03T04:06:47","version":2}`;
}

function group(at: number): string {
  return `"${at + 1}":{"name":"Room number ${at + 1} \\"den\\"","lights":["1","2","3"],"sensors":[],"type":"${at % 5 === 4 ? "Zone" : "Room"}","state":{"all_on":${at % 2 === 0},"any_on":${at % 3 !== 1}},"recycle":false,"action":{"on":true,"bri":${20 * at + 10},"hue":44590,"sat":136,"effect":"none","xy":[0.4276,0.3141],"ct":452,"alert":"select","colormode":"xy"},"class":"Living room"}`;
}


function letters(data: Uint8Array): string {
  let out = "";
  for (let at = 0; at < data.length; at += 256) {
    const run: string = Function.prototype.apply.call(String.fromCharCode, null, data.subarray(at, at + 256));
    out += run;
  }
  return out;
}

type Reader = { read: () => Promise<{ done: boolean; value?: Uint8Array }> };

async function drain(count: number, entry: (at: number) => string, mode: number): Promise<string> {
  const reader = (fake(count, entry) as { body: { getReader: () => Reader } }).body.getReader();
  const began = Date.now();
  let size = 0;
  let found = 0;
  const scanner = createScanner(() => {
    found += 1;
  });
  for (;;) {
    const step = await reader.read();
    if (step.done || step.value === undefined) break;
    size += step.value.length;
    if (mode >= 1) {
      const text = letters(step.value);
      if (mode >= 2) scanner.feed(text);
    }
  }
  return `${size} bytes, ${found} entries, ${Date.now() - began} ms`;
}

export async function selfTest(): Promise<void> {
  const real = globalThis.fetch;
  try {
    console.log(`selftest: 60 scenes, make only: ${await drain(60, scene, 0)}`);
    console.log(`selftest: 60 scenes, make + letters + scan: ${await drain(60, scene, 2)}`);
    let answer: { total: () => number } | null = null;
    (globalThis as { fetch: unknown }).fetch = (url: string): Promise<unknown> => {
      answer = (url.indexOf("/scenes") > 0 ? fake(300, scene) : fake(12, group)) as { total: () => number };
      return Promise.resolve(answer);
    };
    const home = connect("192.0.2.1", "selftestkey");
    let began = Date.now();
    const rooms = await home.rooms(true);
    console.log(`selftest: ${rooms.length} rooms in ${Date.now() - began} ms; first: ${rooms[0].name} ${rooms[0].lit} ${rooms[0].percent}; last: ${rooms[rooms.length - 1].name} zone=${rooms[rooms.length - 1].zone}`);
    began = Date.now();
    const book = await home.scenes();
    const total = Object.keys(book).reduce((sum, room) => sum + scenesOf(book, room).length, 0);
    const got = answer as { total: () => number } | null;
    console.log(`selftest: ${total} scenes from ${got === null ? 0 : got.total()} bytes in ${Date.now() - began} ms; room 7: ${scenesOf(book, "7").map((each) => each.name).slice(0, 3).join(" | ")}`);
  } catch (err) {
    console.log(`selftest: FAILED ${String((err as { message?: unknown; detail?: unknown } | null)?.detail ?? (err as { message?: unknown } | null)?.message ?? err)}`);
  } finally {
    (globalThis as { fetch: unknown }).fetch = real;
  }
}
