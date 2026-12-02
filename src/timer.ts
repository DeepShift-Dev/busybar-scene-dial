// A one-shot timer that forgets itself when it fires. The bar logs an error for clearing a timer that already fired,
// so every timer of the app goes through this one, which only ever clears a pending one.

export interface Timer {
  /** Runs `then` after `ms`, in place of whatever was pending. */
  start(ms: number, then: () => void): void;
  /** Drops the pending run, if there is one. */
  cancel(): void;
  readonly pending: boolean;
}

export function createTimer(): Timer {
  let handle: ReturnType<typeof setTimeout> | undefined;
  return {
    start(ms, then) {
      if (handle !== undefined) clearTimeout(handle);
      handle = setTimeout(() => {
        handle = undefined;
        then();
      }, ms);
    },
    cancel() {
      if (handle !== undefined) clearTimeout(handle);
      handle = undefined;
    },
    get pending() {
      return handle !== undefined;
    },
  };
}
