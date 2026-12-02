// The commands waiting for the bridge. One goes at a time (commands.ts); while one is on its way, the presses that
// come keep only their newest wish for each room and kind: three presses of Start while the bridge is slow end as one
// command, the last one wanted, not three switches that flash the lights when the bridge answers. A newer wish moves
// to the back of the line, so the order of different commands stays the order they were last asked for. Pure.

export interface Line<T> {
  /** Puts a command at the back of the line, in place of one of the same key still waiting. */
  add(key: string, job: T): void;
  /** The command at the front of the line, taken out of it; undefined when none waits. */
  take(): T | undefined;
  /** Forgets every command still waiting, and says how many there were. */
  clear(): number;
  readonly size: number;
}

export function createLine<T>(): Line<T> {
  const waiting = new Map<string, T>();
  return {
    add(key: string, job: T): void {
      waiting.delete(key);
      waiting.set(key, job);
    },
    take(): T | undefined {
      const first = waiting.keys().next();
      if (first.done === true) return undefined;
      const job = waiting.get(first.value);
      waiting.delete(first.value);
      return job;
    },
    clear(): number {
      const count = waiting.size;
      waiting.clear();
      return count;
    },
    get size(): number {
      return waiting.size;
    },
  };
}
