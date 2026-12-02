/** The path of an animation in the app's package: the .anim files drawn by tools/make_art.py. */
export function animation(name: string): string {
  return `animations/${name}.anim`;
}
