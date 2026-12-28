/** Reconcile only light drizzle, with both a trace amount and low same-hour rain probability. */
export function reconcileCurrentLightDrizzle(
  code: number,
  precipitation: unknown,
  probability: unknown,
  cloudCover: unknown,
): number {
  if (code !== 51 ||
      typeof precipitation !== 'number' || !(precipitation >= 0 && precipitation < 0.2) ||
      typeof probability !== 'number' || !(probability >= 0 && probability < 40) ||
      typeof cloudCover !== 'number' || !(cloudCover >= 0 && cloudCover <= 100)) return code;

  if (cloudCover < 10) return 0;
  if (cloudCover < 25) return 1;
  return cloudCover < 65 ? 2 : 3;
}
