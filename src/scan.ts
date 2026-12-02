// Reads a large JSON answer piece by piece, one entry at a time.
//
// A bridge lists a home's rooms and scenes as one object with an entry per room or scene:
//
//   {"1": {"name": "Kitchen", "state": {"any_on": true}, ...}, "2": {...}, ...}
//
// The scenes of a large home come to well over the 70 KiB an app on a BUSY Bar can turn into objects at once. So the
// answer is never held whole: the text goes through this scanner as it arrives, the scanner cuts out one entry
// after another, and each entry (a few hundred bytes) is parsed by itself and handed over.
//
// The BUSY Bar's JavaScript is slow and its own text search is fast, so the scanner finds an entry's end by
// searching for braces, not by reading letters: first only counting braces, which is right unless a name has a
// brace in it; if what that cuts out does not parse, again with the texts stepped over.

export interface Scanner {
  /** Takes the next piece of the answer. */
  feed(text: string): void;
  /** True once the object's closing brace was read: the answer is complete. */
  complete(): boolean;
  /** True when the answer turned out not to be an object of objects: it is not a list of rooms or scenes. */
  garbled(): boolean;
}

/** An entry that counting braces does not close within this many letters is read the careful way. */
const QUICK_LIMIT = 6000;
/** No entry of a bridge's list is anywhere near this long: more than this without an end is not such a list. */
const ENTRY_LIMIT = 24000;

const WAIT = -1;
const UNSURE = -2;

/**
 * A scanner for an object whose values are objects. `entry` is called for each of them, in the order they come,
 * with its key and its value.
 */
export function createScanner(entry: (key: string, value: unknown) => void): Scanner {
  /** What has arrived and is not yet read. */
  let rest = "";
  let opened = false;
  let done = false;
  /** True when the answer turned out not to be an object of objects: nothing more is read. */
  let broken = false;

  /** Where the text that opens at `from` closes: the place of its closing quote, or -1 when that has not arrived. */
  function closing(from: number): number {
    let at = from;
    for (;;) {
      at = rest.indexOf('"', at + 1);
      if (at < 0) return -1;
      let slashes = 0;
      while (rest[at - 1 - slashes] === "\\") slashes += 1;
      if (slashes % 2 === 0) return at;
    }
  }

  /**
   * The closing brace of the object that opens at `open`, by counting braces alone; WAIT if it has not arrived, UNSURE
   * if counting gets nowhere.
   */
  function closeQuick(open: number): number {
    let depth = 0;
    let at = open;
    for (;;) {
      const close = rest.indexOf("}", at);
      if (close < 0) return rest.length - open > QUICK_LIMIT ? UNSURE : WAIT;
      const inner = rest.indexOf("{", at);
      if (inner >= 0 && inner < close) {
        depth += 1;
        at = inner + 1;
      } else {
        depth -= 1;
        if (depth === 0) return close;
        at = close + 1;
      }
      if (at - open > QUICK_LIMIT) return UNSURE;
    }
  }

  /** The same, stepping over texts, so that a brace in a name does not count; WAIT if the end has not arrived. */
  function closeCareful(open: number): number {
    let depth = 0;
    let at = open;
    // The next quote, opening brace and closing brace from `at` on: searched again only once `at` has passed them.
    let quote = UNSURE;
    let inner = UNSURE;
    let close = UNSURE;
    for (;;) {
      if (quote !== -1 && quote < at) quote = rest.indexOf('"', at);
      if (inner !== -1 && inner < at) inner = rest.indexOf("{", at);
      if (close !== -1 && close < at) close = rest.indexOf("}", at);
      if (close < 0) return WAIT;
      if (quote >= 0 && quote < close && (inner < 0 || quote < inner)) {
        const end = closing(quote);
        if (end < 0) return WAIT;
        at = end + 1;
      } else if (inner >= 0 && inner < close) {
        depth += 1;
        at = inner + 1;
      } else {
        depth -= 1;
        if (depth === 0) return close;
        at = close + 1;
      }
    }
  }

  /**
   * Reads the entry whose key opens at `quote`. Gives the place after the entry, or WAIT when not all of it has
   * arrived: nothing is handed over then, and the entry is read again with the next piece.
   */
  function read(quote: number): number {
    const keyEnd = closing(quote);
    if (keyEnd < 0) return WAIT;
    const open = rest.indexOf("{", keyEnd + 1);
    if (open < 0) {
      if (rest.slice(keyEnd + 1).trim().length > 1) broken = true;
      return WAIT;
    }
    if (rest.slice(keyEnd + 1, open).trim() !== ":") {
      broken = true;
      return WAIT;
    }
    let value: unknown;
    let end = closeQuick(open);
    if (end === WAIT) return WAIT;
    if (end >= 0) {
      try {
        value = JSON.parse(rest.slice(open, end + 1));
      } catch {
        end = UNSURE;
      }
    }
    if (end === UNSURE) {
      end = closeCareful(open);
      if (end === WAIT) {
        if (rest.length - open > ENTRY_LIMIT) broken = true;
        return WAIT;
      }
      try {
        value = JSON.parse(rest.slice(open, end + 1));
      } catch {
        broken = true;
        return WAIT;
      }
    }
    entry(rest.slice(quote + 1, keyEnd), value);
    return end + 1;
  }

  return {
    feed(piece: string): void {
      if (done || broken) return;
      rest += piece;
      let at = 0;
      if (!opened) {
        const open = rest.indexOf("{");
        if (open < 0) {
          rest = "";
          return;
        }
        opened = true;
        at = open + 1;
      }
      for (;;) {
        const quote = rest.indexOf('"', at);
        const close = rest.indexOf("}", at);
        if (close >= 0 && (quote < 0 || close < quote)) {
          done = true;
          rest = "";
          return;
        }
        // Nothing but a comma or white space is left of this piece.
        if (quote < 0) break;
        const next = read(quote);
        if (next < 0) {
          at = quote;
          break;
        }
        at = next;
      }
      rest = broken ? "" : rest.slice(at);
    },
    complete(): boolean {
      return done;
    },
    garbled(): boolean {
      return broken;
    },
  };
}
