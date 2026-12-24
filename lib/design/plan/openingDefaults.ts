import type { OpeningKind } from '@/lib/design/types';

/** The size an opening has until it is given another: drawn on the board, read off a plan with none printed, or put in by the parser. */
export const OPENING_DEFAULTS: Record<OpeningKind, { widthM: number; heightM: number; sillM: number }> = {
  door: { widthM: 0.9, heightM: 2.05, sillM: 0 },
  window: { widthM: 1.4, heightM: 1.4, sillM: 0.9 },
  archway: { widthM: 1.6, heightM: 2.2, sillM: 0 },
  // A balcony railing is a metre high, as its model is; its width is what was drawn (the whole wall from a card).
  railing: { widthM: 1.2, heightM: 1.0, sillM: 0 },
};
