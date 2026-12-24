'use client';

/**
 * The studio's right panel: an overlay the full height of the studio; nothing under it moves.
 * The kept versions, the selected piece's card, or the card of the selected fitting, opening,
 * decor piece or part of the plan — one at a time, in one frame that stays put as its content
 * changes. With nothing selected in the furniture category it holds the list of what is placed
 * (`children`, `StudioPlacedList`).
 */

import { ElementInspector } from '@/components/plan/ElementInspector';
import { FinishPanel } from '@/components/design/FinishPanel';
import { FloatingPanel } from '@/components/design/FloatingPanel';
import type { StudioView } from '@/components/design/StudioControls';
import { useLocale, useT } from '@/lib/i18n/client';
import { cn } from '@/lib/utils';
import { placementOver } from '@/lib/design/decor/overBuilt';
import { resizeDecor } from '@/lib/design/decor/resize';
import { frontDoor } from '@/lib/design/plan/openings';
import { archetypeLabel } from '@/lib/design/products/catalog';
import type { CatalogProduct } from '@/lib/design/products/matcher';
import { underCeiling } from '@/lib/design/rules/rules';
import type { DesignScene, FloorPlan, OpeningKind, PlacedItem } from '@/lib/design/types';
import type { usePlanGate } from '@/hooks/usePlan';
import { useDesignActions, type DesignStore } from '@/store/designStore';
import type { StudioCategory } from './BuildBar';
import { DecorPanel } from './DecorPanel';
import { FixturePanel } from './FixturePanel';
import { OpeningPanel } from './OpeningPanel';
import { SelectedItemPanel } from './SelectedItemPanel';
import type { FinishSurface } from './Trays';
import { VersionsPanel } from './VersionsPanel';
import type { useDecorEditing } from './useDecorEditing';
import type { useItemTurning } from './useItemTurning';

type Props = Pick<DesignStore, 'selectedElement' | 'structureLocked'> &
  Pick<ReturnType<typeof usePlanGate>, 'gate' | 'needs'> & {
    plan: FloorPlan;
    scene: Pick<DesignScene, 'styleId' | 'items' | 'finishes'> & Pick<DesignStore, 'electrical' | 'decor'>;
    products: CatalogProduct[];
    view: StudioView;
    category: StudioCategory;
    selected: PlacedItem | null;
    versionsOpen: boolean;
    versionCount: number;
    onCloseVersions: () => void;
    /** Nothing is selected and the furniture shelf is open: `children` is shown. */
    itemsPanelOpen: boolean;
    /** The estimate builds the partition walls (a black frame). */
    wallBuilding: boolean;
    turning: ReturnType<typeof useItemTurning>;
    decorEditing: ReturnType<typeof useDecorEditing>;
    onPickFinish: (surface: FinishSurface, product: CatalogProduct | null) => void;
    /** Says over the canvas why something was not placed. */
    onRefused: (reason: string) => void;
    children: React.ReactNode;
  };

export function StudioRightPanel({ plan, scene, products, view, category, selected, selectedElement, structureLocked, versionsOpen, versionCount, onCloseVersions, itemsPanelOpen, wallBuilding, turning, decorEditing, onPickFinish, onRefused, gate, needs, children }: Props) {
  const t = useT();
  const locale = useLocale();
  const store = useDesignActions();
  const { styleId, items, finishes, electrical, decor } = scene;
  const roomNameOf = (id: string) => plan.rooms.find((r) => r.id === id)?.name ?? '';

  const inspectorActions = {
    updateWall: store.updateWall,
    resizeWall: store.resizeWall,
    removeWall: store.removeWall,
    updateWalls: store.updateWalls,
    removeWalls: store.removeWalls,
    updateOpening: (roomId: string, openingId: string, patch: Parameters<typeof store.updateOpening>[2]) => store.updateOpening(roomId, openingId, patch, products),
    removeOpening: store.removeOpening,
    addOpening: (roomId: string, kind: OpeningKind, wallIndex: number) => {
      const id = store.addOpening(roomId, kind, wallIndex, products);
      if (id) store.selectElement({ kind: 'opening', id, roomId });
      else onRefused(t.design.openingRefused);
    },
    updateColumn: store.updateColumn,
    removeColumn: store.removeColumn,
    updateBeam: store.updateBeam,
    removeBeam: store.removeBeam,
    updateTechnical: store.updateTechnicalPoint,
    removeTechnical: store.removeTechnicalPoint,
    updateElectrical: store.updateElectricalPoint,
    slideElectrical: store.slideElectricalPoint,
    removeElectrical: store.removeElectricalPoint,
    updateRoom: store.updateRoom,
    resizeRoom: store.resizeRoom,
    removeRoom: store.removeRoom,
    setRoomWhole: store.setRoomWhole,
    removeZone: store.removeFinishZone,
    setRadiatorProduct: store.setRadiatorProduct,
    setEquipmentProduct: store.setEquipmentProduct,
    setBoilerCabinet: store.setBoilerCabinet,
  };

  return (
    <div data-board-edge="right" className={cn('pointer-events-auto absolute right-4 top-20 z-40 flex w-[360px] flex-col', itemsPanelOpen ? 'max-h-[calc(100%-6rem)]' : 'bottom-4')}>
      {versionsOpen ? (
        <FloatingPanel title={t.build.versions} subtitle={`${versionCount}`} onClose={onCloseVersions} className="h-full rounded-2xl">
          <VersionsPanel />
        </FloatingPanel>
      ) : selected && category !== 'finishes' && view !== '2d' ? (
        <FloatingPanel title={t.design.selectedItem} subtitle={archetypeLabel(selected.kind, locale)} onClose={() => store.selectItem(null)} className="h-full rounded-2xl">
          <SelectedItemPanel key={selected.id} item={selected} items={items} housedDecor={decorEditing.housedDecor} catalog={products} styleId={styleId} view={view} turning={turning} gate={gate} needs={needs} />
        </FloatingPanel>
      ) : selectedElement?.kind === 'electrical' && electrical.some((p) => p.id === selectedElement.id) ? (
        <FloatingPanel title={t.build.inspectorElectrical} subtitle={roomNameOf(electrical.find((p) => p.id === selectedElement.id)!.roomId)} onClose={() => store.selectElement(null)} className="h-full rounded-2xl">
          <FixturePanel
            key={selectedElement.id}
            point={electrical.find((p) => p.id === selectedElement.id)!}
            room={plan.rooms.find((r) => r.id === electrical.find((p) => p.id === selectedElement.id)!.roomId) ?? null}
            catalog={products}
            styleId={styleId}
            onKind={(kind) => store.changeElectricalKind(selectedElement.id, kind, products)}
            onSwap={(product) => store.setElectricalProduct(selectedElement.id, product)}
            onUpdate={(patch) => store.updateElectricalPoint(selectedElement.id, patch)}
            onSlide={(tt) => store.slideElectricalPoint(selectedElement.id, tt)}
            onRemove={() => store.removeElectricalPoint(selectedElement.id)}
          />
        </FloatingPanel>
      ) : selectedElement?.kind === 'opening' && plan.rooms.find((r) => r.id === selectedElement.roomId)?.openings.some((o) => o.id === selectedElement.id) ? (
        <FloatingPanel
          title={plan.rooms.find((r) => r.id === selectedElement.roomId)?.openings.find((o) => o.id === selectedElement.id)?.kind === 'railing' ? t.build.toolRailing : t.build.inspectorOpening}
          subtitle={roomNameOf(selectedElement.roomId)}
          onClose={() => store.selectElement(null)}
          className="h-full rounded-2xl"
        >
          <OpeningPanel
            key={selectedElement.id}
            opening={plan.rooms.find((r) => r.id === selectedElement.roomId)!.openings.find((o) => o.id === selectedElement.id)!}
            room={plan.rooms.find((r) => r.id === selectedElement.roomId)!}
            front={frontDoor(plan.rooms)?.opening.id === selectedElement.id}
            catalog={products}
            styleId={styleId}
            locked={structureLocked}
            onUpdate={(patch) => store.updateOpening(selectedElement.roomId, selectedElement.id, patch, products)}
            onSwap={(product) => gate('catalog') && store.setOpeningProduct(selectedElement.roomId, selectedElement.id, product)}
            onRemove={() => store.removeOpening(selectedElement.roomId, selectedElement.id)}
          />
        </FloatingPanel>
      ) : selectedElement?.kind === 'decor' && decor.some((d) => d.id === selectedElement.id) && plan.rooms.some((r) => r.id === decor.find((d) => d.id === selectedElement.id)!.roomId) ? (
        <FloatingPanel title={t.decor.panelTitle} subtitle={roomNameOf(decor.find((d) => d.id === selectedElement.id)!.roomId)} onClose={() => store.selectElement(null)} className="h-full rounded-2xl">
          <DecorPanel
            key={selectedElement.id}
            piece={decor.find((d) => d.id === selectedElement.id)!}
            room={underCeiling(plan.rooms.find((r) => r.id === decor.find((d) => d.id === selectedElement.id)!.roomId)!, plan)}
            catalog={products}
            onMaterial={(slot, product) => gate('catalog') && store.setDecorMaterial(selectedElement.id, slot, product)}
            onColor={(slot, colorHex) => gate('catalog') && store.setDecorColor(selectedElement.id, slot, colorHex)}
            onParams={(patch) => gate('catalog') && store.setDecorParams(selectedElement.id, patch)}
            over={placementOver(decor.find((d) => d.id === selectedElement.id)!, decor)}
            onPlacement={(placement) => gate('catalog') && store.setDecorPlacement(selectedElement.id, placement)}
            onSize={(size) => {
              // Its distance from the wall's start slides it; the other sizes resize it.
              const piece = decor.find((d) => d.id === selectedElement.id);
              const room = piece ? plan.rooms.find((r) => r.id === piece.roomId) : undefined;
              const slid = size.leftM != null && piece && room && piece.wallIndex != null ? resizeDecor(piece, underCeiling(room, plan), size) : null;
              if (slid && piece?.wallIndex != null) decorEditing.onMoveDecor(selectedElement.id, { wallIndex: piece.wallIndex, ...slid });
              else if (size.leftM == null) decorEditing.onResizeDecor(selectedElement.id, (p, r) => resizeDecor(p, r, size));
            }}
            onRemove={() => gate('catalog') && store.removeDecor(selectedElement.id)}
          />
        </FloatingPanel>
      ) : itemsPanelOpen ? (
        children
      ) : selectedElement && selectedElement.kind !== 'room' ? (
        <FloatingPanel title={elementTitle(selectedElement.kind, t)} onClose={() => store.selectElement(null)} className="h-full rounded-2xl">
          <ElementInspector plan={plan} electrical={electrical} finishes={finishes} selection={selectedElement} actions={inspectorActions} locked={structureLocked} catalog={products} styleId={styleId} wallBuilding={wallBuilding} className="border-0" />
          {selectedElement.kind === 'zone' && (
            <div className="mt-3">
              <FinishPanel roomId={selectedElement.roomId} surface="floor" rooms={plan.rooms} catalog={products} styleId={styleId} finishes={finishes} onRoom={(id) => store.setFocusRoom(id)} onPick={(surface, product) => (surface === 'floor' ? gate('catalog') && store.updateFinishZone(selectedElement.roomId, selectedElement.id, { product }) : onPickFinish(surface, product))} />
            </div>
          )}
        </FloatingPanel>
      ) : null}
    </div>
  );
}

function elementTitle(kind: NonNullable<DesignStore['selectedElement']>['kind'], t: ReturnType<typeof useT>): string {
  switch (kind) {
    case 'wall':
      return t.build.inspectorWall;
    case 'opening':
      return t.build.inspectorOpening;
    case 'column':
      return t.build.inspectorColumn;
    case 'beam':
      return t.build.inspectorBeam;
    case 'technical':
      return t.build.inspectorTechnical;
    case 'electrical':
      return t.build.inspectorElectrical;
    case 'zone':
      return t.build.inspectorZone;
    case 'decor':
      return t.decor.panelTitle;
    default:
      return t.build.inspectorRoom;
  }
}
