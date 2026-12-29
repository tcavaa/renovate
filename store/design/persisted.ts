/** The shape of the browser's copy: its version and what is accepted back (`partialize` is in `store/designStore.ts`). */

import { decorPieceSchema, electricalPointSchema, floorPlanSchema, placedItemSchema, styleProfileSchema, surfaceFinishSchema } from '@/lib/validations/design.schema';
import { z } from 'zod';

/**
 * The browser copy's format. A copy of another version is discarded — the server's row opens
 * instead (no compatibility with older app versions is kept: there is no real data yet). 3: the
 * kept versions left the copy.
 */
export const PERSIST_VERSION = 3;

/**
 * Bump when the persisted shape changes. Anything that fails validation is dropped rather
 * than rehydrated: a stale plan from a previous release would otherwise reach the layout
 * engine and the viewer with fields missing and fail somewhere far from here.
 */
export const persistedSchema = z.object({
  mode: z.enum(['full', 'design_only']),
  modeChosen: z.boolean().optional(),
  homeState: z.enum(['old_renovation', 'black_frame', 'white_frame', 'green_frame']).nullable(),
  projectId: z.number().int().positive().nullable().optional(),
  calculatorPicks: z
    .object({
      furniture: z.array(z.object({ roomId: z.string(), productId: z.number().int(), out: z.boolean().optional(), qty: z.number().positive().optional() })),
      productIds: z.array(z.number().int()),
      outProductIds: z.array(z.number().int()).optional(),
      productQty: z.array(z.object({ productId: z.number().int(), qty: z.number().min(0) })).optional(),
      roomProducts: z.array(z.object({ roomId: z.string(), productId: z.number().int(), surface: z.enum(['floor', 'wall']).optional(), share: z.number().min(0).max(1).optional(), walls: z.array(z.number().int().min(0)).optional() })).optional(),
    })
    .nullable(),
  styleId: z.enum(['modern', 'scandinavian', 'industrial', 'vintage']),
  styleProfile: styleProfileSchema.nullable().optional(),
  budgetGel: z.number().nullable(),
  plan: floorPlanSchema.nullable(),
  floorPlanUrl: z.string().nullable(),
  items: z.array(placedItemSchema),
  finishes: z.array(surfaceFinishSchema),
  electrical: z.array(electricalPointSchema).optional(),
  decor: z.array(decorPieceSchema).optional(),
  step: z.number().int().min(1).max(8),
  // The rest of what `partialize` keeps (save bookkeeping, ticks, the journey) rides along as it is.
}).passthrough();
