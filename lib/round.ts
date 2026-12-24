/** To two decimals: tetri, centimetres and hundredths of a square metre alike. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
