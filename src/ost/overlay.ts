/** Recolor a plan pair the way On-Screen Takeoff overlays do: red is only on the base, blue is only on the overlay. */
export function paintOverlay(base: Uint8ClampedArray, over: Uint8ClampedArray): void {
  const length = Math.min(base.length, over.length);
  for (let index = 0; index + 3 < length; index += 4) {
    const baseInk = 255 - (base[index] * 0.3 + base[index + 1] * 0.59 + base[index + 2] * 0.11);
    const overInk = 255 - (over[index] * 0.3 + over[index + 1] * 0.59 + over[index + 2] * 0.11);
    const diff = overInk - baseInk;
    if (Math.abs(diff) < 24) {
      if (baseInk < 18) continue;
      const gray = Math.max(0, Math.round(255 - baseInk));
      base[index] = gray;
      base[index + 1] = gray;
      base[index + 2] = gray;
      base[index + 3] = 255;
      continue;
    }
    if (diff > 0) {
      base[index] = 30;
      base[index + 1] = 70;
      base[index + 2] = 220;
      base[index + 3] = 255;
    } else {
      base[index] = 210;
      base[index + 1] = 35;
      base[index + 2] = 35;
      base[index + 3] = 255;
    }
  }
}
