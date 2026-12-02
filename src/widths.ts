// How wide a text is on the BUSY Bar, in the two fonts the app measures: `small` and `normal`. Each table is the
// advance of every printable letter (codes 32 to 126), taken from the bar's own fonts as busy-lib maps them
// (tools/test_bridge.mjs checks both against those maps). A line is as wide as its letters' advances, less 1.

export type Font = "small" | "normal";

const ADVANCE: Record<Font, string> = {
  small: "22464552334423234344444444234444555555555245465555554546444333444444443442342644443434464444245",
  normal: "53466872334634456666666666234646866666666456586666666668666353655555555554454655554555666554346",
};

/** How far a text moves the next one along: the sum of its letters' advances. */
export function advance(value: string, font: Font = "small"): number {
  const table = ADVANCE[font];
  let sum = 0;
  for (let i = 0; i < value.length; i += 1) sum += Number(table[value.charCodeAt(i) - 32] ?? 4);
  return sum;
}

/** How wide a text is, in pixels. */
export function textWidth(value: string, font: Font = "small"): number {
  return value === "" ? 0 : advance(value, font) - 1;
}
