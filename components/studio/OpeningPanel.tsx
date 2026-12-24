'use client';

/**
 * The card of a selected door or window — the twin of the furniture and fitting cards. What
 * it is (a real product with its photo, price and shop, or an estimate while the catalogue
 * has nothing of its kind), the kind as a dropdown, the few measures that matter — width,
 * height, the sill of a window, the hinge, swing and open angle of a door — and, in a
 * drawer along the bottom, every door or window the catalogue offers in its place. A balcony's
 * railing is not bought: its card is how long it runs and how high it stands.
 */

import { AppWindow, DoorOpen, Fence, Lock, LockOpen, Trash2 } from 'lucide-react';
import { useT } from '@/lib/i18n/client';
import { formatM2L } from '@/lib/i18n/labels';
import { fill } from '@/lib/admin/list';
import { openingWallArea, roomEdges } from '@/lib/design/plan/planGeometry';
import { MIN_RAILING_M, RAILING_HEIGHT_RANGE_M, openingCandidates } from '@/lib/design/plan/openings';
import { openingEstimate, openingEstimateKey } from '@/lib/design/budget/pricing';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { Opening, OpeningKind, PlanRoom, StyleId } from '@/lib/design/types';
import { Chip, Field, IconAction, MaterialField, NumberField, OriginRow, RangeField } from '@/components/plan/ElementInspector';
import { ProductPanel } from '@/components/studio/ProductPanel';

export type OpeningPatch = Partial<Pick<Opening, 'widthM' | 'heightM' | 'sillM' | 'kind' | 'material' | 'hinge' | 'swing' | 'openAngleDeg' | 'locked'>>;

/**
 * `locked` is the studio's structure lock: it keeps the hole where and how big it is (kind,
 * size, sill, deletion); what fills it — the product, the hinge, the swing, the angle, the
 * material — is decoration and stays editable.
 */
export function OpeningPanel({ opening, room, front, catalog, styleId, locked, onUpdate, onSwap, onRemove }: { opening: Opening; room: PlanRoom; front: boolean; catalog: CatalogProduct[]; styleId: StyleId; locked?: boolean; onUpdate: (patch: OpeningPatch) => void; onSwap: (product: CatalogProduct | null) => void; onRemove: () => void }) {
  const t = useT();
  const product = opening.product ?? null;
  const edge = roomEdges(room.polygon).find((e) => e.index === opening.wallIndex);
  // Up to the wall's length as the board writes it, to the centimetre: the store keeps it to the wall.
  if (opening.kind === 'railing') return <RailingCard opening={opening} room={room} maxLength={Math.ceil((edge?.length ?? 10) * 100) / 100} locked={locked} onUpdate={onUpdate} onRemove={onRemove} />;
  const maxWidth = edge ? Math.max(0.5, edge.length - 0.3) : 6;
  const estimate = openingEstimate(opening, front);
  const balconyDoor = openingEstimateKey(opening, front) === 'balcony_door';
  const kindLabel = opening.kind === 'window' ? t.design.window : opening.kind === 'archway' ? t.build.archway : opening.exterior ? (front ? t.build.lineEntranceDoor : t.build.lineBalconyDoor) : t.design.door;
  const select = 'h-8 w-full rounded-lg border border-line bg-bg-surface px-2 text-[13px] text-ink focus:border-ink focus:outline-none disabled:opacity-50';

  return (
    <ProductPanel
      icon={opening.kind === 'window' ? AppWindow : DoorOpen}
      product={product}
      kind={kindLabel}
      emptyTitle={opening.kind === 'archway' ? t.build.archway : t.build.fixtureEstimateTitle}
      estimateGel={estimate?.total ?? null}
      alternatives={opening.kind === 'archway' ? null : openingCandidates(opening, catalog, styleId)}
      onSwap={onSwap}
    >
      {/* The kind, as a dropdown. */}
      <label className="block">
        <span className="mb-0.5 block text-[10px] font-bold uppercase tracking-wide text-ink-muted">{t.build.kind}</span>
        <select value={opening.kind} disabled={locked} onChange={(e) => e.target.value !== opening.kind && onUpdate({ kind: e.target.value as OpeningKind })} className={select} aria-label={t.build.kind}>
          <option value="door">{t.design.door}</option>
          <option value="window">{t.design.window}</option>
          <option value="archway">{t.build.archway}</option>
        </select>
      </label>

      {/* The measures. */}
      <div className="grid grid-cols-2 gap-2">
        <NumberField label={`${t.build.width} (${t.units.m})`} value={opening.widthM} min={0.4} max={maxWidth} step={0.05} onCommit={(v) => onUpdate({ widthM: v })} disabled={locked} />
        <NumberField label={`${t.build.height} (${t.units.m})`} value={opening.heightM} min={0.3} max={room.heightM} step={0.05} onCommit={(v) => onUpdate({ heightM: v })} disabled={locked} />
      </div>
      {opening.kind === 'window' && <NumberField label={`${t.build.sillHeight} (${t.units.m})`} value={opening.sillM} min={0} max={room.heightM - 0.3} step={0.05} onCommit={(v) => onUpdate({ sillM: v })} disabled={locked} />}

      {/* A door: which jamb, which way, how far open in 3D. */}
      {opening.kind === 'door' && (
        <>
          {/* One under the other: two pairs of Georgian words do not fit beside each other here. */}
          <div className="grid gap-2">
            <Field label={t.build.hinge}>
              <div className="flex gap-1">
                {(['left', 'right'] as const).map((h) => (
                  <Chip key={h} active={(opening.hinge ?? 'left') === h} onClick={() => onUpdate({ hinge: h })}>
                    {h === 'left' ? t.build.hingeLeft : t.build.hingeRight}
                  </Chip>
                ))}
              </div>
            </Field>
            <Field label={t.build.swing}>
              <div className="flex gap-1">
                {(['in', 'out'] as const).map((sw) => (
                  <Chip key={sw} active={(opening.swing ?? 'in') === sw} onClick={() => onUpdate({ swing: sw })}>
                    {sw === 'in' ? t.build.swingIn : t.build.swingOut}
                  </Chip>
                ))}
              </div>
            </Field>
          </div>
          <RangeField label={t.build.openAngle} value={opening.openAngleDeg ?? 75} min={0} max={110} step={5} unit="°" onChange={(v) => onUpdate({ openAngleDeg: v })} />
        </>
      )}

      {/* What it is made of only matters to the estimate; a product brings its own look. A balcony
          door is a glazed door in the windows' materials (metal-plastic, aluminium, wood). */}
      {!product && opening.kind !== 'archway' && (
        <MaterialField
          value={opening.material ?? (opening.kind === 'window' || balconyDoor ? 'pvc' : 'wood')}
          options={opening.kind === 'window' ? ['pvc', 'aluminium', 'wood', 'metal'] : balconyDoor ? ['pvc', 'aluminium', 'wood'] : ['wood', 'metal', 'glass', 'aluminium', 'pvc']}
          onChange={(m) => onUpdate({ material: m })}
        />
      )}

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <OriginRow origin={opening.origin ?? 'existing'} />
        {opening.exterior && <span className="text-[11px] text-ink-muted">· {t.build.exteriorOpening}</span>}
        {edge && <span className="text-[11px] text-ink-muted">· {fill(t.build.wallN, { n: edge.index + 1 })}</span>}
      </div>

      {/* Lock and delete as icons: the words said what the icons already do. */}
      <div className="flex items-center gap-1.5">
        <IconAction label={opening.locked ? t.build.unlockItem : t.build.lockItem} active={!!opening.locked} onClick={() => onUpdate({ locked: !opening.locked })}>
          {opening.locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
        </IconAction>
        <IconAction label={t.build.deleteElement} danger disabled={locked} onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </IconAction>
      </div>
    </ProductPanel>
  );
}

/** A balcony's railing: what it is, how long and how high, what it takes off the wall, lock and delete. */
function RailingCard({ opening, room, maxLength, locked, onUpdate, onRemove }: { opening: Opening; room: PlanRoom; maxLength: number; locked?: boolean; onUpdate: (patch: OpeningPatch) => void; onRemove: () => void }) {
  const t = useT();
  return (
    <div className="space-y-2 overflow-y-auto pb-2 pr-1">
      <div className="flex items-center gap-2 rounded-xl bg-mist-light p-2">
        <div className="grid h-11 w-11 shrink-0 place-items-center rounded-lg bg-bg-surface text-ink-soft">
          <Fence className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold leading-tight tracking-tight text-ink">{t.build.toolRailing}</p>
          <p className="truncate text-[10px] text-ink-muted">{room.name}</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <NumberField label={`${t.build.length} (${t.units.m})`} value={opening.widthM} min={MIN_RAILING_M} max={maxLength} step={0.05} onCommit={(v) => onUpdate({ widthM: v })} disabled={locked} />
        <NumberField label={`${t.build.railingHeight} (${t.units.m})`} value={opening.heightM} min={RAILING_HEIGHT_RANGE_M.min} max={RAILING_HEIGHT_RANGE_M.max} step={0.05} onCommit={(v) => onUpdate({ heightM: v })} disabled={locked} />
      </div>
      <p className="text-[11px] leading-snug text-ink-muted">
        {t.build.railingNote} · <span className="tabular-nums">{formatM2L(t, openingWallArea(opening, room.heightM))}</span>
      </p>
      <OriginRow origin={opening.origin ?? 'existing'} />
      <div className="flex items-center gap-1.5">
        <IconAction label={opening.locked ? t.build.unlockItem : t.build.lockItem} active={!!opening.locked} onClick={() => onUpdate({ locked: !opening.locked })}>
          {opening.locked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
        </IconAction>
        <IconAction label={t.build.deleteElement} danger disabled={locked} onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </IconAction>
      </div>
    </div>
  );
}
