/** To two decimals: tetri, centimetres and hundredths of a square metre alike. */
export function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** To three decimals: millimetres of a length in metres. */
export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Metres as whole millimetres. */
export function toMm(m: number): number {
  return Math.round(m * 1000);
}

/** `n` kept between `lo` and `hi`; `hi` when the range is upside down. */
export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}
