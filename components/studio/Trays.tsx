'use client';

/**
 * The smaller trays of the build bar: the build tools with the wall thickness, the
 * electrical kinds with the automatic wiring, the finishes' shelf, and the budget at a glance.
 */

import Link from 'next/link';
import Image from '@/components/ui/image';
import { ArrowUpRight, BrickWall, Cable, Check, DoorOpen, Droplets, Ellipsis, Flame, Grid2x2, Hammer, LayoutGrid, Lightbulb, LockOpen, Minus, MousePointer2, Package, PaintBucket, Paintbrush, Palette, Sofa, Sparkles, Square, SquareDashed, Trash2, Truck, Wind, X, type LucideIcon } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useLocale, useT } from '@/lib/i18n/client';
import { fill } from '@/lib/admin/list';
import { cn, formatGEL } from '@/lib/utils';
import { ScrollRow } from '@/components/ui/scroll-row';
import { WALL_THICKNESS_OPTIONS_M } from '@/lib/design/plan/walls';
import { ELECTRICAL_KINDS } from '@/lib/design/technical/electrical';
import { ELECTRICAL_ICON, TECHNICAL_ICON } from '@/components/plan/icons';
import { TECHNICAL_COLOR } from '@/components/plan/palette';
import { TECHNICAL_KIND_LIST } from '@/lib/design/technical/technical';
import { emptyDragImage } from './dragImage';
import { PlanBadge } from '@/components/plans/PlanBadge';
import type { PaidPlanId } from '@/lib/plans/plans';
import { StylePicker } from './StylePicker';
import { localizedName } from '@/lib/i18n/labels';
import { finishUnitPrice, isTrimFinishSurface, narrowFinishShelf, type FinishSurface } from '@/lib/design/finishes/finishBrowser';
import type { ColorFamily } from '@/lib/design/products/colors';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import type { ElectricalKind, StyleId, TechnicalKind } from '@/lib/design/types';
import type { DesignCost } from '@/lib/design/types';
import { budgetSections } from '@/lib/design/budget/pricing';
import { designStepHref } from '@/lib/design/steps';
import { useProjectId } from '@/components/projects/ProjectGate';
import { OPENING_TOOLS, isOpeningTool, type EditorTool } from '@/components/plan/PlanEditor';
import { TOOL_ICON, electricalLabel, technicalLabel, toolHint, toolLabel } from '@/components/plan/PlanToolbar';
import type { Dictionary } from '@/lib/i18n';

/**
 * A room and a room separator are shapes of the wall tool — a square, a line, a dashed line —
 * not tiles of their own; a door, a window, a plain opening and a balcony's railing are kinds of
 * one "doors & windows" tile. There is no pan tile: on the board a drag from the empty sheet
 * slides the view with the select tool in hand.
 */
const BUILD_TOOLS: Array<{ id: EditorTool; icon: LucideIcon }> = [
  { id: 'select', icon: MousePointer2 },
  { id: 'wall', icon: BrickWall },
  { id: 'door', icon: DoorOpen },
  { id: 'column', icon: SquareDashed },
  { id: 'beam', icon: Minus },
];

export function BuildTray({ tool, onTool, thicknessM, onThickness, locked, onUnlock, onLock }: { tool: EditorTool; onTool: (tool: EditorTool) => void; thicknessM: number; onThickness: (m: number) => void; locked: boolean; onUnlock: () => void; onLock: () => void }) {
  const t = useT();
  const drawing = tool === 'wall' || tool === 'room' || tool === 'divider';
  const opening = isOpeningTool(tool) ? tool : null;
  // The openings' tile open, with a kind in hand or none yet (`openings`).
  const openings = !!opening || tool === 'openings';
  // One line: the tiles, what the tool in hand can be told — scrolling sideways when it runs
  // longer than the tray (`ScrollRow`) — and the lock at the end. Wrapped, the lock fell onto a
  // second row under the kinds of opening and took a row of height off the 3D view.
  return (
    <div className="flex items-center gap-2">
      <div className="flex shrink-0 gap-1" role="toolbar">
        {BUILD_TOOLS.map(({ id, icon }) => {
          // The drawing tile is called "room" and picks the room up first; the shapes follow.
          // The openings' tile picks the door up first and keeps whichever kind is in hand.
          const draw = id === 'wall';
          const opens = id === 'door';
          const active = draw ? drawing : opens ? openings : tool === id;
          const label = opens ? t.build.toolOpenings : toolLabel(t, draw ? 'room' : id);
          const Icon = opens && opening ? TOOL_ICON[opening] : icon;
          return (
            <button key={id} type="button" onClick={() => onTool(draw ? (drawing ? tool : 'room') : opens ? (opening ?? 'openings') : id)} aria-pressed={active} title={label} className={cn('flex h-[52px] w-[56px] flex-col items-center justify-center gap-1 rounded-xl text-[9px] font-semibold', active ? 'bg-brand-100 font-bold text-ink' : 'text-ink-soft hover:bg-mist-light hover:text-ink')}>
              <Icon className="h-5 w-5" />
              <span className="line-clamp-2 break-words px-1 text-center leading-[1.15]">{label}</span>
            </button>
          );
        })}
      </div>
      <ScrollRow className="min-w-0 flex-1" contentClassName="items-center gap-2">
        {openings && (
          <div className="flex shrink-0 items-center gap-1" role="radiogroup" aria-label={t.build.toolOpenings}>
            {OPENING_TOOLS.map((id) => {
              const Icon = TOOL_ICON[id];
              return (
                <button key={id} type="button" role="radio" aria-checked={tool === id} onClick={() => onTool(tool === id ? 'openings' : id)} title={toolHint(t, id, false)} className={cn('flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-semibold', tool === id ? 'bg-brand-100 font-bold text-ink' : 'border border-line text-ink-soft hover:border-ink')}>
                  <Icon className="h-3.5 w-3.5" />
                  {toolLabel(t, id)}
                </button>
              );
            })}
          </div>
        )}
        {drawing && (
          <div className="flex shrink-0 items-center gap-1" role="radiogroup" aria-label={t.build.wallShape}>
            {(['room', 'wall', 'divider'] as const).map((id) => {
              const Icon = id === 'wall' ? Minus : id === 'room' ? Square : Ellipsis;
              return (
                <button key={id} type="button" role="radio" aria-checked={tool === id} onClick={() => onTool(id)} title={toolLabel(t, id)} className={cn('flex h-8 items-center gap-1 whitespace-nowrap rounded-full px-2 text-xs font-semibold', tool === id ? 'bg-brand-100 font-bold text-ink' : 'border border-line text-ink-soft hover:border-ink')}>
                  <Icon className="h-3.5 w-3.5" />
                  {toolLabel(t, id)}
                </button>
              );
            })}
          </div>
        )}
        {/* A room separator has no thickness. */}
        {drawing && tool !== 'divider' && (
          // The thicknesses as bare numbers, the unit once after them: "10 სმ" five times did not
          // leave the row room for them.
          <div className="flex shrink-0 items-center gap-0.5" role="radiogroup" aria-label={t.build.thickness}>
            {WALL_THICKNESS_OPTIONS_M.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={Math.abs(thicknessM - m) < 1e-6} aria-label={fill(t.build.thicknessCm, { n: Math.round(m * 100) })} onClick={() => onThickness(m)} className={cn('h-8 min-w-8 rounded-full px-1.5 text-xs font-semibold tabular-nums', Math.abs(thicknessM - m) < 1e-6 ? 'bg-ink text-white' : 'border border-line text-ink-soft hover:border-ink')}>
                {Math.round(m * 100)}
              </button>
            ))}
            <span className="pl-0.5 text-xs text-ink-muted">{t.units.cm}</span>
          </div>
        )}
      </ScrollRow>
      {/*
        The unlock button stands where the "pick a tool" sentence used to: it is the one
        thing the person actually has to do here, and the sentence said what the tools
        already show.
      */}
      {locked ? (
        <button type="button" onClick={onUnlock} className="flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-ink px-3 text-xs font-semibold text-white hover:bg-lime hover:text-ink">
          <LockOpen className="h-3.5 w-3.5" />
          {t.build.unlockStructure}
        </button>
      ) : (
        // Unlocked: an icon, its state and what a click does on hover, so the row keeps its room
        // for the tools — and a click locks the walls again, as the top bar's lock does.
        <button type="button" onClick={onLock} title={`${t.build.structureUnlocked} · ${t.build.lockStructure}`} aria-label={t.build.lockStructure} className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-lime text-ink transition-colors hover:bg-ink hover:text-lime">
          <LockOpen className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

const LIGHT_KINDS: ElectricalKind[] = ['light_ceiling', 'light_wall', 'light_spot', 'light_strip', 'light_furniture'];
/**
 * The power shelf: a socket, a switch, an aerial and a data point. The double, the high and
 * the kitchen socket are the same plate at another height or another width — the automatic
 * wiring still places them, and a placed one can still be re-kinded from its card — but as
 * four extra tiles they only made the shelf harder to read.
 */
const POWER_KINDS: ElectricalKind[] = ['socket', 'switch', 'switch_two_way', 'tv', 'internet'];

export const ELECTRICAL_DRAG_TYPE = 'application/x-renovate-electrical';

/** The kinds the power shelf's socket tile stands for: the same plate at another height or width. */
const SOCKET_FAMILY: ElectricalKind[] = ['socket', 'socket_double', 'socket_high', 'socket_kitchen'];

/** How many of a kind stand on the plan, in a tile's corner — nothing while there are none. */
function CountBadge({ n, active }: { n: number; active: boolean }) {
  if (n <= 0) return null;
  return <span className={cn('absolute right-0.5 top-0.5 min-w-[15px] rounded-full px-1 text-center text-[9px] font-semibold leading-[14px] tabular-nums', active ? 'bg-ink text-white' : 'bg-mist text-ink')}>{n}</span>;
}

/**
 * Sockets, switches and lights as tiles: the two families down the left edge (power ·
 * lighting, like the finishes tray's surfaces), the kinds of the open one filling the row,
 * each with how many of it the plan holds. Click a tile to arm a click on the 3D floor (or the
 * 2D board), or drag it straight into the 3D view — the fitting rides on the pointer and
 * sticks to the nearest wall at its usual height until it is let go. The calculator's plan
 * step shows the same tray over its board, with no 3D to drag into (`hint`) and the points
 * placed in place of the lights switched on.
 */
export function ElectricTray({ kind, onKind, armed, onArm, onSuggest, onClear, lightsOn, counts, hint, onDragKind }: { kind: ElectricalKind; onKind: (kind: ElectricalKind) => void; armed: boolean; onArm: (armed: boolean) => void; onSuggest: () => void; onClear: () => void; /** The lights switched on in 3D; without it, how many fittings are placed. */ lightsOn?: number; /** How many of each kind stand on the plan. */ counts?: Partial<Record<ElectricalKind, number>>; /** The line under the tiles, when the page's is not the studio's. */ hint?: string; /** A tile started or finished being dragged. */ onDragKind?: (kind: ElectricalKind | null) => void }) {
  const t = useT();
  // The family the open kind belongs to, so arming a light from the shelf opens its tab.
  const [family, setFamily] = useState<'power' | 'light'>(() => (LIGHT_KINDS.includes(kind) ? 'light' : 'power'));
  const kinds = family === 'light' ? LIGHT_KINDS : POWER_KINDS;
  const countOf = (k: ElectricalKind) => (k === 'socket' ? SOCKET_FAMILY : [k]).reduce((n, each) => n + (counts?.[each] ?? 0), 0);
  const placed = Object.values(counts ?? {}).reduce((a, b) => a + (b ?? 0), 0);
  return (
    <div className="flex gap-2">
      <div className="flex shrink-0 flex-col gap-0.5 border-r border-line pr-2" role="tablist" aria-label={t.build.catElectric}>
        {([
          { id: 'power', label: t.build.secElectrical, icon: Cable },
          { id: 'light', label: t.build.secLighting, icon: Lightbulb },
        ] as const).map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={family === id} onClick={() => setFamily(id)} className={cn('flex h-7 w-[94px] items-center gap-1.5 rounded-full px-2 text-[10px] font-semibold transition-colors', family === id ? 'bg-lime font-bold text-ink' : 'text-ink-soft hover:bg-mist-light hover:text-ink')}>
            <Icon className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
        <span className="mt-0.5 px-1.5 text-[9px] tabular-nums text-ink-muted">{lightsOn != null ? fill(t.build.lightsOnCount, { n: lightsOn }) : fill(t.build.pointsPlaced, { n: placed })}</span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start gap-1.5">
          {/* One line that scrolls, like the furniture tray's kinds. */}
          <ScrollRow className="min-w-0 flex-1" contentClassName="gap-1" role="radiogroup" ariaLabel={family === 'light' ? t.build.secLighting : t.build.secElectrical}>
            {kinds.map((k) => {
              const Icon = ELECTRICAL_ICON[k];
              const active = armed && kind === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(ELECTRICAL_DRAG_TYPE, k);
                    e.dataTransfer.setData('text/plain', electricalLabel(t, k));
                    e.dataTransfer.effectAllowed = 'copy';
                    e.dataTransfer.setDragImage(emptyDragImage(), 0, 0);
                    onKind(k);
                    onDragKind?.(k);
                  }}
                  onDragEnd={() => onDragKind?.(null)}
                  onClick={() => {
                    onKind(k);
                    onArm(!active);
                  }}
                  title={`${electricalLabel(t, k)} · ${fill(t.build.standardHeightHint, { n: Math.round(ELECTRICAL_KINDS[k].defaultElevationM * 100) })}`}
                  className={cn('relative flex h-[38px] w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border text-[9px] font-semibold leading-tight transition-colors', active ? 'border-brand-300 bg-brand-100 font-bold text-ink' : 'border-line bg-bg-surface text-ink-soft hover:border-ink hover:text-ink')}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span className="max-w-full truncate px-1">{electricalLabel(t, k)}</span>
                  <CountBadge n={countOf(k)} active={active} />
                </button>
              );
            })}
          </ScrollRow>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={onSuggest} className="flex h-8 items-center gap-1.5 rounded-full bg-ink px-2.5 text-[11px] font-semibold text-white hover:bg-lime hover:text-ink">
              <Sparkles className="h-3.5 w-3.5" />
              {t.build.suggestWiring}
            </button>
            <button type="button" onClick={onClear} title={t.build.clearWiring} aria-label={t.build.clearWiring} className="grid h-8 w-8 place-items-center rounded-full border border-line text-ink-soft hover:border-danger hover:text-danger">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
        <p className="truncate text-[10px] leading-snug text-ink-muted">{hint ?? t.build.wiringDragHint}</p>
      </div>
    </div>
  );
}

/**
 * The technical points as tiles: water, sewer, a drain, the panel, gas, a radiator, air
 * conditioning, an extractor, a boiler, a heating pipe — each with how many of it the plan
 * holds. A tile arms the 2D board with that kind and stays armed until it is clicked again —
 * the bargain the electric tray makes — so the whole technical layer can be laid out without
 * leaving the studio. The works checklist, which is a page of its own, is one link away
 * (`stepHref`; the calculator's plan step has none).
 */
export function TechnicalTray({ kind, onKind, armed, onArm, counts, onAuto, stepHref, onWorks }: { kind: TechnicalKind; onKind: (kind: TechnicalKind) => void; armed: boolean; onArm: (armed: boolean) => void; counts: Partial<Record<TechnicalKind, number>>; /** Places what the plan implies — water, waste, drains, gas, the panel, extractors, AC — and the radiators, in one press. */ onAuto: () => void; stepHref?: string; /** Opens the works where the studio is (a renovation's checks are the studio's); `stepHref` links to the technical step instead. */ onWorks?: () => void }) {
  const t = useT();
  const placed = Object.values(counts).reduce((a, b) => a + (b ?? 0), 0);
  return (
    <div className="flex gap-2">
      <div className="flex shrink-0 flex-col justify-center gap-0.5 border-r border-line pr-2">
        <span className="px-1.5 text-[10px] font-bold uppercase tracking-wide text-ink">{t.build.catTechnical}</span>
        <span className="px-1.5 text-[9px] tabular-nums text-ink-muted">{fill(t.build.pointsPlaced, { n: placed })}</span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-start gap-1.5">
          <ScrollRow className="min-w-0 flex-1" contentClassName="gap-1" role="radiogroup" ariaLabel={t.build.toolTechnical}>
            {TECHNICAL_KIND_LIST.map((k) => {
              const Icon = TECHNICAL_ICON[k];
              const active = armed && kind === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    onKind(k);
                    onArm(!active);
                  }}
                  title={technicalLabel(t, k)}
                  className={cn('relative flex h-[38px] w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border text-[9px] font-semibold leading-tight transition-colors', active ? 'border-brand-300 bg-brand-100 font-bold text-ink' : 'border-line bg-bg-surface text-ink-soft hover:border-ink hover:text-ink')}
                >
                  <span className="grid h-4 w-4 place-items-center rounded-full text-white" style={{ backgroundColor: TECHNICAL_COLOR[k] }}>
                    <Icon className="h-2.5 w-2.5" />
                  </span>
                  <span className="max-w-full truncate px-1">{technicalLabel(t, k)}</span>
                  <CountBadge n={counts[k] ?? 0} active={active} />
                </button>
              );
            })}
          </ScrollRow>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={onAuto} title={t.build.autoTechnicalHint} className="flex h-8 items-center gap-1.5 rounded-full bg-ink px-2.5 text-[11px] font-semibold text-white hover:bg-lime hover:text-ink">
              <Sparkles className="h-3.5 w-3.5" />
              {t.build.autoTechnical}
            </button>
            {onWorks ? (
              <button type="button" onClick={onWorks} className="flex h-8 items-center gap-1.5 rounded-full border border-line px-2.5 text-[11px] font-semibold text-ink-soft hover:border-ink hover:text-ink">
                {t.build.worksTitle}
              </button>
            ) : stepHref && (
              <Link href={stepHref} className="flex h-8 items-center gap-1.5 rounded-full border border-line px-2.5 text-[11px] font-semibold text-ink-soft hover:border-ink hover:text-ink">
                {t.build.worksTitle}
                <ArrowUpRight className="h-3 w-3" />
              </Link>
            )}
          </div>
        </div>
        <p className="truncate text-[10px] leading-snug text-ink-muted">{t.build.hintTechnical}</p>
      </div>
    </div>
  );
}

export type FinishScope = 'room' | 'wall' | 'strip' | 'cell' | 'patch';
export type { FinishSurface };

/** The scopes that paint a piece at a click instead of applying to what is selected. */
export function isPaintScope(scope: FinishScope): scope is 'strip' | 'cell' | 'patch' {
  return scope === 'strip' || scope === 'cell' || scope === 'patch';
}

/** What the brush lays down in a painting scope, for the board and the 3D view. */
export function paintScopeOf(scope: FinishScope): 'cell' | 'strip' | 'patch' | null {
  return isPaintScope(scope) ? scope : null;
}

/**
 * The scope a surface opens on — its first chip, the square metre (a moulding has only the
 * room). On the board a wall's square metre stands in as the metre-wide strip.
 */
export function firstFinishScope(surface: FinishSurface): FinishScope {
  return surface === 'wall' ? 'patch' : surface === 'floor' ? 'cell' : 'room';
}

/** What is being finished, down the left edge of the tray (and of the finishes catalogue). */
export const SURFACE_TABS: Array<{ id: FinishSurface; icon: LucideIcon }> = [
  { id: 'floor', icon: Grid2x2 },
  { id: 'wall', icon: Square },
  { id: 'skirting', icon: Minus },
  { id: 'cornice', icon: Minus },
];

/** The surfaces' short names — "იატაკის პლინტუსი" does not fit a 90 px tab, and truncated it leaves two tabs that read the same. */
export function finishSurfaceLabel(t: Dictionary, surface: FinishSurface): string {
  return { floor: t.design.finishFloor, wall: t.design.finishWall, skirting: t.design.finishSkirtingShort, cornice: t.design.finishCorniceShort }[surface];
}

export interface FinishScopeChip {
  id: FinishScope;
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  /** Why it is disabled, when it is. */
  title?: string;
}

/**
 * Where a pick goes on this surface, smallest first — a square metre, a strip, one wall —
 * the whole room last: painting a piece at a time is what the tray is for, and "the whole
 * room" is the one that erases. A moulding runs round the whole room. With no room in focus
 * the last chip is every room, and says so.
 */
export function finishScopeChips(t: Dictionary, surface: FinishSurface, { hasWall, flat, allRooms }: { hasWall: boolean; flat: boolean; allRooms: boolean }): FinishScopeChip[] {
  const room: FinishScopeChip = { id: 'room', label: allRooms ? t.build.applyAllRooms : t.build.applyRoom, icon: LayoutGrid };
  if (isTrimFinishSurface(surface)) return [room];
  if (surface === 'wall') {
    return [
      // A square metre of wall needs the height of the click, which the board has not.
      { id: 'patch', label: t.build.applyPatch, icon: Grid2x2, disabled: flat, title: flat ? t.build.patchIn3d : undefined },
      { id: 'strip', label: t.build.applyStrip, icon: Paintbrush },
      { id: 'wall', label: t.build.applyWall, icon: Square, disabled: !hasWall },
      room,
    ];
  }
  return [{ id: 'cell', label: t.build.applyCell, icon: Paintbrush }, room];
}

/** A finish's price as the shelf shows it: per m² for a floor or walls, per running metre for a moulding. */
export function finishPriceLabel(t: Dictionary, product: CatalogProduct, surface: FinishSurface): string {
  return `${formatGEL(finishUnitPrice(product, surface))}/${isTrimFinishSurface(surface) ? t.design.finishPerM : t.design.finishPerM2}`;
}

/**
 * The finishes as a shelf: what is being finished down the left (floor · walls · skirting ·
 * cornice); along the top where it goes, then the colours on the shelf, the styles and the
 * whole catalogue; the swatches under them, the style's own first. A floor is laid over the
 * whole room or painted a square metre at a time; a wall over the whole room, on the one wall
 * that is selected, or a metre-wide strip at a time. In the two painting scopes a swatch is
 * the *brush*: picking one paints nothing until the floor or a wall is clicked.
 *
 * The shelf is narrowed like the furniture shelf (`narrowFinishShelf`): by style — the
 * project's own ticked to begin with, a change of style on the style step followed, the
 * person's own ticks left alone — and by the colours read off the textures. What is on the
 * surface now stays on the shelf whatever they say: it is the one swatch a person must always
 * find.
 */
export function FinishesTray({ surface, onSurface, scope, onScope, hasWall, roomName, areaLabel, options, currentId, onPick, canClear, onClear, flat = false, styleId, onOpenCatalog, emptyHint, locked }: { surface: FinishSurface; onSurface: (surface: FinishSurface) => void; scope: FinishScope; onScope: (scope: FinishScope) => void; hasWall: boolean; roomName: string | null; /** The area the pick will cover, already formatted. */ areaLabel?: string | null; options: CatalogProduct[]; /** The product on the target now (or in the brush); null for the style default, 'mixed' when the rooms differ, undefined when the brush is empty. */ currentId: number | null | 'mixed' | undefined; onPick: (product: CatalogProduct | null) => void; /** The room has single walls, strips or tiles of this surface to take off again. */ canClear?: boolean; onClear?: () => void; /** The 2D board is what is showing: a plan has no height, so a square metre of wall cannot be pointed at there. */ flat?: boolean; /** The project's style: ticked on the style filter to begin with. */ styleId: StyleId; /** Opens every finish as a page (`FinishCatalog`): search, filters, details. */ onOpenCatalog?: () => void; /** What an empty shelf says instead of "nothing here" (a balcony's mouldings). */ emptyHint?: string | null; /** The plan laying a finish needs, when the person's has not got it (docs/subscriptions.md): the shelf wears it, the page's handlers open the upgrade. */ locked?: PaidPlanId | null }) {
  const t = useT();
  const locale = useLocale();
  const trim = isTrimFinishSurface(surface);
  const chips = finishScopeChips(t, surface, { hasWall, flat, allRooms: roomName === null });
  const painting = isPaintScope(scope);

  const [styles, setStyles] = useState<StyleId[]>(() => [styleId]);
  const [colors, setColors] = useState<ColorFamily[]>([]);
  // The project's style follows a change of mind on the style step (state adjusted while
  // rendering, the way React asks for a prop to be followed); the person's ticks are theirs.
  const [followedStyle, setFollowedStyle] = useState(styleId);
  if (followedStyle !== styleId) {
    setFollowedStyle(styleId);
    setStyles([styleId]);
  }
  const shelf = useMemo(() => narrowFinishShelf(options, styles, colors), [options, styles, colors]);
  const pinned = typeof currentId === 'number' && !shelf.results.some((p) => p.id === currentId) ? (options.find((p) => p.id === currentId) ?? null) : null;
  const swatches = pinned ? [pinned, ...shelf.results] : shelf.results;
  const colorName = (family: ColorFamily) => (t.design.colorNames as Record<string, string>)[family] ?? family;

  return (
    <div className="flex gap-2">
      {/* What is being finished: down the left, so the shelf keeps the tray's whole width. */}
      <div className="flex shrink-0 flex-col gap-0.5 border-r border-line pr-2" role="tablist" aria-label={t.design.finishesTitle}>
        {SURFACE_TABS.map(({ id, icon: Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={surface === id} onClick={() => onSurface(id)} className={cn('flex h-7 w-[94px] items-center gap-1.5 rounded-full px-2 text-[10px] font-semibold transition-colors', surface === id ? 'bg-lime font-bold text-ink' : 'text-ink-soft hover:bg-mist-light hover:text-ink')}>
            <Icon className={cn('h-3.5 w-3.5 shrink-0', id === 'cornice' && 'rotate-180')} />
            <span className="truncate">{finishSurfaceLabel(t, id)}</span>
          </button>
        ))}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {/* One line: where it goes, then the colours on the shelf, the styles and the catalogue. */}
        <div className="flex items-center gap-1.5">
          <div className="flex shrink-0 gap-1" role="radiogroup" aria-label={t.build.applyTo}>
            {chips.map((c) => {
              const Icon = c.icon;
              return (
                <button key={c.id} type="button" role="radio" aria-checked={scope === c.id} disabled={c.disabled} title={c.title ?? c.label} onClick={() => onScope(c.id)} className={cn('flex h-7 items-center gap-1 whitespace-nowrap rounded-full px-2 text-[10px] font-medium disabled:opacity-40', scope === c.id ? 'bg-ink text-white' : 'border border-line bg-bg-surface text-ink-soft hover:border-ink')}>
                  <Icon className="h-3 w-3 shrink-0" />
                  {c.label}
                </button>
              );
            })}
          </div>
          {canClear && onClear && (
            <button type="button" onClick={onClear} title={t.build.clearPainted} aria-label={t.build.clearPainted} className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-line bg-bg-surface text-ink-soft hover:border-danger hover:text-danger">
              <Trash2 className="h-3 w-3" />
            </button>
          )}
          {/* The colours on the shelf as it stands, one swatch per family, ticked to narrow;
              the line scrolls when the brush sizes leave it little room. */}
          <div className="flex min-w-0 flex-1 items-center gap-0.5 border-l border-line pl-1.5" role="group" aria-label={t.design.shelfColors}>
            {shelf.swatches.length > 0 && (
              <>
                <Palette className="h-3.5 w-3.5 shrink-0 text-ink-faint" aria-hidden />
                <ScrollRow className="min-w-0 flex-1" contentClassName="items-center gap-0.5 py-0.5 pl-0.5">
                  {shelf.swatches.map((swatch) => {
                    const active = shelf.wantedColors.includes(swatch.id);
                    return (
                      <button
                        key={swatch.id}
                        type="button"
                        aria-pressed={active}
                        title={`${colorName(swatch.id)} · ${swatch.count}`}
                        aria-label={colorName(swatch.id)}
                        onClick={() => setColors((prev) => (prev.includes(swatch.id) ? prev.filter((c) => c !== swatch.id) : [...prev, swatch.id]))}
                        className={cn('grid h-5 w-5 shrink-0 place-items-center rounded-full transition-shadow', active ? 'ring-2 ring-ink ring-offset-1' : 'hover:ring-2 hover:ring-line hover:ring-offset-1')}
                      >
                        <span className="block h-3.5 w-3.5 rounded-full border border-black/15" style={{ backgroundColor: swatch.hex }} />
                      </button>
                    );
                  })}
                  {shelf.wantedColors.length > 0 && (
                    <button type="button" onClick={() => setColors([])} title={t.design.shelfNoColor} aria-label={t.design.shelfNoColor} className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-ink-faint hover:text-ink">
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </ScrollRow>
              </>
            )}
          </div>
          <StylePicker styles={styles} onChange={setStyles} own={styleId} />
          {locked && <PlanBadge plan={locked} />}
          {/* Every finish as a page — search, filters, details — for when the shelf is not enough. */}
          {onOpenCatalog && (
            <button type="button" onClick={onOpenCatalog} title={t.design.finishCatalogOpenHint} className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-ink px-2 text-[10px] font-semibold text-white transition-colors hover:bg-lime hover:text-ink">
              <LayoutGrid className="h-3.5 w-3.5" />
              {t.design.catalogOpen}
            </button>
          )}
        </div>
        <ScrollRow contentClassName="gap-1 pb-0.5">
          <SwatchTile label={t.design.finishDefault} active={currentId === null} onClick={() => onPick(null)} />
          {swatches.map((p) => (
            <SwatchTile
              key={p.id}
              label={localizedName(locale, p)}
              price={finishPriceLabel(t, p, surface)}
              textureUrl={trim ? p.imageUrl : p.textureUrl}
              colorHex={p.colorHex}
              active={currentId === p.id}
              onClick={() => onPick(p)}
            />
          ))}
          {swatches.length === 0 && <p className="py-3 text-xs text-ink-muted">{options.length === 0 ? (emptyHint ?? t.design.noAlternatives) : t.design.noMatches}</p>}
        </ScrollRow>
        {/* What the tool does, and the room and area a pick goes on. */}
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[10px] leading-snug text-ink-muted">{painting ? (currentId === undefined ? t.build.paintBrushNone : t.build.paintHint) : trim ? t.design.trimHint : t.design.finishHint}</p>
          <span className="max-w-[45%] shrink-0 truncate text-[10px] font-medium text-ink-soft">
            {roomName ?? t.design.finishForAllRooms}
            {areaLabel ? ` · ${areaLabel}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}

/** One swatch: the texture (or the product's photo, or its plain colour), and its price. */
function SwatchTile({ label, price, textureUrl, colorHex, active, onClick }: { label: string; price?: string; textureUrl?: string | null; colorHex?: string | null; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title={price ? `${label} · ${price}` : label} aria-pressed={active} className={cn('flex w-[52px] shrink-0 flex-col overflow-hidden rounded-lg border bg-bg-surface text-left transition-colors', active ? 'border-brand ring-2 ring-brand' : 'border-line hover:border-ink')}>
      <span className="relative block aspect-square w-full bg-mist-light">
        {textureUrl ? (
          <Image src={textureUrl} alt={label} fill sizes="52px" className="pointer-events-none object-cover" />
        ) : colorHex ? (
          <span className="block h-full w-full" style={{ backgroundColor: colorHex }} />
        ) : (
          <span className="absolute inset-0 grid place-items-center text-[10px] text-ink-muted">—</span>
        )}
        {active && (
          <span className="absolute right-0.5 top-0.5 grid h-3.5 w-3.5 place-items-center rounded-full bg-brand text-white">
            <Check className="h-2.5 w-2.5" />
          </span>
        )}
      </span>
      <span className="block px-1 py-0.5 text-center">
        <span className="block truncate text-[9px] font-semibold tabular-nums leading-tight text-ink">{price ?? '\u00a0'}</span>
      </span>
    </button>
  );
}

const SECTION_KEY: Array<[keyof ReturnType<typeof budgetSections>, keyof Dictionary['build'], LucideIcon]> = [
  ['furniture', 'secFurniture', Sofa],
  ['lighting', 'secLighting', Lightbulb],
  ['finishes', 'secFinishes', PaintBucket],
  ['openings', 'secOpenings', DoorOpen],
  ['electrical', 'secElectrical', Cable],
  ['plumbing', 'secPlumbing', Droplets],
  ['heating', 'secHeating', Flame],
  ['climate', 'secClimate', Wind],
  ['materials', 'secMaterials', Package],
  ['labour', 'secLabour', Hammer],
  ['delivery', 'secDelivery', Truck],
];

/**
 * The budget at a glance: every section that has anything in it as a small plate with its
 * own icon, and the total on the right, big enough to be the thing you read first. It was a
 * run-on line of label/figure pairs before, which at this size read as one grey paragraph.
 */
export function BudgetTray({ cost }: { cost: DesignCost }) {
  const t = useT();
  const projectId = useProjectId();
  const sections = budgetSections(cost);
  const shown = SECTION_KEY.filter(([k]) => sections[k] > 0);
  return (
    <div className="flex items-stretch gap-2">
      <div className="grid min-w-0 flex-1 auto-rows-fr grid-cols-3 gap-1 sm:grid-cols-4 lg:grid-cols-6">
        {shown.map(([k, label, Icon]) => (
          <div key={k} className="flex min-w-0 items-center gap-1.5 rounded-lg bg-mist-light px-2 py-1">
            <Icon className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
            <span className="min-w-0">
              <span className="block truncate text-[9px] font-bold uppercase tracking-wide text-ink-muted">{t.build[label]}</span>
              <span className="block truncate text-[11px] font-bold tabular-nums text-ink">{formatGEL(sections[k])}</span>
            </span>
          </div>
        ))}
        {shown.length === 0 && <p className="col-span-full py-2 text-xs text-ink-muted">{t.build.budgetEmpty}</p>}
      </div>
      <div className="flex shrink-0 flex-col items-end justify-between gap-1 border-l border-line pl-2.5">
        <span className="text-[9px] font-bold uppercase tracking-wide text-ink-muted">{t.build.budgetTotal}</span>
        <span className="font-display text-xl leading-none tabular-nums text-ink"><span className="mark">{formatGEL(cost.grandTotal)}</span></span>
        <Link href={designStepHref(projectId, 7)} className="flex h-7 items-center gap-1 rounded-full bg-ink px-2.5 text-[11px] font-semibold text-white hover:bg-lime hover:text-ink">
          {t.build.budgetTitle}
          <ArrowUpRight className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
}
